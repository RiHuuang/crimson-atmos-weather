import React from 'react';
import { motion } from 'framer-motion';
import type { FusedWeatherResponse } from '../../types/weather';
import { InteractiveWidgetCard } from '../motion/InteractiveWidgetCard';
import { aqiLabel, uvLabel } from '../../lib/weatherUtils';
import { EASE_OUT_EXPO, type MotionFeelId } from '../../lib/motionPresets';

interface AirQualityUvWidgetProps {
  data: FusedWeatherResponse;
  motionFeel: MotionFeelId;
  spanClass?: string;
  onExpand?: () => void;
}

const SemiGauge: React.FC<{
  ratio: number;
  valueText: string;
  title: string;
  subtitle: string;
  color: string;
}> = ({ ratio, valueText, title, subtitle, color }) => {
  const clamped = Math.max(0, Math.min(1, ratio));
  const arcLen = 110;
  return (
    <div className="flex flex-col items-center rounded-2xl border border-[var(--border-subtle)] bg-[#19050B]/55 px-2 py-2.5">
      <svg viewBox="0 0 90 52" className="h-12 w-20">
        <path
          d="M 10 44 A 35 35 0 0 1 80 44"
          fill="none"
          stroke="rgba(255,255,255,0.09)"
          strokeWidth="6.5"
          strokeLinecap="round"
        />
        <motion.path
          d="M 10 44 A 35 35 0 0 1 80 44"
          fill="none"
          stroke={color}
          strokeWidth="6.5"
          strokeLinecap="round"
          strokeDasharray={arcLen}
          initial={{ strokeDashoffset: arcLen }}
          animate={{ strokeDashoffset: arcLen * (1 - clamped) }}
          transition={{ duration: 0.85, ease: EASE_OUT_EXPO }}
        />
        <text
          x="45"
          y="41"
          textAnchor="middle"
          fill="#FFF3EE"
          fontSize="16"
          fontWeight="700"
          className="font-mono-num"
        >
          {valueText}
        </text>
      </svg>
      <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
        {title}
      </span>
      <span className="text-[10px] text-[var(--text-muted)]">{subtitle}</span>
    </div>
  );
};

export const AirQualityUvWidget: React.FC<AirQualityUvWidgetProps> = ({
  data,
  motionFeel,
  spanClass = 'col-span-1',
  onExpand,
}) => {
  const aqi = data.current.aqi;
  const aqiMeta = aqiLabel(aqi);
  const uv = data.current.uvIndex;

  return (
    <InteractiveWidgetCard
      motionFeel={motionFeel}
      spanClass={spanClass}
      title="Air Quality & UV"
      badge={aqiMeta.text}
      layoutId="widget-aqi"
      onExpand={onExpand}
      testId="aqi-uv-widget"
    >
      <div className="flex flex-col justify-between gap-2.5 pt-1">
        <div className="grid grid-cols-2 gap-2">
          <SemiGauge
            ratio={(aqi ?? 40) / 200}
            valueText={aqi != null ? String(aqi) : '--'}
            title="US AQI"
            subtitle={aqiMeta.text}
            color={aqiMeta.tone === 'good' ? '#5EF2B6' : aqiMeta.tone === 'mod' ? '#F3A68E' : '#FBBF24'}
          />
          <SemiGauge
            ratio={uv / 11}
            valueText={uv.toFixed(1)}
            title="UV Index"
            subtitle={uvLabel(uv)}
            color={uv >= 8 ? '#D9385A' : uv >= 5 ? '#F3A68E' : '#7CE8FF'}
          />
        </div>

        <div className="flex items-center justify-between rounded-xl bg-white/[0.04] px-3 py-1.5 text-[10px] text-[var(--text-secondary)]">
          <span>PM2.5: {data.current.pm25 != null ? `${data.current.pm25} µg` : '—'}</span>
          <span>PM10: {data.current.pm10 != null ? `${data.current.pm10} µg` : '—'}</span>
        </div>
      </div>
    </InteractiveWidgetCard>
  );
};
