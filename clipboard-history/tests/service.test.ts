import { expect, mock, test } from "bun:test";

import { parseHistory } from "../src/history";

let saved: string | undefined;
const copied: string[] = [];
const readDevice = mock<() => Promise<string | null>>();
const file = {
  stat: async () => saved === undefined ? null : { size: saved.length, modified: 1 },
  text: async () => saved!,
  write: async (text: string) => { saved = text; },
};

mock.module("@swipt/api/file-system", () => ({
  dataDirectory: { file: () => file },
}));
mock.module("@swipt/api/ios/device", () => ({
  pasteboard: readDevice,
  setPasteboard: async (text: string) => { copied.push(text); },
}));
mock.module("@swipt/api/swiplet", () => ({
  defineAction: <T>(definition: T) => definition,
  defineExtension: <T>(definition: T) => definition,
}));

const extension = (await import("../src/extension")).default as unknown as {
  run(context: { signal: AbortSignal }): Promise<void>;
  actions: {
    copyClip: {
      run(id: string, context: { caller: "app" | "api"; signal: AbortSignal }): Promise<void>;
    };
  };
};

test("background loop saves text, skips refused items, and stops before writing after cancellation", async () => {
  const service = new AbortController();
  readDevice
    .mockResolvedValueOnce("First clip")
    .mockRejectedValueOnce(new Error("the clipboard holds an item the device does not hand out"))
    .mockImplementationOnce(async () => {
      service.abort();
      return "Should not be saved";
    });

  await extension.run({ signal: service.signal });

  expect(readDevice).toHaveBeenCalledTimes(3);
  expect(parseHistory(saved!).map((item) => item.text)).toEqual(["First clip"]);
});

test("copy action accepts the app and refuses remote callers", async () => {
  const signal = new AbortController().signal;
  const entry = { id: crypto.randomUUID(), text: "https://example.com", savedAt: 4 };
  saved = JSON.stringify([entry]);

  await expect(extension.actions.copyClip.run(entry.id, { caller: "api", signal }))
    .rejects.toThrow("Copy entries from the Clipboard History app");
  await extension.actions.copyClip.run(entry.id, { caller: "app", signal });
  expect(copied).toEqual([entry.text]);
});
