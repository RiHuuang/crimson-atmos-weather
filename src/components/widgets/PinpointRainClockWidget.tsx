import React, { useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  AlertTriangle,
  CheckCircle2,
  CloudDrizzle,
  CloudRain,
  Droplets,
  Eye,
  HelpCircle,
  Radio,
  ShieldCheck,
  ShieldX,
  XCircle,
} from 'lucide-react';
import type { CostLossProfile, FusedWeatherResponse, HourlyConsensusPoint } from '../../types/weather';
import { COST_LOSS_PRESETS, evaluateSelectiveVerdict } from '../../../server/atmosphericPhysics';
import {
  getLocalVerificationStats,
  recordGroundTruthReport,
  type GroundTruthCategory,
} from '../../lib/groundTruthKalman';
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
  costLossProfile?: CostLossProfile;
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
      dayHours.find((h) => h.hourLabel === '18:00') ??
      dayHours[0]
    );
  }, [dayHours, selectedEpochMs]);

  const activeDay = data.daily.find((d) => d.date === selectedDate) ?? data.daily[0];
  const verdict = activeHour?.rainVerdict ?? 'DRY';
  const isWillRain = verdict === 'WILL_RAIN';
  const isLikely = verdict === 'LIKELY_RAIN';
  const isWatch = verdict === 'RAIN_WATCH';

  const quickEighteen = dayHours.find((h) => h.hourLabel === '18:00');
  const radar = data.radarNowcast;
  const backupObs = data.backupObservations;
  const [showDecoder, setShowDecoder] = useState(false);
  const [localStats, setLocalStats] = useState(() =>
    getLocalVerificationStats(data.location.latitude, data.location.longitude)
  );
  const [justReported, setJustReported] = useState<GroundTruthCategory | null>(null);

  const isCurrentHourSelected = useMemo(() => {
    const nowHourMs = Math.floor(Date.now() / 3600_000) * 3600_000;
    return activeHour ? Math.abs(activeHour.epochMs - nowHourMs) <= 3600_000 : false;
  }, [activeHour]);

  const kalmanAdjustedProb = useMemo(() => {
    if (!activeHour) return 0;
    const rawP = activeHour.consensusRainProb;
    if (!isCurrentHourSelected || localStats.totalReports === 0) return rawP;
    return Math.max(0, Math.min(99, rawP + localStats.biasOffsetPct));
  }, [activeHour, isCurrentHourSelected, localStats]);

  const selectiveDecision = useMemo(() => {
    if (!activeHour) return null;
    const hasLiveConfirm =
      activeHour.rainVerdict === 'WILL_RAIN' &&
      activeHour.judgementGates.some(
        (g) => (g.id === 'radar' || g.id === 'metar' || g.id === 'bmkg_cap') && g.status === 'pass'
      );
    return evaluateSelectiveVerdict(
      kalmanAdjustedProb,
      activeHour.vicinityRainProb,
      activeHour.rainVerdict,
      costLossProfile,
      hasLiveConfirm
    );
  }, [activeHour, kalmanAdjustedProb, costLossProfile]);

  const handleGroundTruthTap = (cat: GroundTruthCategory) => {
    if (!activeHour) return;
    const updated = recordGroundTruthReport({
      lat: data.location.latitude,
      lon: data.location.longitude,
      locationName: data.location.name,
      issuedProbPct: activeHour.consensusRainProb,
      issuedMm: activeHour.precipMm,
      issuedVerdict: activeHour.rainVerdict,
      observed: cat,
    });
    setLocalStats(updated);
    setJustReported(cat);
    setTimeout(() => setJustReported(null), 2600);
  };

  return (
    <InteractiveWidgetCard
      motionFeel={motionFeel}
      spanClass={spanClass}
      title={`Pinpoint Rain Judge · ${activeDay?.dayLabel ?? 'Today'}`}
      badge={`Strict Lock ≥ ${data.backtest.calibratedThresholdPct}%`}
      layoutId="widget-rain-clock"
      onExpand={onExpand}
      testId="rain-clock-widget"
    >
      <div className="flex flex-col gap-3">
        {/* Selected Hour Verdict & 7-Gate Judgement Scorecard */}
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
                  ? 'border-[#7CE8FF]/45 bg-gradient-to-r from-[#0C2634]/85 to-[#220B17]/80'
                  : isLikely
                    ? 'border-[#FF7A99]/45 bg-gradient-to-r from-[#3A0C20]/85 to-[#220B17]/80'
                    : isWatch
                      ? 'border-[#FBBF24]/35 bg-gradient-to-r from-[#2D1F08]/75 to-[#220B17]/75'
                      : 'border-[var(--border-subtle)] bg-[#1A050C]/70'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="font-mono-num text-base font-bold text-[var(--text-primary)] sm:text-lg">
                    {activeHour.windowLabel}
                  </span>
                  <motion.span
                    initial={{ scale: 0.85 }}
                    animate={{ scale: 1 }}
                    transition={{ duration: 0.3, ease: EASE_BACK_OUT }}
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                      isWillRain
                        ? 'bg-[#7CE8FF]/22 text-[var(--rain-ice)]'
                        : isLikely
                          ? 'bg-[#FF7A99]/22 text-[#FF9DB5]'
                          : isWatch
                            ? 'bg-[#FBBF24]/20 text-[var(--watch-amber)]'
                            : 'bg-[#5EF2B6]/15 text-[var(--ok-mint)]'
                    }`}
                  >
                    {isWillRain ? (
                      <CloudRain className="h-3 w-3" />
                    ) : isLikely ? (
                      <CloudDrizzle className="h-3 w-3" />
                    ) : isWatch ? (
                      <Eye className="h-3 w-3" />
                    ) : (
                      <ShieldCheck className="h-3 w-3" />
                    )}
                    {isWillRain
                      ? 'WILL RAIN'
                      : isLikely
                        ? 'LIKELY RAIN'
                        : isWatch
                          ? 'RAIN WATCH'
                          : 'CONFIRMED DRY'}
                  </motion.span>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-mono-num font-semibold text-[var(--accent-warm)]">
                    {formatTemp(activeHour.tempC, tempUnit, 0)}
                  </span>
                  <span className="rounded-full bg-[#7CE8FF]/15 px-2 py-0.5 font-mono-num font-bold text-[var(--rain-ice)]" title="Probability rain hits your exact street (with local Kalman bias when applicable)">
                    Exact {kalmanAdjustedProb}%
                  </span>
                  {activeHour.vicinityRainProb >= 30 && (
                    <span className="rounded-full border border-[#FF7A99]/35 bg-[#FF7A99]/10 px-2 py-0.5 font-mono-num text-[10px] font-semibold text-[#FFB4C6]" title="Storm risk within ±11 km surrounding your pin">
                      ±11km {activeHour.vicinityRainProb}%
                    </span>
                  )}
                  <span className="font-mono-num text-[var(--text-secondary)]">
                    ~{activeHour.precipMm.toFixed(1)} mm
                  </span>
                </div>
              </div>

              {/* Plain-English Meteorological Judgement */}
              <p className="mt-1.5 text-[11px] leading-snug text-[var(--text-primary)]/90">
                {activeHour.judgementReason}
              </p>

              {/* Chow 3-State Selective Classification & Cost–Loss Guidance */}
              {selectiveDecision && (
                <div
                  className={`mt-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border px-2.5 py-1.5 text-[10px] ${
                    selectiveDecision.state === 'DEFINITE_RAIN'
                      ? 'border-[#7CE8FF]/40 bg-[#0C2634]/65 text-[#DFF9FF]'
                      : selectiveDecision.state === 'DEFINITE_DRY'
                        ? 'border-[#5EF2B6]/35 bg-[#0A291F]/55 text-[#D7FCEC]'
                        : 'border-[#FBBF24]/35 bg-[#2A1C07]/65 text-[#FEF3C7]'
                  }`}
                >
                  <span className="font-bold tracking-wider">
                    3-STATE ({COST_LOSS_PRESETS[costLossProfile].shortLabel.toUpperCase()}): {selectiveDecision.label}
                  </span>
                  <span className="opacity-90">{selectiveDecision.guidance}</span>
                </div>
              )}

              {/* CSGD 3-Tier Intensity Probabilities + Yr.no-Style Uncertainty Range Bar */}
              <div className="mt-2 rounded-xl border border-[var(--border-subtle)] bg-[#14040A]/65 p-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[9.5px]">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-[var(--text-muted)]">CSGD Tiers:</span>
                    <span className="font-mono-num text-[var(--accent-warm)]" title="Probability of wet-skin drizzle onset >= 0.05 mm/h">
                      Drizzle ≥0.05mm: <strong>{activeHour.csgd.drizzleOnsetProbPct}%</strong>
                    </span>
                    <span className="font-mono-num text-[var(--rain-ice)]" title="Probability of WMO/NWS measurable rain >= 0.254 mm/h">
                      Rain ≥0.25mm: <strong>{activeHour.csgd.measurableRainProbPct}%</strong>
                    </span>
                    <span className="font-mono-num text-[#FF9DB5]" title="Probability of moderate-to-heavy downpour >= 2.5 mm/h">
                      Heavy ≥2.5mm: <strong>{activeHour.csgd.heavyRainProbPct}%</strong>
                    </span>
                  </div>
                  <span className="font-mono-num text-[var(--text-muted)]">
                    Yr-Range p25–p75: {activeHour.precipP25Mm.toFixed(1)}–{activeHour.precipP75Mm.toFixed(1)} mm
                  </span>
                </div>
                {/* Translucent p10-p90 outer + p25-p75 inner rainfall bar */}
                {(() => {
                  const scaleMax = Math.max(4, activeHour.precipP90Mm * 1.15);
                  const pct = (v: number) => Math.min(100, (v / scaleMax) * 100);
                  return (
                    <div className="relative mt-1.5 h-2 w-full overflow-hidden rounded-full bg-white/[0.06]">
                      <div
                        className="absolute top-0 bottom-0 rounded-full bg-[#7CE8FF]/25"
                        style={{
                          left: `${pct(activeHour.precipP10Mm)}%`,
                          width: `${Math.max(2, pct(activeHour.precipP90Mm) - pct(activeHour.precipP10Mm))}%`,
                        }}
                      />
                      <div
                        className="absolute top-0 bottom-0 rounded-full bg-[#7CE8FF]/70"
                        style={{
                          left: `${pct(activeHour.precipP25Mm)}%`,
                          width: `${Math.max(2, pct(activeHour.precipP75Mm) - pct(activeHour.precipP25Mm))}%`,
                        }}
                      />
                    </div>
                  );
                })()}
              </div>

              {/* 7-Gate Judgement Scorecard Pills */}
              <div className="mt-2.5 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                {activeHour.judgementGates.map((gate) => (
                  <div
                    key={gate.id}
                    className={`flex items-start gap-1.5 rounded-xl border px-2.5 py-1.5 text-[10px] ${
                      gate.status === 'pass'
                        ? 'border-[#5EF2B6]/25 bg-[#5EF2B6]/[0.07] text-[#D7FCEC]'
                        : gate.status === 'veto'
                          ? 'border-[#FF6B8B]/35 bg-[#FF6B8B]/12 text-[#FFD6DF]'
                          : 'border-[#FBBF24]/25 bg-[#FBBF24]/[0.08] text-[#FCE9B8]'
                    }`}
                  >
                    {gate.status === 'pass' ? (
                      <CheckCircle2 className="mt-0.5 h-3 w-3 shrink-0 text-[var(--ok-mint)]" />
                    ) : gate.status === 'veto' ? (
                      <ShieldX className="mt-0.5 h-3 w-3 shrink-0 text-[#FF7A99]" />
                    ) : (
                      <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0 text-[var(--watch-amber)]" />
                    )}
                    <div className="min-w-0 leading-tight">
                      <span className="font-bold">{gate.label}:</span>{' '}
                      <span className="opacity-90">{gate.detail}</span>
                    </div>
                  </div>
                ))}
              </div>

              {/* Ensemble Spread & Physics Strip + Inline Decoder Toggle */}
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[10px] text-[var(--text-secondary)]">
                <span>
                  Sharp 1h: <strong className="text-[var(--text-primary)]">{activeHour.sharpModelsAgreeing}/{activeHour.sharpModelsTotal}</strong>
                  {' · '}
                  Clouds: <strong className="text-[var(--rain-ice)]">{activeHour.kinematics.cloudVectorLabel}</strong>
                  {(backupObs?.spatialRingActive || activeHour.spatialMaxMm > 0) && (
                    <>
                      {' · '}
                      ±11 km:{' '}
                      <strong className="font-mono-num text-[var(--rain-ice)]">
                        {activeHour.spatialWetPoints}/5 pts ({activeHour.spatialMaxMm.toFixed(1)} mm)
                      </strong>
                    </>
                  )}
                </span>
                <div className="flex items-center gap-2">
                  <span className="font-mono-num text-[var(--text-muted)]">
                    p25–p90: {activeHour.precipP25Mm.toFixed(1)}–{activeHour.precipP90Mm.toFixed(1)} mm · LCL {activeHour.kinematics.cloudBaseLclM}m
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowDecoder((prev) => !prev)}
                    className="inline-flex items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-white/[0.05] px-2 py-0.5 text-[9.5px] font-semibold text-[var(--accent-warm)] hover:border-[var(--border-strong)] cursor-pointer"
                  >
                    <HelpCircle className="h-2.5 w-2.5" />
                    {showDecoder ? 'Hide guide' : 'What does this mean?'}
                  </button>
                </div>
              </div>

              {showDecoder && (
                <div className="mt-2 grid grid-cols-1 gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[#14040A]/80 p-2.5 text-[10px] leading-snug text-[var(--text-secondary)] sm:grid-cols-2">
                  <div>
                    <strong className="text-[var(--rain-ice)]">Exact {activeHour.consensusRainProb}% vs ±11km {activeHour.vicinityRainProb}%:</strong>{' '}
                    Exact = rain hits your pin. ±11km = storms nearby (e.g. neighboring town). Non-locked hours never exceed 72%.
                  </div>
                  <div>
                    <strong className="text-[var(--accent-warm)]">p25 {activeHour.precipP25Mm.toFixed(1)} / p90 {activeHour.precipP90Mm.toFixed(1)} mm:</strong>{' '}
                    {activeHour.precipP25Mm < 0.15
                      ? 'Driest 25% of 206 runs are near 0 — dry gap still possible!'
                      : 'Even driest 25% of 206 runs see rain — strong hit chance.'}
                  </div>
                  <div>
                    <strong className="text-[var(--text-primary)]">LCL {activeHour.kinematics.cloudBaseLclM}m & C={activeHour.kinematics.airConvergence1e5 >= 0 ? '+' : ''}{activeHour.kinematics.airConvergence1e5.toFixed(1)}:</strong>{' '}
                    Cloud bottom altitude & whether ground air is rising (+2 builds clouds) or sinking (−2 dries air).
                  </div>
                  <div>
                    <strong className="text-[var(--text-primary)]">Sharp 1h {activeHour.sharpModelsAgreeing}/{activeHour.sharpModelsTotal}:</strong>{' '}
                    Models with true 1-hour timing (no 3h/6h smeared blocks). Need most agreeing for locked WILL RAIN.
                  </div>
                </div>
              )}

              {/* Per-Source Voting Chips */}
              <div className="mt-2 flex flex-wrap gap-1">
                {activeHour.perSourceBreakdown.slice(0, 14).map((src) => (
                  <span
                    key={src.sourceId}
                    title={`${src.label}: ${src.precipMm ?? 0} mm · ${src.probPct ?? 0}%${src.isFlatBlock ? ' (3h/6h block)' : src.isSharpHourly ? ' (1h sharp)' : ''}`}
                    className={`inline-flex items-center gap-1 rounded-lg border px-1.5 py-0.5 text-[9.5px] font-medium transition-colors ${
                      src.agreesRain
                        ? 'border-[#7CE8FF]/35 bg-[#7CE8FF]/12 text-[#DFF9FF]'
                        : 'border-white/8 bg-white/[0.04] text-[var(--text-muted)]'
                    }`}
                  >
                    {src.agreesRain ? (
                      <CheckCircle2 className="h-2.5 w-2.5 text-[var(--rain-ice)]" />
                    ) : (
                      <XCircle className="h-2.5 w-2.5 opacity-55" />
                    )}
                    {src.label}
                  </span>
                ))}
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Live Doppler, Ground Backup Telemetry & Quick Jump Row */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px]">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[var(--text-secondary)]">
            <span className="inline-flex items-center gap-1.5">
              <Radio
                className={`h-3 w-3 ${
                  radar.verdict === 'confirmed_overhead' || radar.verdict === 'approaching'
                    ? 'text-[var(--rain-ice)]'
                    : radar.verdict === 'dry_veto'
                      ? 'text-[var(--ok-mint)]'
                      : 'text-[var(--text-muted)]'
                }`}
              />
              <span className="truncate max-w-[260px] sm:max-w-[340px]">{radar.summary}</span>
            </span>
            {backupObs?.metar && (
              <span className="font-mono-num text-[10px] text-[var(--accent-warm)]">
                {backupObs.metar.summary}
              </span>
            )}
            {backupObs?.activeLocalWarning && (
              <span className="text-[10px] font-semibold text-[#FF9EB1]">
                BMKG CAP: {backupObs.activeLocalWarning.event}
              </span>
            )}
          </div>
          {quickEighteen && activeHour?.hourLabel !== '18:00' && (
            <button
              type="button"
              onClick={() => onSelectHour(quickEighteen)}
              className="rounded-full border border-[var(--border-subtle)] bg-[var(--surface-pill)] px-2.5 py-0.5 text-[10px] font-semibold text-[var(--accent-warm)] transition hover:border-[var(--border-strong)] cursor-pointer"
            >
              Jump to 18:00–18:59
            </button>
          )}
        </div>

        {/* mPING-Style One-Tap Ground-Truth Check-In & Local Kalman Calibration */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[#16050B]/70 px-3 py-2 text-[10px]">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-semibold text-[var(--text-secondary)]">
              Real-world check-in (mPING):
            </span>
            {(
              [
                { id: 'dry', label: 'Dry' },
                { id: 'drizzle', label: 'Drizzle' },
                { id: 'rain', label: 'Rain' },
                { id: 'heavy', label: 'Heavy' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => handleGroundTruthTap(opt.id)}
                className={`rounded-full border px-2 py-0.5 font-semibold transition cursor-pointer ${
                  justReported === opt.id
                    ? 'border-[#5EF2B6]/60 bg-[#5EF2B6]/20 text-[var(--ok-mint)]'
                    : 'border-[var(--border-subtle)] bg-white/[0.04] text-[var(--text-primary)] hover:border-[var(--border-strong)]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <span className="font-mono-num text-[9.5px] text-[var(--text-muted)]">
            {justReported
              ? `Saved "${justReported}" → Kalman updated!`
              : localStats.totalReports > 0
                ? `Kalman bias ${localStats.biasOffsetPct >= 0 ? '+' : ''}${localStats.biasOffsetPct}% · ${localStats.totalReports} reports · Brier ${localStats.brierScore ?? '--'}`
                : 'Tap what you see outside to train local Kalman bias'}
          </span>
        </div>

        {/* 24-Hour Interactive Probability Bars */}
        <div className="overflow-x-auto pb-1">
          <div className="relative flex h-[116px] min-w-[540px] items-end gap-1.5 pt-5">
            {/* Threshold line */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 border-t border-dashed border-[#7CE8FF]/35"
              style={{ bottom: `${20 + (data.backtest.calibratedThresholdPct / 100) * 74}px` }}
            >
              <span className="absolute -top-3.5 right-0 rounded bg-[#14050A]/90 px-1 text-[9px] font-mono-num text-[var(--rain-ice)]/80">
                Strict Lock {data.backtest.calibratedThresholdPct}%
              </span>
            </div>

            {dayHours.map((h) => {
              const isSelected = h.epochMs === activeHour?.epochMs;
              const barHeight = Math.max(6, Math.round((h.consensusRainProb / 100) * 74));
              const isEighteen = h.hourLabel === '18:00';
              return (
                <button
                  key={h.time}
                  type="button"
                  onClick={() => onSelectHour(h)}
                  className="group/bar relative flex flex-1 flex-col items-center justify-end gap-1 cursor-pointer focus:outline-none"
                  aria-label={`${h.windowLabel} ${h.consensusRainProb}% rain probability`}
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
                          : 'bg-gradient-to-t from-[#0E4A66] to-[#7CE8FF]/85 group-hover/bar:to-[#7CE8FF]'
                        : h.rainVerdict === 'LIKELY_RAIN'
                          ? isSelected
                            ? 'bg-gradient-to-t from-[#BE123C] to-[#FF7A99] shadow-[0_0_15px_rgba(255,122,153,0.45)]'
                            : 'bg-gradient-to-t from-[#881337] to-[#FF7A99]/80'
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
                        : isEighteen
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

        {/* Exact 15-Minute Nowcast Strip */}
        {data.minutely15.length > 0 && selectedDate === data.daily[0]?.date && (
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[#14040A]/55 px-3 py-2">
            <div className="mb-1.5 flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              <span className="inline-flex items-center gap-1">
                <Droplets className="h-3 w-3 text-[var(--rain-ice)]" />
                15-Min Hyper-Local Nowcast (Forward Windows)
              </span>
              <span className="font-mono-num text-[var(--rain-ice)]">mm / 15m</span>
            </div>
            <div className="grid grid-cols-12 gap-1">
              {data.minutely15.slice(0, 12).map((m, idx) => (
                <div key={m.time} title={`${m.windowLabel}: ${m.precipMm} mm`} className="flex flex-col items-center gap-0.5">
                  <div className="flex h-5 w-full items-end rounded bg-white/[0.04] p-[1px]">
                    <div
                      className={`w-full rounded-[2px] transition-all duration-300 ${
                        m.isRaining ? 'bg-[var(--rain-ice)]' : 'bg-[#7A2038]/60'
                      }`}
                      style={{ height: `${Math.min(100, Math.max(12, m.precipMm * 42))}%` }}
                    />
                  </div>
                  <span className="h-3 whitespace-nowrap font-mono-num text-[8px] leading-none text-[var(--text-muted)]">
                    {idx % 3 === 0 || idx === 11 ? m.timeLabel : ''}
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
