import React, { useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  Cloud,
  Compass,
  Droplets,
  Gauge,
  Navigation2,
  Timer,
  Wind,
} from 'lucide-react';
import type { CostLossProfile, FusedWeatherResponse, HourlyConsensusPoint } from '../../types/weather';
import { COST_LOSS_PRESETS } from '../../../server/atmosphericPhysics';
import { InteractiveWidgetCard } from '../motion/InteractiveWidgetCard';
import { EASE_OUT_EXPO, type MotionFeelId } from '../../lib/motionPresets';

interface CloudMotionPhysicsWidgetProps {
  data: FusedWeatherResponse;
  selectedEpochMs: number;
  motionFeel: MotionFeelId;
  costLossProfile?: CostLossProfile;
  spanClass?: string;
  onExpand?: () => void;
}

export const CloudMotionPhysicsWidget: React.FC<CloudMotionPhysicsWidgetProps> = ({
  data,
  selectedEpochMs,
  motionFeel,
  costLossProfile = 'commute',
  spanClass = 'md:col-span-2 lg:col-span-2',
  onExpand,
}) => {
  const [view, setView] = useState<'math' | 'guide'>('math');

  const activeHour: HourlyConsensusPoint = useMemo(() => {
    return (
      data.hourly.find((h) => h.epochMs === selectedEpochMs) ??
      data.hourly[0]
    );
  }, [data.hourly, selectedEpochMs]);

  const kin = activeHour.kinematics;
  const isRising = kin.airMotionState === 'converging_rising';
  const isSinking = kin.airMotionState === 'diverging_sinking';
  const radarEta = kin.rainEtaMinutes ?? data.radarNowcast.rainEtaMinutes;

  const guideItems = [
    {
      label: `Exact Street ${activeHour.consensusRainProb}% vs ±11 km ${activeHour.vicinityRainProb}%`,
      meaning:
        'Exact Street is the chance rain hits your pin directly. ±11 km Vicinity is the chance rain falls somewhere within ~11 km around you (like neighboring districts).',
      action:
        activeHour.consensusRainProb >= 74 && activeHour.rainVerdict === 'WILL_RAIN'
          ? 'Change outdoor plans — rain is locked.'
          : activeHour.vicinityRainProb >= 60 && activeHour.consensusRainProb < 74
            ? 'Storms are next door — watch radar before riding.'
            : 'Low exact-street risk.',
      tone: 'text-[var(--rain-ice)]',
    },
    {
      label: `p25 ${activeHour.precipP25Mm.toFixed(1)} / p50 ${activeHour.precipP50Mm.toFixed(1)} / p90 ${activeHour.precipP90Mm.toFixed(1)} mm`,
      meaning:
        '206 alternate simulations ranked low-to-high: p25 = driest 25% of runs, p50 = typical middle run, p90 = heavy storm spike.',
      action:
        activeHour.precipP25Mm < 0.15
          ? 'p25 ≈ 0 means a real dry gap is still possible (don’t assume guaranteed rain).'
          : activeHour.precipP90Mm >= 4
            ? 'Expect heavy downpour bursts if a cell hits.'
            : 'Steady light-to-moderate rain expected.',
      tone: 'text-[var(--accent-warm)]',
    },
    {
      label: `Cloud Vector: ${kin.cloudVectorLabel}`,
      meaning:
        'Blended wind at 700–850 hPa (1.5–3 km up) where rain clouds actually travel — much truer than ground wind.',
      action:
        radarEta === 0
          ? 'Rain echoes are already overhead right now.'
          : radarEta != null
            ? `Upwind rain cell arriving in roughly ~${radarEta} min (t = d / v).`
            : 'No rain echo sitting upwind along the cloud path.',
      tone: 'text-[#F9D5C9]',
    },
    {
      label: `Air Motion C = ${kin.airConvergence1e5 >= 0 ? '+' : ''}${kin.airConvergence1e5.toFixed(1)} ×10⁻⁵ s⁻¹`,
      meaning:
        'From −∇·v across our 5-point ±11 km wind ring: positive means air piles up & rises (grows rain clouds); negative means air spreads & sinks (breaks clouds apart).',
      action: isRising
        ? 'Above +2: atmosphere is actively building storm clouds.'
        : isSinking
          ? 'Below −2: sinking air helps suppress or weaken showers.'
          : 'Neutral vertical lift — relies on drifting clouds.',
      tone: isRising ? 'text-[#FF9DB5]' : isSinking ? 'text-[var(--ok-mint)]' : 'text-[var(--text-secondary)]',
    },
    {
      label: `Romps LCL: ${kin.cloudBaseLclM} m (${kin.lclTempC.toFixed(1)}°C)`,
      meaning:
        'Romps (2017) exact analytical Lambert W_{-1} cloud-base altitude (≤5 m accuracy — fixes Espy’s 30 m tropical error).',
      action:
        kin.cloudBaseLclM < 700
          ? 'Very low tropical cloud base — warm rain hits pavement cleanly.'
          : kin.cloudBaseLclM >= 2000
            ? 'Very high cloud base (≥2 km) — high virga evaporation risk.'
            : 'Moderate cloud base height.',
      tone: 'text-[var(--text-primary)]',
    },
    {
      label: `CIN ${kin.cin} J/kg · CSGD (${activeHour.csgd.drizzleOnsetProbPct}/${activeHour.csgd.measurableRainProbPct}/${activeHour.csgd.heavyRainProbPct}%)`,
      meaning:
        'CIN is the atmospheric "lid" blocking storms (>120 J/kg caps initiation). CSGD splits mixed rain into Drizzle (≥0.05) / Measurable (≥0.25) / Heavy (≥2.5 mm/h).',
      action:
        kin.cin >= 120
          ? 'Strong CIN lid — afternoon pop-up showers are suppressed.'
          : `Active mode: ${COST_LOSS_PRESETS[costLossProfile].label} (${COST_LOSS_PRESETS[costLossProfile].ratioLabel}).`,
      tone: 'text-[var(--accent-warm)]',
    },
    {
      label: `3 km Moisture (RH700): ${kin.rh700Pct != null ? `${kin.rh700Pct}%` : 'N/A'}`,
      meaning:
        'Humidity at 700 hPa (~3 km altitude) where growing storm towers either survive or get choked by dry air.',
      action:
        kin.rh700Pct != null && kin.rh700Pct < 48
          ? 'Dry air aloft (<48%) weakens storms before they mature.'
          : kin.rh700Pct != null && kin.rh700Pct >= 70
            ? 'Moist column (>70%) supports sustained rain.'
            : 'Moderate mid-level moisture.',
      tone: 'text-[var(--text-secondary)]',
    },
  ];

  const microLabel =
    kin.microphysicsRegime === 'capped_cin'
      ? `CIN Lid (${kin.cin} J/kg)`
      : kin.microphysicsRegime === 'mixed_wbf_convective'
        ? 'Mixed WBF Ice/Convective'
        : kin.microphysicsRegime === 'warm_coalescence'
          ? 'Warm Coalescence'
          : 'Dry / Stable';

  return (
    <InteractiveWidgetCard
      motionFeel={motionFeel}
      spanClass={spanClass}
      title={`Cloud Motion & Math · ${activeHour.windowLabel}`}
      badge={
        data.radarNowcast.motionSource === 'radar_optical_flow'
          ? 'Optical Flow + 700–850 hPa'
          : kin.steeringLayerSource === '700_850hpa'
            ? 'Romps LCL · 700–850 hPa'
            : 'Surface Vector'
      }
      layoutId="widget-physics"
      onExpand={onExpand}
      testId="cloud-physics-widget"
    >
      <div className="flex flex-col gap-3">
        {/* Segmented Toggle: Live Math vs Plain-English Field Guide */}
        <div className="flex items-center justify-between gap-2">
          <div className="inline-flex rounded-full border border-[var(--border-subtle)] bg-[#14040A]/75 p-0.5 text-[10.5px]">
            <button
              type="button"
              onClick={() => setView('math')}
              className={`inline-flex items-center gap-1 rounded-full px-3 py-1 font-semibold transition cursor-pointer ${
                view === 'math'
                  ? 'bg-[var(--maroon-primary)] text-[#FFF3EE]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Compass className="h-3 w-3" />
              Cloud & Air Math
            </button>
            <button
              type="button"
              onClick={() => setView('guide')}
              className={`inline-flex items-center gap-1 rounded-full px-3 py-1 font-semibold transition cursor-pointer ${
                view === 'guide'
                  ? 'bg-[var(--maroon-primary)] text-[#FFF3EE]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <BookOpen className="h-3 w-3" />
              What Numbers Mean
            </button>
          </div>

          <span className="inline-flex items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-black/25 px-2.5 py-0.5 font-mono-num text-[10px] text-[var(--accent-warm)]">
            <Timer className="h-3 w-3" />
            {radarEta === 0
              ? 'ETA: Overhead'
              : radarEta != null
                ? `ETA: ~${radarEta} min`
                : 'No upwind echo'}
          </span>
        </div>

        <AnimatePresence mode="wait">
          {view === 'math' ? (
            <motion.div
              key="view-math"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.24, ease: EASE_OUT_EXPO }}
              className="grid grid-cols-1 gap-3 sm:grid-cols-[150px_1fr]"
            >
              {/* Animated SVG Steering & Convergence Vector Compass */}
              <div className="flex flex-col items-center justify-center rounded-2xl border border-[var(--border-subtle)] bg-[#14040A]/65 p-3">
                <svg viewBox="0 0 120 120" className="h-[108px] w-[108px]">
                  <circle cx="60" cy="60" r="46" fill="none" stroke="rgba(243,166,142,0.18)" strokeWidth="1.2" strokeDasharray="3 4" />
                  <circle cx="60" cy="60" r="24" fill="none" stroke="rgba(243,166,142,0.12)" strokeWidth="1" />
                  <text x="60" y="10" textAnchor="middle" fill="#98737F" fontSize="9" fontWeight="700">N</text>
                  <text x="112" y="63" textAnchor="middle" fill="#98737F" fontSize="9" fontWeight="700">E</text>
                  <text x="60" y="116" textAnchor="middle" fill="#98737F" fontSize="9" fontWeight="700">S</text>
                  <text x="8" y="63" textAnchor="middle" fill="#98737F" fontSize="9" fontWeight="700">W</text>

                  {/* Animated airflow convergence/divergence pulse */}
                  <motion.circle
                    cx="60"
                    cy="60"
                    fill="none"
                    stroke={isRising ? '#FF7A99' : isSinking ? '#5EF2B6' : '#7CE8FF'}
                    strokeWidth="1.5"
                    initial={{ r: isRising ? 42 : 12, opacity: 0.7 }}
                    animate={{ r: isRising ? 10 : 44, opacity: 0 }}
                    transition={{ duration: 2.2, repeat: Infinity, ease: 'easeOut' }}
                  />

                  {/* Steering vector arrow pointing toward cloudToDeg */}
                  <g transform={`rotate(${kin.cloudToDeg} 60 60)`}>
                    <line x1="60" y1="90" x2="60" y2="26" stroke="#7CE8FF" strokeWidth="3" strokeLinecap="round" />
                    <polygon points="60,18 53,31 67,31" fill="#7CE8FF" />
                  </g>
                  <circle cx="60" cy="60" r="4" fill="#FFF3EE" />
                </svg>
                <div className="mt-1 text-center">
                  <div className="font-mono-num text-[11px] font-bold text-[var(--rain-ice)]">
                    {kin.cloudVectorLabel}
                  </div>
                  <div className="text-[9.5px] text-[var(--text-muted)]">Cloud path direction</div>
                </div>
              </div>

              {/* 4 Physics Metric Cards with Plain-English Meaning */}
              <div className="grid grid-cols-2 gap-2">
                <div className="rounded-2xl border border-[var(--border-subtle)] bg-[#1A050C]/65 p-2.5">
                  <div className="flex items-center gap-1 text-[9.5px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                    <Wind className="h-3 w-3 text-[var(--rain-ice)]" />
                    Cloud Steering
                  </div>
                  <div className="font-mono-num mt-0.5 text-sm font-bold text-[var(--text-primary)]">
                    {Math.round(kin.cloudSpeedKmh)} km/h
                  </div>
                  <div className="mt-0.5 text-[10px] leading-tight text-[var(--text-secondary)]">
                    {kin.cloudVectorLabel.split('·')[0].trim()} at 1.5–3 km altitude. Moves storms sideways.
                  </div>
                </div>

                <div className="rounded-2xl border border-[var(--border-subtle)] bg-[#1A050C]/65 p-2.5">
                  <div className="flex items-center gap-1 text-[9.5px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                    {isRising ? (
                      <ArrowUp className="h-3 w-3 text-[#FF9DB5]" />
                    ) : isSinking ? (
                      <ArrowDown className="h-3 w-3 text-[var(--ok-mint)]" />
                    ) : (
                      <Navigation2 className="h-3 w-3 text-[var(--accent-warm)]" />
                    )}
                    Air Motion (-∇·v)
                  </div>
                  <div
                    className={`font-mono-num mt-0.5 text-sm font-bold ${
                      isRising ? 'text-[#FF9DB5]' : isSinking ? 'text-[var(--ok-mint)]' : 'text-[var(--text-primary)]'
                    }`}
                  >
                    {kin.airConvergence1e5 >= 0 ? '+' : ''}
                    {kin.airConvergence1e5.toFixed(1)}
                  </div>
                  <div className="mt-0.5 text-[10px] leading-tight text-[var(--text-secondary)]">
                    {isRising
                      ? 'Air colliding & rising — builds rain clouds.'
                      : isSinking
                        ? 'Air spreading & sinking — dries out rain.'
                        : 'Neutral lift — depends on drifting cells.'}
                  </div>
                </div>

                <div className="rounded-2xl border border-[var(--border-subtle)] bg-[#1A050C]/65 p-2.5">
                  <div className="flex items-center gap-1 text-[9.5px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                    <Cloud className="h-3 w-3 text-[var(--accent-warm)]" />
                    Romps LCL (Exact)
                  </div>
                  <div className="font-mono-num mt-0.5 text-sm font-bold text-[var(--text-primary)]">
                    {kin.cloudBaseLclM} m
                    <span className="ml-1 text-[10px] font-normal text-[var(--text-muted)]">
                      {kin.lclTempC.toFixed(0)}°C
                    </span>
                  </div>
                  <div className="mt-0.5 text-[10px] leading-tight text-[var(--text-secondary)]">
                    {microLabel}
                    {kin.freezingLevelM != null ? ` · 0°C @ ${(kin.freezingLevelM / 1000).toFixed(1)} km` : ''}
                  </div>
                </div>

                <div className="rounded-2xl border border-[var(--border-subtle)] bg-[#1A050C]/65 p-2.5">
                  <div className="flex items-center gap-1 text-[9.5px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                    <Droplets className="h-3 w-3 text-[var(--rain-ice)]" />
                    3 km RH700 & CIN
                  </div>
                  <div className="font-mono-num mt-0.5 text-sm font-bold text-[var(--text-primary)]">
                    {kin.rh700Pct != null ? `${kin.rh700Pct}%` : 'N/A'}
                    <span className="ml-1 text-[10px] font-normal text-[var(--text-muted)]">
                      CIN {kin.cin}
                    </span>
                  </div>
                  <div className="mt-0.5 text-[10px] leading-tight text-[var(--text-secondary)]">
                    {kin.cin >= 120
                      ? 'Strong CIN cap suppressing storms.'
                      : kin.rh700Pct != null && kin.rh700Pct < 48
                        ? 'Dry air aloft (<48%) breaks apart storms.'
                        : kin.rh700Pct != null && kin.rh700Pct >= 70
                          ? 'Moist aloft (>70%) keeps storms alive.'
                          : 'Mid-level moisture & stability check.'}
                  </div>
                </div>
              </div>
            </motion.div>
          ) : (
            <motion.div
              key="view-guide"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.24, ease: EASE_OUT_EXPO }}
              className="grid grid-cols-1 gap-2 sm:grid-cols-2"
            >
              {guideItems.map((item) => (
                <div
                  key={item.label}
                  className="rounded-2xl border border-[var(--border-subtle)] bg-[#14040A]/70 p-2.5"
                >
                  <div className={`font-mono-num text-[10.5px] font-bold ${item.tone}`}>
                    {item.label}
                  </div>
                  <p className="mt-0.5 text-[10px] leading-snug text-[var(--text-secondary)]">
                    {item.meaning}
                  </p>
                  <div className="mt-1 inline-flex items-center gap-1 rounded-md bg-white/[0.05] px-1.5 py-0.5 text-[9.5px] font-semibold text-[var(--text-primary)]">
                    <Gauge className="h-2.5 w-2.5 text-[var(--accent-warm)]" />
                    {item.action}
                  </div>
                </div>
              ))}
            </motion.div>
          )}
        </AnimatePresence>

        {/* Bottom Formula Summary Strip */}
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[#14040A]/55 px-3 py-1.5 text-[10.5px] text-[var(--text-secondary)]">
          <strong className="text-[var(--accent-warm)]">Live Equation Summary:</strong>{' '}
          {kin.mathSummary}
          {activeHour.vicinityRainProb >= 30 && (
            <span className="ml-2 font-mono-num text-[var(--rain-ice)]">
              · Exact {activeHour.consensusRainProb}% vs ±11km {activeHour.vicinityRainProb}%
            </span>
          )}
        </div>
      </div>
    </InteractiveWidgetCard>
  );
};
