import {
  Alert,
  BottomSheet,
  Button,
  ContentUnavailableView,
  ContextMenu,
  Group,
  HStack,
  Host,
  Image,
  Link,
  List,
  NavigationStack,
  RNHostView,
  ScrollView,
  Section,
  Spacer,
  SwipeActions,
  Text,
  Toggle,
  Toolbar,
  ToolbarItem,
  ZStack,
  useNativeState,
} from "@expo/ui/swift-ui";
import {
  clipShape,
  disabled,
  font,
  foregroundStyle,
  frame,
  ignoreSafeArea,
  lineLimit,
  listRowBackground,
  listStyle,
  monospacedDigit,
  navigationBarTitleDisplayMode,
  navigationTitle,
  padding,
  presentationDetents,
  presentationDragIndicator,
  resizable,
  searchable,
  tint,
} from "@expo/ui/swift-ui/modifiers";
import { Markdown } from "@swipt/api/swift-ui";
import { actions, exit, useService } from "@swipt/api/swiplet";
import { useLiveQuery } from "drizzle-orm/expo-sqlite";
import { useCallback, useEffect, useMemo, useState } from "react";
import { PlatformColor, TextInput } from "react-native";

import type extension from "./extension";
import type { SourceApp } from "./extension";
import { isMarkdown } from "./markdown";
import {
  clearClips,
  clipText,
  deleteClip,
  excerptLength,
  latestClips,
  type Clip,
} from "./storage";
import { strings } from "./strings";

const { copyClip, sourceApps } = actions<typeof extension>();

const secondary = foregroundStyle({ type: "hierarchical", style: "secondary" });
const caption = [
  font({ textStyle: "caption" }),
  secondary,
  monospacedDigit(),
  lineLimit(1),
];

const iconSize = 28;
const copiedMs = 1_200;

const startOfDay = (time: number) => new Date(time).setHours(0, 0, 0, 0);
const startOfHour = (time: number) => new Date(time).setMinutes(0, 0, 0);
const isToday = (time: number) => startOfDay(time) === startOfDay(Date.now());

function dayTitle(day: number) {
  const today = new Date();
  const yesterday = new Date(startOfDay(today.getTime()));
  yesterday.setDate(yesterday.getDate() - 1);
  if (day === yesterday.getTime()) return strings.yesterday;
  const date = new Date(day);
  return date.toLocaleDateString(undefined, {
    ...(date.getFullYear() === today.getFullYear() ? {} : { year: "numeric" }),
    month: "long",
    day: "numeric",
    weekday: "long",
  });
}

function groupByPeriod(clips: Clip[]) {
  const periods: { start: number; clips: Clip[] }[] = [];
  for (const clip of clips) {
    const start = isToday(clip.time)
      ? startOfHour(clip.time)
      : startOfDay(clip.time);
    const last = periods.at(-1);
    if (last?.start === start) {
      last.clips.push(clip);
    } else {
      periods.push({ start, clips: [clip] });
    }
  }
  return periods;
}

function linkOf(text: string) {
  const link = text.trim();
  return /^https?:\/\/\S+$/i.test(link) && URL.canParse(link) ? link : null;
}

