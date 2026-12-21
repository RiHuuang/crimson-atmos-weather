import React, { useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { CheckCircle2, CloudRain, Droplets, Eye, ShieldCheck, XCircle } from 'lucide-react';
import type { FusedWeatherResponse, HourlyConsensusPoint } from '../../types/weather';
import { InteractiveWidgetCard } from '../motion/InteractiveWidgetCard';
import { EASE_BACK_OUT, EASE_IN_OUT_QUINT, EASE_OUT_EXPO, type MotionFeelId } from '../../lib/motionPresets';
import { formatTemp } from '../../lib/weatherUtils';

interface PinpointRainClockWidgetProps {
  data: FusedWeatherResponse;
  selectedDate: string;
  selectedEpochMs: number;
  onSelectHour: (pt: HourlyConsensusPoint) => void;
  tempUnit: 'C' | 'F';
  motionFeel: MotionFeelId;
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
      dayHours.find((h) => h.hourLabel === '17:00') ??
      dayHours[0]
    );
  }, [dayHours, selectedEpochMs]);

  const activeDay = data.daily.find((d) => d.date === selectedDate) ?? data.daily[0];
  const isWillRain = activeHour?.rainVerdict === 'WILL_RAIN';
  const isWatch = activeHour?.rainVerdict === 'RAIN_WATCH';

  const quickSeventeen = dayHours.find((h) => h.hourLabel === '17:00');

  return (
    <InteractiveWidgetCard
      motionFeel={motionFeel}
      spanClass={spanClass}
      title={`Pinpoint Rain Clock · ${activeDay?.dayLabel ?? 'Today'}`}
      badge={`Lock ≥ ${data.backtest.calibratedThresholdPct}%`}
      layoutId="widget-rain-clock"
      onExpand={onExpand}
      testId="rain-clock-widget"
    >
      <div className="flex flex-col gap-3.5">
        {/* Selected Hour Verdict Panel */}
        <AnimatePresence mode="wait">
          {activeHour && (
            <motion.div
              key={activeHour.epochMs}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.28, ease: EASE_OUT_EXPO }}
              className={`rounded-2xl border p-3.5 ${
                isWillRain
                  ? 'border-[#7CE8FF]/40 bg-gradient-to-r from-[#0C2634]/80 to-[#220B17]/75'
                  : isWatch
                    ? 'border-[#FBBF24]/35 bg-gradient-to-r from-[#2D1F08]/75 to-[#220B17]/75'
                    : 'border-[var(--border-subtle)] bg-[#1A050C]/70'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span className="font-mono-num text-xl font-bold text-[var(--text-primary)]">
                    {activeHour.hourLabel}
                  </span>
                  <motion.span
                    initial={{ scale: 0.85 }}
                    animate={{ scale: 1 }}
                    transition={{ duration: 0.3, ease: EASE_BACK_OUT }}
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                      isWillRain
                        ? 'bg-[#7CE8FF]/20 text-[var(--rain-ice)]'
                        : isWatch
                          ? 'bg-[#FBBF24]/20 text-[var(--watch-amber)]'
                          : 'bg-[#5EF2B6]/15 text-[var(--ok-mint)]'
                    }`}
                  >
                    {isWillRain ? (
                      <CloudRain className="h-3 w-3" />
                    ) : isWatch ? (
                      <Eye className="h-3 w-3" />
                    ) : (
                      <ShieldCheck className="h-3 w-3" />
                    )}
                    {isWillRain ? 'WILL RAIN' : isWatch ? 'RAIN WATCH' : 'CONFIRMED DRY'}
                  </motion.span>
                </div>

                <div className="flex items-center gap-3 text-xs">
                  <span className="font-mono-num font-semibold text-[var(--accent-warm)]">
                    {formatTemp(activeHour.tempC, tempUnit, 0)}
                  </span>
                  <span className="font-mono-num text-[var(--rain-ice)]">
                    {activeHour.consensusRainProb}% prob
                  </span>
                  <span className="font-mono-num text-[var(--text-secondary)]">
                    ~{activeHour.precipMm.toFixed(1)} mm/h
                  </span>
                </div>
              </div>

              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-secondary)]">
                <span>
                  <strong className="text-[var(--text-primary)]">
                    {activeHour.modelsAgreeingRain}/{activeHour.totalActiveModels}
                  </strong>{' '}
                  models call rain
                  {activeHour.ensembleRainProb != null
                    ? ` · ${activeHour.ensembleRainProb}% of ${data.backtest.ensembleMemberCount || 122} EPS wet`
                    : ''}
                </span>
                <span className="font-mono-num text-[var(--text-muted)]">
                  p10–p90: {activeHour.precipP10Mm.toFixed(1)}–{activeHour.precipP90Mm.toFixed(1)} mm
                </span>
              </div>

              {/* Per-Source Voting Chips */}
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {activeHour.perSourceBreakdown.slice(0, 12).map((src) => (
                  <span
                    key={src.sourceId}
                    title={`${src.label}: ${src.precipMm ?? 0} mm · ${src.probPct ?? 0}%`}
                    className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[10px] font-medium transition-colors ${
                      src.agreesRain
                        ? 'border-[#7CE8FF]/35 bg-[#7CE8FF]/12 text-[#DFF9FF]'
                        : 'border-white/8 bg-white/[0.04] text-[var(--text-muted)]'
                    }`}
                  >
                    {src.agreesRain ? (
                      <CheckCircle2 className="h-2.5 w-2.5 text-[var(--rain-ice)]" />
                    ) : (
                      <XCircle className="h-2.5 w-2.5 opacity-60" />
                    )}
                    {src.label}
                  </span>
                ))}
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Quick-Jump & Legend Row */}
        <div className="flex items-center justify-between gap-2 text-[11px]">
          <span className="flex items-center gap-1.5 text-[var(--text-muted)]">
            <Droplets className="h-3 w-3 text-[var(--rain-ice)]" />
            Click any hour bar to inspect model consensus
          </span>
          {quickSeventeen && activeHour?.hourLabel !== '17:00' && (
            <button
              type="button"
              onClick={() => onSelectHour(quickSeventeen)}
              className="rounded-full border border-[var(--border-subtle)] bg-[var(--surface-pill)] px-2.5 py-0.5 text-[10px] font-semibold text-[var(--accent-warm)] transition hover:border-[var(--border-strong)] cursor-pointer"
            >
              Jump to 17:00
            </button>
          )}
        </div>

        {/* 24-Hour Interactive Probability Bars */}
        <div className="overflow-x-auto pb-1">
          <div className="relative flex h-[126px] min-w-[540px] items-end gap-1.5 pt-5">
            {/* Threshold line */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 border-t border-dashed border-[#7CE8FF]/35"
              style={{ bottom: `${20 + (data.backtest.calibratedThresholdPct / 100) * 82}px` }}
            >
              <span className="absolute -top-3.5 right-0 rounded bg-[#14050A]/90 px-1 text-[9px] font-mono-num text-[var(--rain-ice)]/80">
                Lock {data.backtest.calibratedThresholdPct}%
              </span>
            </div>

            {dayHours.map((h) => {
              const isSelected = h.epochMs === activeHour?.epochMs;
              const barHeight = Math.max(6, Math.round((h.consensusRainProb / 100) * 82));
              const isSeventeen = h.hourLabel === '17:00';
              return (
                <button
                  key={h.time}
                  type="button"
                  onClick={() => onSelectHour(h)}
                  className="group/bar relative flex flex-1 flex-col items-center justify-end gap-1 cursor-pointer focus:outline-none"
                  aria-label={`${h.hourLabel} ${h.consensusRainProb}% rain probability`}
                >
                  {isSelected && (
                    <motion.span
                      layoutId="active-hour-dot"
                      transition={{ duration: 0.28, ease: EASE_IN_OUT_QUINT }}
                      className="absolute -top-4 h-1.5 w-1.5 rounded-full bg-[var(--accent-warm)] shadow-[0_0_8px_#F3A68E]"
                    />
                  )}
                  <motion.div
                    initial={{ scaleY: 0 }}
                    animate={{ scaleY: 1 }}
                    transition={{ duration: 0.42, ease: EASE_OUT_EXPO }}
                    style={{ height: `${barHeight}px`, transformOrigin: 'bottom' }}
                    className={`w-full rounded-t-md transition-all duration-200 ${
                      h.rainVerdict === 'WILL_RAIN'
                        ? isSelected
                          ? 'bg-gradient-to-t from-[#0EA5E9] to-[#7CE8FF] shadow-[0_0_16px_rgba(124,232,255,0.45)]'
                          : 'bg-gradient-to-t from-[#0E4A66] to-[#7CE8FF]/80 group-hover/bar:to-[#7CE8FF]'
                        : h.rainVerdict === 'RAIN_WATCH'
                          ? isSelected
                            ? 'bg-gradient-to-t from-[#B45309] to-[#FBBF24] shadow-[0_0_14px_rgba(251,191,36,0.35)]'
                            : 'bg-gradient-to-t from-[#6B3711] to-[#FBBF24]/75'
                          : isSelected
                            ? 'bg-gradient-to-t from-[#800020] to-[#F3A68E]'
                            : 'bg-gradient-to-t from-[#3E0F1D] to-[#91304A]/65 group-hover/bar:to-[#D9385A]'
                    }`}
                  />
                  <span
                    className={`font-mono-num text-[9px] leading-none ${
                      isSelected
                        ? 'font-bold text-[var(--accent-warm)]'
                        : isSeventeen
                          ? 'font-semibold text-[var(--text-primary)]'
                          : 'text-[var(--text-muted)]'
                    }`}
                  >
                    {h.hourLabel.slice(0, 2)}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* 15-Minute Nowcast Strip */}
        {data.minutely15.length > 0 && selectedDate === data.daily[0]?.date && (
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[#14040A]/55 px-3 py-2">
            <div className="mb-1.5 flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              <span>15-Min Hyper-Local Nowcast (Next 3h)</span>
              <span className="font-mono-num text-[var(--rain-ice)]">mm / 15m</span>
            </div>
            <div className="grid grid-cols-12 gap-1">
              {data.minutely15.slice(0, 12).map((m) => (
                <div key={m.time} className="flex flex-col items-center gap-0.5">
                  <div className="flex h-5 w-full items-end rounded bg-white/[0.04] p-[1px]">
                    <div
                      className={`w-full rounded-[2px] transition-all duration-300 ${
                        m.precipMm >= 0.1
                          ? 'bg-[var(--rain-ice)]'
                          : 'bg-[#7A2038]/60'
                      }`}
                      style={{ height: `${Math.min(100, Math.max(12, m.precipMm * 42))}%` }}
                    />
                  </div>
                  <span className="font-mono-num text-[8px] text-[var(--text-muted)]">
                    {m.timeLabel}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </InteractiveWidgetCard>
  );
};
