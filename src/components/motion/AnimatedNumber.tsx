import React, { useEffect, useRef, useState } from 'react';
import { animate, useMotionValue } from 'framer-motion';
import { EASE_OUT_EXPO } from '../../lib/motionPresets';

interface AnimatedNumberProps {
  value: number;
  decimals?: number;
  prefix?: string;
  suffix?: string;
  className?: string;
  duration?: number;
}

export const AnimatedNumber: React.FC<AnimatedNumberProps> = ({
  value,
  decimals = 0,
  prefix = '',
  suffix = '',
  className = '',
  duration = 0.65,
}) => {
  const mv = useMotionValue(value);
  const [display, setDisplay] = useState(() => value.toFixed(decimals));
  const prevRef = useRef(value);

  useEffect(() => {
    const start = prevRef.current;
    prevRef.current = value;
    mv.set(start);
    const controls = animate(mv, value, {
      duration,
      ease: EASE_OUT_EXPO,
      onUpdate: (latest) => {
        setDisplay(latest.toFixed(decimals));
      },
    });
    return () => controls.stop();
  }, [value, decimals, duration, mv]);

  return (
    <span className={`tabular-nums ${className}`}>
      {prefix}
      {display}
      {suffix}
    </span>
  );
};