export default function App() {
  const service = useService<typeof extension>();
  const query = useNativeState("");
  const [search, setSearch] = useState("");
  const [apps, setApps] = useState(new Map<string, SourceApp>());
  const [collapsed, setCollapsed] = useState(new Set<number>());
  const [copied, setCopied] = useState<{ id: number }>();
  const [opened, setOpened] = useState({ id: 0, text: "" });
  const [presented, setPresented] = useState(false);

  const needle = search.trim();
  const filter = useMemo(
    () => ({
      text: needle,
      apps: [...apps.values()]
        .filter(({ name }) =>
          name.toLocaleLowerCase().includes(needle.toLocaleLowerCase()),
        )
        .map(({ bundleId }) => bundleId),
    }),
    [needle, apps],
  );
  const { data: clips, updatedAt } = useLiveQuery(latestClips(filter), [
    filter,
  ]);

  const appIds = [...new Set(clips.map(({ app }) => app))].sort().join("\n");
  useEffect(() => {
    if (appIds.split("\n").every((id) => id === "" || apps.has(id))) return;
    sourceApps().then(
      (list) => setApps(new Map(list.map((app) => [app.bundleId, app]))),
      reportError,
    );
  }, [appIds]);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(undefined), copiedMs);
    return () => clearTimeout(timer);
  }, [copied]);

  const copy = (id: number) =>
    copyClip(id).then(() => setCopied({ id }), reportError);

  const renderClip = useCallback(
    ({ item }: { item: Clip }) => (
      <ClipRow
        clip={item}
        app={item.app === null ? undefined : apps.get(item.app)}
        copied={item.id === copied?.id}
        onOpen={() => {
          setOpened({ id: item.id, text: clipText(item.id)! });
          setPresented(true);
        }}
        onCopy={() => copy(item.id)}
      />
    ),
    [apps, copied],
  );
  const expansion = (start: number) => ({
    isExpanded: needle !== "" || !collapsed.has(start),
    onIsExpandedChange: (expanded: boolean) =>
      setCollapsed((current) => {
        const next = new Set(current);
        if (expanded) {
          next.delete(start);
        } else {
          next.add(start);
        }
        return next;
      }),
  });

  return (
    <Host style={{ flex: 1 }}>
      <ZStack>
        <NavigationStack>
          <Toolbar
            modifiers={[
              navigationTitle(strings.title),
              searchable(query, { onChange: setSearch }),
            ]}
          >
            <List modifiers={[listStyle("sidebar")]}>
              {needle === "" && (
                <Toggle
                  label={strings.enabled}
                  isOn={service.enabled}
                  onIsOnChange={(enabled) => service.setEnabled(enabled)}
                />
              )}
              {groupByPeriod(clips).map(({ start, clips: entries }) => (
                <Section
                  key={start}
                  header={
                    isToday(start) ? (
                      <Text date={new Date(start)} dateStyle="time" />
                    ) : (
                      <Text>{dayTitle(start)}</Text>
                    )
                  }
                  {...expansion(start)}
                >
                  <List.ForEach data={entries} keyExtractor={clipKey}>
                    {renderClip}
                  </List.ForEach>
                </Section>
              ))}
              {updatedAt && clips.length === 0 && (
                <Section>
                  <ContentUnavailableView
                    title={
                      needle === "" ? strings.noHistory : strings.noResults
                    }
                    systemImage={
                      needle === "" ? "clipboard" : "magnifyingglass"
                    }
                    modifiers={[
                      frame({ maxWidth: Infinity }),
                      listRowBackground("clear"),
                    ]}
                  />
                </Section>
              )}
            </List>
            <Toolbar.Content>
              <ToolbarItem placement="topBarLeading">
                <Button
                  label={strings.back}
                  systemImage="chevron.left"
                  onPress={exit}
                />
              </ToolbarItem>
              <ToolbarItem placement="topBarTrailing">
                <ClearButton empty={needle === "" && clips.length === 0} />
              </ToolbarItem>
            </Toolbar.Content>
          </Toolbar>
        </NavigationStack>
        <BottomSheet isPresented={presented} onIsPresentedChange={setPresented}>
          <Group
            modifiers={[
              presentationDetents(["medium"]),
              presentationDragIndicator("visible"),
            ]}
          >
            <NavigationStack>
              <Toolbar modifiers={[navigationBarTitleDisplayMode("inline")]}>
                {isMarkdown(opened.text) ? (
                  <ScrollView>
                    <Markdown
                      modifiers={[padding({ horizontal: 20, bottom: 12 })]}
                    >
                      {opened.text}
                    </Markdown>
                  </ScrollView>
                ) : (
                  <Group modifiers={[ignoreSafeArea({ edges: "bottom" })]}>
                    <RNHostView>
                      <SelectableText text={opened.text} />
                    </RNHostView>
                  </Group>
                )}
                <Toolbar.Content>
                  <ToolbarItem placement="topBarTrailing">
                    <Button
                      label={strings.copy}
                      systemImage="doc.on.doc"
                      onPress={() => {
                        copy(opened.id);
                        setPresented(false);
                      }}
                    />
                  </ToolbarItem>
                </Toolbar.Content>
              </Toolbar>
            </NavigationStack>
          </Group>
        </BottomSheet>
      </ZStack>
    </Host>
  );
}

