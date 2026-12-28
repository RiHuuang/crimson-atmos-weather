import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { AlertTriangle, CloudDrizzle, CloudRain, RadioTower, ShieldCheck, Sparkles, SunMedium, MapPin, Eye } from 'lucide-react';
import type { FusedWeatherResponse } from '../../types/weather';
import type { LocalVerificationStats } from '../../lib/groundTruthKalman';
import { AnimatedNumber } from '../motion/AnimatedNumber';
import { AtmosphericCanvas } from '../motion/AtmosphericCanvas';
import { InteractiveWidgetCard } from '../motion/InteractiveWidgetCard';
import { WeatherGlyph } from '../motion/WeatherGlyph';
import { describeWmoCode, formatCityClock } from '../../lib/weatherUtils';
import { EASE_BACK_OUT, EASE_OUT_EXPO, type MotionFeelId } from '../../lib/motionPresets';

interface HeroWeatherWidgetProps {
  data: FusedWeatherResponse;
  tempUnit: 'C' | 'F';
  motionFeel: MotionFeelId;
  localStats?: LocalVerificationStats;
  spanClass?: string;
  onExpand?: () => void;
  onJumpToAlertHour?: () => void;
}

export const HeroWeatherWidget: React.FC<HeroWeatherWidgetProps> = ({
  data,
  tempUnit,
  motionFeel,
  localStats,
  spanClass = 'md:col-span-2 lg:col-span-2',
  onExpand,
  onJumpToAlertHour,
}) => {
  const [clock, setClock] = useState(() => formatCityClock(data.location.utcOffsetSeconds));

  useEffect(() => {
    setClock(formatCityClock(data.location.utcOffsetSeconds));
    const timer = setInterval(() => {
      setClock(formatCityClock(data.location.utcOffsetSeconds));
    }, 15_000);
    return () => clearInterval(timer);
  }, [data.location.utcOffsetSeconds]);

  const convert = (c: number) => (tempUnit === 'F' ? (c * 9) / 5 + 32 : c);
  const recentReport = localStats?.recentReport ?? null;
  const recentAgeMin = recentReport
    ? Math.max(0, Math.round((Date.now() - recentReport.timestampMs) / 60_000))
    : null;
  const userReportedWet =
    recentReport != null &&
    (recentReport.observed === 'rain' ||
      recentReport.observed === 'heavy' ||
      recentReport.observed === 'drizzle');

  const effectiveWeatherCode =
    recentReport?.observed === 'heavy'
      ? 65
      : recentReport?.observed === 'rain'
        ? 61
        : recentReport?.observed === 'drizzle'
          ? 51
          : data.current.weatherCode;

  const wmo = describeWmoCode(effectiveWeatherCode);
  const today = data.daily[0];
  const alert = data.nextRainAlert;

  const isWillRain = alert.verdict === 'WILL_RAIN' || recentReport?.observed === 'rain' || recentReport?.observed === 'heavy';
  const isLikely = !isWillRain && alert.verdict === 'LIKELY_RAIN';
  const isWatch = !isWillRain && !isLikely && (alert.verdict === 'RAIN_WATCH' || recentReport?.observed === 'drizzle');

  const alertHeadline =
    recentReport?.observed === 'heavy'
      ? 'HEAVY RAIN NOW (YOUR CHECK-IN)'
      : recentReport?.observed === 'rain'
        ? 'RAINING NOW (YOUR CHECK-IN)'
        : recentReport?.observed === 'drizzle' && alert.verdict === 'DRY'
          ? 'DRIZZLE NOW (YOUR CHECK-IN)'
          : alert.headline;

  const alertSubline =
    userReportedWet && recentAgeMin != null
      ? `Ground-truth report ${recentAgeMin === 0 ? 'just now' : `${recentAgeMin}m ago`} · Next forecast window: ${alert.headline}`
      : alert.subline;

  const trustBadgeMetric =
    data.backtest.rainCallsMade > 0
      ? `${data.backtest.strictHourPrecisionPct.toFixed(0)}% lock prec.`
      : `${data.backtest.overallAccuracyPct.toFixed(0)}% strict acc.`;

  return (
    <InteractiveWidgetCard
      motionFeel={motionFeel}
      spanClass={spanClass}
      active
      layoutId="widget-hero"
      onExpand={onExpand}
      testId="hero-weather-widget"
      className="min-h-[300px] p-0"
    >
      <AtmosphericCanvas weatherCode={effectiveWeatherCode} isDay={data.current.isDay} />

      <div className="relative z-10 flex h-full flex-col justify-between p-6">
        {/* Header Row */}
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-[var(--accent-warm)]">
              <MapPin className="h-3.5 w-3.5" />
              <span className="text-xs font-semibold uppercase tracking-[0.16em]">
                {data.location.country}
              </span>
              <span className="text-[var(--text-muted)]">·</span>
              <span className="font-mono-num text-xs text-[var(--text-secondary)]">{clock}</span>
              {data.location.source === 'gps' && (
                <span className="inline-flex items-center gap-1 rounded-full border border-[#5EF2B6]/40 bg-[#5EF2B6]/12 px-2 py-0.5 font-mono-num text-[10px] font-semibold text-[var(--ok-mint)]">
                  <span className="h-1.5 w-1.5 rounded-full bg-[var(--ok-mint)]" />
                  GPS{data.location.accuracyMeters ? ` ±${data.location.accuracyMeters}m` : ''}
                </span>
              )}
              <span className="hidden sm:inline font-mono-num text-[10px] text-[var(--text-muted)]">
                {data.location.latitude.toFixed(4)}°, {data.location.longitude.toFixed(4)}°
              </span>
            </div>
            <h1 className="font-display mt-1 text-2xl font-bold tracking-tight text-[var(--text-primary)] sm:text-3xl">
              {data.location.name}
            </h1>
            <p className="mt-0.5 text-sm font-medium text-[var(--text-secondary)]">
              {wmo.label}
              {data.location.admin1 ? ` · ${data.location.admin1}` : ''}
            </p>
            {data.westJava.inWestJava && data.westJava.zone && (
              <div className="mt-1.5 inline-flex flex-wrap items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[#1A050C]/65 px-2.5 py-0.5 text-[10px] font-medium text-[var(--accent-warm)]">
                <span>{data.westJava.zone}</span>
                {data.westJava.elevationM != null && (
                  <span className="font-mono-num text-[var(--text-muted)]">· {data.westJava.elevationM}m</span>
                )}
                {data.westJava.bmkgStationName && (
                  <span className="text-[var(--ok-mint)]">
                    · BMKG {data.westJava.bmkgStationName}
                    {data.westJava.bmkgCurrentDesc ? ` (${data.westJava.bmkgCurrentDesc})` : ''}
                  </span>
                )}
              </div>
            )}
            {(data.backupObservations?.activeLocalWarning || data.backupObservations?.metar || userReportedWet) && (
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                {userReportedWet && recentReport && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-[#7CE8FF]/55 bg-[#0C2634]/80 px-2.5 py-0.5 text-[10px] font-semibold text-[var(--rain-ice)]">
                    <CloudRain className="h-3 w-3 shrink-0" />
                    Live Check-in: {recentReport.observed === 'heavy' ? 'Heavy Rain' : recentReport.observed === 'rain' ? 'Raining' : 'Drizzle'} ({recentAgeMin === 0 ? 'just now' : `${recentAgeMin}m ago`})
                  </span>
                )}
                {data.backupObservations?.activeLocalWarning && (
                  <span
                    className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${
                      data.backupObservations.activeLocalWarning.matchLevel === 'inside_polygon'
                        ? 'border-[#FF6B8B]/55 bg-[#7F1D1D]/65 text-[#FFE4E6]'
                        : 'border-[#FBBF24]/45 bg-[#451A03]/65 text-[#FEF3C7]'
                    }`}
                    title={data.backupObservations.activeLocalWarning.description}
                  >
                    <AlertTriangle className="h-3 w-3 shrink-0" />
                    BMKG Live Warning: {data.backupObservations.activeLocalWarning.headline}
                  </span>
                )}
                {data.backupObservations?.metar && (
                  <span
                    className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono-num text-[9.5px] font-medium ${
                      data.backupObservations.metar.status === 'raining_now'
                        ? 'border-[#7CE8FF]/45 bg-[#0C2634]/70 text-[var(--rain-ice)]'
                        : data.backupObservations.metar.status === 'storm_vicinity'
                          ? 'border-[#FBBF24]/35 bg-[#2D1F08]/65 text-[var(--watch-amber)]'
                          : 'border-[var(--border-subtle)] bg-[#1A050C]/65 text-[var(--text-secondary)]'
                    }`}
                    title={data.backupObservations.metar.rawOb}
                  >
                    <RadioTower className="h-2.5 w-2.5 shrink-0" />
                    {data.backupObservations.metar.summary}
                  </span>
                )}
              </div>
            )}
          </div>

          <motion.div
            initial={{ scale: 0.9, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ duration: 0.45, ease: EASE_BACK_OUT }}
            className="flex items-center gap-2 rounded-full border border-[var(--border-strong)] bg-[#1B050C]/70 px-3 py-1.5 backdrop-blur-md"
          >
            <ShieldCheck className="h-3.5 w-3.5 text-[var(--ok-mint)]" />
            <span className="text-[11px] font-semibold text-[var(--text-primary)]">
              {data.backtest.activeSourcesCount} Sources
            </span>
            <span className="h-1 w-1 rounded-full bg-[var(--accent-warm)]" />
            <span className="font-mono-num text-[11px] font-semibold text-[var(--ok-mint)]">
              {trustBadgeMetric}
            </span>
          </motion.div>
        </div>

        {/* Center Temperature Showcase */}
        <div className="my-4 flex items-center justify-between gap-4">
          <div className="flex items-end gap-3">
            <AnimatedNumber
              value={convert(data.current.tempC)}
              decimals={0}
              suffix="°"
              className="font-display bg-gradient-to-b from-[#FFF7F3] via-[#FFE2D6] to-[#F3A68E] bg-clip-text text-[72px] font-semibold leading-none tracking-tighter text-transparent sm:text-[84px]"
            />
            <div className="mb-2 space-y-1">
              <div className="inline-flex items-center gap-1 rounded-full bg-[#1C060D]/55 px-2.5 py-0.5 text-xs font-medium text-[var(--text-secondary)]">
                <span>Feels</span>
                <AnimatedNumber
                  value={convert(data.current.feelsLikeC)}
                  suffix="°"
                  className="font-semibold text-[var(--text-primary)]"
                />
              </div>
              {today && (
                <div className="flex items-center gap-2 pl-1 text-xs font-medium text-[var(--text-secondary)]">
                  <span>H: {Math.round(convert(today.tempMaxC))}°</span>
                  <span className="text-[var(--text-muted)]">·</span>
                  <span>L: {Math.round(convert(today.tempMinC))}°</span>
                </div>
              )}
            </div>
          </div>

          <motion.div
            className="float-slow hidden sm:flex h-20 w-20 items-center justify-center rounded-3xl border border-[var(--border-subtle)] bg-[#20070E]/55 backdrop-blur-md"
            whileHover={{ scale: 1.06, rotate: 4 }}
            transition={{ duration: 0.25, ease: EASE_OUT_EXPO }}
          >
            <WeatherGlyph code={effectiveWeatherCode} size={56} />
          </motion.div>
        </div>

        {/* Pinpoint Rain Verdict Banner */}
        <motion.button
          type="button"
          onClick={onJumpToAlertHour}
          whileHover={{ scale: 1.012, y: -1 }}
          whileTap={{ scale: 0.985 }}
          transition={{ duration: 0.24, ease: EASE_OUT_EXPO }}
          className={`flex w-full items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-left backdrop-blur-md cursor-pointer ${
            isWillRain
              ? 'border-[#7CE8FF]/45 bg-[#0E2633]/65'
              : isLikely
                ? 'border-[#FF7A99]/45 bg-[#3B0C20]/65'
                : isWatch
                  ? 'border-[#FBBF24]/40 bg-[#2C1F08]/55'
                  : 'border-[var(--border-subtle)] bg-[#1A050C]/60'
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-black/25">
              {isWillRain && (
                <span className="radar-ping absolute inset-0 rounded-xl bg-[#7CE8FF]/30" />
              )}
              {isWillRain ? (
                <CloudRain className="h-4.5 w-4.5 text-[var(--rain-ice)]" />
              ) : isLikely ? (
                <CloudDrizzle className="h-4.5 w-4.5 text-[#FF9DB5]" />
              ) : isWatch ? (
                <Eye className="h-4.5 w-4.5 text-[var(--watch-amber)]" />
              ) : (
                <SunMedium className="h-4.5 w-4.5 text-[var(--accent-warm)]" />
              )}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span
                  className={`text-xs font-bold uppercase tracking-[0.12em] ${
                    isWillRain
                      ? 'text-[var(--rain-ice)]'
                      : isLikely
                        ? 'text-[#FF9DB5]'
                        : isWatch
                          ? 'text-[var(--watch-amber)]'
                          : 'text-[var(--ok-mint)]'
                  }`}
                >
                  {alertHeadline}
                </span>
                <span className="hidden sm:inline-flex items-center gap-1 rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-semibold text-[var(--text-primary)]">
                  <Sparkles className="h-2.5 w-2.5" />
                  {data.backtest.ensembleMemberCount > 0 ? `${data.backtest.ensembleMemberCount}-EPS` : 'Multi-Model'}
                </span>
              </div>
              <p className="truncate text-xs text-[var(--text-secondary)]">{alertSubline}</p>
            </div>
          </div>

          <span className="shrink-0 rounded-xl bg-white/10 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-primary)]">
            Inspect
          </span>
        </motion.button>
      </div>
    </InteractiveWidgetCard>
  );
};
