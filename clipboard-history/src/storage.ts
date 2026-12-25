import { dataDirectory } from "@swipt/api/file-system";
import { and, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/expo-sqlite/driver";
import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { openDatabaseSync } from "expo-sqlite";

const clips = sqliteTable(
  "clips",
  {
    id: integer().primaryKey({ autoIncrement: true }),
    text: text().notNull(),
    digest: text(),
    app: text(),
    time: integer().notNull(),
    copied: integer(),
    directory: text(),
    types: text({ mode: "json" }).$type<string[][]>(),
    images: integer().notNull().default(0),
    size: integer(),
  },
  (table) => [
    index("clips_time").on(table.time),
    index("clips_content").on(table.digest, table.text),
  ],
);

const settings = sqliteTable("settings", {
  id: integer().primaryKey(),
  maximumSize: integer("maximum_size").notNull(),
});

const defaultMaximumSize = 25_000_000;

export type Clip = Pick<
  typeof clips.$inferSelect,
  "id" | "text" | "app" | "time" | "directory" | "images" | "size"
>;
export type NewClip = Omit<typeof clips.$inferSelect, "id" | "copied">;
type Content = Pick<NewClip, "text" | "digest">;

const open = () => {
  const db = drizzle(
    openDatabaseSync("clipboard-history.db", { enableChangeListener: true }),
  );
  db.transaction(
    (transaction) => {
      const columns = transaction
        .all<{ name: string }>(sql`SELECT name FROM pragma_table_info('clips')`)
        .map(({ name }) => name);
      const textOnly = columns.length > 0 && !columns.includes("digest");
      if (textOnly) {
        transaction.run(sql`ALTER TABLE clips RENAME TO text_clips`);
      }
      transaction.run(sql`CREATE TABLE IF NOT EXISTS clips (
        id INTEGER PRIMARY KEY AUTOINCREMENT, text TEXT NOT NULL, digest TEXT, app TEXT, time INTEGER NOT NULL, copied INTEGER,
        directory TEXT, types TEXT, images INTEGER NOT NULL DEFAULT 0, size INTEGER
      )`);
      if (textOnly) {
        transaction.run(
          sql`INSERT INTO clips (id, text, app, time, copied) SELECT id, text, app, time, copied FROM text_clips`,
        );
        transaction.run(sql`DROP TABLE text_clips`);
      }
      transaction.run(
        sql`CREATE INDEX IF NOT EXISTS clips_time ON clips (time)`,
      );
      transaction.run(
        sql`CREATE INDEX IF NOT EXISTS clips_content ON clips (digest, text)`,
      );
      transaction.run(
        sql`CREATE TABLE IF NOT EXISTS settings (id INTEGER PRIMARY KEY, maximum_size INTEGER NOT NULL)`,
      );
      transaction.run(
        sql`INSERT OR IGNORE INTO settings VALUES (1, ${defaultMaximumSize})`,
      );
    },
    { behavior: "immediate" },
  );
  return db;
};

let opened: ReturnType<typeof open> | undefined;
const db = () => (opened ??= open());

const historyLimit = 1_000;
export const excerptLength = 1_000;
const echoMs = 1_000;

const clipsDirectory = () => dataDirectory.directory("clips");
export const clipDirectory = (name: string) => clipsDirectory().directory(name);

export const settingRows = () => db().select().from(settings);
export const maximumSize = () =>
  settingRows().get()?.maximumSize ?? defaultMaximumSize;
export const setMaximumSize = (maximumSize: number) =>
  db().update(settings).set({ maximumSize }).run();

const excerpt = {
  id: clips.id,
  text: sql<string>`substr(${clips.text}, 1, ${excerptLength})`,
  app: clips.app,
  time: clips.time,
  directory: clips.directory,
  images: clips.images,
  size: clips.size,
};

export interface ClipFilter {
  text: string;
  apps: string[];
}

const matching = ({ text, apps }: ClipFilter) =>
  text === ""
    ? undefined
    : or(
        sql`${clips.text} LIKE ${`%${text.replace(/[\\%_]/g, "\\$&")}%`} ESCAPE '\\'`,
        inArray(clips.app, apps),
      );

export const latestClips = (filter: ClipFilter) =>
  db()
    .select(excerpt)
    .from(clips)
    .where(matching(filter))
    .orderBy(desc(clips.time), desc(clips.id));

const holding = ({ text, digest }: Content) =>
  digest === null
    ? and(isNull(clips.digest), eq(clips.text, text))
    : eq(clips.digest, digest);

export const isEcho = (content: Content, time: number) => {
  const copied = db()
    .select({ copied: clips.copied })
    .from(clips)
    .where(holding(content))
    .get()?.copied;
  return copied != null && copied >= time - echoMs;
};

export const recordClip = async (clip: NewClip) => {
  const replaced = db().transaction(
    (transaction) => {
      const known = transaction
        .select({ id: clips.id, directory: clips.directory })
        .from(clips)
        .where(holding(clip))
        .get();
      if (known) {
        transaction
          .update(clips)
          .set({ ...clip, app: undefined })
          .where(eq(clips.id, known.id))
          .run();
      } else {
        transaction.insert(clips).values(clip).run();
      }
      const expired = transaction
        .delete(clips)
        .where(
          sql`${clips.id} IN (
            SELECT id FROM clips ORDER BY time DESC, id DESC LIMIT -1 OFFSET ${historyLimit}
          )`,
        )
        .returning({ directory: clips.directory })
        .all();
      return known ? [known, ...expired] : expired;
    },
    { behavior: "immediate" },
  );
  await Promise.all(replaced.map(deleteDirectory));
};

const deleteDirectory = async ({ directory }: Pick<Clip, "directory">) => {
  if (directory !== null) await clipDirectory(directory).delete();
};

export const clipText = (id: number) =>
  db().select({ text: clips.text }).from(clips).where(eq(clips.id, id)).get()
    ?.text;

export const storedClip = (id: number) =>
  db()
    .select({
      text: clips.text,
      directory: clips.directory,
      types: clips.types,
    })
    .from(clips)
    .where(eq(clips.id, id))
    .get();

export const setClipCopied = (id: number, copied: number) =>
  db().update(clips).set({ copied }).where(eq(clips.id, id)).run();

export const deleteClip = async (id: number) => {
  const deleted = db()
    .delete(clips)
    .where(eq(clips.id, id))
    .returning({ directory: clips.directory })
    .all();
  await Promise.all(deleted.map(deleteDirectory));
};

export const clearClips = async () => {
  db()
    .delete(clips)
    .where(sql`true`)
    .run();
  await clipsDirectory().delete();
};

export const clipApps = () =>
  db()
    .selectDistinct({ app: clips.app })
    .from(clips)
    .all()
    .flatMap(({ app }) => app ?? []);
