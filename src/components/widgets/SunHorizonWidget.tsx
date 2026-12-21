import React from 'react';
import { motion } from 'framer-motion';
import { Sunrise, Sunset } from 'lucide-react';
import type { FusedWeatherResponse } from '../../types/weather';
import { InteractiveWidgetCard } from '../motion/InteractiveWidgetCard';
import { formatCityClock, minutesFromClock } from '../../lib/weatherUtils';
import { EASE_OUT_EXPO, type MotionFeelId } from '../../lib/motionPresets';

interface SunHorizonWidgetProps {
  data: FusedWeatherResponse;
  motionFeel: MotionFeelId;
  spanClass?: string;
  onExpand?: () => void;
}

export const SunHorizonWidget: React.FC<SunHorizonWidgetProps> = ({
  data,
  motionFeel,
  spanClass = 'col-span-1',
  onExpand,
}) => {
  const today = data.daily[0];
  const sunrise = today?.sunrise ?? '06:00';
  const sunset = today?.sunset ?? '18:00';
  const nowClock = formatCityClock(data.location.utcOffsetSeconds);

  const riseMin = minutesFromClock(sunrise);
  const setMin = minutesFromClock(sunset);
  const nowMin = minutesFromClock(nowClock);
  const totalDay = Math.max(60, setMin - riseMin);
  const t = Math.max(0, Math.min(1, (nowMin - riseMin) / totalDay));

  // Quadratic bezier sun position along horizon arc: P0(14,66), P1(90,-8), P2(166,66)
  const p0 = { x: 14, y: 66 };
  const p1 = { x: 90, y: -4 };
  const p2 = { x: 166, y: 66 };
  const sunX = (1 - t) * (1 - t) * p0.x + 2 * (1 - t) * t * p1.x + t * t * p2.x;
  const sunY = (1 - t) * (1 - t) * p0.y + 2 * (1 - t) * t * p1.y + t * t * p2.y;

  const hrsLeft = Math.max(0, Math.round((setMin - nowMin) / 60));
  const minsLeft = Math.max(0, (setMin - nowMin) % 60);

  return (
    <InteractiveWidgetCard
      motionFeel={motionFeel}
      spanClass={spanClass}
      title="Solar Horizon"
      badge={nowMin >= riseMin && nowMin <= setMin ? `${hrsLeft}h ${minsLeft}m left` : 'Night'}
      layoutId="widget-sun"
      onExpand={onExpand}
      testId="sun-horizon-widget"
    >
      <div className="flex flex-col justify-between gap-2 pt-2">
        <svg viewBox="0 0 180 80" className="h-[88px] w-full">
          <defs>
            <linearGradient id="sunArcGrad" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#800020" />
              <stop offset="50%" stopColor="#F3A68E" />
              <stop offset="100%" stopColor="#D9385A" />
            </linearGradient>
          </defs>
          {/* Horizon line */}
          <line x1="8" y1="66" x2="172" y2="66" stroke="rgba(243,166,142,0.22)" strokeDasharray="3 4" />
          {/* Background arc */}
          <path
            d="M 14 66 Q 90 -4 166 66"
            fill="none"
            stroke="rgba(255,255,255,0.09)"
            strokeWidth="2.5"
            strokeLinecap="round"
          />
          {/* Progress arc */}
          <motion.path
            d="M 14 66 Q 90 -4 166 66"
            fill="none"
            stroke="url(#sunArcGrad)"
            strokeWidth="3"
            strokeLinecap="round"
            initial={{ pathLength: 0 }}
            animate={{ pathLength: t }}
            transition={{ duration: 0.9, ease: EASE_OUT_EXPO }}
          />
          {/* Sun Orb */}
          <motion.circle
            cx={sunX}
            cy={sunY}
            r="10"
            fill="rgba(243,166,142,0.22)"
            initial={{ scale: 0 }}
            animate={{ scale: [1, 1.2, 1] }}
            transition={{ duration: 3.2, repeat: Infinity }}
          />
          <circle cx={sunX} cy={sunY} r="5.5" fill="#FFE7D6" stroke="#D9385A" strokeWidth="1.5" />
        </svg>

        <div className="flex items-center justify-between text-[11px]">
          <div className="flex items-center gap-1.5 text-[var(--text-secondary)]">
            <Sunrise className="h-3.5 w-3.5 text-[var(--accent-warm)]" />
            <span className="font-mono-num">{sunrise}</span>
          </div>
          <span className="text-[10px] text-[var(--text-muted)]">
            {Math.round(totalDay / 60)}h daylight
          </span>
          <div className="flex items-center gap-1.5 text-[var(--text-secondary)]">
            <span className="font-mono-num">{sunset}</span>
            <Sunset className="h-3.5 w-3.5 text-[var(--accent-glow)]" />
          </div>
        </div>
      </div>
    </InteractiveWidgetCard>
  );
};
