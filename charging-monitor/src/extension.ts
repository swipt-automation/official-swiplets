import { battery, type BatteryInfo } from "@swipt/api/ios/device";
import { defineAction, defineExtension } from "@swipt/api/swiplet";

export type BatterySample = BatteryInfo & {
  readonly sampledAt: number;
};

const sampleIntervalMs = 1_500;

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(done, ms);
    function done() {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    }
    signal.addEventListener("abort", done, { once: true });
  });
}

export default defineExtension({
  actions: {
    read: defineAction({
      title: "Read Charging Power",
      description: "Read current iPhone charging power, negotiated adapter info, and battery telemetry",
      expose: ["shortcuts"],
      async run(_, { signal }): Promise<BatterySample> {
        const info = await battery({ signal });
        return { ...info, sampledAt: Date.now() };
      },
    }),

    watch: defineAction({
      title: "Monitor Charging Power",
      description: "Stream live iPhone charging power and battery telemetry samples",
      async *stream(_, { signal }): AsyncIterable<BatterySample> {
        while (!signal.aborted) {
          const info = await battery({ signal });
          if (signal.aborted) break;
          yield { ...info, sampledAt: Date.now() };
          await sleep(sampleIntervalMs, signal);
        }
      },
    }),
  },
});
