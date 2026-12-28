import type { CostLossProfile, HourlyConsensusPoint, RainVerdict } from '../types/weather.js';
import {
  evaluateSelectiveVerdict,
  type SelectiveDecision,
} from '../../server/atmosphericPhysics.js';

export type GroundTruthCategory = 'dry' | 'drizzle' | 'rain' | 'heavy';

export interface GroundTruthReport {
  id: string;
  timestampMs: number;
  lat: number;
  lon: number;
  locationName: string;
  issuedProbPct: number;
  issuedMm: number;
  issuedVerdict: string;
  observed: GroundTruthCategory;
}

export interface KalmanRegionState {
  biasOffset: number; // Additive probability correction in [-0.18, +0.18]
  variance: number; // Posterior uncertainty P_k
  reportCount: number;
  updatedAtMs: number;
}

export interface LocalVerificationStats {
  totalReports: number;
  brierScore: number | null;
  hitCount: number;
  falseAlarmCount: number;
  missCount: number;
  correctDryCount: number;
  biasOffsetPct: number;
  recentReport: GroundTruthReport | null;
}

export interface EffectiveHourJudgement {
  adjustedProbPct: number;
  kalmanDeltaPct: number;
  effectiveVerdict: RainVerdict;
  badgeLabel: string;
  badgeTone: 'will_rain' | 'likely' | 'watch' | 'uncertain_dry' | 'confirmed_dry';
  effectiveReason: string;
  selectiveDecision: SelectiveDecision;
  liveCheckInActive: boolean;
  recentCheckInAgeMin: number | null;
}

const REPORTS_KEY = 'crimson-ground-truth-reports-v1';
const KALMAN_KEY = 'crimson-kalman-bias-v1';
const MAX_REPORTS = 80;

// 1D Recursive Kalman Filter hyperparameters (process noise Q, observation noise R)
const KALMAN_Q = 0.008;
const KALMAN_R = 0.06;

export function observedCategoryToWetProb(cat: GroundTruthCategory): number {
  if (cat === 'dry') return 0;
  if (cat === 'drizzle') return 0.35;
  return 1.0;
}

/**
 * Pure 1D Recursive Kalman update for local probability bias:
 *   P_k^- = P_{k-1} + Q
 *   K_k   = P_k^- / (P_k^- + R)
 *   x_k   = clamp(x_{k-1} + K_k * (z_k - x_{k-1}), -0.18, +0.18)
 *   P_k   = (1 - K_k) * P_k^-
 */
export function stepKalmanBias(
  prev: KalmanRegionState,
  residualZ: number,
  nowMs = Date.now()
): KalmanRegionState {
  const pPred = prev.variance + KALMAN_Q;
  const kGain = pPred / (pPred + KALMAN_R);
  const nextBias = Math.max(-0.18, Math.min(0.18, prev.biasOffset + kGain * (residualZ - prev.biasOffset)));
  const nextVar = Math.max(0.005, (1 - kGain) * pPred);
  return {
    biasOffset: Number(nextBias.toFixed(4)),
    variance: Number(nextVar.toFixed(4)),
    reportCount: prev.reportCount + 1,
    updatedAtMs: nowMs,
  };
}

/**
 * Fuse an hourly consensus point with local Kalman bias (decaying across +0h..+2h),
 * active mPING ground-truth check-ins (<=45 min), and Chow 3-state abstention so the
 * top badge, Exact %, explanation text, and 3-state box NEVER contradict each other.
 */
