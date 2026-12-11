import { describe, expect, test } from "bun:test";

import locales from "../locales.json";
import type { BatterySample } from "../src/extension";
import {
  adapterTypeLabel,
  chargingStatus,
  estimateChargingDuration,
  formatAmps,
  formatDuration,
  formatVolts,
  formatWatts,
} from "../src/format";

function makeSample(overrides: Partial<BatterySample> = {}): BatterySample {
  return {
    level: 71,
    charging: true,
    externalConnected: true,
    fullyCharged: false,
    voltageMv: 4236,
    amperageMa: 1419,
    instantAmperageMa: 1450,
    batteryPowerMw: 6011,
    instantBatteryPowerMw: 6142,
    currentCapacityMah: 2110,
    fullChargeCapacityMah: 2955,
    designCapacityMah: 3188,
    timeRemainingMinutes: 444,
    sampledAt: 1_700_000_000_000,
    ...overrides,
  };
}

describe("value formatters", () => {
  test("formats milliwatts, millivolts, and milliamps", () => {
    expect(formatWatts(7110)).toBe("7.11 W");
    expect(formatWatts(undefined)).toBe("--");
    expect(formatVolts(9000)).toBe("9.00 V");
    expect(formatVolts(undefined)).toBe("--");
    expect(formatAmps(1450)).toBe("1.45 A");
    expect(formatAmps(undefined)).toBe("--");
  });

  test("formats durations and rejects sentinel values", () => {
    expect(formatDuration(95, locales.en)).toBe("1h 35m");
    expect(formatDuration(25, locales.en)).toBe("25m");
    expect(formatDuration(95, locales["zh-Hans"])).toBe("1 小时 35 分钟");
    expect(formatDuration(0, locales.en)).toBe("--");
    expect(formatDuration(65535, locales.en)).toBe("--");
  });
});

describe("estimateChargingDuration", () => {
  test("computes rate-based estimate to 80% and full instead of stale timeRemainingMinutes", () => {
    const sample = makeSample({
      currentCapacityMah: 2110,
      fullChargeCapacityMah: 2955,
      amperageMa: 1419,
      timeRemainingMinutes: 444,
    });
    const result = estimateChargingDuration(sample, locales.en);
    expect(result).toEqual({
      label: locales.en.estimateCurrentRate,
      value: "~11m to 80% · >36m to full",
    });
  });

  test("shows trickle warning once above 80%", () => {
    const sample = makeSample({
      currentCapacityMah: 2600,
      fullChargeCapacityMah: 2955,
      amperageMa: 600,
    });
    const result = estimateChargingDuration(sample, locales.en);
    expect(result).toEqual({
      label: locales.en.estimateToFull,
      value: "~36m (slows near 100%)",
    });
  });

  test("reports fully charged when external power is connected and full", () => {
    const sample = makeSample({ fullyCharged: true, charging: false });
    expect(estimateChargingDuration(sample, locales.en)).toEqual({
      label: locales.en.chargingProgress,
      value: locales.en.statusFullyCharged,
    });
  });

  test("uses system timeRemainingMinutes only when discharging", () => {
    const sample = makeSample({
      charging: false,
      externalConnected: false,
      amperageMa: -400,
      instantAmperageMa: -400,
      timeRemainingMinutes: 185,
    });
    expect(estimateChargingDuration(sample, locales.en)).toEqual({
      label: locales.en.systemTimeRemaining,
      value: "3h 5m",
    });
  });
});

describe("chargingStatus and adapterTypeLabel", () => {
  test("identifies Qi2 / MagSafe wireless fast charging", () => {
    const sample = makeSample({
      adapter: { wireless: true, watts: 15, description: "mpp chg", name: "MagSafe Charger" },
    });
    expect(chargingStatus(sample, locales.en)).toEqual({
      text: locales.en.statusWirelessFast,
      tone: "green",
    });
    expect(adapterTypeLabel(sample, locales.en)).toBe("Wireless · MagSafe Charger");
  });

  test("identifies USB-C PD wired fast charging", () => {
    const sample = makeSample({
      adapter: { wireless: false, watts: 30, description: "pd charger" },
    });
    expect(chargingStatus(sample, locales.en)).toEqual({
      text: locales.en.statusWiredFast,
      tone: "green",
    });
    expect(adapterTypeLabel(sample, locales.en)).toBe("Wired · pd charger");
  });

  test("identifies discharging state", () => {
    const sample = makeSample({ charging: false, externalConnected: false });
    expect(chargingStatus(sample, locales.en)).toEqual({
      text: locales.en.statusDischarging,
      tone: "orange",
    });
    expect(adapterTypeLabel(sample, locales.en)).toBe(locales.en.adapterNone);
  });
});
