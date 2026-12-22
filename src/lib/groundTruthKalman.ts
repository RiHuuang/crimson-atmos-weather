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
