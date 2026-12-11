import type locales from "../locales.json";
import type { BatterySample } from "./extension";

export type Strings = typeof locales.en;
export type StatusTone = "green" | "orange";

export function interpolate(template: string, params: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (_, key: string) =>
    key in params ? String(params[key]) : `{${key}}`,
  );
}

export function formatWatts(mw: number | undefined): string {
  if (mw === undefined) return "--";
  return `${(mw / 1000).toFixed(2)} W`;
}

export function formatVolts(mv: number | undefined): string {
  if (mv === undefined) return "--";
  return `${(mv / 1000).toFixed(2)} V`;
}

export function formatAmps(ma: number | undefined): string {
  if (ma === undefined) return "--";
  return `${(ma / 1000).toFixed(2)} A`;
}

export function formatDuration(minutes: number | undefined, strings: Strings): string {
  if (minutes === undefined || minutes <= 0 || minutes >= 60_000) return "--";
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h > 0
    ? interpolate(strings.durationHoursMinutes, { h, m })
    : interpolate(strings.durationMinutes, { m });
}

export function estimateChargingDuration(
  sample: BatterySample,
  strings: Strings,
): { label: string; value: string } | null {
  if (sample.fullyCharged && sample.externalConnected) {
    return { label: strings.chargingProgress, value: strings.statusFullyCharged };
  }
  const cur = sample.currentCapacityMah;
  const full = sample.fullChargeCapacityMah;
  const ma = sample.amperageMa > 0 ? sample.amperageMa : sample.instantAmperageMa;

  if (sample.charging) {
    if (cur !== undefined && full !== undefined && full > cur && ma >= 50) {
      const toFullMin = Math.max(1, Math.round(((full - cur) / ma) * 60));
      const target80 = Math.round(full * 0.8);
      if (cur < target80) {
        const to80Min = Math.max(1, Math.round(((target80 - cur) / ma) * 60));
        return {
          label: strings.estimateCurrentRate,
          value: interpolate(strings.estimateTo80AndFull, {
            to80: formatDuration(to80Min, strings),
            toFull: formatDuration(toFullMin, strings),
          }),
        };
      }
      return {
        label: strings.estimateToFull,
        value: interpolate(strings.estimateToFullTrickle, {
          toFull: formatDuration(toFullMin, strings),
        }),
      };
    }
    return null;
  }

  if (
    !sample.externalConnected &&
    sample.timeRemainingMinutes &&
    sample.timeRemainingMinutes > 0 &&
    sample.timeRemainingMinutes < 60_000
  ) {
    return {
      label: strings.systemTimeRemaining,
      value: formatDuration(sample.timeRemainingMinutes, strings),
    };
  }
  return null;
}

export function chargingStatus(
  sample: BatterySample,
  strings: Strings,
): { text: string; tone: StatusTone } {
  if (sample.fullyCharged && sample.externalConnected) {
    return { text: strings.statusFullyCharged, tone: "green" };
  }
  if (sample.externalConnected || sample.charging) {
    if (sample.adapter?.wireless) {
      const w = sample.adapter.watts ?? 0;
      const desc = sample.adapter.description?.toLowerCase() ?? "";
      if (desc.includes("mpp") || w >= 15) {
        return { text: strings.statusWirelessFast, tone: "green" };
      }
      return { text: strings.statusWireless, tone: "green" };
    }
    const w = sample.adapter?.watts ?? 0;
    const desc = sample.adapter?.description?.toLowerCase() ?? "";
    if (desc.includes("pd") || w >= 18) {
      return { text: strings.statusWiredFast, tone: "green" };
    }
    return { text: strings.statusWired, tone: "green" };
  }
  return { text: strings.statusDischarging, tone: "orange" };
}

export function adapterTypeLabel(sample: BatterySample, strings: Strings): string {
  const adapter = sample.adapter;
  if (!sample.externalConnected && !sample.charging) return strings.adapterNone;
  if (!adapter) return strings.adapterUnknown;
  const mode = adapter.wireless ? strings.modeWireless : strings.modeWired;
  if (adapter.name) return `${mode} · ${adapter.name}`;
  if (adapter.description) return `${mode} · ${adapter.description}`;
  return mode;
}
