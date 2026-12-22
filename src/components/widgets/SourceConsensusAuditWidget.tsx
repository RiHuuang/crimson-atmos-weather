import React from 'react';
import { motion } from 'framer-motion';
import { ShieldCheck, Sparkles, Activity } from 'lucide-react';
import type { FusedWeatherResponse } from '../../types/weather';
import { InteractiveWidgetCard } from '../motion/InteractiveWidgetCard';
import { AnimatedNumber } from '../motion/AnimatedNumber';
import { EASE_OUT_EXPO, type MotionFeelId } from '../../lib/motionPresets';

interface SourceConsensusAuditWidgetProps {
  data: FusedWeatherResponse;
  motionFeel: MotionFeelId;
  spanClass?: string;
  onExpand?: () => void;
  onOpenAuditTab?: () => void;
}

const RadialGauge: React.FC<{ value: number; label: string; color: string }> = ({
  value,
  label,
  color,
}) => {
  const r = 30;
  const circ = 2 * Math.PI * r;
  const clamped = Math.max(0, Math.min(100, value));
  const targetOffset = circ * (1 - clamped / 100);

  return (
    <div className="flex flex-col items-center gap-1.5">
      <div className="relative h-20 w-20">
        <svg className="h-20 w-20 -rotate-90" viewBox="0 0 76 76">
          <circle
            cx="38"
            cy="38"
            r={r}
            fill="none"
            stroke="rgba(255,255,255,0.08)"
            strokeWidth="6"
          />
          <motion.circle
            cx="38"
            cy="38"
            r={r}
            fill="none"
            stroke={color}
            strokeWidth="6"
            strokeLinecap="round"
            strokeDasharray={circ}
            initial={{ strokeDashoffset: circ }}
            animate={{ strokeDashoffset: targetOffset }}
            transition={{ duration: 0.9, ease: EASE_OUT_EXPO }}
          />
        </svg>
        <div className="absolute inset-0 flex items-center justify-center">
          <AnimatedNumber
            value={clamped}
            decimals={0}
            suffix="%"
            className="font-mono-num text-sm font-bold text-[var(--text-primary)]"
          />
        </div>
      </div>
      <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
        {label}
      </span>
    </div>
  );
};

export const SourceConsensusAuditWidget: React.FC<SourceConsensusAuditWidgetProps> = ({
  data,
  motionFeel,
  spanClass = 'md:col-span-2 lg:col-span-2',
  onExpand,
  onOpenAuditTab,
}) => {
  const { backtest, sourcesAudit } = data;
  const topSources = [...sourcesAudit]
    .filter((s) => s.weightPct > 0)
    .sort((a, b) => b.weightPct - a.weightPct)
    .slice(0, 6);

  return (
    <InteractiveWidgetCard
      motionFeel={motionFeel}
      spanClass={spanClass}
      title="7-Gate Judgement & Super-Ensemble"
      badge={`${backtest.verifiedHours}h 24h-Ahead Backtest`}
      layoutId="widget-audit"
      onExpand={onExpand}
      testId="accuracy-audit-widget"
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        {/* Dual Accuracy Radial Rings */}
        <div className="flex shrink-0 items-center justify-center gap-4 rounded-2xl border border-[var(--border-subtle)] bg-[#19050B]/65 p-3.5">
          <RadialGauge
            value={backtest.overallAccuracyPct}
            label="Strict Acc."
            color="#5EF2B6"
          />
          <RadialGauge
            value={backtest.strictHourPrecisionPct}
            label="Lock Prec."
            color="#7CE8FF"
          />
        </div>

        {/* Model Weight Bars */}
        <div className="flex-1 space-y-2">
          <div className="flex items-center justify-between text-[11px]">
            <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
              <ShieldCheck className="h-3.5 w-3.5 text-[var(--ok-mint)]" />
              Calibrated threshold τ* = {backtest.calibratedThresholdPct}%
            </span>
            {onOpenAuditTab && (
              <button
                type="button"
                onClick={onOpenAuditTab}
                className="text-[10px] font-semibold uppercase tracking-wider text-[var(--accent-warm)] hover:underline cursor-pointer"
              >
                Full {backtest.totalSourcesTracked}-Source Audit →
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 gap-1.5">
            {topSources.map((src, i) => (
              <div key={src.id} className="grid grid-cols-[96px_1fr_38px] items-center gap-2 text-[11px]">
                <span className="truncate text-[var(--text-secondary)]">{src.shortName}</span>
                <div className="h-2 overflow-hidden rounded-full bg-white/[0.06]">
                  <motion.div
                    initial={{ scaleX: 0 }}
                    animate={{ scaleX: 1 }}
                    transition={{ duration: 0.65, delay: i * 0.05, ease: EASE_OUT_EXPO }}
                    style={{
                      width: `${Math.min(100, (src.weightPct / 30) * 100)}%`,
                      transformOrigin: 'left',
                    }}
                    className="h-full rounded-full bg-gradient-to-r from-[#800020] via-[#D9385A] to-[#F3A68E]"
                  />
                </div>
                <span className="text-right font-mono-num text-[10px] text-[var(--accent-warm)]">
                  {src.weightPct.toFixed(1)}%
                </span>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2.5 pt-1 text-[10px] text-[var(--text-muted)]">
            <span className="inline-flex items-center gap-1">
              <Sparkles className="h-3 w-3 text-[var(--accent-warm)]" />
              {backtest.ensembleMemberCount || 206}-EPS · {backtest.activeSourcesCount}/{backtest.totalSourcesTracked} online
            </span>
            <span className="inline-flex items-center gap-1 font-mono-num text-[var(--rain-ice)]">
              <Activity className="h-3 w-3" />
              FAR {backtest.farPct}% · CSI {backtest.csiPct}% · BSS {backtest.brierSkillScorePct}% · CRPS {backtest.meanCrpsMm}mm
            </span>
          </div>
        </div>
      </div>
    </InteractiveWidgetCard>
  );
};