export function applyLocalGroundTruthToHour(params: {
  hour: Pick<
    HourlyConsensusPoint,
    | 'epochMs'
    | 'consensusRainProb'
    | 'vicinityRainProb'
    | 'rainVerdict'
    | 'judgementReason'
    | 'judgementGates'
    | 'csgd'
    | 'dewSpreadC'
    | 'cloudCover'
    | 'cloudLowMidPct'
    | 'kinematics'
  >;
  stats: LocalVerificationStats;
  costLossProfile: CostLossProfile;
  radarCoverageActive: boolean;
  nowMs?: number;
}): EffectiveHourJudgement {
  const { hour, stats, costLossProfile, radarCoverageActive } = params;
  const nowMs = params.nowMs ?? Date.now();
  const nowHourMs = Math.floor(nowMs / 3600_000) * 3600_000;
  const hourDiff = Math.round((hour.epochMs - nowHourMs) / 3600_000);
  const isCurrentHour = hourDiff === 0;

  // Apply smooth decaying Kalman correction over +0h (100%), +1h (65%), +2h (35%)
  const kalmanWeight = hourDiff === 0 ? 1 : hourDiff === 1 ? 0.65 : hourDiff === 2 ? 0.35 : 0;
  const kalmanDeltaPct =
    stats.totalReports > 0 && kalmanWeight > 0
      ? Math.round(stats.biasOffsetPct * kalmanWeight)
      : 0;

  let adjustedProbPct = Math.max(0, Math.min(99, hour.consensusRainProb + kalmanDeltaPct));
  let effectiveVerdict: RainVerdict = hour.rainVerdict;
  let effectiveReason = hour.judgementReason;
  let liveCheckInActive = false;
  let recentCheckInAgeMin: number | null = null;

  if (kalmanDeltaPct !== 0) {
    if (effectiveVerdict === 'DRY' && adjustedProbPct >= 30) {
      effectiveVerdict = adjustedProbPct >= 55 ? 'LIKELY_RAIN' : 'RAIN_WATCH';
      effectiveReason = `Local Kalman calibration (${kalmanDeltaPct > 0 ? '+' : ''}${kalmanDeltaPct}% from ${stats.totalReports} reports) lifts this hour to ${adjustedProbPct}% (${hour.consensusRainProb}% raw models).`;
    } else if (/^Low rain risk \(\d+%\)/.test(effectiveReason)) {
      effectiveReason = `Calibrated rain risk ${adjustedProbPct}% (${hour.consensusRainProb}% raw models, ${kalmanDeltaPct > 0 ? '+' : ''}${kalmanDeltaPct}% local Kalman bias).`;
    }
  }

  // Fresh mPING ground-truth report within 45 min overrides current hour immediately
  if (isCurrentHour && stats.recentReport) {
    const rep = stats.recentReport;
    recentCheckInAgeMin = Math.max(0, Math.round((nowMs - rep.timestampMs) / 60_000));
    const ageText = recentCheckInAgeMin === 0 ? 'just now' : `${recentCheckInAgeMin}m ago`;

    if (rep.observed === 'rain' || rep.observed === 'heavy') {
      liveCheckInActive = true;
      effectiveVerdict = 'WILL_RAIN';
      adjustedProbPct = Math.max(adjustedProbPct, rep.observed === 'heavy' ? 95 : 90);
      effectiveReason = `Live ground-truth check-in (${ageText}) confirms ${rep.observed === 'heavy' ? 'heavy rain' : 'active rain'} at your location — overriding model dry bias.`;
    } else if (rep.observed === 'drizzle') {
      liveCheckInActive = true;
      effectiveVerdict = adjustedProbPct >= 55 ? 'LIKELY_RAIN' : 'RAIN_WATCH';
      adjustedProbPct = Math.max(adjustedProbPct, 52);
      effectiveReason = `Live ground-truth check-in (${ageText}) reports drizzle at your location — local Kalman calibration updated.`;
    }
  }

  const saturatedLowCloud =
    hour.kinematics.cloudBaseLclM <= 600 &&
    hour.dewSpreadC <= 2.5 &&
    (hour.kinematics.rh700Pct == null || hour.kinematics.rh700Pct >= 65) &&
    (hour.cloudCover >= 75 || hour.cloudLowMidPct >= 55);

  const hasLiveConfirm =
    (liveCheckInActive && effectiveVerdict === 'WILL_RAIN') ||
    (hour.rainVerdict === 'WILL_RAIN' &&
      hour.judgementGates.some(
        (g) => (g.id === 'radar' || g.id === 'metar' || g.id === 'bmkg_cap') && g.status === 'pass'
      ));

  const selectiveDecision = evaluateSelectiveVerdict(
    adjustedProbPct,
    hour.vicinityRainProb,
    effectiveVerdict,
    costLossProfile,
    hasLiveConfirm,
    {
      csgdDrizzlePct: hour.csgd.drizzleOnsetProbPct,
      csgdRainPct: hour.csgd.measurableRainProbPct,
      radarCoverageActive: isCurrentHour ? radarCoverageActive : undefined,
      saturatedLowCloud,
    }
  );

  let badgeLabel: string;
  let badgeTone: EffectiveHourJudgement['badgeTone'];

  if (liveCheckInActive && effectiveVerdict === 'WILL_RAIN') {
    badgeLabel = stats.recentReport?.observed === 'heavy' ? 'HEAVY RAIN NOW' : 'RAINING NOW';
    badgeTone = 'will_rain';
  } else if (liveCheckInActive && stats.recentReport?.observed === 'drizzle') {
    badgeLabel = 'DRIZZLE NOW';
    badgeTone = 'watch';
  } else if (effectiveVerdict === 'WILL_RAIN') {
    badgeLabel = 'WILL RAIN';
    badgeTone = 'will_rain';
  } else if (effectiveVerdict === 'LIKELY_RAIN') {
    badgeLabel = 'LIKELY RAIN';
    badgeTone = 'likely';
  } else if (effectiveVerdict === 'RAIN_WATCH') {
    badgeLabel = 'RAIN WATCH';
    badgeTone = 'watch';
  } else if (selectiveDecision.state === 'DEFINITE_DRY') {
    badgeLabel = 'CONFIRMED DRY';
    badgeTone = 'confirmed_dry';
  } else if (hour.csgd.drizzleOnsetProbPct >= 30) {
    badgeLabel = 'DRIZZLE RISK';
    badgeTone = 'uncertain_dry';
  } else {
    badgeLabel = 'LOW RISK · UNCERTAIN';
    badgeTone = 'uncertain_dry';
  }

  return {
    adjustedProbPct,
    kalmanDeltaPct,
    effectiveVerdict,
    badgeLabel,
    badgeTone,
    effectiveReason,
    selectiveDecision,
    liveCheckInActive,
    recentCheckInAgeMin,
  };
}

