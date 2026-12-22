import React, { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { Activity, BarChart3, TrendingUp } from 'lucide-react';
import type {
  ArrivalDistribution,
  CostLossProfile,
  HourlyConsensusPoint,
} from '../../types/weather';
import { COST_LOSS_PRESETS, sampleCsgdPdfCurve } from '../../../server/atmosphericPhysics';
import { EASE_OUT_EXPO } from '../../lib/motionPresets';

interface RainDistributionChartsProps {
  arrival: ArrivalDistribution;
  activeHour: HourlyConsensusPoint;
  strictThresholdPct: number;
  costLossProfile: CostLossProfile;
  showArrivalCurve: boolean;
}

function buildSmoothPath(coords: Array<{ x: number; y: number }>): string {
  if (coords.length === 0) return '';
  if (coords.length === 1) return `M ${coords[0].x.toFixed(1)} ${coords[0].y.toFixed(1)}`;
  let d = `M ${coords[0].x.toFixed(1)} ${coords[0].y.toFixed(1)}`;
  for (let i = 0; i < coords.length - 1; i++) {
    const p0 = coords[Math.max(0, i - 1)];
    const p1 = coords[i];
    const p2 = coords[i + 1];
    const p3 = coords[Math.min(coords.length - 1, i + 2)];
    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;
    d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  return d;
}

export const RainDistributionCharts: React.FC<RainDistributionChartsProps> = ({
  arrival,
  activeHour,
  strictThresholdPct,
  costLossProfile,
  showArrivalCurve,
}) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const modeCfg = COST_LOSS_PRESETS[costLossProfile];

  // --- Chart A: 3-Hour Storm Arrival Probability Curve (SVG 360x124) ---
  const arrivalGeom = useMemo(() => {
    const W = 360;
    const H = 124;
    const padL = 28;
    const padR = 12;
    const padT = 18;
    const padB = 22;
    const innerW = W - padL - padR;
    const innerH = H - padT - padB;
    const pts = arrival.points;
    const n = Math.max(1, pts.length - 1);

    const mainCoords = pts.map((p, idx) => ({
      x: padL + (idx / n) * innerW,
      y: padT + (1 - Math.max(0, Math.min(100, p.rainProbPct)) / 100) * innerH,
      pt: p,
    }));

    const baseCoords = pts.map((p, idx) => ({
      x: padL + (idx / n) * innerW,
      y: padT + (1 - Math.max(0, Math.min(100, p.baselineProbPct)) / 100) * innerH,
    }));

    const linePath = buildSmoothPath(mainCoords);
    const basePath = buildSmoothPath(baseCoords);
    const areaPath = mainCoords.length
      ? `${linePath} L ${mainCoords[mainCoords.length - 1].x.toFixed(1)} ${(padT + innerH).toFixed(1)} L ${mainCoords[0].x.toFixed(1)} ${(padT + innerH).toFixed(1)} Z`
      : '';

    let peakIdx = 0;
    for (let i = 1; i < pts.length; i++) {
      if (pts[i].rainProbPct > pts[peakIdx].rainProbPct) peakIdx = i;
    }
    const peakCoord = mainCoords[peakIdx] ?? mainCoords[0];
    const strictY = padT + (1 - Math.min(100, strictThresholdPct) / 100) * innerH;
    const modeY = padT + (1 - Math.min(100, modeCfg.actionThreshold) / 100) * innerH;
    const hasRadarLift = pts.some((p) => p.radarWavePct >= 18);

    return {
      W,
      H,
      padL,
      padR,
      padT,
      padB,
      innerW,
      innerH,
      mainCoords,
      linePath,
      basePath,
      areaPath,
      peakCoord,
      peakIdx,
      strictY,
      modeY,
      hasRadarLift,
    };
  }, [arrival, strictThresholdPct, modeCfg.actionThreshold]);

  // --- Chart B: CSGD Mixed Discrete-Continuous Rainfall PDF (SVG 360x124) ---
  const csgdGeom = useMemo(() => {
    const curve = sampleCsgdPdfCurve(activeHour.csgd, activeHour.precipP90Mm, 30);
    const W = 360;
    const H = 124;
    const topY = 18;
    const baseY = 100;
    const plotH = baseY - topY;

    // Left discrete dry spike bar: x = 14..58
    const dryBarH = Math.max(4, (curve.drySpikePct / 100) * plotH);
    const dryBarY = baseY - dryBarH;

    // Right continuous shifted-Gamma PDF: x = 84..346
    const x0 = 84;
    const x1 = 346;
    const spanX = x1 - x0;
    const xForMm = (mm: number) =>
      x0 + Math.max(0, Math.min(1, (mm - 0.05) / Math.max(0.5, curve.maxMmAxis - 0.05))) * spanX;

    const coords = curve.points.map((p) => ({
      x: xForMm(p.mmPerHr),
      y: baseY - Math.max(0, Math.min(1, p.normDensity)) * (plotH - 4),
      pt: p,
    }));

    const linePath = buildSmoothPath(coords);
    const areaPath = coords.length
      ? `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${baseY.toFixed(1)} L ${coords[0].x.toFixed(1)} ${baseY.toFixed(1)} Z`
      : '';

    const xDrizzleEnd = xForMm(0.254);
    const xRainEnd = xForMm(2.5);
    const drizzleStopPct = Math.round(((xDrizzleEnd - x0) / spanX) * 100);
    const rainStopPct = Math.round(((xRainEnd - x0) / spanX) * 100);

    const p25X = activeHour.precipP25Mm >= 0.05 ? xForMm(activeHour.precipP25Mm) : null;
    const p50X = activeHour.precipP50Mm >= 0.05 ? xForMm(activeHour.precipP50Mm) : null;
    const p75X = activeHour.precipP75Mm >= 0.05 ? xForMm(activeHour.precipP75Mm) : null;
    const p90X = activeHour.precipP90Mm >= 0.05 ? xForMm(activeHour.precipP90Mm) : null;

    let interpretation = '';
    if (curve.drySpikePct >= 70) {
      interpretation = `${curve.drySpikePct}% of probability mass sits in the 0 mm dry spike (p25 = ${activeHour.precipP25Mm.toFixed(1)} mm) — stay-dry outcome dominates.`;
    } else if (curve.drySpikePct >= 38) {
      interpretation = `Split distribution: ${curve.drySpikePct}% dry spike vs ${curve.wetAreaPct}% wet curve (p50 = ${activeHour.precipP50Mm.toFixed(1)} mm) — dry gaps remain if cells miss overhead.`;
    } else if (activeHour.csgd.heavyRainProbPct >= 25) {
      interpretation = `Wet-skewed tail: only ${curve.drySpikePct}% dry spike, ${activeHour.csgd.heavyRainProbPct}% heavy rain tail (p90 = ${activeHour.precipP90Mm.toFixed(1)} mm/h).`;
    } else {
      interpretation = `High wet mass (${curve.wetAreaPct}% curve vs ${curve.drySpikePct}% dry spike) centered near p50 = ${activeHour.precipP50Mm.toFixed(1)} mm/h.`;
    }

    return {
      curve,
      W,
      H,
      topY,
      baseY,
      plotH,
      dryBarH,
      dryBarY,
      x0,
      x1,
      xDrizzleEnd,
      xRainEnd,
      drizzleStopPct,
      rainStopPct,
      coords,
      linePath,
      areaPath,
      p25X,
      p50X,
      p75X,
      p90X,
      interpretation,
    };
  }, [activeHour]);

  const activeHoverCoord =
    hoverIdx != null ? arrivalGeom.mainCoords[hoverIdx] ?? null : null;

  return (
    <div className="grid grid-cols-1 gap-2.5">
      {/* Graphic A: Progressive 3-Hour Storm Arrival Probability Distribution */}
      {showArrivalCurve && arrival.points.length > 0 && (
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[#14040A]/70 p-2.5">
          <div className="mb-1 flex flex-wrap items-center justify-between gap-1.5">
            <div className="flex items-center gap-1.5">
              <TrendingUp className="h-3.5 w-3.5 text-[var(--rain-ice)]" />
              <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-primary)]">
                Storm Arrival Probability Curve (0–3h)
              </span>
            </div>
            <span
              className={`rounded-full px-2 py-0.5 font-mono-num text-[9.5px] font-bold ${
                arrival.trend === 'raining_now'
                  ? 'bg-[#7CE8FF]/20 text-[var(--rain-ice)]'
                  : arrival.trend === 'rising_storm'
                    ? 'bg-[#FF7A99]/20 text-[#FFB4C6]'
                    : arrival.trend === 'later_risk'
                      ? 'bg-[#FBBF24]/18 text-[var(--watch-amber)]'
                      : 'bg-[#5EF2B6]/15 text-[var(--ok-mint)]'
              }`}
            >
              {activeHoverCoord
                ? `${activeHoverCoord.pt.timeLabel} (+${activeHoverCoord.pt.offsetMin}m): ${activeHoverCoord.pt.rainProbPct}%`
                : `Now ${arrival.nowProbPct}% → Peak ${arrival.peakProbPct}% @ ${arrival.peakTimeLabel}`}
            </span>
          </div>

          <p className="mb-1.5 text-[10px] font-medium leading-snug text-[var(--text-primary)]/90">
            {arrival.headline}
          </p>

          <div className="relative w-full overflow-hidden rounded-lg bg-[#0D0206]/70">
            <svg
              viewBox={`0 0 ${arrivalGeom.W} ${arrivalGeom.H}`}
              className="h-[126px] w-full select-none"
              role="img"
              aria-label={`Storm arrival probability curve from ${arrival.nowProbPct}% now to ${arrival.peakProbPct}% peak at ${arrival.peakTimeLabel}`}
              onMouseLeave={() => setHoverIdx(null)}
            >
              <defs>
                <linearGradient id="arrivalAreaGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#7CE8FF" stopOpacity="0.42" />
                  <stop offset="55%" stopColor="#D9385A" stopOpacity="0.22" />
                  <stop offset="100%" stopColor="#3B0816" stopOpacity="0.02" />
                </linearGradient>
                <linearGradient id="arrivalStrokeGrad" x1="0" y1="0" x2="1" y2="0">
                  <stop offset="0%" stopColor="#F3A68E" />
                  <stop offset="45%" stopColor="#FF7A99" />
                  <stop offset="100%" stopColor="#7CE8FF" />
                </linearGradient>
              </defs>

              {/* Subtle Y gridlines (25%, 50%, 75%) */}
              {[25, 50, 75, 100].map((val) => {
                const y =
                  arrivalGeom.padT + (1 - val / 100) * arrivalGeom.innerH;
                return (
                  <g key={val}>
                    <line
                      x1={arrivalGeom.padL}
                      y1={y}
                      x2={arrivalGeom.W - arrivalGeom.padR}
                      y2={y}
                      stroke="rgba(255,255,255,0.06)"
                      strokeWidth="0.7"
                    />
                    <text
                      x={arrivalGeom.padL - 4}
                      y={y + 3}
                      textAnchor="end"
                      fill="rgba(255,220,228,0.48)"
                      fontSize="7.5"
                      fontFamily="monospace"
                    >
                      {val}%
                    </text>
                  </g>
                );
              })}

              {/* Strict Lock horizontal dashed line */}
              <line
                x1={arrivalGeom.padL}
                y1={arrivalGeom.strictY}
                x2={arrivalGeom.W - arrivalGeom.padR}
                y2={arrivalGeom.strictY}
                stroke="rgba(124,232,255,0.45)"
                strokeWidth="0.9"
                strokeDasharray="3 3"
              />
              <text
                x={arrivalGeom.W - arrivalGeom.padR - 2}
                y={Math.max(10, arrivalGeom.strictY - 3)}
                textAnchor="end"
                fill="rgba(124,232,255,0.75)"
                fontSize="7"
                fontFamily="monospace"
              >
                Lock {strictThresholdPct}%
              </text>

              {/* Cost-Loss Mode Action Threshold line */}
              {Math.abs(modeCfg.actionThreshold - strictThresholdPct) >= 10 && (
                <>
                  <line
                    x1={arrivalGeom.padL}
                    y1={arrivalGeom.modeY}
                    x2={arrivalGeom.W - arrivalGeom.padR}
                    y2={arrivalGeom.modeY}
                    stroke="rgba(243,166,142,0.5)"
                    strokeWidth="0.9"
                    strokeDasharray="2 2"
                  />
                  <text
                    x={arrivalGeom.padL + 3}
                    y={Math.max(10, arrivalGeom.modeY - 3)}
                    textAnchor="start"
                    fill="rgba(243,166,142,0.8)"
                    fontSize="7"
                    fontFamily="monospace"
                  >
                    {modeCfg.shortLabel} {modeCfg.actionThreshold}%
                  </text>
                </>
              )}

              {/* Underlying model baseline curve (shown faintly when radar wave lifts probability) */}
              {arrivalGeom.hasRadarLift && (
                <path
                  d={arrivalGeom.basePath}
                  fill="none"
                  stroke="rgba(255,214,224,0.28)"
                  strokeWidth="1.1"
                  strokeDasharray="3 2.5"
                />
              )}

              {/* Shaded smooth arrival probability curve */}
              <motion.path
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ duration: 0.45, ease: EASE_OUT_EXPO }}
                d={arrivalGeom.areaPath}
                fill="url(#arrivalAreaGrad)"
              />
              <motion.path
                initial={{ pathLength: 0.1, opacity: 0.4 }}
                animate={{ pathLength: 1, opacity: 1 }}
                transition={{ duration: 0.6, ease: EASE_OUT_EXPO }}
                d={arrivalGeom.linePath}
                fill="none"
                stroke="url(#arrivalStrokeGrad)"
                strokeWidth="2.2"
                strokeLinecap="round"
              />

              {/* Peak Arrival ETA vertical pin & glowing dot */}
              {arrivalGeom.peakCoord && arrival.peakProbPct >= 28 && (
                <g>
                  <line
                    x1={arrivalGeom.peakCoord.x}
                    y1={arrivalGeom.peakCoord.y}
                    x2={arrivalGeom.peakCoord.x}
                    y2={arrivalGeom.padT + arrivalGeom.innerH}
                    stroke="rgba(124,232,255,0.5)"
                    strokeWidth="1"
                    strokeDasharray="2 2"
                  />
                  <circle
                    cx={arrivalGeom.peakCoord.x}
                    cy={arrivalGeom.peakCoord.y}
                    r="5.5"
                    fill="rgba(124,232,255,0.22)"
                  />
                  <circle
                    cx={arrivalGeom.peakCoord.x}
                    cy={arrivalGeom.peakCoord.y}
                    r="2.8"
                    fill="#7CE8FF"
                    stroke="#0A1E29"
                    strokeWidth="1"
                  />
                  <text
                    x={Math.min(
                      arrivalGeom.W - 36,
                      Math.max(arrivalGeom.padL + 30, arrivalGeom.peakCoord.x)
                    )}
                    y={Math.max(11, arrivalGeom.peakCoord.y - 7)}
                    textAnchor="middle"
                    fill="#E5FAFF"
                    fontSize="7.5"
                    fontWeight="700"
                    fontFamily="monospace"
                  >
                    Peak {arrival.peakProbPct}% ({arrival.peakTimeLabel})
                  </text>
                </g>
              )}

              {/* Hover / tap active point indicator */}
              {activeHoverCoord && (
                <g>
                  <line
                    x1={activeHoverCoord.x}
                    y1={arrivalGeom.padT}
                    x2={activeHoverCoord.x}
                    y2={arrivalGeom.padT + arrivalGeom.innerH}
                    stroke="rgba(255,255,255,0.35)"
                    strokeWidth="1"
                  />
                  <circle
                    cx={activeHoverCoord.x}
                    cy={activeHoverCoord.y}
                    r="3.4"
                    fill="#F3A68E"
                    stroke="#14040A"
                    strokeWidth="1.2"
                  />
                </g>
              )}

              {/* Interactive invisible columns for mouseover / touch */}
              {arrivalGeom.mainCoords.map((c, idx) => (
                <rect
                  key={c.pt.offsetMin}
                  x={c.x - arrivalGeom.innerW / 24}
                  y={arrivalGeom.padT}
                  width={arrivalGeom.innerW / 12}
                  height={arrivalGeom.innerH + 14}
                  fill="transparent"
                  className="cursor-pointer"
                  onMouseEnter={() => setHoverIdx(idx)}
                  onClick={() => setHoverIdx(idx === hoverIdx ? null : idx)}
                />
              ))}

              {/* X-Axis 5 spaced clock ticks (0m, +45m, +90m, +135m, +180m) -> zero mobile overlap */}
              {[0, 3, 6, 9, 12].map((idx) => {
                const c = arrivalGeom.mainCoords[idx];
                if (!c) return null;
                return (
                  <text
                    key={idx}
                    x={c.x}
                    y={arrivalGeom.H - 6}
                    textAnchor={idx === 0 ? 'start' : idx === 12 ? 'end' : 'middle'}
                    fill={idx === 0 ? '#F3A68E' : 'rgba(255,220,228,0.62)'}
                    fontSize="7.8"
                    fontWeight={idx === 0 ? '700' : '500'}
                    fontFamily="monospace"
                  >
                    {idx === 0 ? `Now ${c.pt.timeLabel}` : c.pt.timeLabel}
                  </text>
                );
              })}
            </svg>
          </div>

          <p className="mt-1.5 text-[9.5px] leading-snug text-[var(--text-muted)]">
            {arrival.caption}
          </p>
        </div>
      )}

      {/* Graphic B: CSGD Mixed Discrete–Continuous Rainfall Intensity Distribution (PDF) */}
      <div className="rounded-xl border border-[var(--border-subtle)] bg-[#14040A]/70 p-2.5">
        <div className="mb-1 flex flex-wrap items-center justify-between gap-1.5">
          <div className="flex items-center gap-1.5">
            <BarChart3 className="h-3.5 w-3.5 text-[var(--accent-warm)]" />
            <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-primary)]">
              CSGD Rainfall Distribution · {activeHour.windowLabel}
            </span>
          </div>
          <span className="inline-flex items-center gap-1 font-mono-num text-[9.5px] text-[var(--text-secondary)]">
            <Activity className="h-3 w-3 text-[#FF9DB5]" />
            Dry <strong>{csgdGeom.curve.drySpikePct}%</strong> · Wet{' '}
            <strong className="text-[var(--rain-ice)]">{csgdGeom.curve.wetAreaPct}%</strong>
          </span>
        </div>

        <div className="relative w-full overflow-hidden rounded-lg bg-[#0D0206]/70">
          <svg
            viewBox={`0 0 ${csgdGeom.W} ${csgdGeom.H}`}
            className="h-[120px] w-full select-none"
            role="img"
            aria-label={`CSGD rainfall probability distribution for ${activeHour.windowLabel}: ${csgdGeom.curve.drySpikePct}% dry spike, p50 ${activeHour.precipP50Mm} mm/h`}
          >
            <defs>
              <linearGradient id="csgdDryGrad" x1="0" y1="0" x2="0" y2="1">
                <stop
                  offset="0%"
                  stopColor={csgdGeom.curve.drySpikePct >= 50 ? '#5EF2B6' : '#FBBF24'}
                  stopOpacity="0.88"
                />
                <stop
                  offset="100%"
                  stopColor={csgdGeom.curve.drySpikePct >= 50 ? '#115E48' : '#78350F'}
                  stopOpacity="0.45"
                />
              </linearGradient>
              <linearGradient id="csgdCurveFill" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stopColor="#F3A68E" stopOpacity="0.52" />
                <stop offset={`${csgdGeom.drizzleStopPct}%`} stopColor="#F3A68E" stopOpacity="0.46" />
                <stop offset={`${Math.min(98, csgdGeom.drizzleStopPct + 2)}%`} stopColor="#7CE8FF" stopOpacity="0.52" />
                <stop offset={`${csgdGeom.rainStopPct}%`} stopColor="#7CE8FF" stopOpacity="0.52" />
                <stop offset={`${Math.min(99, csgdGeom.rainStopPct + 2)}%`} stopColor="#FF7A99" stopOpacity="0.56" />
                <stop offset="100%" stopColor="#D9385A" stopOpacity="0.65" />
              </linearGradient>
              <linearGradient id="csgdCurveStroke" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stopColor="#F3A68E" />
                <stop offset={`${csgdGeom.drizzleStopPct}%`} stopColor="#F3A68E" />
                <stop offset={`${Math.min(98, csgdGeom.drizzleStopPct + 2)}%`} stopColor="#7CE8FF" />
                <stop offset={`${csgdGeom.rainStopPct}%`} stopColor="#7CE8FF" />
                <stop offset={`${Math.min(99, csgdGeom.rainStopPct + 2)}%`} stopColor="#FF7A99" />
                <stop offset="100%" stopColor="#FF7A99" />
              </linearGradient>
            </defs>

            {/* Baseline */}
            <line
              x1="10"
              y1={csgdGeom.baseY}
              x2="350"
              y2={csgdGeom.baseY}
              stroke="rgba(255,255,255,0.14)"
              strokeWidth="0.9"
            />

            {/* Left Panel: Discrete Dry Point-Mass Spike P(Y = 0) */}
            <motion.rect
              key={`dry-${activeHour.epochMs}`}
              initial={{ height: 0, y: csgdGeom.baseY }}
              animate={{ height: csgdGeom.dryBarH, y: csgdGeom.dryBarY }}
              transition={{ duration: 0.42, ease: EASE_OUT_EXPO }}
              x="18"
              width="38"
              rx="5"
              fill="url(#csgdDryGrad)"
            />
            <text
              x="37"
              y={Math.max(12, csgdGeom.dryBarY - 4)}
              textAnchor="middle"
              fill={csgdGeom.curve.drySpikePct >= 50 ? '#86F7CA' : '#FDE68A'}
              fontSize="8.5"
              fontWeight="700"
              fontFamily="monospace"
            >
              {csgdGeom.curve.drySpikePct}%
            </text>
            <text
              x="37"
              y={csgdGeom.H - 7}
              textAnchor="middle"
              fill="rgba(255,220,228,0.72)"
              fontSize="7.6"
              fontFamily="monospace"
            >
              Dry (0mm)
            </text>

            {/* Divider between discrete zero-mass and continuous positive-rain PDF */}
            <line
              x1="72"
              y1="14"
              x2="72"
              y2={csgdGeom.baseY + 4}
              stroke="rgba(255,255,255,0.12)"
              strokeWidth="0.9"
              strokeDasharray="2 3"
            />

            {/* Subtle background tier dividers: Drizzle | Rain | Heavy */}
            <line
              x1={csgdGeom.xDrizzleEnd}
              y1={csgdGeom.topY}
              x2={csgdGeom.xDrizzleEnd}
              y2={csgdGeom.baseY}
              stroke="rgba(243,166,142,0.22)"
              strokeWidth="0.8"
              strokeDasharray="2 2"
            />
            <line
              x1={csgdGeom.xRainEnd}
              y1={csgdGeom.topY}
              x2={csgdGeom.xRainEnd}
              y2={csgdGeom.baseY}
              stroke="rgba(255,122,153,0.24)"
              strokeWidth="0.8"
              strokeDasharray="2 2"
            />

            {/* Continuous Shifted-Gamma Density Curve */}
            <motion.path
              key={`area-${activeHour.epochMs}`}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.4, ease: EASE_OUT_EXPO }}
              d={csgdGeom.areaPath}
              fill="url(#csgdCurveFill)"
            />
            <motion.path
              key={`line-${activeHour.epochMs}`}
              initial={{ pathLength: 0.15, opacity: 0.4 }}
              animate={{ pathLength: 1, opacity: 1 }}
              transition={{ duration: 0.52, ease: EASE_OUT_EXPO }}
              d={csgdGeom.linePath}
              fill="none"
              stroke="url(#csgdCurveStroke)"
              strokeWidth="2"
              strokeLinecap="round"
            />

            {/* Quartile Pins: p25, p50 (Median), p75, p90 */}
            {csgdGeom.p25X != null && (
              <g>
                <line
                  x1={csgdGeom.p25X}
                  y1="26"
                  x2={csgdGeom.p25X}
                  y2={csgdGeom.baseY}
                  stroke="rgba(255,255,255,0.32)"
                  strokeWidth="0.9"
                  strokeDasharray="2 2"
                />
                <text
                  x={csgdGeom.p25X}
                  y="23"
                  textAnchor="middle"
                  fill="rgba(255,220,228,0.65)"
                  fontSize="6.8"
                  fontFamily="monospace"
                >
                  p25
                </text>
              </g>
            )}
            {csgdGeom.p50X != null && (
              <g>
                <line
                  x1={csgdGeom.p50X}
                  y1="18"
                  x2={csgdGeom.p50X}
                  y2={csgdGeom.baseY}
                  stroke="#7CE8FF"
                  strokeWidth="1.2"
                />
                <text
                  x={csgdGeom.p50X}
                  y="14"
                  textAnchor="middle"
                  fill="#7CE8FF"
                  fontSize="7.4"
                  fontWeight="700"
                  fontFamily="monospace"
                >
                  p50
                </text>
              </g>
            )}
            {csgdGeom.p90X != null &&
              (csgdGeom.p50X == null || Math.abs(csgdGeom.p90X - csgdGeom.p50X) >= 24) && (
                <g>
                  <line
                    x1={csgdGeom.p90X}
                    y1="26"
                    x2={csgdGeom.p90X}
                    y2={csgdGeom.baseY}
                    stroke="rgba(255,122,153,0.6)"
                    strokeWidth="1"
                    strokeDasharray="2 2"
                  />
                  <text
                    x={Math.min(342, csgdGeom.p90X)}
                    y="23"
                    textAnchor="middle"
                    fill="#FFB4C6"
                    fontSize="6.8"
                    fontFamily="monospace"
                  >
                    p90
                  </text>
                </g>
              )}

            {/* Continuous X-axis mm/h ticks */}
            <text
              x={csgdGeom.x0}
              y={csgdGeom.H - 7}
              textAnchor="start"
              fill="rgba(243,166,142,0.8)"
              fontSize="7.2"
              fontFamily="monospace"
            >
              0.05
            </text>
            <text
              x={Math.max(csgdGeom.x0 + 36, csgdGeom.xDrizzleEnd + 16)}
              y={csgdGeom.H - 7}
              textAnchor="middle"
              fill="rgba(124,232,255,0.75)"
              fontSize="7.2"
              fontFamily="monospace"
            >
              0.25–2.5 mm/h
            </text>
            <text
              x={csgdGeom.x1}
              y={csgdGeom.H - 7}
              textAnchor="end"
              fill="rgba(255,157,181,0.85)"
              fontSize="7.2"
              fontFamily="monospace"
            >
              {csgdGeom.curve.maxMmAxis.toFixed(1)}+ mm/h
            </text>
          </svg>
        </div>

        {/* Tier Summary + Plain-English Interpretation */}
        <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1.5 text-[9.5px]">
          <div className="flex flex-wrap items-center gap-2 font-mono-num">
            <span className="text-[var(--accent-warm)]">
              Drizzle ≥0.05: <strong>{activeHour.csgd.drizzleOnsetProbPct}%</strong>
            </span>
            <span className="text-[var(--rain-ice)]">
              Rain ≥0.25: <strong>{activeHour.csgd.measurableRainProbPct}%</strong>
            </span>
            <span className="text-[#FF9DB5]">
              Heavy ≥2.5: <strong>{activeHour.csgd.heavyRainProbPct}%</strong>
            </span>
          </div>
          <span className="font-mono-num text-[var(--text-muted)]">
            p25 {activeHour.precipP25Mm.toFixed(1)} · p50 {activeHour.precipP50Mm.toFixed(1)} · p90{' '}
            {activeHour.precipP90Mm.toFixed(1)} mm
          </span>
        </div>
        <p className="mt-1 text-[9.5px] leading-snug text-[var(--text-muted)]">
          {csgdGeom.interpretation}
        </p>
      </div>
    </div>
  );
};
