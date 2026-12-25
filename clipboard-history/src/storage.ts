import { desc, eq, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/expo-sqlite/driver";
import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { openDatabaseSync } from "expo-sqlite";

const clips = sqliteTable(
  "clips",
  {
    id: integer().primaryKey({ autoIncrement: true }),
    text: text().notNull().unique(),
    app: text(),
    time: integer().notNull(),
    copied: integer(),
  },
  (table) => [index("clips_time").on(table.time)],
);

export type Clip = Omit<typeof clips.$inferSelect, "copied">;
export type NewClip = Pick<Clip, "text" | "app" | "time">;

const open = () => {
  const db = drizzle(
    openDatabaseSync("clipboard-history.db", { enableChangeListener: true }),
  );
  db.transaction(
    (transaction) => {
      transaction.run(sql`CREATE TABLE IF NOT EXISTS clips (
        id INTEGER PRIMARY KEY AUTOINCREMENT, text TEXT NOT NULL UNIQUE, app TEXT, time INTEGER NOT NULL, copied INTEGER
      )`);
      transaction.run(
        sql`CREATE INDEX IF NOT EXISTS clips_time ON clips (time)`,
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

const excerpt = {
  id: clips.id,
  text: sql<string>`substr(${clips.text}, 1, ${excerptLength})`,
  app: clips.app,
  time: clips.time,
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

export const recordClip = (clip: NewClip) => {
  db().transaction((transaction) => {
    transaction
      .insert(clips)
      .values(clip)
      .onConflictDoUpdate({
        target: clips.text,
        set: { time: clip.time },
        setWhere: or(
          isNull(clips.copied),
          lt(clips.copied, clip.time - echoMs),
        ),
      })
      .run();
    transaction.run(
      sql`DELETE FROM clips WHERE id IN (
        SELECT id FROM clips ORDER BY time DESC, id DESC LIMIT -1 OFFSET ${historyLimit}
      )`,
    );
  });
};

export const clipText = (id: number) =>
  db().select({ text: clips.text }).from(clips).where(eq(clips.id, id)).get()
    ?.text;

export const setClipCopied = (id: number, copied: number) =>
  db().update(clips).set({ copied }).where(eq(clips.id, id)).run();

export const deleteClip = (id: number) =>
  db().delete(clips).where(eq(clips.id, id)).run();

export const clearClips = () =>
  db()
    .delete(clips)
    .where(sql`true`)
    .run();

export const clipApps = () =>
  db()
    .selectDistinct({ app: clips.app })
    .from(clips)
    .all()
    .flatMap(({ app }) => app ?? []);
