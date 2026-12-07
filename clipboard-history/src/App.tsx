import { Button, Form, Host, HStack, Section, Spacer, Text, Toggle, VStack } from "@expo/ui/swift-ui";
import { buttonStyle, disabled, font, foregroundStyle, lineLimit } from "@expo/ui/swift-ui/modifiers";
import { actions, useService } from "@swipt/api/swiplet";
import { useEffect, useState } from "react";

import type extension from "./extension";
import { historyLimit, type Clip } from "./history";
import { historyFile, readHistory } from "./storage";

const { copyClip } = actions<typeof extension>();
const secondary = foregroundStyle({ type: "hierarchical", style: "secondary" });
const dateFormat = new Intl.DateTimeFormat(undefined, {
  dateStyle: "short",
  timeStyle: "short",
});

export default function App() {
  const service = useService<typeof extension>();
  const [history, setHistory] = useState<Clip[]>([]);
  const [expanded, setExpanded] = useState<string>();
  const [copied, setCopied] = useState<string>();
  const [message, setMessage] = useState("");
  const [storageError, setStorageError] = useState(false);
  const [changingService, setChangingService] = useState(false);

  useEffect(() => {
    const file = historyFile();
    let version: number | null | undefined;
    let timer: ReturnType<typeof setTimeout>;
    let disposed = false;

    async function refresh() {
      try {
        const modified = (await file.stat())?.modified ?? null;
        if (modified !== version) {
          const entries = await readHistory(file);
          if (!disposed) setHistory(entries);
          version = modified;
        }
        if (!disposed) setStorageError(false);
      } catch {
        if (!disposed) setStorageError(true);
      } finally {
        if (!disposed) timer = setTimeout(refresh, 1_000);
      }
    }

    void refresh();
    return () => {
      disposed = true;
      clearTimeout(timer);
    };
  }, []);

  async function changeRecording(enabled: boolean) {
    setChangingService(true);
    setMessage("");
    try {
      await service.setEnabled(enabled);
    } catch {
      setMessage("Could not change recording. Check your Swipt connection.");
    } finally {
      setChangingService(false);
    }
  }

  async function copy(id: string) {
    setMessage("");
    try {
      await copyClip(id);
      setCopied(id);
    } catch {
      setCopied(undefined);
      setMessage("Could not copy the entry. It may have been removed from the history.");
    }
  }

  let status = "Recording is off. Saved entries stay on this iPhone.";
  if (service.enabled) {
    if (service.status === "running") {
      status = "Recording text and links on this iPhone.";
    } else {
      status = service.error ? "Check your Swipt device connection." : "Starting recording…";
    }
  }

  return (
    <Host style={{ flex: 1 }}>
      <Form>
        <Section>
          <Toggle
            label="Record in Background"
            isOn={service.enabled}
            onIsOnChange={changeRecording}
            modifiers={[disabled(changingService)]}
          />
          <Text modifiers={[font({ size: 13 }), secondary]}>{status}</Text>
          {message ? <Text>{message}</Text> : null}
          {storageError ? <Text>Could not read the saved entries.</Text> : null}
        </Section>
        <Section title={`Recent Entries · ${history.length}/${historyLimit}`}>
          {history.length === 0 && !storageError ? <Text>No entries yet.</Text> : null}
          {history.map((entry) => (
            <VStack key={entry.id} alignment="leading" spacing={8}>
              <Text modifiers={expanded === entry.id ? [] : [lineLimit(3)]}>{entry.text}</Text>
              <HStack spacing={12}>
                <Text modifiers={[font({ size: 12 }), secondary]}>{dateFormat.format(entry.savedAt)}</Text>
                <Spacer />
                <Button
                  label={expanded === entry.id ? "Show Less" : "Show More"}
                  onPress={() => setExpanded(expanded === entry.id ? undefined : entry.id)}
                  modifiers={[buttonStyle("borderless")]}
                />
                <Button
                  label={copied === entry.id ? "Copied" : "Copy"}
                  onPress={() => void copy(entry.id)}
                  modifiers={[buttonStyle("borderless")]}
                />
              </HStack>
            </VStack>
          ))}
        </Section>
      </Form>
    </Host>
  );
}
