import React, { useState } from 'react';
import { motion } from 'framer-motion';
import {
  CloudRain,
  Copy,
  Check,
  ExternalLink,
  Palette,
  Play,
  ShieldCheck,
  Sliders,
  Sparkles,
} from 'lucide-react';
import type { FusedWeatherResponse } from '../../types/weather';
import {
  EASE_OUT_EXPO,
  MAROON_THEMES,
  MOTION_PRESETS,
  type MaroonThemeId,
  type MotionFeelId,
} from '../../lib/motionPresets';
import { WeatherGlyph } from '../motion/WeatherGlyph';
import { AnimatedNumber } from '../motion/AnimatedNumber';
import { describeWmoCode, formatTemp } from '../../lib/weatherUtils';

export type StandaloneWidgetKind = 'square' | 'rain-pill' | 'duo' | 'week';

export const StandaloneWidgetCard: React.FC<{
  kind: StandaloneWidgetKind;
  data: FusedWeatherResponse;
  tempUnit: 'C' | 'F';
  motionFeel: MotionFeelId;
}> = ({ kind, data, tempUnit, motionFeel }) => {
  const convert = (c: number) => (tempUnit === 'F' ? (c * 9) / 5 + 32 : c);
  const wmo = describeWmoCode(data.current.weatherCode);
  const alert = data.nextRainAlert;
  const isWillRain = alert.verdict === 'WILL_RAIN';
  const isLikely = alert.verdict === 'LIKELY_RAIN';
  const next5 = data.hourly.slice(0, 5);
  const transition = MOTION_PRESETS[motionFeel].transition;

  if (kind === 'square') {
    return (
      <motion.div
        whileHover={{ y: -4, scale: 1.015 }}
        whileTap={{ scale: 0.985 }}
        transition={transition}
        className="maroon-glass-active relative flex h-[220px] w-full max-w-[230px] flex-col justify-between overflow-hidden rounded-[32px] p-5"
      >
        <div className="pointer-events-none absolute -right-8 -top-8 h-28 w-28 rounded-full bg-[#D9385A]/30 blur-2xl" />
        <div className="flex items-start justify-between">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[var(--accent-warm)]">
              {data.location.name}
            </p>
            <p className="text-[11px] text-[var(--text-secondary)]">{wmo.short}</p>
          </div>
          <WeatherGlyph code={data.current.weatherCode} size={34} />
        </div>

        <AnimatedNumber
          value={convert(data.current.tempC)}
          suffix="°"
          className="font-display text-6xl font-bold leading-none text-[#FFF3EE]"
        />

        <div className="flex items-center justify-between text-[10px] font-semibold">
          <span className={isWillRain ? 'text-[var(--rain-ice)]' : isLikely ? 'text-[#FF9DB5]' : alert.verdict === 'RAIN_WATCH' ? 'text-[var(--watch-amber)]' : 'text-[var(--ok-mint)]'}>
            {isWillRain
              ? `${alert.targetHourLabel} LOCK`
              : isLikely
                ? `${alert.targetHourLabel} LIKELY`
                : alert.verdict === 'RAIN_WATCH'
                  ? `${alert.targetHourLabel} WATCH`
                  : alert.headline.includes('CONFIRMED')
                    ? 'DRY LOCK'
                    : 'LOW RISK'}
          </span>
          <span className="font-mono-num text-[var(--text-secondary)]">
            {data.backtest.overallAccuracyPct.toFixed(0)}% acc
          </span>
        </div>
      </motion.div>
    );
  }

  if (kind === 'rain-pill') {
    return (
      <motion.div
        whileHover={{ y: -3, scale: 1.012 }}
        whileTap={{ scale: 0.988 }}
        transition={transition}
        className="maroon-glass-active relative flex w-full max-w-[390px] items-center justify-between gap-4 overflow-hidden rounded-full px-5 py-3.5"
      >
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#1C050C]/75">
            {isWillRain && (
              <span className="radar-ping absolute inset-0 rounded-full bg-[#7CE8FF]/30" />
            )}
            <CloudRain className={`h-5 w-5 ${isWillRain ? 'text-[var(--rain-ice)]' : 'text-[var(--accent-warm)]'}`} />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="truncate text-xs font-extrabold uppercase tracking-[0.12em] text-[#FFF3EE]">
                {alert.headline}
              </span>
            </div>
            <p className="truncate text-[11px] text-[var(--text-secondary)]">
              {data.location.name} · {alert.modelsAgreeing}/{alert.totalModels || 12} models
            </p>
          </div>
        </div>
        <div className="shrink-0 text-right">
          <div className="font-mono-num text-lg font-bold text-[var(--rain-ice)]">
            {alert.consensusRainProb}%
          </div>
          <div className="text-[9px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            calibrated
          </div>
        </div>
      </motion.div>
    );
  }

  if (kind === 'duo') {
    return (
      <motion.div
        whileHover={{ y: -4, scale: 1.01 }}
        whileTap={{ scale: 0.988 }}
        transition={transition}
        className="maroon-glass relative flex w-full max-w-[390px] flex-col gap-4 overflow-hidden rounded-[30px] p-5"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <WeatherGlyph code={data.current.weatherCode} size={40} />
            <div>
              <div className="font-display text-3xl font-bold text-[var(--text-primary)] leading-none">
                {formatTemp(data.current.tempC, tempUnit, 0)}
              </div>
              <div className="mt-1 text-[11px] text-[var(--text-secondary)]">
                {data.location.name} · {wmo.short}
              </div>
            </div>
          </div>
          <span className="inline-flex items-center gap-1 rounded-full bg-[#5EF2B6]/15 px-2.5 py-1 text-[10px] font-bold text-[var(--ok-mint)]">
            <ShieldCheck className="h-3 w-3" />
            {data.backtest.overallAccuracyPct.toFixed(0)}%
          </span>
        </div>

        <div className="grid grid-cols-5 gap-2">
          {next5.map((h) => (
            <div
              key={h.time}
              className="flex flex-col items-center gap-1.5 rounded-2xl border border-[var(--border-subtle)] bg-[#1A050C]/65 py-2.5"
            >
              <span className="font-mono-num text-[9px] text-[var(--text-muted)]">
                {h.hourLabel}
              </span>
              <div className="flex h-8 w-2.5 items-end overflow-hidden rounded-full bg-white/[0.06]">
                <div
                  className={`w-full rounded-full ${
                    h.rainVerdict === 'WILL_RAIN'
                      ? 'bg-[var(--rain-ice)]'
                      : h.rainVerdict === 'LIKELY_RAIN'
                        ? 'bg-[#FF7A99]'
                        : h.rainVerdict === 'RAIN_WATCH'
                          ? 'bg-[var(--watch-amber)]'
                          : 'bg-[#D9385A]'
                  }`}
                  style={{ height: `${Math.max(15, h.consensusRainProb)}%` }}
                />
              </div>
              <span className="font-mono-num text-[11px] font-semibold text-[var(--text-primary)]">
                {formatTemp(h.tempC, tempUnit, 0)}
              </span>
            </div>
          ))}
        </div>
      </motion.div>
    );
  }

  return (
    <motion.div
      whileHover={{ y: -4, scale: 1.008 }}
      transition={transition}
      className="maroon-glass w-full max-w-[460px] rounded-[30px] p-5"
    >
      <div className="mb-3 flex items-center justify-between">
        <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-[var(--accent-warm)]">
          7-Day · {data.location.name}
        </span>
        <span className="font-mono-num text-[10px] text-[var(--text-muted)]">
          {data.backtest.activeSourcesCount} Sources
        </span>
      </div>
      <div className="grid grid-cols-7 gap-1.5">
        {data.daily.map((d) => (
          <div
            key={d.date}
            className="flex flex-col items-center gap-1 rounded-2xl border border-[var(--border-subtle)] bg-[#19050B]/60 px-1 py-2.5"
          >
            <span className="text-[10px] font-semibold text-[var(--text-secondary)]">
              {d.dayLabel.slice(0, 3)}
            </span>
            <WeatherGlyph code={d.weatherCode} size={22} />
            <span className="font-mono-num text-[11px] font-bold text-[var(--text-primary)]">
              {Math.round(convert(d.tempMaxC))}°
            </span>
            <span className="font-mono-num text-[9px] text-[var(--text-muted)]">
              {Math.round(convert(d.tempMinC))}°
            </span>
            <span
              className={`font-mono-num text-[8px] font-bold ${
                d.rainVerdict === 'WILL_RAIN'
                  ? 'text-[var(--rain-ice)]'
                  : 'text-[var(--text-muted)]'
              }`}
            >
              {d.maxRainProb}%
            </span>
          </div>
        ))}
      </div>
    </motion.div>
  );
};

