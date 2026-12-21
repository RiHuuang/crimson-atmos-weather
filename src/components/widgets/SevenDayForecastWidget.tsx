import React from 'react';
import { motion } from 'framer-motion';
import { CloudDrizzle, CloudRain, Check } from 'lucide-react';
import type { DailyConsensusPoint, FusedWeatherResponse } from '../../types/weather';
import { InteractiveWidgetCard } from '../motion/InteractiveWidgetCard';
import { WeatherGlyph } from '../motion/WeatherGlyph';
import { EASE_IN_OUT_QUINT, EASE_OUT_EXPO, type MotionFeelId } from '../../lib/motionPresets';

interface SevenDayForecastWidgetProps {
  data: FusedWeatherResponse;
  selectedDate: string;
  onSelectDay: (day: DailyConsensusPoint) => void;
  tempUnit: 'C' | 'F';
  motionFeel: MotionFeelId;
  spanClass?: string;
  onExpand?: () => void;
}

export const SevenDayForecastWidget: React.FC<SevenDayForecastWidgetProps> = ({
  data,
  selectedDate,
  onSelectDay,
  tempUnit,
  motionFeel,
  spanClass = 'md:col-span-2 lg:col-span-2',
  onExpand,
}) => {
  const convert = (c: number) => (tempUnit === 'F' ? (c * 9) / 5 + 32 : c);
  const weekMin = Math.min(...data.daily.map((d) => d.tempMinC));
  const weekMax = Math.max(...data.daily.map((d) => d.tempMaxC));
  const rangeSpan = Math.max(1, weekMax - weekMin);

  return (
    <InteractiveWidgetCard
      motionFeel={motionFeel}
      spanClass={spanClass}
      title="1-Week (7-Day) Multi-Model Outlook"
      badge="Click day"
      layoutId="widget-7day"
      onExpand={onExpand}
      testId="seven-day-widget"
    >
      <div className="flex flex-col gap-1.5">
        {data.daily.map((day, idx) => {
          const isSelected = day.date === selectedDate;
          const leftPct = ((day.tempMinC - weekMin) / rangeSpan) * 100;
          const widthPct = Math.max(10, ((day.tempMaxC - day.tempMinC) / rangeSpan) * 100);
          const isWillRain = day.rainVerdict === 'WILL_RAIN';
          const isLikely = day.rainVerdict === 'LIKELY_RAIN';
          const isWatch = day.rainVerdict === 'RAIN_WATCH';

          return (
            <motion.button
              key={day.date}
              type="button"
              onClick={() => onSelectDay(day)}
              initial={{ opacity: 0, x: -10 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.35, delay: idx * 0.04, ease: EASE_OUT_EXPO }}
              whileHover={{ x: 3 }}
              whileTap={{ scale: 0.99 }}
              className={`relative grid grid-cols-[78px_36px_1fr_auto] sm:grid-cols-[90px_40px_118px_1fr_auto] items-center gap-2.5 rounded-2xl border px-3 py-2 text-left transition-colors cursor-pointer ${
                isSelected
                  ? 'border-[var(--border-strong)] bg-gradient-to-r from-[var(--maroon-primary)]/75 to-[#2D0914]/85'
                  : 'border-transparent bg-white/[0.025] hover:border-[var(--border-subtle)] hover:bg-white/[0.055]'
              }`}
            >
              {isSelected && (
                <motion.div
                  layoutId="selected-day-pill"
                  transition={{ duration: 0.32, ease: EASE_IN_OUT_QUINT }}
                  className="pointer-events-none absolute inset-y-2 left-0 w-1 rounded-r-full bg-[var(--accent-warm)]"
                />
              )}

              {/* Day Label */}
              <div className="min-w-0 pl-1">
                <div className="truncate text-xs font-bold text-[var(--text-primary)]">
                  {day.dayLabel}
                </div>
                <div className="text-[10px] text-[var(--text-muted)]">{day.shortDate}</div>
              </div>

              {/* Animated Weather Glyph */}
              <div className="flex justify-center">
                <WeatherGlyph code={day.weatherCode} size={28} />
              </div>

              {/* Rain Verdict Chip (desktop) */}
              <div className="hidden sm:flex items-center">
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                    isWillRain
                      ? 'bg-[#7CE8FF]/18 text-[var(--rain-ice)]'
                      : isLikely
                        ? 'bg-[#FF7A99]/18 text-[#FF9DB5]'
                        : isWatch
                          ? 'bg-[#FBBF24]/18 text-[var(--watch-amber)]'
                          : 'bg-[#5EF2B6]/12 text-[var(--ok-mint)]'
                  }`}
                >
                  {isWillRain ? (
                    <CloudRain className="h-2.5 w-2.5" />
                  ) : isLikely ? (
                    <CloudDrizzle className="h-2.5 w-2.5" />
                  ) : (
                    <Check className="h-2.5 w-2.5" />
                  )}
                  <span className="font-mono-num">
                    {isWillRain || isLikely
                      ? `${day.peakRainHour} · ${day.maxRainProb}%`
                      : `${day.maxRainProb}%`}
                  </span>
                </span>
              </div>

              {/* Thermal Gradient Range Bar */}
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-7 text-right font-mono-num text-[11px] text-[var(--text-secondary)]">
                  {Math.round(convert(day.tempMinC))}°
                </span>
                <div className="relative h-2 flex-1 overflow-hidden rounded-full bg-[#16040A]/85">
                  <motion.div
                    initial={{ scaleX: 0 }}
                    animate={{ scaleX: 1 }}
                    transition={{ duration: 0.55, delay: 0.08 + idx * 0.04, ease: EASE_OUT_EXPO }}
                    style={{
                      left: `${leftPct}%`,
                      width: `${widthPct}%`,
                      transformOrigin: 'left',
                    }}
                    className="absolute inset-y-0 rounded-full bg-gradient-to-r from-[#800020] via-[#D9385A] to-[#F3A68E] shadow-[0_0_10px_rgba(243,166,142,0.35)]"
                  />
                </div>
                <span className="w-7 font-mono-num text-[11px] font-bold text-[var(--text-primary)]">
                  {Math.round(convert(day.tempMaxC))}°
                </span>
              </div>

              {/* Consensus count */}
              <span className="font-mono-num text-[10px] text-[var(--text-muted)]">
                {day.agreeingSourcesCount}/{day.totalSourcesCount}
              </span>
            </motion.button>
          );
        })}
      </div>
    </InteractiveWidgetCard>
  );
};