function regionKey(lat: number, lon: number): string {
  return `${lat.toFixed(1)},${lon.toFixed(1)}`;
}

function loadReports(): GroundTruthReport[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(REPORTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as GroundTruthReport[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function loadKalmanMap(): Record<string, KalmanRegionState> {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(KALMAN_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, KalmanRegionState>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function getLocalVerificationStats(lat: number, lon: number): LocalVerificationStats {
  const reports = loadReports();
  const kMap = loadKalmanMap();
  const key = regionKey(lat, lon);
  const kState = kMap[key];

  // Decay Kalman bias slightly if stale (> 7 days)
  const ageDays = kState ? (Date.now() - kState.updatedAtMs) / 86_400_000 : 0;
  const effectiveBias = kState ? kState.biasOffset * Math.exp(-ageDays / 14) : 0;

  let brierSum = 0;
  let hits = 0;
  let fa = 0;
  let misses = 0;
  let dryOk = 0;

  for (const r of reports) {
    const obsBin = r.observed === 'rain' || r.observed === 'heavy' ? 1 : 0;
    const fProb = r.issuedProbPct / 100;
    brierSum += (fProb - obsBin) * (fProb - obsBin);

    const calledWet = r.issuedProbPct >= 55;
    if (calledWet && obsBin === 1) hits++;
    else if (calledWet && obsBin === 0) fa++;
    else if (!calledWet && obsBin === 1) misses++;
    else dryOk++;
  }

  const nowMs = Date.now();
  const recentReport =
    reports.find(
      (r) =>
        nowMs - r.timestampMs <= 45 * 60_000 &&
        Math.abs(r.lat - lat) <= 0.12 &&
        Math.abs(r.lon - lon) <= 0.12
    ) ?? null;

  return {
    totalReports: reports.length,
    brierScore: reports.length > 0 ? Number((brierSum / reports.length).toFixed(3)) : null,
    hitCount: hits,
    falseAlarmCount: fa,
    missCount: misses,
    correctDryCount: dryOk,
    biasOffsetPct: Math.round(effectiveBias * 100),
    recentReport,
  };
}

export function recordGroundTruthReport(input: {
  lat: number;
  lon: number;
  locationName: string;
  issuedProbPct: number;
  issuedMm: number;
  issuedVerdict: string;
  observed: GroundTruthCategory;
}): LocalVerificationStats {
  const nowMs = Date.now();
  const report: GroundTruthReport = {
    id: `${nowMs}-${Math.random().toString(36).slice(2, 7)}`,
    timestampMs: nowMs,
    ...input,
  };

  const reports = [report, ...loadReports()].slice(0, MAX_REPORTS);
  const kMap = loadKalmanMap();
  const key = regionKey(input.lat, input.lon);
  const prev: KalmanRegionState = kMap[key] ?? {
    biasOffset: 0,
    variance: 0.05,
    reportCount: 0,
    updatedAtMs: nowMs,
  };

  const obsSignal = observedCategoryToWetProb(input.observed);
  const residualZ = obsSignal - input.issuedProbPct / 100;
  kMap[key] = stepKalmanBias(prev, residualZ, nowMs);

  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(REPORTS_KEY, JSON.stringify(reports));
      localStorage.setItem(KALMAN_KEY, JSON.stringify(kMap));
    } catch {
      // Ignore storage quota errors
    }
  }

  return getLocalVerificationStats(input.lat, input.lon);
}
