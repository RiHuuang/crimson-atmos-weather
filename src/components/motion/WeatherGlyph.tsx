import React from 'react';
import { motion } from 'framer-motion';
import { describeWmoCode } from '../../lib/weatherUtils';
import { EASE_IN_OUT_QUINT } from '../../lib/motionPresets';

interface WeatherGlyphProps {
  code: number;
  size?: number;
  className?: string;
}

export const WeatherGlyph: React.FC<WeatherGlyphProps> = ({ code, size = 28, className = '' }) => {
  const { kind } = describeWmoCode(code);

  if (kind === 'clear') {
    return (
      <svg width={size} height={size} viewBox="0 0 36 36" fill="none" className={className}>
        <motion.circle
          cx="18"
          cy="18"
          r="7.5"
          fill="url(#sunGrad)"
          animate={{ scale: [1, 1.07, 1] }}
          transition={{ duration: 3.6, repeat: Infinity, ease: EASE_IN_OUT_QUINT }}
          style={{ transformOrigin: '18px 18px' }}
        />
        {[0, 45, 90, 135, 180, 225, 270, 315].map((deg) => (
          <motion.line
            key={deg}
            x1="18"
            y1="4"
            x2="18"
            y2="7.2"
            stroke="#F3A68E"
            strokeWidth="2"
            strokeLinecap="round"
            transform={`rotate(${deg} 18 18)`}
            animate={{ opacity: [0.55, 1, 0.55] }}
            transition={{ duration: 2.8, repeat: Infinity, delay: (deg / 360) * 1.4 }}
          />
        ))}
        <defs>
          <radialGradient id="sunGrad" cx="35%" cy="35%" r="70%">
            <stop offset="0%" stopColor="#FFE8D6" />
            <stop offset="100%" stopColor="#F38D6B" />
          </radialGradient>
        </defs>
      </svg>
    );
  }

  if (kind === 'rain' || kind === 'heavy-rain') {
    const drops = kind === 'heavy-rain' ? [11, 16, 21, 25] : [13, 18, 23];
    return (
      <svg width={size} height={size} viewBox="0 0 36 36" fill="none" className={className}>
        <path
          d="M9.5 21.5h17.2a4.8 4.8 0 0 0 .6-9.56A6.5 6.5 0 0 0 14.8 10a5.2 5.2 0 0 0-5.3 5.2 4.3 4.3 0 0 0 0 6.3Z"
          fill="url(#cloudGradRain)"
          stroke="rgba(243,166,142,0.35)"
          strokeWidth="0.9"
        />
        {drops.map((x, idx) => (
          <motion.line
            key={x}
            x1={x}
            y1="23.5"
            x2={x - 1.8}
            y2="29"
            stroke="#7CE8FF"
            strokeWidth="1.9"
            strokeLinecap="round"
            animate={{ y: [0, 3.2, 0], opacity: [0.35, 1, 0.35] }}
            transition={{ duration: 1.15, repeat: Infinity, delay: idx * 0.2 }}
          />
        ))}
        <defs>
          <linearGradient id="cloudGradRain" x1="8" y1="7" x2="28" y2="23">
            <stop offset="0%" stopColor="#F7DDE4" />
            <stop offset="100%" stopColor="#9A6876" />
          </linearGradient>
        </defs>
      </svg>
    );
  }

  if (kind === 'storm') {
    return (
      <svg width={size} height={size} viewBox="0 0 36 36" fill="none" className={className}>
        <path
          d="M9 20.5h17.8a4.6 4.6 0 0 0 .4-9.15A6.5 6.5 0 0 0 14.6 9.5a5 5 0 0 0-5.6 5 4 4 0 0 0 0 6Z"
          fill="url(#cloudStorm)"
          stroke="rgba(255,140,165,0.45)"
          strokeWidth="0.9"
        />
        <motion.path
          d="M19.5 19.5l-3.8 6.8h3.4l-1.4 5.2 4.9-7.4h-3.4l1.8-4.6Z"
          fill="#FFE082"
          animate={{ opacity: [0.55, 1, 0.4, 1] }}
          transition={{ duration: 1.8, repeat: Infinity }}
        />
        <defs>
          <linearGradient id="cloudStorm" x1="8" y1="6" x2="28" y2="22">
            <stop offset="0%" stopColor="#D78FA0" />
            <stop offset="100%" stopColor="#5D2234" />
          </linearGradient>
        </defs>
      </svg>
    );
  }

  if (kind === 'partly') {
    return (
      <svg width={size} height={size} viewBox="0 0 36 36" fill="none" className={className}>
        <motion.circle
          cx="22"
          cy="13"
          r="5.2"
          fill="#F3A68E"
          animate={{ scale: [1, 1.08, 1] }}
          transition={{ duration: 4, repeat: Infinity, ease: EASE_IN_OUT_QUINT }}
          style={{ transformOrigin: '22px 13px' }}
        />
        <path
          d="M8.5 24h16.5a4.4 4.4 0 0 0 .4-8.76 5.9 5.9 0 0 0-11.2-1.4 4.5 4.5 0 0 0-5.7 4.35A3.6 3.6 0 0 0 8.5 24Z"
          fill="url(#cloudPartly)"
          stroke="rgba(255,243,238,0.28)"
          strokeWidth="0.9"
        />
        <defs>
          <linearGradient id="cloudPartly" x1="8" y1="12" x2="26" y2="25">
            <stop offset="0%" stopColor="#FFF0EA" />
            <stop offset="100%" stopColor="#B88E99" />
          </linearGradient>
        </defs>
      </svg>
    );
  }

  if (kind === 'snow') {
    return (
      <svg width={size} height={size} viewBox="0 0 36 36" fill="none" className={className}>
        <path
          d="M9.5 21.5h17.2a4.8 4.8 0 0 0 .6-9.56A6.5 6.5 0 0 0 14.8 10a5.2 5.2 0 0 0-5.3 5.2 4.3 4.3 0 0 0 0 6.3Z"
          fill="#E8D7DC"
        />
        {[12.5, 18, 23.5].map((cx, i) => (
          <motion.circle
            key={cx}
            cx={cx}
            cy="26"
            r="1.7"
            fill="#FFFFFF"
            animate={{ y: [0, 3.5, 0], opacity: [0.4, 1, 0.4] }}
            transition={{ duration: 1.9, repeat: Infinity, delay: i * 0.3 }}
          />
        ))}
      </svg>
    );
  }

  return (
    <svg width={size} height={size} viewBox="0 0 36 36" fill="none" className={className}>
      <path
        d="M8.5 23.5h18a4.7 4.7 0 0 0 .5-9.36 6.2 6.2 0 0 0-12-1.2 4.8 4.8 0 0 0-6.5 4.46 3.7 3.7 0 0 0 0 6.1Z"
        fill="url(#cloudMuted)"
        stroke="rgba(243,166,142,0.22)"
        strokeWidth="0.9"
      />
      <defs>
        <linearGradient id="cloudMuted" x1="8" y1="10" x2="27" y2="25">
          <stop offset="0%" stopColor="#EAD2D8" />
          <stop offset="100%" stopColor="#8E6270" />
        </linearGradient>
      </defs>
    </svg>
  );
};
