import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { AlertTriangle, CloudDrizzle, CloudRain, Eye, MapPin, SunMedium } from 'lucide-react';
import type { FusedWeatherResponse } from '../../types/weather';
import type { LocalVerificationStats } from '../../lib/groundTruthKalman';
import { buildSimpleHeroAlert } from '../../lib/rainSummary';
import { AnimatedNumber } from '../motion/AnimatedNumber';
import { AtmosphericCanvas } from '../motion/AtmosphericCanvas';
import { InteractiveWidgetCard } from '../motion/InteractiveWidgetCard';
import { WeatherGlyph } from '../motion/WeatherGlyph';
import { describeWmoCode, formatCityClock } from '../../lib/weatherUtils';
import { EASE_OUT_EXPO, type MotionFeelId } from '../../lib/motionPresets';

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
  const heroAlert = buildSimpleHeroAlert(data.nextRainAlert, localStats);

  const isWillRain = heroAlert.tone === 'rain';
  const isLikely = heroAlert.tone === 'likely';
  const isWatch = heroAlert.tone === 'possible';
  const activeSevereWarning =
    data.backupObservations?.activeLocalWarning?.matchLevel === 'inside_polygon'
      ? data.backupObservations.activeLocalWarning
      : null;

  return (
    <InteractiveWidgetCard
      motionFeel={motionFeel}
      spanClass={spanClass}
      active
      layoutId="widget-hero"
      onExpand={onExpand}
      testId="hero-weather-widget"
      className="min-h-[268px] p-0"
    >
      <AtmosphericCanvas weatherCode={effectiveWeatherCode} isDay={data.current.isDay} />

      <div className="relative z-10 flex h-full flex-col justify-between p-5 sm:p-6">
        {/* Clean Location Header */}
        <div className="flex flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2 text-[var(--accent-warm)]">
            <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="font-mono-num text-xs font-medium text-[var(--text-secondary)]">
              {clock}
            </span>
            {data.location.source === 'gps' && (
              <span className="inline-flex items-center gap-1 rounded-full bg-[#5EF2B6]/12 px-2 py-0.5 text-[10px] font-semibold text-[var(--ok-mint)]">
                <span className="h-1.5 w-1.5 rounded-full bg-[var(--ok-mint)]" aria-hidden="true" />
                Current location
              </span>
            )}
          </div>

          <h1 className="font-display text-2xl font-bold tracking-tight text-[var(--text-primary)] sm:text-3xl">
            {data.location.name}
          </h1>
          <p className="text-sm font-medium text-[var(--text-secondary)]">
            {wmo.label}
            {data.location.admin1 ? ` · ${data.location.admin1}` : ''}
          </p>

          {activeSevereWarning && (
            <div className="mt-1.5 inline-flex w-fit items-center gap-1.5 rounded-full border border-[#FF6B8B]/55 bg-[#7F1D1D]/70 px-3 py-1 text-[11px] font-semibold text-[#FFE4E6]">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Weather advisory: {activeSevereWarning.event}</span>
            </div>
          )}
        </div>

        {/* Center Temperature Showcase */}
        <div className="my-4 flex items-center justify-between gap-3">
          <div className="flex items-end gap-3 min-w-0">
            <AnimatedNumber
              value={convert(data.current.tempC)}
              decimals={0}
              suffix="°"
              className="font-display shrink-0 bg-gradient-to-b from-[#FFF7F3] via-[#FFE2D6] to-[#F3A68E] bg-clip-text text-[64px] font-semibold leading-none tracking-tighter text-transparent sm:text-[80px]"
            />
            <div className="mb-1.5 flex flex-col gap-1 min-w-0">
              <div className="inline-flex w-fit items-center gap-1 whitespace-nowrap rounded-full bg-[#1C060D]/65 px-2.5 py-0.5 text-xs font-medium text-[var(--text-secondary)]">
                <span>Feels</span>
                <AnimatedNumber
                  value={convert(data.current.feelsLikeC)}
                  suffix="°"
                  className="font-semibold text-[var(--text-primary)]"
                />
              </div>
              {today && (
                <div className="flex items-center gap-1.5 whitespace-nowrap pl-1 text-xs font-medium text-[var(--text-secondary)]">
                  <span>H {Math.round(convert(today.tempMaxC))}°</span>
                  <span className="text-[var(--text-muted)]">·</span>
                  <span>L {Math.round(convert(today.tempMinC))}°</span>
                </div>
              )}
            </div>
          </div>

          <motion.div
            className="float-slow flex h-16 w-16 sm:h-20 sm:w-20 items-center justify-center rounded-3xl border border-[var(--border-subtle)] bg-[#20070E]/55 backdrop-blur-md"
            whileHover={{ scale: 1.05 }}
            transition={{ duration: 0.25, ease: EASE_OUT_EXPO }}
            aria-hidden="true"
          >
            <WeatherGlyph code={effectiveWeatherCode} size={50} />
          </motion.div>
        </div>

        {/* Plain-Language Next Rain Window Banner */}
        <motion.button
          type="button"
          onClick={onJumpToAlertHour}
          whileHover={{ scale: 1.01, y: -1 }}
          whileTap={{ scale: 0.985 }}
          transition={{ duration: 0.22, ease: EASE_OUT_EXPO }}
          className={`flex min-h-[56px] w-full items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-left backdrop-blur-md cursor-pointer ${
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
                <span className="radar-ping absolute inset-0 rounded-xl bg-[#7CE8FF]/30" aria-hidden="true" />
              )}
              {isWillRain ? (
                <CloudRain className="h-4.5 w-4.5 text-[var(--rain-ice)]" aria-hidden="true" />
              ) : isLikely ? (
                <CloudDrizzle className="h-4.5 w-4.5 text-[#FF9DB5]" aria-hidden="true" />
              ) : isWatch ? (
                <Eye className="h-4.5 w-4.5 text-[var(--watch-amber)]" aria-hidden="true" />
              ) : (
                <SunMedium className="h-4.5 w-4.5 text-[var(--accent-warm)]" aria-hidden="true" />
              )}
            </div>
            <div className="min-w-0">
              <div
                className={`text-sm font-bold tracking-tight ${
                  isWillRain
                    ? 'text-[var(--rain-ice)]'
                    : isLikely
                      ? 'text-[#FF9DB5]'
                      : isWatch
                        ? 'text-[var(--watch-amber)]'
                        : 'text-[var(--ok-mint)]'
                }`}
              >
                {heroAlert.headline}
              </div>
              <p className="truncate text-xs text-[var(--text-secondary)]">
                {heroAlert.subline}
              </p>
            </div>
          </div>

          <span className="shrink-0 rounded-xl bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-[var(--text-primary)]">
            Hourly
          </span>
        </motion.button>
      </div>
    </InteractiveWidgetCard>
  );
};
