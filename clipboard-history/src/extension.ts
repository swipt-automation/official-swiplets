import * as device from "@swipt/api/ios/device";
import { defineAction, defineExtension, type Schema } from "@swipt/api/swiplet";

import { clipApps, clipText, recordClip, setClipCopied } from "./storage";

export interface SourceApp {
  bundleId: string;
  name: string;
  icon: string;
}

const clipboardChanged = "com.apple.pasteboard.notify.changed";
const home = "com.apple.springboard";
const host = "io.nekohasekai.swipt";

const unreadable = (error: unknown) =>
  error instanceof Error && error.message.includes("does not hand out");

// The device refuses to share a clipboard change synced from another device
// while the pasteboard is marked with a restricted type, and the change may
// become readable later for a short moment.
const clipboardRetryDelays = [
  70, 90, 110, 130, 150, 170, 190, 220, 260, 300, 360, 420, 500, 600,
];
const trailingRefusalWindow = 1_500;

let lastReadSuccess = 0;

async function readClipboard(signal: AbortSignal) {
  let lastError: unknown;
  for (let attempt = 0; attempt <= clipboardRetryDelays.length; attempt++) {
    try {
      const text = await device.pasteboard({ signal });
      if (text !== null) lastReadSuccess = Date.now();
      return text;
    } catch (error) {
      if (signal.aborted) throw error;
      if (!unreadable(error)) throw error;
      lastError = error;
      if (
        attempt === 0 &&
        Date.now() - lastReadSuccess < trailingRefusalWindow
      ) {
        return null;
      }
    }
    if (attempt < clipboardRetryDelays.length) {
      await sleep(clipboardRetryDelays[attempt], { signal });
    }
  }
  throw lastError;
}

async function captureClipboard(time: number, signal: AbortSignal) {
  const [foreground, text] = await Promise.all([
    device.foregroundApplication.get({ signal }),
    readClipboard(signal),
  ]);
  if (signal.aborted || !text?.trim()) return;
  recordClip({
    text,
    app: foreground === home || foreground === host ? null : foreground,
    time,
  });
}

const clipId: Schema<number> = {
  "~standard": {
    version: 1,
    vendor: "clipboard-history",
    validate: (value) => ({ value: value as number }),
    jsonSchema: {
      input: () => ({ type: "integer" }),
      output: () => ({ type: "integer" }),
    },
  },
};

async function copy(id: number, signal: AbortSignal) {
  const text = clipText(id);
  if (text !== undefined) {
    setClipCopied(id, Date.now());
    await device.setPasteboard(text, { signal });
  }
}

export default defineExtension({
  async run({ signal }) {
    let current: AbortController | undefined;
    const stop = () => current?.abort(signal.reason);
    signal.addEventListener("abort", stop, { once: true });
    try {
      for await (const { time } of device.darwinNotifications(
        [clipboardChanged],
        { signal },
      )) {
        current?.abort();
        const controller = new AbortController();
        current = controller;
        captureClipboard(time, controller.signal).catch((error: unknown) => {
          if (controller.signal.aborted) return;
          console.debug("did not record a clipboard change", error);
        });
      }
    } finally {
      signal.removeEventListener("abort", stop);
      current?.abort(signal.reason);
    }
  },
  actions: {
    copyClip: defineAction({
      title: "Copy an Item",
      input: clipId,
      run: (id, { signal }) => copy(id, signal),
    }),
    sourceApps: defineAction({
      title: "List Source Apps",
      async run(_, { signal }) {
        const sources = new Set(clipApps());
        const installed = await device.installedApplications({ signal });
        return Promise.all(
          installed
            .filter(({ bundleId }) => sources.has(bundleId))
            .map(async ({ bundleId, name }): Promise<SourceApp> => ({
              bundleId,
              name,
              icon: (await device.applicationIcon(bundleId, { signal })).uri,
            })),
        );
      },
    }),
  },
});
