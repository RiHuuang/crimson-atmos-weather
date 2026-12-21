import React, { useRef, useState } from 'react';
import { motion, useMotionTemplate, useMotionValue, useSpring } from 'framer-motion';
import { Maximize2 } from 'lucide-react';
import { EASE_OUT_EXPO, MOTION_PRESETS, type MotionFeelId } from '../../lib/motionPresets';

interface InteractiveWidgetCardProps {
  children: React.ReactNode;
  className?: string;
  spanClass?: string;
  title?: string;
  badge?: string;
  layoutId?: string;
  motionFeel: MotionFeelId;
  active?: boolean;
  onExpand?: () => void;
  testId?: string;
}

export const InteractiveWidgetCard: React.FC<InteractiveWidgetCardProps> = ({
  children,
  className = '',
  spanClass = 'col-span-1',
  title,
  badge,
  layoutId,
  motionFeel,
  active = false,
  onExpand,
  testId,
}) => {
  const cardRef = useRef<HTMLDivElement | null>(null);
  const [hovered, setHovered] = useState(false);

  const rotateX = useMotionValue(0);
  const rotateY = useMotionValue(0);
  const spotX = useMotionValue(50);
  const spotY = useMotionValue(50);

  const smoothRX = useSpring(rotateX, { stiffness: 260, damping: 24, mass: 0.7 });
  const smoothRY = useSpring(rotateY, { stiffness: 260, damping: 24, mass: 0.7 });
  const smoothSpotX = useSpring(spotX, { stiffness: 220, damping: 26 });
  const smoothSpotY = useSpring(spotY, { stiffness: 220, damping: 26 });

  const spotlightBg = useMotionTemplate`radial-gradient(380px circle at ${smoothSpotX}% ${smoothSpotY}%, rgba(243, 166, 142, 0.16), rgba(217, 56, 90, 0.06) 35%, transparent 70%)`;

  const handleMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const el = cardRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    rotateX.set((0.5 - py) * 6);
    rotateY.set((px - 0.5) * 6);
    spotX.set(px * 100);
    spotY.set(py * 100);
  };

  const handleLeave = () => {
    setHovered(false);
    rotateX.set(0);
    rotateY.set(0);
  };

  const transition = MOTION_PRESETS[motionFeel].transition;

  return (
    <motion.div
      ref={cardRef}
      layout
      layoutId={layoutId}
      data-testid={testId}
      onMouseEnter={() => setHovered(true)}
      onMouseMove={handleMove}
      onMouseLeave={handleLeave}
      initial={{ opacity: 0, y: 18, scale: 0.965 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={transition}
      style={{
        rotateX: smoothRX,
        rotateY: smoothRY,
        transformPerspective: 1100,
      }}
      className={`group relative overflow-hidden rounded-[28px] p-5 ${
        active ? 'maroon-glass-active' : 'maroon-glass'
      } ${spanClass} ${className}`}
    >
      {/* Dynamic pointer-tracking rose-gold specular glow */}
      <motion.div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 rounded-[28px] transition-opacity duration-300"
        style={{
          background: spotlightBg,
          opacity: hovered ? 1 : 0,
        }}
      />

      {/* Crisp inner hairline highlight */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 rounded-[28px] border border-[#F3A68E]/10 transition-colors duration-300 group-hover:border-[#F3A68E]/26"
      />

      {(title || badge || onExpand) && (
        <div className="relative z-10 mb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            {title && (
              <span className="truncate text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--text-secondary)]">
                {title}
              </span>
            )}
            {badge && (
              <span className="shrink-0 rounded-full bg-[var(--accent-warm-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--accent-warm)]">
                {badge}
              </span>
            )}
          </div>
          {onExpand && (
            <motion.button
              type="button"
              whileHover={{ scale: 1.08 }}
              whileTap={{ scale: 0.92 }}
              transition={{ duration: 0.2, ease: EASE_OUT_EXPO }}
              onClick={(e) => {
                e.stopPropagation();
                onExpand();
              }}
              title="Expand widget details"
              aria-label={`Expand ${title ?? 'widget'}`}
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[#1A050B]/60 text-[var(--text-secondary)] opacity-70 transition-all duration-200 hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] group-hover:opacity-100 cursor-pointer"
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </motion.button>
          )}
        </div>
      )}

      <div className="relative z-10 h-full">{children}</div>
    </motion.div>
  );
};
