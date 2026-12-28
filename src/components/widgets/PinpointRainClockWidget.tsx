import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  CloudDrizzle,
  CloudRain,
  Droplets,
  Eye,
  Radio,
  ShieldCheck,
  SunMedium,
} from 'lucide-react';
import type { CostLossProfile, FusedWeatherResponse, HourlyConsensusPoint } from '../../types/weather';
import {
  applyLocalGroundTruthToHour,
  getLocalVerificationStats,
  recordGroundTruthReport,
  type GroundTruthCategory,
  type LocalVerificationStats,
} from '../../lib/groundTruthKalman';
import { buildSimpleRainDisplay } from '../../lib/rainSummary';
import { InteractiveWidgetCard } from '../motion/InteractiveWidgetCard';
import { EASE_IN_OUT_QUINT, EASE_OUT_EXPO, type MotionFeelId } from '../../lib/motionPresets';
import { formatTemp } from '../../lib/weatherUtils';

interface PinpointRainClockWidgetProps {
  data: FusedWeatherResponse;
  selectedDate: string;
  selectedEpochMs: number;
  onSelectHour: (pt: HourlyConsensusPoint) => void;
  tempUnit: 'C' | 'F';
  motionFeel: MotionFeelId;
  costLossProfile?: CostLossProfile;
  localStats?: LocalVerificationStats;
  onGroundTruthChange?: (stats: LocalVerificationStats) => void;
  onOpenAudit?: () => void;
  spanClass?: string;
  onExpand?: () => void;
}

