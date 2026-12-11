import {
  Button,
  Form,
  Host,
  HStack,
  LabeledContent,
  NavigationStack,
  ProgressView,
  Section,
  Spacer,
  Text,
  Toolbar,
  ToolbarItem,
  VStack,
} from "@expo/ui/swift-ui";
import {
  font,
  foregroundStyle,
  frame,
  monospacedDigit,
  navigationBarTitleDisplayMode,
  navigationTitle,
} from "@expo/ui/swift-ui/modifiers";
import { preferredLocalizations } from "@swipt/api/localization";
import { Chart, type ChartMark } from "@swipt/api/swift-ui";
import { actions, exit } from "@swipt/api/swiplet";
import { useCallback, useEffect, useMemo, useState } from "react";
import { PlatformColor } from "react-native";

import locales from "../locales.json";
import type extension from "./extension";
import type { BatterySample } from "./extension";
import {
  adapterTypeLabel,
  chargingStatus,
  estimateChargingDuration,
  formatAmps,
  formatVolts,
  formatWatts,
  interpolate,
  type Strings,
} from "./format";

const table: Record<string, Partial<Strings>> = locales;
const strings: Strings = Object.assign(
  {},
  locales.en,
  ...preferredLocalizations(Object.keys(locales))
    .map((localization) => table[localization])
    .reverse(),
);

const api = actions<typeof extension>();
const maxHistory = 60;

const green = PlatformColor("systemGreen");
const blue = PlatformColor("systemBlue");
const orange = PlatformColor("systemOrange");
const red = PlatformColor("systemRed");
const secondary = foregroundStyle({ type: "hierarchical", style: "secondary" });