interface WidgetStudioShowcaseProps {
  data: FusedWeatherResponse;
  tempUnit: 'C' | 'F';
  themeId: MaroonThemeId;
  onChangeTheme: (id: MaroonThemeId) => void;
  motionFeel: MotionFeelId;
  onChangeMotionFeel: (id: MotionFeelId) => void;
  visibleWidgets: Record<string, boolean>;
  onToggleWidget: (id: string) => void;
}

const WIDGET_LABELS: Array<{ id: string; label: string }> = [
  { id: 'hero', label: 'Hero Weather Canvas' },
  { id: 'rainClock', label: 'Pinpoint 18:00 Rain Judge' },
  { id: 'sevenDay', label: '1-Week Forecast Bars' },
  { id: 'audit', label: 'Accuracy & Model Weight' },
  { id: 'radar', label: 'Live RainViewer Radar' },
  { id: 'physics', label: 'Cloud Motion & Math Guide' },
  { id: 'wind', label: 'Wind Compass' },
  { id: 'aqi', label: 'Air Quality & UV' },
  { id: 'atmo', label: 'Humidity & Pressure' },
  { id: 'sun', label: 'Solar Horizon Arc' },
];

export const WidgetStudioShowcase: React.FC<WidgetStudioShowcaseProps> = ({
  data,
  tempUnit,
  themeId,
  onChangeTheme,
  motionFeel,
  onChangeMotionFeel,
  visibleWidgets,
  onToggleWidget,
}) => {
  const [replayKey, setReplayKey] = useState(0);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const buildWidgetUrl = (kind: StandaloneWidgetKind) => {
    const params = new URLSearchParams({
      widget: kind,
      lat: String(data.location.latitude),
      lon: String(data.location.longitude),
      name: data.location.name,
      country: data.location.country,
      theme: themeId,
    });
    const baseUrl = new URL('./', window.location.href).href;
    return `${baseUrl}?${params.toString()}`;
  };

  const openPopout = (kind: StandaloneWidgetKind) => {
    const url = buildWidgetUrl(kind);
    window.open(url, `crimson-widget-${kind}`, 'width=440,height=320,menubar=no,toolbar=no,status=no');
  };

  const copyEmbedUrl = async (kind: StandaloneWidgetKind) => {
    const url = buildWidgetUrl(kind);
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(kind);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      setCopiedId(null);
    }
  };

  const activePreset = MOTION_PRESETS[motionFeel];
  const [x1, y1, x2, y2] = activePreset.bezier;

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, ease: EASE_OUT_EXPO }}
      className="flex flex-col gap-5"
    >
      {/* Controls Row: Maroon Palette + Animation Curve Lab */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Maroon Theme Switcher */}
        <div className="maroon-glass rounded-[28px] p-5">
          <div className="mb-3 flex items-center gap-2 text-xs font-bold uppercase tracking-[0.14em] text-[var(--accent-warm)]">
            <Palette className="h-4 w-4" />
            Maroon Red Color Combinations
          </div>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            {MAROON_THEMES.map((theme) => {
              const active = theme.id === themeId;
              return (
                <button
                  key={theme.id}
                  type="button"
                  onClick={() => onChangeTheme(theme.id)}
                  className={`flex flex-col gap-2 rounded-2xl border p-3 text-left transition-all cursor-pointer ${
                    active
                      ? 'border-[var(--border-strong)] bg-[var(--maroon-primary)]/70 shadow-lg'
                      : 'border-[var(--border-subtle)] bg-[#1A050C]/55 hover:border-[var(--border-strong)]'
                  }`}
                >
                  <div className="flex h-5 w-full overflow-hidden rounded-full border border-white/15">
                    {theme.swatches.map((hex) => (
                      <span key={hex} className="flex-1" style={{ backgroundColor: hex }} />
                    ))}
                  </div>
                  <div>
                    <div className="text-xs font-bold text-[var(--text-primary)]">{theme.name}</div>
                    <div className="text-[10px] text-[var(--text-secondary)]">{theme.subtitle}</div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Interactive Animation Physics & Easing Visualizer */}
        <div className="maroon-glass rounded-[28px] p-5">
          <div className="mb-3 flex items-center justify-between">
            <span className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.14em] text-[var(--accent-warm)]">
              <Sparkles className="h-4 w-4" />
              Animation & Easing Studio
            </span>
            <button
              type="button"
              onClick={() => setReplayKey((k) => k + 1)}
              className="inline-flex items-center gap-1 rounded-full border border-[var(--border-strong)] bg-[var(--maroon-primary)]/70 px-3 py-1 text-[10px] font-bold text-[var(--text-primary)] hover:scale-105 transition cursor-pointer"
            >
              <Play className="h-3 w-3" />
              Replay Curve
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {(Object.keys(MOTION_PRESETS) as MotionFeelId[]).map((id) => {
              const preset = MOTION_PRESETS[id];
              const active = id === motionFeel;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    onChangeMotionFeel(id);
                    setReplayKey((k) => k + 1);
                  }}
                  className={`rounded-xl border px-2.5 py-2 text-left text-[11px] font-semibold transition cursor-pointer ${
                    active
                      ? 'border-[var(--border-strong)] bg-[var(--maroon-primary)]/80 text-[var(--text-primary)]'
                      : 'border-[var(--border-subtle)] bg-[#1A050C]/55 text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>

          <div className="mt-3 flex items-center gap-4 rounded-2xl border border-[var(--border-subtle)] bg-[#16040A]/70 p-3">
            <svg viewBox="0 0 100 68" className="h-14 w-24 shrink-0 overflow-visible">
              <rect x="10" y="8" width="80" height="50" fill="none" stroke="rgba(255,255,255,0.1)" />
              <line x1="10" y1="58" x2="90" y2="8" stroke="rgba(255,255,255,0.12)" strokeDasharray="3 3" />
              <path
                d={`M 10 58 C ${10 + x1 * 80} ${58 - y1 * 50}, ${10 + x2 * 80} ${58 - y2 * 50}, 90 8`}
                fill="none"
                stroke="#F3A68E"
                strokeWidth="2.5"
                strokeLinecap="round"
              />
            </svg>
            <div className="flex-1 min-w-0 space-y-1.5">
              <div className="font-mono-num text-[10px] text-[var(--accent-warm)]">
                {activePreset.curveLabel}
              </div>
              <p className="text-[11px] text-[var(--text-secondary)]">
                {activePreset.description}
              </p>
              <div className="relative h-2.5 w-full overflow-hidden rounded-full bg-white/[0.06]">
                <motion.div
                  key={`${motionFeel}-${replayKey}`}
                  initial={{ x: '0%' }}
                  animate={{ x: '84%' }}
                  transition={activePreset.transition}
                  className="absolute inset-y-0 left-0 w-10 rounded-full bg-gradient-to-r from-[#D9385A] to-[#F3A68E]"
                />
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Standalone Pop-Out Widgets Showcase */}
      <div className="maroon-glass rounded-[28px] p-6">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-lg font-bold text-[var(--text-primary)]">
              Standalone Pop-Out Maroon Widgets
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Launch any widget as a live floating mini-window or copy its standalone embed URL.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
          {(
            [
              { kind: 'square' as const, title: 'Maroon Velvet Square (1×1)' },
              { kind: 'rain-pill' as const, title: 'Pinpoint Rain Verdict Pill' },
              { kind: 'duo' as const, title: 'Crimson Duo Hourly Card (2×1)' },
              { kind: 'week' as const, title: '7-Day Maroon Ribbon (4×1)' },
            ]
          ).map(({ kind, title }) => (
            <div
              key={kind}
              className="flex flex-col items-center justify-between gap-4 rounded-3xl border border-[var(--border-subtle)] bg-[#14040A]/55 p-5"
            >
              <div className="flex w-full items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[var(--text-secondary)]">{title}</span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => copyEmbedUrl(kind)}
                    className="inline-flex items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-white/[0.04] px-2.5 py-1 text-[10px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    {copiedId === kind ? (
                      <>
                        <Check className="h-3 w-3 text-[var(--ok-mint)]" /> Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" /> Embed URL
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => openPopout(kind)}
                    className="inline-flex items-center gap-1 rounded-full border border-[var(--border-strong)] bg-[var(--maroon-primary)]/75 px-2.5 py-1 text-[10px] font-semibold text-[var(--text-primary)] hover:scale-105 transition cursor-pointer"
                  >
                    <ExternalLink className="h-3 w-3" /> Pop-Out
                  </button>
                </div>
              </div>

              <div className="flex min-h-[120px] w-full items-center justify-center">
                <StandaloneWidgetCard
                  kind={kind}
                  data={data}
                  tempUnit={tempUnit}
                  motionFeel={motionFeel}
                />
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Bento Dashboard Widget Visibility Controls */}
      <div className="maroon-glass rounded-[28px] p-5">
        <div className="mb-3 flex items-center gap-2 text-xs font-bold uppercase tracking-[0.14em] text-[var(--accent-warm)]">
          <Sliders className="h-4 w-4" />
          Toggle Bento Dashboard Widgets
        </div>
        <div className="flex flex-wrap gap-2">
          {WIDGET_LABELS.map((w) => {
            const on = visibleWidgets[w.id] !== false;
            return (
              <button
                key={w.id}
                type="button"
                onClick={() => onToggleWidget(w.id)}
                className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition cursor-pointer ${
                  on
                    ? 'border-[var(--border-strong)] bg-[var(--maroon-primary)]/75 text-[var(--text-primary)]'
                    : 'border-[var(--border-subtle)] bg-[#14040A]/55 text-[var(--text-muted)] line-through'
                }`}
              >
                <span
                  className={`h-2 w-2 rounded-full ${
                    on ? 'bg-[var(--ok-mint)]' : 'bg-[var(--text-muted)]'
                  }`}
                />
                {w.label}
              </button>
            );
          })}
        </div>
      </div>
    </motion.div>
  );
};