export const PinpointRainClockWidget: React.FC<PinpointRainClockWidgetProps> = ({
  data,
  selectedDate,
  selectedEpochMs,
  onSelectHour,
  tempUnit,
  motionFeel,
  costLossProfile = 'commute',
  localStats: externalLocalStats,
  onGroundTruthChange,
  onOpenAudit,
  spanClass = 'md:col-span-2 lg:col-span-2',
  onExpand,
}) => {
  const dayHours = useMemo(() => {
    const filtered = data.hourly.filter((h) => h.dateKey === selectedDate);
    return filtered.length ? filtered : data.hourly.slice(0, 24);
  }, [data.hourly, selectedDate]);

  const activeHour = useMemo(() => {
    return (
      dayHours.find((h) => h.epochMs === selectedEpochMs) ??
      dayHours[0]
    );
  }, [dayHours, selectedEpochMs]);

  const activeDay = data.daily.find((d) => d.date === selectedDate) ?? data.daily[0];
  const isToday = selectedDate === data.daily[0]?.date;
  const currentHour = useMemo(() => {
    if (!isToday) return null;
    const nowMs = Date.now();
    return (
      dayHours.find((h) => nowMs >= h.epochMs && nowMs < h.epochMs + 3600_000) ??
      dayHours[0] ??
      null
    );
  }, [dayHours, isToday]);

  const radar = data.radarNowcast;
  const [internalStats, setInternalStats] = useState(() =>
    getLocalVerificationStats(data.location.latitude, data.location.longitude)
  );
  const [justReported, setJustReported] = useState<GroundTruthCategory | null>(null);
  const selectedBarRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!externalLocalStats) {
      setInternalStats(getLocalVerificationStats(data.location.latitude, data.location.longitude));
    }
  }, [data.location.latitude, data.location.longitude, externalLocalStats]);

  // Smoothly scroll the selected hour button into view inside the horizontal strip only
  useEffect(() => {
    const el = selectedBarRef.current;
    if (!el) return;
    try {
      el.scrollIntoView({
        block: 'nearest',
        inline: 'nearest',
        behavior: 'smooth',
      });
    } catch {
      // Fallback for older WebViews
      el.scrollIntoView(false);
    }
  }, [activeHour?.epochMs]);

  const localStats = externalLocalStats ?? internalStats;

  const effective = useMemo(() => {
    if (!activeHour) return null;
    return applyLocalGroundTruthToHour({
      hour: activeHour,
      stats: localStats,
      costLossProfile,
      radarCoverageActive: radar.coverageActive,
    });
  }, [activeHour, localStats, costLossProfile, radar.coverageActive]);

  const display = useMemo(() => {
    if (!activeHour || !effective) return null;
    return buildSimpleRainDisplay(activeHour, effective);
  }, [activeHour, effective]);

  const handleGroundTruthTap = (cat: GroundTruthCategory) => {
    const target = currentHour ?? activeHour;
    if (!target) return;
    const updated = recordGroundTruthReport({
      lat: data.location.latitude,
      lon: data.location.longitude,
      locationName: data.location.name,
      issuedProbPct: target.consensusRainProb,
      issuedMm: target.precipMm,
      issuedVerdict: target.rainVerdict,
      observed: cat,
    });
    setInternalStats(updated);
    onGroundTruthChange?.(updated);
    setJustReported(cat);
    setTimeout(() => setJustReported(null), 2600);
  };

  const tone = display?.tone ?? 'dry';

  return (
    <InteractiveWidgetCard
      motionFeel={motionFeel}
      spanClass={spanClass}
      title={`Rain Chance · ${activeDay?.dayLabel ?? 'Today'}`}
      badge={
        currentHour && activeHour && currentHour.epochMs !== activeHour.epochMs
          ? undefined
          : isToday
            ? 'Hourly'
            : activeDay?.shortDate
      }
      layoutId="widget-rain-clock"
      onExpand={onExpand}
      testId="rain-clock-widget"
    >
      <div className="flex flex-col gap-3.5">
        {/* Clean Selected Time-Range Summary */}
        <AnimatePresence mode="wait">
          {activeHour && display && (
            <motion.div
              key={activeHour.epochMs}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.24, ease: EASE_OUT_EXPO }}
              className={`rounded-2xl border p-4 ${
                tone === 'rain'
                  ? 'border-[#7CE8FF]/45 bg-gradient-to-r from-[#0C2634]/85 to-[#220B17]/80'
                  : tone === 'likely'
                    ? 'border-[#FF7A99]/45 bg-gradient-to-r from-[#3A0C20]/85 to-[#220B17]/80'
                    : tone === 'possible'
                      ? 'border-[#FBBF24]/35 bg-gradient-to-r from-[#2D1F08]/75 to-[#220B17]/75'
                      : tone === 'slight'
                        ? 'border-[#F3A68E]/30 bg-gradient-to-r from-[#261414]/75 to-[#1C0810]/75'
                        : 'border-[var(--border-subtle)] bg-[#1A050C]/70'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                {/* Time Range + Big Rain Chance Percentage */}
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono-num text-sm font-semibold text-[var(--text-secondary)]">
                      {activeHour.windowLabel}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                        tone === 'rain'
                          ? 'bg-[#7CE8FF]/20 text-[var(--rain-ice)]'
                          : tone === 'likely'
                            ? 'bg-[#FF7A99]/20 text-[#FF9DB5]'
                            : tone === 'possible'
                              ? 'bg-[#FBBF24]/20 text-[var(--watch-amber)]'
                              : tone === 'slight'
                                ? 'bg-[#F3A68E]/15 text-[#FDE68A]'
                                : 'bg-[#5EF2B6]/15 text-[var(--ok-mint)]'
                      }`}
                    >
                      {tone === 'rain' ? (
                        <CloudRain className="h-3 w-3" aria-hidden="true" />
                      ) : tone === 'likely' ? (
                        <CloudDrizzle className="h-3 w-3" aria-hidden="true" />
                      ) : tone === 'possible' || tone === 'slight' ? (
                        <Eye className="h-3 w-3" aria-hidden="true" />
                      ) : (
                        <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                      )}
                      {display.statusLabel}
                    </span>
                  </div>

                  <div className="mt-1.5 flex items-baseline gap-2.5">
                    <span className="font-display font-mono-num text-4xl font-bold tracking-tight text-[var(--text-primary)] sm:text-5xl">
                      {display.chancePct}%
                    </span>
                    <span className="text-xs font-medium text-[var(--text-secondary)]">
                      chance of rain
                    </span>
                  </div>
                </div>

                {/* Temp + Simple Rainfall Amount */}
                <div className="flex flex-col items-end gap-1 text-right">
                  <span className="font-mono-num text-xl font-bold text-[var(--accent-warm)]">
                    {formatTemp(activeHour.tempC, tempUnit, 0)}
                  </span>
                  <span className="text-xs text-[var(--text-secondary)]">
                    {activeHour.precipMm >= 0.1
                      ? `${display.intensityLabel} · ~${activeHour.precipMm.toFixed(1)} mm`
                      : display.intensityLabel}
                  </span>
                </div>
              </div>

              {/* Clean Probability Meter */}
              <div
                className="mt-3 h-2 w-full overflow-hidden rounded-full bg-white/[0.08]"
                role="progressbar"
                aria-label={`Rain probability for ${activeHour.windowLabel}`}
                aria-valuenow={display.chancePct}
                aria-valuemin={0}
                aria-valuemax={100}
              >
                <motion.div
                  initial={{ width: 0 }}
                  animate={{ width: `${Math.max(3, display.chancePct)}%` }}
                  transition={{ duration: 0.35, ease: EASE_OUT_EXPO }}
                  className={`h-full rounded-full ${
                    tone === 'rain'
                      ? 'bg-gradient-to-r from-[#0EA5E9] to-[#7CE8FF]'
                      : tone === 'likely'
                        ? 'bg-gradient-to-r from-[#BE123C] to-[#FF7A99]'
                        : tone === 'possible'
                          ? 'bg-gradient-to-r from-[#B45309] to-[#FBBF24]'
                          : tone === 'slight'
                            ? 'bg-gradient-to-r from-[#800020] to-[#F3A68E]'
                            : 'bg-gradient-to-r from-[#1E6F5C] to-[#5EF2B6]'
                  }`}
                />
              </div>

              {/* Plain-English Takeaway */}
              <p className="mt-2.5 text-xs leading-relaxed text-[var(--text-primary)]/90">
                {display.takeaway}
              </p>
              {display.nearbyNote && (
                <p className="mt-1 text-[11px] text-[var(--accent-warm)]">
                  {display.nearbyNote}
                </p>
              )}
            </motion.div>
          )}
        </AnimatePresence>

        {/* Swipeable 24-Hour Time-Range Rain Chance Picker */}
        <div>
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-[var(--text-secondary)]">
              Tap a time range to inspect
            </span>
            {currentHour && activeHour && currentHour.epochMs !== activeHour.epochMs && (
              <button
                type="button"
                onClick={() => onSelectHour(currentHour)}
                className="min-h-[32px] rounded-full border border-[var(--border-subtle)] bg-[var(--surface-pill)] px-3 py-1 text-[11px] font-semibold text-[var(--accent-warm)] transition hover:border-[var(--border-strong)] cursor-pointer"
              >
                Back to Now
              </button>
            )}
          </div>

          <div
            className="hour-scroller flex items-end gap-1.5 overflow-x-auto pb-2 pt-1"
            role="list"
            aria-label={`Hourly rain chances for ${activeDay?.dayLabel ?? 'Today'}`}
          >
            {dayHours.map((h) => {
              const barEff = applyLocalGroundTruthToHour({
                hour: h,
                stats: localStats,
                costLossProfile,
                radarCoverageActive: radar.coverageActive,
              });
              const barDisplay = buildSimpleRainDisplay(h, barEff);
              const isSelected = h.epochMs === activeHour?.epochMs;
              const isNow = currentHour?.epochMs === h.epochMs;
              const barHeight = Math.max(6, Math.round((barDisplay.chancePct / 100) * 56));

              return (
                <button
                  key={h.time}
                  ref={isSelected ? selectedBarRef : undefined}
                  type="button"
                  role="listitem"
                  aria-pressed={isSelected}
                  aria-label={`${h.windowLabel}: ${barDisplay.chancePct}% chance of rain, ${barDisplay.statusLabel}`}
                  onClick={() => onSelectHour(h)}
                  className={`hour-snap-item group/bar relative flex min-h-[108px] min-w-[46px] shrink-0 flex-col items-center justify-end gap-1.5 rounded-xl border px-1.5 py-2 transition-colors cursor-pointer ${
                    isSelected
                      ? 'border-[var(--border-strong)] bg-[var(--maroon-primary)]/45'
                      : 'border-transparent bg-white/[0.025] hover:border-[var(--border-subtle)] hover:bg-white/[0.06]'
                  }`}
                >
                  {isSelected && (
                    <motion.span
                      layoutId="active-hour-dot"
                      transition={{ duration: 0.25, ease: EASE_IN_OUT_QUINT }}
                      className="absolute top-1.5 h-1.5 w-1.5 rounded-full bg-[var(--accent-warm)]"
                    />
                  )}

                  <span
                    className={`font-mono-num text-[10px] leading-none ${
                      barDisplay.chancePct >= 30 || isSelected
                        ? 'font-bold text-[var(--text-primary)]'
                        : 'text-[var(--text-muted)]'
                    }`}
                  >
                    {barDisplay.chancePct}%
                  </span>

                  <div className="flex h-[58px] w-4 items-end">
                    <div
                      style={{ height: `${barHeight}px` }}
                      className={`w-full rounded-t-md transition-all duration-200 ${
                        barDisplay.tone === 'rain'
                          ? 'bg-gradient-to-t from-[#0EA5E9] to-[#7CE8FF]'
                          : barDisplay.tone === 'likely'
                            ? 'bg-gradient-to-t from-[#BE123C] to-[#FF7A99]'
                            : barDisplay.tone === 'possible'
                              ? 'bg-gradient-to-t from-[#B45309] to-[#FBBF24]'
                              : barDisplay.tone === 'slight'
                                ? 'bg-gradient-to-t from-[#800020] to-[#F3A68E]/80'
                                : 'bg-gradient-to-t from-[#3E0F1D] to-[#91304A]/65 group-hover/bar:to-[#D9385A]'
                      }`}
                    />
                  </div>

                  <span
                    className={`font-mono-num text-[10px] leading-none ${
                      isSelected
                        ? 'font-bold text-[var(--accent-warm)]'
                        : isNow
                          ? 'font-semibold text-[var(--rain-ice)]'
                          : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    {isNow ? 'Now' : h.hourLabel.slice(0, 2)}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Simple 1-Tap Outside Weather Check-In (Today Only) */}
        {isToday && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[var(--border-subtle)] bg-[#16050B]/65 px-3 py-2.5 text-xs">
            <span className="font-medium text-[var(--text-secondary)]">
              {justReported ? 'Thanks — forecast updated' : 'What is it like outside right now?'}
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'dry', label: 'Dry' },
                  { id: 'drizzle', label: 'Drizzle' },
                  { id: 'rain', label: 'Raining' },
                  { id: 'heavy', label: 'Heavy' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handleGroundTruthTap(opt.id)}
                  className={`min-h-[36px] rounded-full border px-3 py-1 text-[11px] font-semibold transition cursor-pointer ${
                    justReported === opt.id
                      ? 'border-[#5EF2B6]/60 bg-[#5EF2B6]/20 text-[var(--ok-mint)]'
                      : 'border-[var(--border-subtle)] bg-white/[0.04] text-[var(--text-primary)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Progressive Disclosure: Secondary Forecast Details (Closed by Default) */}
        <details className="crimson-disclosure rounded-2xl border border-[var(--border-subtle)] bg-[#14040A]/55">
          <summary className="crimson-disclosure-summary min-h-[44px] px-3.5 py-2.5 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
            <span>More rain details</span>
            <span className="ml-auto text-[10px] font-normal text-[var(--text-muted)]">
              15-min &amp; radar
            </span>
          </summary>

          <div className="flex flex-col gap-3 border-t border-[var(--border-subtle)] px-3.5 pb-3.5 pt-3 text-xs">
            {/* Simple Radar Status */}
            <div className="flex items-start gap-2 text-[var(--text-secondary)]">
              <Radio
                aria-hidden="true"
                className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${
                  radar.verdict === 'confirmed_overhead' || radar.verdict === 'approaching'
                    ? 'text-[var(--rain-ice)]'
                    : radar.verdict === 'dry_veto'
                      ? 'text-[var(--ok-mint)]'
                      : 'text-[var(--text-muted)]'
                }`}
              />
              <span>
                {radar.coverageActive
                  ? radar.summary
                  : 'Live radar is currently unavailable here — chances use weather models and nearby stations.'}
              </span>
            </div>

            {/* 15-Minute Rainfall Strip */}
            {data.minutely15.length > 0 && isToday && (
              <div>
                <div className="mb-1.5 flex items-center justify-between text-[11px] font-medium text-[var(--text-secondary)]">
                  <span className="inline-flex items-center gap-1">
                    <Droplets className="h-3 w-3 text-[var(--rain-ice)]" aria-hidden="true" />
                    Next 3 hours (every 15 min)
                  </span>
                  <span className="font-mono-num text-[10px] text-[var(--text-muted)]">mm / 15m</span>
                </div>
                <div className="grid grid-cols-12 gap-1">
                  {data.minutely15.slice(0, 12).map((m, idx) => (
                    <div key={m.time} className="flex flex-col items-center gap-1">
                      <div className="flex h-6 w-full items-end rounded bg-white/[0.04] p-[1px]">
                        <div
                          className={`w-full rounded-[2px] transition-all duration-300 ${
                            m.isRaining ? 'bg-[var(--rain-ice)]' : 'bg-[#7A2038]/55'
                          }`}
                          style={{ height: `${Math.min(100, Math.max(12, m.precipMm * 42))}%` }}
                        />
                      </div>
                      <span className="h-3 whitespace-nowrap font-mono-num text-[8.5px] leading-none text-[var(--text-muted)]">
                        {idx % 3 === 0 || idx === 11 ? m.timeLabel : ''}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Quick Summary Footer + Optional Link to Technical Audit */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-[var(--text-muted)]">
              <span className="inline-flex items-center gap-1">
                <SunMedium className="h-3 w-3 text-[var(--accent-warm)]" aria-hidden="true" />
                Combined from {data.backtest.activeSourcesCount} weather sources in the background
              </span>
              {onOpenAudit && (
                <button
                  type="button"
                  onClick={onOpenAudit}
                  className="font-semibold text-[var(--accent-warm)] underline-offset-2 hover:underline cursor-pointer"
                >
                  Technical data
                </button>
              )}
            </div>
          </div>
        </details>
      </div>
    </InteractiveWidgetCard>
  );
};
