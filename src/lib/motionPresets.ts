import type { Transition, Variants } from 'framer-motion';

export type MaroonThemeId = 'royal' | 'obsidian' | 'bordeaux';
export type MotionFeelId = 'ease-out' | 'spring' | 'ease-in-out' | 'back-out';

export interface MaroonThemePreset {
  id: MaroonThemeId;
  name: string;
  subtitle: string;
  swatches: [string, string, string, string];
}

export const MAROON_THEMES: MaroonThemePreset[] = [
  {
    id: 'royal',
    name: 'Royal Maroon',
    subtitle: 'Velvet Wine & Rose Gold',
    swatches: ['#1A060C', '#800020', '#D9385A', '#F3A68E'],
  },
  {
    id: 'obsidian',
    name: 'Crimson Obsidian',
    subtitle: 'Deep Oxblood & Warm Gold',
    swatches: ['#0D0406', '#6E0E23', '#C92A4A', '#E8C39E'],
  },
  {
    id: 'bordeaux',
    name: 'Bordeaux Velvet',
    subtitle: 'Rich Berry & Frosted Quartz',
    swatches: ['#260914', '#9B1D39', '#FF5C84', '#FFD1DC'],
  },
];

export interface MotionPresetMeta {
  id: MotionFeelId;
  label: string;
  curveLabel: string;
  bezier: [number, number, number, number];
  transition: Transition;
  description: string;
}

export const EASE_OUT_EXPO: [number, number, number, number] = [0.22, 1, 0.36, 1];
export const EASE_IN_OUT_QUINT: [number, number, number, number] = [0.65, 0, 0.35, 1];
export const EASE_IN_ACCEL: [number, number, number, number] = [0.55, 0, 1, 0.45];
export const EASE_BACK_OUT: [number, number, number, number] = [0.34, 1.56, 0.64, 1];
export const EASE_DRAWER: [number, number, number, number] = [0.32, 0.72, 0, 1];

export const TACTILE_SPRING: Transition = {
  type: 'spring',
  stiffness: 340,
  damping: 26,
  mass: 0.9,
};

export const GENTLE_SPRING: Transition = {
  type: 'spring',
  stiffness: 220,
  damping: 24,
  mass: 1.0,
};

export const MOTION_PRESETS: Record<MotionFeelId, MotionPresetMeta> = {
  'ease-out': {
    id: 'ease-out',
    label: 'Ease-Out Expo',
    curveLabel: 'cubic-bezier(0.22, 1, 0.36, 1)',
    bezier: EASE_OUT_EXPO,
    transition: { duration: 0.46, ease: EASE_OUT_EXPO },
    description: 'Fast immediate launch with silky exponential deceleration.',
  },
  spring: {
    id: 'spring',
    label: 'Tactile Spring',
    curveLabel: 'spring(k=340, d=26, m=0.9)',
    bezier: [0.2, 1.35, 0.4, 1],
    transition: TACTILE_SPRING,
    description: 'Physical momentum & micro-settling like native iOS widgets.',
  },
  'ease-in-out': {
    id: 'ease-in-out',
    label: 'Ease-In-Out Silk',
    curveLabel: 'cubic-bezier(0.65, 0, 0.35, 1)',
    bezier: EASE_IN_OUT_QUINT,
    transition: { duration: 0.52, ease: EASE_IN_OUT_QUINT },
    description: 'Smooth symmetric acceleration and deceleration for morphs.',
  },
  'back-out': {
    id: 'back-out',
    label: 'Overshoot Pop',
    curveLabel: 'cubic-bezier(0.34, 1.56, 0.64, 1)',
    bezier: EASE_BACK_OUT,
    transition: { duration: 0.48, ease: EASE_BACK_OUT },
    description: 'Playful overshoot bounce ideal for interactive weather pins.',
  },
};

export function createStaggerContainer(delayStep = 0.055): Variants {
  return {
    hidden: { opacity: 0 },
    visible: {
      opacity: 1,
      transition: {
        staggerChildren: delayStep,
        delayChildren: 0.04,
      },
    },
  };
}

export function createCardVariants(feel: MotionFeelId): Variants {
  const tr = MOTION_PRESETS[feel].transition;
  return {
    hidden: { opacity: 0, y: 20, scale: 0.96 },
    visible: {
      opacity: 1,
      y: 0,
      scale: 1,
      transition: tr,
    },
    exit: {
      opacity: 0,
      y: -12,
      scale: 0.97,
      transition: { duration: 0.22, ease: EASE_IN_ACCEL },
    },
  };
}