const clipKey = ({ id }: Clip) => String(id);

function SelectableText({ text }: { text: string }) {
  const [laidOut, setLaidOut] = useState(false);
  return (
    <TextInput
      multiline
      editable={false}
      dataDetectorTypes="link"
      value={laidOut ? text : ""}
      onLayout={() => setLaidOut(true)}
      style={{
        flex: 1,
        paddingHorizontal: 20,
        paddingTop: 0,
        paddingBottom: 12,
        fontSize: 17,
        color: PlatformColor("label"),
      }}
    />
  );
}

function ClipRow({
  clip: { id, text, time },
  app,
  copied,
  onOpen,
  onCopy,
}: {
  clip: Clip;
  app?: SourceApp;
  copied: boolean;
  onOpen: () => void;
  onCopy: () => void;
}) {
  const link = linkOf(
    text.length < excerptLength ? text : (clipText(id) ?? text),
  );
  const remove = (
    <Button
      label={strings.delete}
      systemImage="trash"
      role="destructive"
      onPress={() => deleteClip(id)}
    />
  );
  return (
    <SwipeActions>
      <ContextMenu>
        <ContextMenu.Trigger>
          <Button onPress={onOpen} modifiers={[tint(PlatformColor("label"))]}>
            <HStack spacing={12}>
              {app ? (
                <Image
                  uiImage={app.icon}
                  modifiers={[
                    resizable(),
                    frame({ width: iconSize, height: iconSize }),
                    clipShape("roundedRectangle", 6.5),
                  ]}
                />
              ) : (
                <Image
                  systemName="clipboard"
                  modifiers={[
                    secondary,
                    frame({ width: iconSize, height: iconSize }),
                  ]}
                />
              )}
              <Text modifiers={[lineLimit(2)]}>
                {text.trim().replace(/\s+/g, " ")}
              </Text>
              <Spacer />
              {copied ? (
                <Image systemName="checkmark" size={14} />
              ) : (
                <Text
                  date={new Date(time)}
                  dateStyle="time"
                  modifiers={caption}
                />
              )}
            </HStack>
          </Button>
        </ContextMenu.Trigger>
        <ContextMenu.Items>
          <Button
            label={strings.copy}
            systemImage="doc.on.doc"
            onPress={onCopy}
          />
          {link !== null && (
            <Link destination={link}>
              <Text>{strings.openLink}</Text>
              <Image systemName="safari" />
            </Link>
          )}
          {remove}
        </ContextMenu.Items>
      </ContextMenu>
      <SwipeActions.Actions>{remove}</SwipeActions.Actions>
    </SwipeActions>
  );
}

function ClearButton({ empty }: { empty: boolean }) {
  const [confirming, setConfirming] = useState(false);
  return (
    <Alert
      title={strings.clearConfirmation}
      isPresented={confirming}
      onIsPresentedChange={setConfirming}
    >
      <Alert.Trigger>
        <Button
          label={strings.clear}
          systemImage="trash"
          onPress={() => setConfirming(true)}
          modifiers={[disabled(empty)]}
        />
      </Alert.Trigger>
      <Alert.Actions>
        <Button label={strings.clear} role="destructive" onPress={clearClips} />
        <Button label={strings.cancel} role="cancel" />
      </Alert.Actions>
    </Alert>
  );
}
