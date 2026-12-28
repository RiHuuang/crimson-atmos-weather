import type { HourlyConsensusPoint, NextRainAlert } from '../types/weather';
import type { EffectiveHourJudgement, LocalVerificationStats } from './groundTruthKalman';

export interface SimpleRainDisplay {
  chancePct: number;
  statusLabel: string;
  intensityLabel: string;
  takeaway: string;
  nearbyNote: string | null;
  tone: 'rain' | 'likely' | 'possible' | 'slight' | 'dry';
}

export function describeRainIntensity(precipMm: number): string {
  if (precipMm >= 5) return 'Heavy rain';
  if (precipMm >= 1.5) return 'Moderate rain';
  if (precipMm >= 0.2) return 'Light rain';
  if (precipMm > 0) return 'Very light drizzle';
  return 'No measurable rain';
}

export function buildSimpleRainDisplay(
  hour: Pick<HourlyConsensusPoint, 'precipMm' | 'vicinityRainProb'>,
  eff: EffectiveHourJudgement
): SimpleRainDisplay {
  const pct = eff.adjustedProbPct;
  const mm = hour.precipMm;

  if (eff.liveCheckInActive && eff.badgeLabel === 'RAINING NOW') {
    return {
      chancePct: pct,
      statusLabel: 'Raining now',
      intensityLabel: mm >= 1.5 ? describeRainIntensity(mm) : 'Reported rain',
      takeaway: 'You reported rain outside — your local forecast has been updated.',
      nearbyNote: null,
      tone: 'rain',
    };
  }

  if (eff.liveCheckInActive && eff.badgeLabel === 'DRIZZLE NOW') {
    return {
      chancePct: pct,
      statusLabel: 'Drizzle now',
      intensityLabel: 'Light drizzle',
      takeaway: 'You reported drizzle outside — your local forecast has been updated.',
      nearbyNote: null,
      tone: 'possible',
    };
  }

  const nearbyNote =
    hour.vicinityRainProb >= 40 && hour.vicinityRainProb >= pct + 15
      ? `Showers possible nearby (${hour.vicinityRainProb}% within 10 km)`
      : null;

  if (eff.effectiveVerdict === 'WILL_RAIN') {
    return {
      chancePct: pct,
      statusLabel: 'Rain expected',
      intensityLabel: describeRainIntensity(mm),
      takeaway:
        mm >= 0.2
          ? `High chance of rain (${pct}%), around ${mm.toFixed(1)} mm. Bring an umbrella.`
          : `High chance of rain (${pct}%). Bring an umbrella.`,
      nearbyNote,
      tone: 'rain',
    };
  }

  if (eff.effectiveVerdict === 'LIKELY_RAIN') {
    return {
      chancePct: pct,
      statusLabel: 'Likely rain',
      intensityLabel: describeRainIntensity(mm),
      takeaway:
        mm >= 0.2
          ? `Rain is likely (${pct}%), around ${mm.toFixed(1)} mm. Plan for wet weather.`
          : `Rain is likely (${pct}%). Plan for wet weather.`,
      nearbyNote,
      tone: 'likely',
    };
  }

  if (eff.effectiveVerdict === 'RAIN_WATCH' || pct >= 25) {
    return {
      chancePct: pct,
      statusLabel: 'Rain possible',
      intensityLabel: mm >= 0.2 ? describeRainIntensity(mm) : 'Light rain or drizzle',
      takeaway: `Passing rain or drizzle possible (${pct}%). Keep an umbrella handy.`,
      nearbyNote,
      tone: 'possible',
    };
  }

  if (eff.badgeTone === 'uncertain_dry' || pct >= 12) {
    return {
      chancePct: pct,
      statusLabel: 'Slight chance',
      intensityLabel: 'Mostly dry',
      takeaway: `Small chance of brief drizzle (${pct}%), otherwise mostly dry.`,
      nearbyNote,
      tone: 'slight',
    };
  }

  return {
    chancePct: pct,
    statusLabel: pct <= 5 ? 'Dry' : 'Mostly dry',
    intensityLabel: 'No rain expected',
    takeaway: `Very low chance of rain (${pct}%). Expect dry weather.`,
    nearbyNote,
    tone: 'dry',
  };
}

export interface SimpleHeroAlert {
  headline: string;
  subline: string;
  tone: 'rain' | 'likely' | 'possible' | 'dry';
}

export function buildSimpleHeroAlert(
  alert: NextRainAlert,
  localStats?: LocalVerificationStats
): SimpleHeroAlert {
  const recent = localStats?.recentReport ?? null;
  const ageMin = recent ? Math.max(0, Math.round((Date.now() - recent.timestampMs) / 60_000)) : null;

  if (recent && (recent.observed === 'heavy' || recent.observed === 'rain')) {
    const when = ageMin === 0 ? 'just now' : `${ageMin}m ago`;
    return {
      headline: recent.observed === 'heavy' ? 'Heavy rain right now' : 'Raining right now',
      subline:
        alert.verdict !== 'DRY' && alert.targetWindowLabel
          ? `Reported ${when} · Next rain window: ${alert.targetWindowLabel} (${alert.consensusRainProb}%)`
          : `Reported ${when} · Tap to view hourly chances`,
      tone: 'rain',
    };
  }

  if (recent && recent.observed === 'drizzle' && alert.verdict === 'DRY') {
    const when = ageMin === 0 ? 'just now' : `${ageMin}m ago`;
    return {
      headline: 'Light drizzle right now',
      subline: `Reported ${when} · Tap to view hourly chances`,
      tone: 'possible',
    };
  }

  if (alert.verdict === 'WILL_RAIN') {
    return {
      headline: `${alert.targetWindowLabel} · ${alert.consensusRainProb}% rain chance`,
      subline:
        alert.expectedMm >= 0.2
          ? `Rain expected (~${alert.expectedMm.toFixed(1)} mm) — bring an umbrella`
          : 'Rain expected — bring an umbrella',
      tone: 'rain',
    };
  }

  if (alert.verdict === 'LIKELY_RAIN') {
    return {
      headline: `${alert.targetWindowLabel} · ${alert.consensusRainProb}% rain chance`,
      subline:
        alert.expectedMm >= 0.2
          ? `Likely rain (~${alert.expectedMm.toFixed(1)} mm) — plan for wet weather`
          : 'Likely rain — plan for wet weather',
      tone: 'likely',
    };
  }

  if (alert.verdict === 'RAIN_WATCH') {
    return {
      headline: `${alert.targetWindowLabel} · ${alert.consensusRainProb}% rain chance`,
      subline: 'Passing rain or drizzle possible — keep an umbrella handy',
      tone: 'possible',
    };
  }

  return {
    headline: alert.consensusRainProb <= 10 ? 'Mostly dry next 24 hours' : `Low rain chance (${alert.consensusRainProb}% max)`,
    subline: 'Tap to see hour-by-hour rain chances',
    tone: 'dry',
  };
}
