import React from 'react';
import { motion } from 'framer-motion';
import type { FusedWeatherResponse } from '../../types/weather';
import { InteractiveWidgetCard } from '../motion/InteractiveWidgetCard';
import { AnimatedNumber } from '../motion/AnimatedNumber';
import { beaufortLabel, compassLabel } from '../../lib/weatherUtils';
import type { MotionFeelId } from '../../lib/motionPresets';

interface WindCompassWidgetProps {
  data: FusedWeatherResponse;
  windUnit: 'kmh' | 'mph';
  motionFeel: MotionFeelId;
  spanClass?: string;
  onExpand?: () => void;
}

export const WindCompassWidget: React.FC<WindCompassWidgetProps> = ({
  data,
  windUnit,
  motionFeel,
  spanClass = 'col-span-1',
  onExpand,
}) => {
  const factor = windUnit === 'mph' ? 0.621371 : 1;
  const speed = data.current.windKmh * factor;
  const gusts = data.current.windGustKmh * factor;
  const unitLabel = windUnit === 'mph' ? 'mph' : 'km/h';

  return (
    <InteractiveWidgetCard
      motionFeel={motionFeel}
      spanClass={spanClass}
      title="Wind Compass"
      badge={compassLabel(data.current.windDir)}
      layoutId="widget-wind"
      onExpand={onExpand}
      testId="wind-widget"
    >
      <div className="flex flex-col items-center justify-between gap-2 pt-1">
        <div className="relative h-28 w-28">
          <svg viewBox="0 0 120 120" className="h-full w-full">
            <circle
              cx="60"
              cy="60"
              r="50"
              fill="rgba(20,5,10,0.55)"
              stroke="rgba(243,166,142,0.2)"
              strokeWidth="1.5"
            />
            {Array.from({ length: 24 }).map((_, i) => {
              const deg = i * 15;
              const isMajor = deg % 90 === 0;
              return (
                <line
                  key={deg}
                  x1="60"
                  y1={isMajor ? 13 : 16}
                  x2="60"
                  y2={21}
                  stroke={isMajor ? '#F3A68E' : 'rgba(201,164,174,0.35)'}
                  strokeWidth={isMajor ? 2 : 1}
                  transform={`rotate(${deg} 60 60)`}
                />
              );
            })}
            <text x="60" y="31" textAnchor="middle" fill="#F3A68E" fontSize="9" fontWeight="700">
              N
            </text>
            <text x="60" y="96" textAnchor="middle" fill="#98737F" fontSize="8">
              S
            </text>
            <text x="93" y="63" textAnchor="middle" fill="#98737F" fontSize="8">
              E
            </text>
            <text x="27" y="63" textAnchor="middle" fill="#98737F" fontSize="8">
              W
            </text>
            <motion.g
              animate={{ rotate: data.current.windDir }}
              transition={{ type: 'spring', stiffness: 110, damping: 14, mass: 0.9 }}
              style={{ transformOrigin: '60px 60px' }}
            >
              <polygon points="60,24 65,60 60,54 55,60" fill="#F3A68E" />
              <polygon points="60,92 64,60 60,65 56,60" fill="#800020" />
              <circle cx="60" cy="60" r="4" fill="#FFF3EE" />
            </motion.g>
          </svg>
        </div>

        <div className="text-center">
          <div className="flex items-baseline justify-center gap-1">
            <AnimatedNumber
              value={speed}
              decimals={0}
              className="font-display text-2xl font-bold text-[var(--text-primary)]"
            />
            <span className="text-xs text-[var(--text-secondary)]">{unitLabel}</span>
          </div>
          <p className="text-[11px] text-[var(--text-muted)]">
            {beaufortLabel(data.current.windKmh)} · Gusts {Math.round(gusts)}
          </p>
        </div>
      </div>
    </InteractiveWidgetCard>
  );
};
