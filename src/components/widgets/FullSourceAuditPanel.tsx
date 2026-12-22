import React from 'react';
import { motion } from 'framer-motion';
import { CheckCircle2, ShieldCheck, AlertTriangle, Database } from 'lucide-react';
import type { FusedWeatherResponse } from '../../types/weather';
import { EASE_OUT_EXPO } from '../../lib/motionPresets';
import { formatTemp } from '../../lib/weatherUtils';

interface FullSourceAuditPanelProps {
  data: FusedWeatherResponse;
  tempUnit: 'C' | 'F';
}

export const FullSourceAuditPanel: React.FC<FullSourceAuditPanelProps> = ({ data, tempUnit }) => {
  const { backtest, sourcesAudit } = data;
  const next24 = data.hourly.slice(0, 24);
  const tMin = Math.min(...next24.map((h) => h.tempMinSpreadC));
  const tMax = Math.max(...next24.map((h) => h.tempMaxSpreadC));
  const span = Math.max(1, tMax - tMin);

  const w = 680;
  const h = 150;
  const pad = 20;
  const xFor = (i: number) => pad + (i / Math.max(1, next24.length - 1)) * (w - pad * 2);
  const yFor = (temp: number) => h - pad - ((temp - tMin) / span) * (h - pad * 2);

  const upperPts = next24.map((pt, i) => `${xFor(i).toFixed(1)},${yFor(pt.tempMaxSpreadC).toFixed(1)}`);
  const lowerPts = [...next24]
    .reverse()
    .map((pt, i) => `${xFor(next24.length - 1 - i).toFixed(1)},${yFor(pt.tempMinSpreadC).toFixed(1)}`);
  const envelopePath = `M ${upperPts.join(' L ')} L ${lowerPts.join(' L ')} Z`;
  const meanPath = `M ${next24.map((pt, i) => `${xFor(i).toFixed(1)},${yFor(pt.tempC).toFixed(1)}`).join(' L ')}`;

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, ease: EASE_OUT_EXPO }}
      className="flex flex-col gap-5"
    >
      {/* Top KPI Cards */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          {
            label: 'Strict-Hour Accuracy',
            value: `${backtest.overallAccuracyPct.toFixed(1)}%`,
            sub: `${backtest.verifiedHours}h 24h-ahead backtest`,
            tone: 'text-[var(--ok-mint)]',
          },
          {
            label: 'Strict "Will Rain" Precision',
            value: `${backtest.strictHourPrecisionPct.toFixed(1)}%`,
            sub: backtest.rainCallsMade > 0 ? `${backtest.rainCallsHit}/${backtest.rainCallsMade} exact-hour hits` : 'Strict 7-gate lock',
            tone: 'text-[var(--rain-ice)]',
          },
          {
            label: 'Strict Lock Floor',
            value: `τ* = ${backtest.calibratedThresholdPct}%`,
            sub: 'No ±1h pad · 7 physical gates',
            tone: 'text-[var(--accent-warm)]',
          },
          {
            label: 'Active Open Sources',
            value: `${backtest.activeSourcesCount} / ${backtest.totalSourcesTracked}`,
            sub: `${backtest.ensembleMemberCount || 206} EPS members (6 centers)`,
            tone: 'text-[var(--text-primary)]',
          },
        ].map((kpi) => (
          <div key={kpi.label} className="maroon-glass rounded-[24px] p-4">
            <div className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--text-muted)]">
              {kpi.label}
            </div>
            <div className={`font-display mt-1 text-2xl font-bold tabular-nums ${kpi.tone}`}>
              {kpi.value}
            </div>
            <div className="mt-0.5 text-[11px] text-[var(--text-secondary)]">{kpi.sub}</div>
          </div>
        ))}
      </div>

      {/* Strictly Proper Scientific Verification Scorecard (POD, FAR, CSI, ETS, FB, Brier, BSS, CRPS) */}
      <div className="maroon-glass rounded-[24px] p-4">
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
          <span className="text-[10px] font-bold uppercase tracking-[0.14em] text-[var(--accent-warm)]">
            Strictly Proper Verification Harness (24h-Ahead Archive · No Vanity % Correct)
          </span>
          <span className="font-mono-num text-[10px] text-[var(--text-muted)]">
            Ideal Freq. Bias ≈ 1.0 · Lower Brier & CRPS = Better
          </span>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-8">
          {[
            { k: 'POD (Hit Rate)', v: `${backtest.podPct.toFixed(1)}%`, tone: 'text-[var(--ok-mint)]' },
            { k: 'FAR (False Alarm)', v: `${backtest.farPct.toFixed(1)}%`, tone: backtest.farPct <= 15 ? 'text-[var(--ok-mint)]' : 'text-[#FF9DB5]' },
            { k: 'CSI (Threat)', v: `${backtest.csiPct.toFixed(1)}%`, tone: 'text-[var(--rain-ice)]' },
            { k: 'ETS (Equitable)', v: `${backtest.etsPct.toFixed(1)}%`, tone: 'text-[var(--rain-ice)]' },
            { k: 'Freq. Bias (FB)', v: `${backtest.frequencyBias.toFixed(2)}`, tone: 'text-[var(--accent-warm)]' },
            { k: 'Brier Score', v: `${backtest.brierScore.toFixed(3)}`, tone: 'text-[var(--text-primary)]' },
            { k: 'Brier Skill (BSS)', v: `${backtest.brierSkillScorePct.toFixed(1)}%`, tone: 'text-[var(--ok-mint)]' },
            { k: 'Mean CRPS', v: `${backtest.meanCrpsMm.toFixed(3)} mm`, tone: 'text-[var(--accent-warm)]' },
          ].map((m) => (
            <div key={m.k} className="rounded-2xl border border-[var(--border-subtle)] bg-[#14040A]/65 px-3 py-2">
              <div className="text-[9px] uppercase tracking-wider text-[var(--text-muted)]">{m.k}</div>
              <div className={`font-mono-num mt-0.5 text-sm font-bold ${m.tone}`}>{m.v}</div>
            </div>
          ))}
        </div>
      </div>

      {/* Multi-Model Temperature Spread Envelope */}
      <div className="maroon-glass rounded-[28px] p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-base font-bold text-[var(--text-primary)]">
              24-Hour Multi-Model Temperature Envelope & Consensus
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Shaded ribbon shows min–max spread across all global NWP, AI, and independent models.
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent-warm-soft)] px-3 py-1 text-[10px] font-semibold text-[var(--accent-warm)]">
            <ShieldCheck className="h-3.5 w-3.5" />
            {backtest.backtestPeriodLabel}
          </span>
        </div>

        <svg viewBox={`0 0 ${w} ${h}`} className="h-44 w-full">
          <path d={envelopePath} fill="rgba(217, 56, 90, 0.24)" />
          <motion.path
            d={meanPath}
            fill="none"
            stroke="#F3A68E"
            strokeWidth="2.8"
            strokeLinecap="round"
            initial={{ pathLength: 0 }}
            animate={{ pathLength: 1 }}
            transition={{ duration: 0.9, ease: EASE_OUT_EXPO }}
          />
          {next24
            .filter((_, i) => i % 4 === 0)
            .map((pt, idx) => {
              const i = idx * 4;
              return (
                <g key={pt.time}>
                  <circle cx={xFor(i)} cy={yFor(pt.tempC)} r="3.5" fill="#FFF3EE" />
                  <text
                    x={xFor(i)}
                    y={h - 4}
                    textAnchor="middle"
                    fill="#98737F"
                    fontSize="10"
                    className="font-mono-num"
                  >
                    {pt.hourLabel}
                  </text>
                </g>
              );
            })}
        </svg>
      </div>

      {/* Full 15-Source Table */}
      <div className="maroon-glass overflow-hidden rounded-[28px] p-5">
        <div className="mb-3 flex items-center gap-2 text-xs font-bold uppercase tracking-[0.14em] text-[var(--accent-warm)]">
          <Database className="h-4 w-4" />
          All {backtest.totalSourcesTracked} Open-Source Meteorological Systems & Judgement Feeds
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                <th className="py-2.5 pr-3">Source / Model</th>
                <th className="py-2.5 pr-3">Category</th>
                <th className="py-2.5 pr-3">Status</th>
                <th className="py-2.5 pr-3 text-right">Skill Weight</th>
                <th className="py-2.5 pr-3 text-right">Temp MAE</th>
                <th className="py-2.5 pr-3 text-right">Rain Brier</th>
                <th className="py-2.5 pr-3 text-right">Now Temp</th>
                <th className="py-2.5 text-right">Horizon</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.05]">
              {sourcesAudit.map((src) => (
                <tr key={src.id} className="hover:bg-white/[0.03] transition-colors">
                  <td className="py-2.5 pr-3">
                    <div className="font-semibold text-[var(--text-primary)]">{src.name}</div>
                    <div className="text-[10px] text-[var(--text-muted)]">
                      {src.provider} · {src.licenseNote}
                    </div>
                  </td>
                  <td className="py-2.5 pr-3">
                    <span className="rounded-full bg-white/[0.06] px-2 py-0.5 text-[10px] text-[var(--text-secondary)]">
                      {src.category}
                    </span>
                  </td>
                  <td className="py-2.5 pr-3">
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold capitalize ${
                        src.status === 'online'
                          ? 'bg-[#5EF2B6]/14 text-[var(--ok-mint)]'
                          : src.status === 'partial'
                            ? 'bg-[#FBBF24]/14 text-[var(--watch-amber)]'
                            : 'bg-[#D9385A]/20 text-[#FF9EB1]'
                      }`}
                    >
                      {src.status === 'online' ? (
                        <CheckCircle2 className="h-3 w-3" />
                      ) : (
                        <AlertTriangle className="h-3 w-3" />
                      )}
                      {src.status}
                    </span>
                  </td>
                  <td className="py-2.5 pr-3 text-right font-mono-num font-semibold text-[var(--accent-warm)]">
                    {src.weightPct > 0 ? `${src.weightPct.toFixed(1)}%` : 'Assist'}
                  </td>
                  <td className="py-2.5 pr-3 text-right font-mono-num text-[var(--text-secondary)]">
                    {src.tempMaeC != null ? `±${src.tempMaeC.toFixed(2)}°C` : '—'}
                  </td>
                  <td className="py-2.5 pr-3 text-right font-mono-num text-[var(--text-secondary)]">
                    {src.brierScore != null ? src.brierScore.toFixed(3) : '—'}
                  </td>
                  <td className="py-2.5 pr-3 text-right font-mono-num text-[var(--text-primary)]">
                    {src.currentTempC != null ? formatTemp(src.currentTempC, tempUnit, 1) : '—'}
                  </td>
                  <td className="py-2.5 text-right font-mono-num text-[var(--text-muted)]">
                    {src.horizonHours}h
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </motion.div>
  );
};
