import * as device from "@swipt/api/ios/device";
import { defineAction, defineExtension } from "@swipt/api/swiplet";
import { z } from "zod";

import { addClip } from "./history";
import { historyFile, readHistory } from "./storage";

const sampleInterval = 1_000;

function waitForSample(signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.resolve();

  return new Promise((resolve) => {
    const timer = setTimeout(done, sampleInterval);

    function done() {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    }

    signal.addEventListener("abort", done, { once: true });
  });
}

async function readPasteboard(signal: AbortSignal): Promise<string | null> {
  try {
    return await device.pasteboard({ signal });
  } catch (error) {
    if (signal.aborted || String(error).includes("the device does not hand out")) {
      return null;
    }
    throw error;
  }
}

export default defineExtension({
  async run({ signal }) {
    const file = historyFile();
    let history = await readHistory(file);

    while (!signal.aborted) {
      const text = await readPasteboard(signal);
      if (signal.aborted) break;

      if (text !== null && text !== history[0]?.text) {
        const next = addClip(history, {
          id: crypto.randomUUID(),
          text,
          savedAt: Date.now(),
        });

        if (next !== history) {
          await file.write(JSON.stringify(next));
          history = next;
        }
      }

      await waitForSample(signal);
    }
  },

  actions: {
    copyClip: defineAction({
      title: "Copy a Clipboard Entry",
      input: z.uuid(),
      async run(id, { caller, signal }) {
        if (caller !== "app") throw new Error("Copy entries from the Clipboard History app.");

        const clip = (await readHistory()).find((item) => item.id === id);
        if (!clip) throw new Error("This entry is no longer in the history.");
        await device.setPasteboard(clip.text, { signal });
      },
    }),
  },
});