export default function App() {
  const [samples, setSamples] = useState<BatterySample[]>([]);
  const [live, setLive] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [peakInputMw, setPeakInputMw] = useState(0);
  const [peakBatteryMw, setPeakBatteryMw] = useState(0);

  const pushSample = useCallback((sample: BatterySample) => {
    setError(null);
    setSamples((prev) => [...prev.slice(-(maxHistory - 1)), sample]);
    const inputMw = sample.telemetry?.systemPowerInMw ?? 0;
    const netMw = Math.max(sample.instantBatteryPowerMw, sample.telemetry?.batteryPowerMw ?? 0);
    if (inputMw > 0) setPeakInputMw((p) => Math.max(p, inputMw));
    if (netMw > 0) setPeakBatteryMw((p) => Math.max(p, netMw));
  }, []);

  const refreshOnce = useCallback(async () => {
    setRefreshing(true);
    try {
      const sample = await api.read();
      pushSample(sample);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRefreshing(false);
    }
  }, [pushSample]);

  useEffect(() => {
    if (!live) return;
    const controller = new AbortController();
    let active = true;

    async function run() {
      try {
        for await (const sample of api.watch(undefined, { signal: controller.signal })) {
          if (!active) break;
          pushSample(sample);
        }
      } catch (err) {
        if (active && !controller.signal.aborted) {
          setError(err instanceof Error ? err.message : String(err));
        }
      }
    }

    void run();
    return () => {
      active = false;
      controller.abort();
    };
  }, [live, pushSample]);

  const latest = samples.at(-1);

  const { chartMarks, yMax } = useMemo(() => {
    if (samples.length < 2) {
      return { chartMarks: [] as ChartMark[], yMax: 10 };
    }
    const inputPoints = samples.map((s, idx) => ({
      x: idx,
      y: Number(((s.telemetry?.systemPowerInMw ?? 0) / 1000).toFixed(2)),
      series: strings.seriesInput,
    }));
    const batteryPoints = samples.map((s, idx) => ({
      x: idx,
      y: Number((Math.max(0, s.instantBatteryPowerMw) / 1000).toFixed(2)),
      series: strings.seriesBattery,
    }));
    const peak = Math.max(
      5,
      ...inputPoints.map((p) => p.y),
      ...batteryPoints.map((p) => p.y),
    );
    const marks: ChartMark[] = [
      {
        type: "line",
        data: [...inputPoints, ...batteryPoints],
        interpolation: "monotone",
        lineStyle: { width: 2 },
      },
    ];
    return { chartMarks: marks, yMax: Math.ceil(peak * 1.15) };
  }, [samples]);

  const status = latest ? chargingStatus(latest, strings) : null;
  const statusColor = status?.tone === "orange" ? orange : green;
  const durationEstimate = latest ? estimateChargingDuration(latest, strings) : null;
  const primaryPowerMw = latest
    ? latest.externalConnected || latest.charging
      ? (latest.telemetry?.systemPowerInMw ?? latest.instantBatteryPowerMw)
      : latest.instantBatteryPowerMw
    : undefined;
  const primaryPowerTitle =
    latest && (latest.externalConnected || latest.charging)
      ? strings.totalInputPower
      : strings.dischargePower;

  return (
    <Host style={{ flex: 1 }}>
      <NavigationStack>
        <Toolbar
          modifiers={[
            navigationTitle(strings.title),
            navigationBarTitleDisplayMode("large"),
          ]}
        >
          <Form>
            {error ? (
              <Section title={strings.errorSection}>
                <Text modifiers={[foregroundStyle(red)]}>{error}</Text>
                <Button label={strings.retry} onPress={() => void refreshOnce()} />
              </Section>
            ) : null}

            {!latest ? (
              <Section>
                <HStack spacing={12}>
                  <ProgressView />
                  <Text modifiers={[secondary]}>
                    {refreshing ? strings.readingTelemetry : strings.connectingTelemetry}
                  </Text>
                </HStack>
              </Section>
            ) : (
              <>
                <Section title={strings.overviewSection}>
                  <VStack alignment="leading" spacing={6}>
                    <HStack>
                      <Text modifiers={[font({ size: 13 }), secondary]}>{primaryPowerTitle}</Text>
                      <Spacer />
                      <Text
                        modifiers={[
                          font({ size: 13, weight: "semibold" }),
                          foregroundStyle(statusColor),
                        ]}
                      >
                        {status!.text}
                      </Text>
                    </HStack>
                    <HStack alignment="bottom" spacing={8}>
                      <Text
                        modifiers={[
                          font({ size: 36, weight: "bold", design: "rounded" }),
                          monospacedDigit(),
                        ]}
                      >
                        {formatWatts(primaryPowerMw)}
                      </Text>
                      <Spacer />
                      <Text
                        modifiers={[
                          font({ size: 22, weight: "semibold", design: "rounded" }),
                          monospacedDigit(),
                          foregroundStyle(green),
                        ]}
                      >
                        {`${latest.level}%`}
                      </Text>
                    </HStack>
                    <HStack spacing={12}>
                      <Text modifiers={[font({ size: 12 }), secondary, monospacedDigit()]}>
                        {`${strings.netBatteryPower} ${formatWatts(latest.instantBatteryPowerMw)}`}
                      </Text>
                      <Text modifiers={[font({ size: 12 }), secondary, monospacedDigit()]}>
                        {`${strings.systemLoad} ${formatWatts(latest.telemetry?.systemLoadMw)}`}
                      </Text>
                      {peakInputMw > 0 ? (
                        <Text modifiers={[font({ size: 12 }), secondary, monospacedDigit()]}>
                          {`${strings.peak} ${formatWatts(peakInputMw)}`}
                        </Text>
                      ) : null}
                    </HStack>
                  </VStack>
                </Section>

                {chartMarks.length > 0 ? (
                  <Section title={strings.chartSection}>
                    <Chart
                      marks={chartMarks}
                      seriesColors={{
                        [strings.seriesInput]: blue,
                        [strings.seriesBattery]: green,
                      }}
                      xScale={{ domain: [0, Math.max(10, samples.length - 1)] }}
                      yScale={{ domain: [0, yMax] }}
                      xAxis="hidden"
                      modifiers={[frame({ height: 150 })]}
                    />
                  </Section>
                ) : null}

                <Section title={strings.powerDetailsSection}>
                  <LabeledContent label={strings.totalInputPower}>
                    <Text modifiers={[monospacedDigit()]}>
                      {formatWatts(latest.telemetry?.systemPowerInMw)}
                    </Text>
                  </LabeledContent>
                  {latest.telemetry?.systemVoltageInMv || latest.telemetry?.systemCurrentInMa ? (
                    <LabeledContent label={strings.inputVoltageCurrent}>
                      <Text modifiers={[monospacedDigit(), secondary]}>
                        {`${formatVolts(latest.telemetry.systemVoltageInMv)} × ${formatAmps(latest.telemetry.systemCurrentInMa)}`}
                      </Text>
                    </LabeledContent>
                  ) : null}
                  <LabeledContent label={strings.instantBatteryPower}>
                    <Text modifiers={[monospacedDigit()]}>
                      {formatWatts(latest.instantBatteryPowerMw)}
                    </Text>
                  </LabeledContent>
                  <LabeledContent label={strings.telemetryBatteryPower}>
                    <Text modifiers={[monospacedDigit(), secondary]}>
                      {formatWatts(latest.telemetry?.batteryPowerMw ?? latest.batteryDataPowerMw)}
                    </Text>
                  </LabeledContent>
                  <LabeledContent label={strings.systemLoad}>
                    <Text modifiers={[monospacedDigit()]}>
                      {formatWatts(latest.telemetry?.systemLoadMw)}
                    </Text>
                  </LabeledContent>
                  {latest.telemetry?.adapterEfficiencyLossMw !== undefined ? (
                    <LabeledContent label={strings.conversionLoss}>
                      <Text modifiers={[monospacedDigit(), secondary]}>
                        {formatWatts(latest.telemetry.adapterEfficiencyLossMw)}
                      </Text>
                    </LabeledContent>
                  ) : null}
                  {peakInputMw > 0 || peakBatteryMw > 0 ? (
                    <LabeledContent label={strings.sessionPeak}>
                      <Text modifiers={[monospacedDigit(), secondary]}>
                        {interpolate(strings.sessionPeakValue, {
                          in: formatWatts(peakInputMw),
                          battery: formatWatts(peakBatteryMw),
                        })}
                      </Text>
                    </LabeledContent>
                  ) : null}
                </Section>

                <Section title={strings.adapterSection}>
                  <LabeledContent label={strings.powerSource}>
                    <Text>{adapterTypeLabel(latest, strings)}</Text>
                  </LabeledContent>
                  {latest.adapter?.manufacturer ? (
                    <LabeledContent label={strings.manufacturer}>
                      <Text modifiers={[secondary]}>{latest.adapter.manufacturer}</Text>
                    </LabeledContent>
                  ) : null}
                  {latest.adapter?.description ? (
                    <LabeledContent label={strings.protocolDescription}>
                      <Text modifiers={[secondary]}>{latest.adapter.description}</Text>
                    </LabeledContent>
                  ) : null}
                  <LabeledContent label={strings.negotiatedPower}>
                    <Text modifiers={[monospacedDigit()]}>
                      {latest.adapter?.watts !== undefined ? `${latest.adapter.watts} W` : "--"}
                    </Text>
                  </LabeledContent>
                  <LabeledContent label={strings.negotiatedVoltageCurrent}>
                    <Text modifiers={[monospacedDigit(), secondary]}>
                      {`${formatVolts(latest.adapter?.voltageMv)} / ${formatAmps(latest.adapter?.currentMa)}`}
                    </Text>
                  </LabeledContent>
                  {latest.adapter?.powerTier !== undefined ? (
                    <LabeledContent label={strings.powerTier}>
                      <Text modifiers={[monospacedDigit(), secondary]}>
                        {String(latest.adapter.powerTier)}
                      </Text>
                    </LabeledContent>
                  ) : null}
                  {latest.adapter?.profiles && latest.adapter.profiles.length > 0
                    ? latest.adapter.profiles.map((profile) => {
                        const active = profile.index === latest.adapter?.activeProfileIndex;
                        return (
                          <LabeledContent
                            key={profile.index}
                            label={interpolate(
                              active ? strings.pdProfileActive : strings.pdProfile,
                              { index: profile.index },
                            )}
                          >
                            <Text
                              modifiers={[
                                monospacedDigit(),
                                active ? foregroundStyle(green) : secondary,
                              ]}
                            >
                              {`${formatVolts(profile.maxVoltageMv)} / ${formatAmps(profile.maxCurrentMa)} · ${profile.maxWatts} W`}
                            </Text>
                          </LabeledContent>
                        );
                      })
                    : null}
                </Section>

                <Section title={strings.batterySection}>
                  <LabeledContent label={strings.cellVoltage}>
                    <Text modifiers={[monospacedDigit()]}>{`${latest.voltageMv} mV`}</Text>
                  </LabeledContent>
                  <LabeledContent label={strings.currentInstantAvg}>
                    <Text modifiers={[monospacedDigit(), secondary]}>
                      {`${latest.instantAmperageMa} mA / ${latest.amperageMa} mA`}
                    </Text>
                  </LabeledContent>
                  {latest.cycleCount !== undefined ? (
                    <LabeledContent label={strings.cycleCount}>
                      <Text modifiers={[monospacedDigit()]}>
                        {interpolate(strings.cycleCountValue, { count: latest.cycleCount })}
                      </Text>
                    </LabeledContent>
                  ) : null}
                  {latest.healthPercent !== undefined ? (
                    <LabeledContent label={strings.batteryHealth}>
                      <Text modifiers={[monospacedDigit()]}>
                        {`${latest.healthPercent.toFixed(1)}%`}
                      </Text>
                    </LabeledContent>
                  ) : null}
                  {latest.currentCapacityMah !== undefined &&
                  latest.fullChargeCapacityMah !== undefined ? (
                    <LabeledContent label={strings.capacitySummary}>
                      <Text modifiers={[monospacedDigit(), secondary]}>
                        {`${latest.currentCapacityMah} / ${latest.fullChargeCapacityMah} / ${latest.designCapacityMah ?? "--"} mAh`}
                      </Text>
                    </LabeledContent>
                  ) : null}
                  {durationEstimate ? (
                    <LabeledContent label={durationEstimate.label}>
                      <Text modifiers={[secondary]}>{durationEstimate.value}</Text>
                    </LabeledContent>
                  ) : null}
                  {latest.slowChargingReason ? (
                    <LabeledContent label={strings.slowChargingReason}>
                      <Text modifiers={[monospacedDigit(), foregroundStyle(orange)]}>
                        {`0x${latest.slowChargingReason.toString(16)}`}
                      </Text>
                    </LabeledContent>
                  ) : null}
                  {latest.thermallyLimitedSeconds ? (
                    <LabeledContent label={strings.thermallyLimited}>
                      <Text modifiers={[monospacedDigit(), foregroundStyle(orange)]}>
                        {interpolate(strings.secondsUnit, {
                          seconds: latest.thermallyLimitedSeconds,
                        })}
                      </Text>
                    </LabeledContent>
                  ) : null}
                </Section>
              </>
            )}
          </Form>
          <Toolbar.Content>
            <ToolbarItem placement="topBarLeading">
              <Button label={strings.back} systemImage="chevron.left" onPress={exit} />
            </ToolbarItem>
            <ToolbarItem placement="topBarTrailing">
              <Button
                label={live ? strings.pause : strings.live}
                systemImage={live ? "pause" : "play"}
                onPress={() => setLive((v) => !v)}
              />
            </ToolbarItem>
            <ToolbarItem placement="topBarTrailing">
              <Button
                label={strings.refresh}
                systemImage="arrow.clockwise"
                onPress={() => void refreshOnce()}
              />
            </ToolbarItem>
          </Toolbar.Content>
        </Toolbar>
      </NavigationStack>
    </Host>
  );
}
