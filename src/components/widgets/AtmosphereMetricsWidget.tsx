import React from 'react';
import { motion } from 'framer-motion';
import { Droplets, Gauge, TrendingDown, TrendingUp, Minus } from 'lucide-react';
import type { FusedWeatherResponse } from '../../types/weather';
import { InteractiveWidgetCard } from '../motion/InteractiveWidgetCard';
import { AnimatedNumber } from '../motion/AnimatedNumber';
import { EASE_OUT_EXPO, type MotionFeelId } from '../../lib/motionPresets';

interface AtmosphereMetricsWidgetProps {
  data: FusedWeatherResponse;
  tempUnit: 'C' | 'F';
  motionFeel: MotionFeelId;
  spanClass?: string;
  onExpand?: () => void;
}

export const AtmosphereMetricsWidget: React.FC<AtmosphereMetricsWidgetProps> = ({
  data,
  tempUnit,
  motionFeel,
  spanClass = 'col-span-1',
  onExpand,
}) => {
  const dew = tempUnit === 'F' ? (data.current.dewPointC * 9) / 5 + 32 : data.current.dewPointC;
  const pressSlice = data.hourly.slice(0, 24).map((h) => h.pressureHpa);
  const pMin = Math.min(...pressSlice);
  const pMax = Math.max(...pressSlice);
  const pRange = Math.max(2, pMax - pMin);
  const sparkPoints = pressSlice
    .map((p, i) => {
      const x = (i / Math.max(1, pressSlice.length - 1)) * 140;
      const y = 34 - ((p - pMin) / pRange) * 26;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  const trend = data.current.pressureTrend;

  return (
    <InteractiveWidgetCard
      motionFeel={motionFeel}
      spanClass={spanClass}
      title="Humidity & Pressure"
      badge={trend}
      layoutId="widget-atmo"
      onExpand={onExpand}
      testId="atmosphere-widget"
    >
      <div className="flex flex-col justify-between gap-3 pt-1">
        <div className="flex items-center justify-between">
          <div>
            <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-secondary)]">
              <Droplets className="h-3.5 w-3.5 text-[var(--rain-ice)]" />
              Humidity
            </div>
            <AnimatedNumber
              value={data.current.humidity}
              suffix="%"
              className="font-display text-3xl font-bold text-[var(--text-primary)]"
            />
            <p className="text-[10px] text-[var(--text-muted)]">
              Dew point {Math.round(dew)}° · Cloud {data.current.cloudCover}%
            </p>
          </div>
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-[var(--border-subtle)] bg-[#1A050C]/65">
            <Gauge className="h-6 w-6 text-[var(--accent-warm)]" />
          </div>
        </div>

        <div className="rounded-2xl border border-[var(--border-subtle)] bg-[#19050B]/55 p-2.5">
          <div className="mb-1 flex items-center justify-between text-[11px]">
            <span className="font-mono-num font-semibold text-[var(--text-primary)]">
              {data.current.pressureHpa.toFixed(0)} hPa
            </span>
            <span className="inline-flex items-center gap-1 text-[10px] capitalize text-[var(--accent-warm)]">
              {trend === 'rising' ? (
                <TrendingUp className="h-3 w-3" />
              ) : trend === 'falling' ? (
                <TrendingDown className="h-3 w-3" />
              ) : (
                <Minus className="h-3 w-3" />
              )}
              {trend}
            </span>
          </div>
          <svg viewBox="0 0 140 38" className="h-9 w-full">
            <motion.polyline
              fill="none"
              stroke="url(#pressGrad)"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              points={sparkPoints}
              initial={{ pathLength: 0, opacity: 0 }}
              animate={{ pathLength: 1, opacity: 1 }}
              transition={{ duration: 0.9, ease: EASE_OUT_EXPO }}
            />
            <defs>
              <linearGradient id="pressGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#800020" />
                <stop offset="50%" stopColor="#D9385A" />
                <stop offset="100%" stopColor="#F3A68E" />
              </linearGradient>
            </defs>
          </svg>
        </div>
      </div>
    </InteractiveWidgetCard>
  );
};
