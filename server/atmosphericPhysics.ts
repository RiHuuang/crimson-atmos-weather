import type {
  ArrivalDistribution,
  ArrivalDistributionPoint,
  CostLossProfile,
  CsgdCalibration,
  CsgdPdfCurve,
  CsgdPdfPoint,
  HourlyConsensusPoint,
  MicrophysicsRegime,
  RadarNowcastTelemetry,
  RainVerdict,
  SelectiveVerdict,
} from '../src/types/weather.js';

// Fundamental thermodynamic constants (Romps 2017, Table 1)
const R_A = 287.04; // Dry air specific gas constant (J kg^-1 K^-1)
const R_V = 461.5; // Water vapor specific gas constant (J kg^-1 K^-1)
const C_PA = 1005.0; // Dry air specific heat at constant pressure
const C_PV = 1870.0; // Water vapor specific heat at constant pressure
const C_VL = 4190.0; // Liquid water specific heat
const C_VV = C_PV - R_V; // Water vapor specific heat at constant volume
const T_TRIP = 273.16; // Triple point temperature of water (K)
const E_0V = 2.374e6; // Internal energy difference at triple point (J kg^-1)
const G_STD = 9.80665; // Standard gravity (m s^-2)

function clampVal(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

/**
 * Murphy & Koop (2005) saturation vapor pressure over liquid water e_{s,w}(T) in Pascals.
 * Valid 123 K < T < 332 K, anchored at triple point 611.657 Pa at 273.16 K.
 */
export function eswMurphyKoop(tempK: number): number {
  const T = clampVal(tempK, 150, 350);
  return Math.exp(
    54.842763 -
      6763.22 / T -
      4.21 * Math.log(T) +
      0.000367 * T +
      Math.tanh(0.0415 * (T - 218.8)) *
        (53.878 - 1331.22 / T - 9.44523 * Math.log(T) + 0.014025 * T)
  );
}

/**
 * Murphy & Koop (2005) saturation vapor pressure over hexagonal ice e_{s,i}(T) in Pascals.
 */
export function esiMurphyKoop(tempK: number): number {
  const T = clampVal(tempK, 120, 273.16);
  return Math.exp(9.550426 - 5723.265 / T + 3.53068 * Math.log(T) - 0.00728332 * T);
}

/**
 * Lower branch W_{-1}(x) of the Lambert W function via Halley's method.
 * Domain: -1/e <= x < 0. Converges to IEEE-754 precision in <= 8 iterations.
 */
export function lambertWm1(xRaw: number): number {
  const minX = -1 / Math.E;
  if (xRaw <= minX + 1e-15) return -1;
  const x = Math.min(-1e-15, xRaw);

  const l1 = Math.log(-x);
  let w = l1 < -1 ? l1 - Math.log(-l1) : -1 - Math.sqrt(2 * (Math.E * x + 1));

  for (let i = 0; i < 10; i++) {
    const ew = Math.exp(w);
    const f = w * ew - x;
    if (Math.abs(f) < 1e-13 * Math.abs(x)) break;
    const fp = ew * (w + 1);
    const fpp = ew * (w + 2);
    const denom = fp - (f * fpp) / (2 * fp);
    if (!Number.isFinite(denom) || Math.abs(denom) < 1e-18) break;
    w -= f / denom;
  }
  return w;
}

export interface RompsLclResult {
  zLclM: number;
  tLclC: number;
  pLclHpa: number;
  espyLclM: number;
  espyErrorM: number;
}

/**
 * Romps (2017) exact analytical Lifting Condensation Level (LCL) expression.
 * Uncertainty <= 5 m across tropical, midlatitude, and arid regimes.
 */
export function computeRompsLcl(
  tempC: number,
  rhPct: number,
  pressureHpa = 1013.25
): RompsLclResult {
  const rh = clampVal(rhPct / 100, 0.02, 1.0);
  const T = tempC + 273.15;
  const p = clampVal(pressureHpa, 400, 1100) * 100;

  if (rh >= 0.996) {
    return {
      zLclM: 0,
      tLclC: Number(tempC.toFixed(2)),
      pLclHpa: Number(pressureHpa.toFixed(1)),
      espyLclM: 0,
      espyErrorM: 0,
    };
  }

  const e = rh * eswMurphyKoop(T);
  const eps = R_A / R_V;
  const qv = clampVal((eps * e) / Math.max(100, p - (1 - eps) * e), 1e-6, 0.08);
  const Rm = (1 - qv) * R_A + qv * R_V;
  const cpm = (1 - qv) * C_PA + qv * C_PV;

  const a = cpm / Rm + (C_VL - C_PV) / R_V;
  const b = -(E_0V - (C_VV - C_VL) * T_TRIP) / (R_V * T);
  const c = b / a;

  const arg = Math.pow(rh, 1 / a) * c * Math.exp(c);
  const wm1 = lambertWm1(arg);
  const tLclK = clampVal((c / wm1) * T, 160, T);
  const pLclPa = p * Math.pow(tLclK / T, cpm / Rm);
  const zLclM = Math.max(0, (cpm / G_STD) * (T - tLclK));

  // Dewpoint via Magnus-Tetens inversion solely for comparing legacy Espy error
  const gamma = Math.log(rh) + (17.625 * tempC) / (243.04 + tempC);
  const tdApprox = (243.04 * gamma) / (17.625 - gamma);
  const espyLclM = Math.max(0, 125 * Math.max(0, tempC - tdApprox));

  return {
    zLclM: Math.round(zLclM),
    tLclC: Number((tLclK - 273.15).toFixed(2)),
    pLclHpa: Number((pLclPa / 100).toFixed(1)),
    espyLclM: Math.round(espyLclM),
    espyErrorM: Number((espyLclM - zLclM).toFixed(1)),
  };
}

/**
 * Lanczos approximation of ln(Gamma(z)) for z > 0.
 */
function lnGamma(z: number): number {
  const g = 7;
  const coefs = [
    0.99999999999980993,
    676.5203681218851,
    -1259.1392167224028,
    771.32342877765313,
    -176.61502916214059,
    12.507343278686905,
    -0.13857109526572012,
    9.9843695780195716e-6,
    1.5056327351493116e-7,
  ];
  if (z < 0.5) {
    return Math.log(Math.PI / Math.sin(Math.PI * z)) - lnGamma(1 - z);
  }
  const zm = z - 1;
  let x = coefs[0];
  for (let i = 1; i < g + 2; i++) {
    x += coefs[i] / (zm + i);
  }
  const t = zm + g + 0.5;
  return 0.5 * Math.log(2 * Math.PI) + (zm + 0.5) * Math.log(t) - t + Math.log(x);
}

/**
 * Regularized lower incomplete gamma function P(k, x) = gamma(k, x) / Gamma(k).
 */
export function regularizedGammaP(kRaw: number, xRaw: number): number {
  if (!Number.isFinite(kRaw) || !Number.isFinite(xRaw) || xRaw <= 0) return 0;
  const k = Math.max(0.08, kRaw);
  const x = Math.max(0, xRaw);
  if (x > k + 40 * Math.sqrt(k) + 40) return 1;

  const logPref = k * Math.log(x) - x - lnGamma(k);
  if (x < k + 1) {
    // Series expansion
    let ap = k;
    let sum = 1 / k;
    let del = sum;
    for (let n = 1; n <= 120; n++) {
      ap += 1;
      del *= x / ap;
      sum += del;
      if (Math.abs(del) < Math.abs(sum) * 1e-11) break;
    }
    return clampVal(sum * Math.exp(logPref), 0, 1);
  }

  // Lentz continued fraction for upper incomplete gamma Q(k, x)
  const fpMin = 1e-30;
  let b = x + 1 - k;
  let c = 1 / fpMin;
  let d = 1 / b;
  let h = d;
  for (let i = 1; i <= 120; i++) {
    const an = -i * (i - k);
    b += 2;
    d = an * d + b;
    if (Math.abs(d) < fpMin) d = fpMin;
    c = b + an / c;
    if (Math.abs(c) < fpMin) c = fpMin;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < 1e-11) break;
  }
  const q = Math.exp(logPref) * h;
  return clampVal(1 - q, 0, 1);
}

/**
 * Fit Censored, Shifted Gamma Distribution (CSGD; Scheuerer & Hamill 2015)
 * to raw ensemble precipitation members:
 *   F_CSG(y; k, theta, delta) = G_{k,theta}(y + delta) for y >= 0,
 *   P(Y = 0) = G_{k,theta}(delta), P(Y >= y0) = 1 - G_{k,theta}(y0 + delta).
 * Produces calibrated probabilities for drizzle onset (0.05 mm/h),
 * WMO/NWS measurable rain (0.254 mm/h), and moderate-heavy rain (2.5 mm/h).
 */
export function fitCsgdFromEnsemble(
  memberVals: number[],
  detConsensusMm: number
): CsgdCalibration {
  const valid = memberVals.filter((v) => Number.isFinite(v) && v >= 0);
  if (valid.length < 5) {
    const pDrizzle = detConsensusMm >= 0.05 ? clampVal(1 - Math.exp(-detConsensusMm / 0.2), 0.05, 0.96) : 0.02;
    const pMeas = detConsensusMm >= 0.15 ? clampVal(1 - Math.exp(-Math.max(0, detConsensusMm - 0.1) / 0.6), 0.02, 0.94) : 0.01;
    const pHeavy = detConsensusMm >= 1.2 ? clampVal(1 - Math.exp(-Math.max(0, detConsensusMm - 1.0) / 3.0), 0.01, 0.9) : 0;
    return {
      dryProbPct: Math.round((1 - pDrizzle) * 100),
      drizzleOnsetProbPct: Math.round(pDrizzle * 100),
      measurableRainProbPct: Math.round(pMeas * 100),
      heavyRainProbPct: Math.round(pHeavy * 100),
      shapeK: 1.0,
      scaleTheta: Number(Math.max(0.25, detConsensusMm).toFixed(2)),
      shiftDelta: 0.25,
    };
  }

  const n = valid.length;
  let mean = 0;
  let dryFrac = 0;
  let drizzleFrac = 0;
  let measFrac = 0;
  let heavyFrac = 0;
  for (const v of valid) {
    mean += v;
    if (v < 0.05) dryFrac++;
    if (v >= 0.05) drizzleFrac++;
    if (v >= 0.254) measFrac++;
    if (v >= 2.5) heavyFrac++;
  }
  mean /= n;
  dryFrac /= n;
  drizzleFrac /= n;
  measFrac /= n;
  heavyFrac /= n;

  // Bone-dry ensemble shortcut
  if (mean < 0.01 && drizzleFrac < 0.03) {
    return {
      dryProbPct: 99,
      drizzleOnsetProbPct: 1,
      measurableRainProbPct: 0,
      heavyRainProbPct: 0,
      shapeK: 0.5,
      scaleTheta: 0.2,
      shiftDelta: 1.5,
    };
  }

  let variance = 0;
  for (const v of valid) {
    const d = v - mean;
    variance += d * d;
  }
  variance = Math.max(variance / Math.max(1, n - 1), 0.04);

  // Blend deterministic anchor slightly into mean to reduce coarse-grid dry/wet lag
  const effMean = Math.max(0.05, mean * 0.78 + Math.max(0, detConsensusMm) * 0.22);
  const targetZeroMass = clampVal(dryFrac, 0.01, 0.985);

  // Moment-matched unshifted shape & scale, then bisect shift delta so G_{k,theta}(delta) = targetZeroMass
  const rawMu = effMean + (targetZeroMass > 0.5 ? 0.35 : 0.12);
  const rawSigma2 = Math.max(variance * 1.15, rawMu * 0.35);
  const shapeK = clampVal((rawMu * rawMu) / rawSigma2, 0.25, 12.0);
  const scaleTheta = clampVal(rawSigma2 / rawMu, 0.12, 18.0);

  let lo = 0;
  let hi = shapeK * scaleTheta * 8 + 10;
  for (let iter = 0; iter < 28; iter++) {
    const mid = 0.5 * (lo + hi);
    const cdf0 = regularizedGammaP(shapeK, mid / scaleTheta);
    if (cdf0 < targetZeroMass) lo = mid;
    else hi = mid;
  }
  const shiftDelta = 0.5 * (lo + hi);

  const cdfAt = (y: number) => regularizedGammaP(shapeK, (y + shiftDelta) / scaleTheta);
  // Blend analytic CSGD exceedance (70%) with empirical ensemble exceedance (30%) for sharp calibration
  const pDrizzle = clampVal(0.7 * (1 - cdfAt(0.05)) + 0.3 * drizzleFrac, 0, 0.99);
  const pMeas = clampVal(0.7 * (1 - cdfAt(0.254)) + 0.3 * measFrac, 0, pDrizzle);
  const pHeavy = clampVal(0.7 * (1 - cdfAt(2.5)) + 0.3 * heavyFrac, 0, pMeas);

  return {
    dryProbPct: Math.round((1 - pDrizzle) * 100),
    drizzleOnsetProbPct: Math.round(pDrizzle * 100),
    measurableRainProbPct: Math.round(pMeas * 100),
    heavyRainProbPct: Math.round(pHeavy * 100),
    shapeK: Number(shapeK.toFixed(2)),
    scaleTheta: Number(scaleTheta.toFixed(2)),
    shiftDelta: Number(shiftDelta.toFixed(2)),
  };
}

/**
 * Classify rain microphysics regime using Romps LCL temperature, freezing level,
 * CAPE, and Convective Inhibition (CIN).
 */
export function classifyMicrophysicsRegime(
  tLclC: number,
  freezingLevelM: number | null,
  cape: number,
  cin: number,
  cloudLowMidPct: number,
  consensusMm: number
): MicrophysicsRegime {
  if (cin >= 120 && consensusMm < 1.5) return 'capped_cin';
  if (cloudLowMidPct < 30 && consensusMm < 0.15) return 'dry_stable';
  if (cape >= 750 || (freezingLevelM != null && freezingLevelM < 3600 && consensusMm >= 0.4)) {
    return 'mixed_wbf_convective';
  }
  if (tLclC >= 16 && (consensusMm >= 0.1 || cloudLowMidPct >= 55)) {
    return 'warm_coalescence';
  }
  return 'dry_stable';
}

export interface CostLossPresetConfig {
  id: CostLossProfile;
  label: string;
  shortLabel: string;
  ratioLabel: string;
  pHigh: number;
  pLow: number;
  actionThreshold: number;
  description: string;
}

export const COST_LOSS_PRESETS: Record<CostLossProfile, CostLossPresetConfig> = {
  strict: {
    id: 'strict',
    label: 'Strict (Near-Zero False Alarm)',
    shortLabel: 'Strict',
    ratioLabel: 'C/L = 88%',
    pHigh: 88,
    pLow: 8,
    actionThreshold: 88,
    description: 'Calls Definite Rain only when ≥88% or live sensor confirmed; abstains in the middle band.',
  },
  commute: {
    id: 'commute',
    label: 'Commute (Balanced)',
    shortLabel: 'Commute',
    ratioLabel: 'C/L = 50%',
    pHigh: 74,
    pLow: 15,
    actionThreshold: 50,
    description: 'Balanced daily commuter protection — flags action above 50%, Definite Rain at ≥74%.',
  },
  outdoor: {
    id: 'outdoor',
    label: 'Outdoor / Motorcycle / Event',
    shortLabel: 'Outdoor/Moto',
    ratioLabel: 'C/L = 25%',
    pHigh: 55,
    pLow: 12,
    actionThreshold: 25,
    description: 'High-loss protection — warns early at ≥25% measurable rain or upwind storms so you never get soaked.',
  },
};

export interface SelectiveDecision {
  state: SelectiveVerdict;
  shouldAct: boolean;
  label: string;
  guidance: string;
}

export interface SelectiveVerdictContext {
  csgdDrizzlePct?: number;
  csgdRainPct?: number;
  radarCoverageActive?: boolean;
  saturatedLowCloud?: boolean;
}

/**
 * Chow's (1970) 3-State Selective Classification paired with Richardson's (2000) Cost–Loss theorem.
 */
export function evaluateSelectiveVerdict(
  exactProbPct: number,
  vicinityProbPct: number,
  rainVerdict: RainVerdict,
  profile: CostLossProfile,
  hasLiveConfirm = false,
  context?: SelectiveVerdictContext
): SelectiveDecision {
  const cfg = COST_LOSS_PRESETS[profile];
  const csgdDrizzle = context?.csgdDrizzlePct ?? 0;
  const csgdRain = context?.csgdRainPct ?? 0;
  const radarBlind = context?.radarCoverageActive === false;
  const saturatedLowCloud = Boolean(context?.saturatedLowCloud);

  if (hasLiveConfirm || (rainVerdict === 'WILL_RAIN' && exactProbPct >= cfg.pHigh)) {
    return {
      state: 'DEFINITE_RAIN',
      shouldAct: true,
      label: 'DEFINITE RAIN',
      guidance:
        profile === 'strict'
          ? 'High-confidence lock (near-zero false alarm tier) — expect real rain.'
          : 'Rain locked for this hour — take full rain protection.',
    };
  }

  if (profile === 'outdoor' && (exactProbPct >= cfg.pHigh || (exactProbPct >= 45 && vicinityProbPct >= 70))) {
    return {
      state: 'DEFINITE_RAIN',
      shouldAct: true,
      label: 'ACT NOW (MOTO/OUTDOOR)',
      guidance: 'Exceeds your 25% Cost–Loss threshold — pack raincoat / adjust route now.',
    };
  }

  // Block false DEFINITE_DRY when CSGD ensemble tail shows meaningful drizzle/rain mass
  // or when saturated tropical low clouds sit under blind Doppler radar.
  const hasDryBlocker =
    csgdDrizzle >= 25 ||
    csgdRain >= 15 ||
    (saturatedLowCloud && radarBlind && (exactProbPct >= 5 || csgdDrizzle >= 18));

  if (exactProbPct <= cfg.pLow && vicinityProbPct < 35 && rainVerdict === 'DRY' && !hasDryBlocker) {
    return {
      state: 'DEFINITE_DRY',
      shouldAct: false,
      label: 'DEFINITE DRY',
      guidance: radarBlind
        ? 'Below lower dry cutoff with dry ensemble tail (note: local Doppler radar offline).'
        : 'Below lower dry cutoff — safe to plan outdoor activities.',
    };
  }

  const shouldAct =
    exactProbPct >= cfg.actionThreshold ||
    (profile === 'outdoor' && (vicinityProbPct >= 55 || csgdRain >= 25));

  const radarSuffix = radarBlind ? ' Local Doppler radar has no coverage.' : '';
  let guidance: string;
  if (hasDryBlocker && exactProbPct <= cfg.pLow) {
    guidance =
      csgdDrizzle >= 25
        ? `CSGD shows ${csgdDrizzle}% drizzle / ${csgdRain}% rain tail — cannot confirm dry.${radarSuffix}`
        : `Saturated low cloud base while Doppler radar is offline — passing drizzle or light rain possible.`;
  } else if (profile === 'strict') {
    guidance = `In abstention band (${cfg.pLow}%–${cfg.pHigh}%) — no binary promise; inspect live sky & p25–p75 range.${radarSuffix}`;
  } else if (shouldAct) {
    guidance = `Above your ${cfg.actionThreshold}% C/L action line — carry an umbrella, though dry pockets remain.`;
  } else {
    guidance = `Below your ${cfg.actionThreshold}% C/L line — watch live sky/radar before leaving.${radarSuffix}`;
  }

  return {
    state: 'UNCERTAIN_ABSTAIN',
    shouldAct,
    label: radarBlind ? 'UNCERTAIN — CHECK SKY' : 'UNCERTAIN — CHECK RADAR',
    guidance,
  };
}

/**
 * Evaluate the continuous shifted-Gamma probability density function
 * g_{k,theta}(y + delta) for y > 0 alongside the discrete dry spike P(Y = 0).
 * Used to render the true mixed discrete-continuous CSGD rainfall distribution graphic.
 */
export function sampleCsgdPdfCurve(
  csgd: CsgdCalibration,
  p90Mm = 2.0,
  numBins = 28
): CsgdPdfCurve {
  const k = Math.max(0.2, csgd.shapeK);
  const theta = Math.max(0.1, csgd.scaleTheta);
  const delta = Math.max(0, csgd.shiftDelta);
  const drySpikePct = clampVal(Math.round(csgd.dryProbPct), 0, 100);
  const wetAreaPct = Math.max(0, 100 - drySpikePct);

  const maxMmAxis = Number(
    clampVal(Math.max(3.6, p90Mm * 1.45, csgd.heavyRainProbPct >= 20 ? 8.0 : 4.0), 3.6, 18.0).toFixed(1)
  );
  const logNorm = lnGamma(k) + k * Math.log(theta);

  const rawPoints: Array<{ mmPerHr: number; density: number; tier: CsgdPdfPoint['tier'] }> = [];
  let maxDensity = 0;
  let modeMmPerHr = 0;

  for (let i = 0; i < numBins; i++) {
    // Non-linear grid: finer resolution near drizzle/light rain (0.05..1.5 mm), wider into heavy tail
    const frac = i / Math.max(1, numBins - 1);
    const mm = 0.05 + Math.pow(frac, 1.35) * (maxMmAxis - 0.05);
    const shifted = mm + delta;
    const logPdf = (k - 1) * Math.log(Math.max(1e-6, shifted)) - shifted / theta - logNorm;
    const rawDensity = Number.isFinite(logPdf) && logPdf > -40 ? Math.exp(logPdf) : 0;
    // Scale density smoothly to wet probability mass so dry hours never show a deceptive giant curve
    const density = wetAreaPct <= 1 ? 0 : rawDensity;
    if (density > maxDensity) {
      maxDensity = density;
      modeMmPerHr = mm;
    }
    const tier: CsgdPdfPoint['tier'] = mm < 0.254 ? 'drizzle' : mm < 2.5 ? 'rain' : 'heavy';
    rawPoints.push({
      mmPerHr: Number(mm.toFixed(2)),
      density: Number(density.toFixed(4)),
      tier,
    });
  }

  // Scale normalized height visually relative to wetAreaPct so a 95% dry hour has a visibly flatter curve
  const wetVisualScale = clampVal(wetAreaPct / 65, 0.08, 1.0);
  const points: CsgdPdfPoint[] = rawPoints.map((pt) => ({
    mmPerHr: pt.mmPerHr,
    density: pt.density,
    normDensity:
      maxDensity > 1e-6 ? Number(((pt.density / maxDensity) * wetVisualScale).toFixed(3)) : 0,
    tier: pt.tier,
  }));

  return {
    drySpikePct,
    wetAreaPct,
    maxMmAxis,
    points,
    modeMmPerHr: Number(modeMmPerHr.toFixed(2)),
  };
}

function formatOffsetLocalTime(nowUtcMs: number, utcOffsetSec: number, offsetMin: number): string {
  const localMs = nowUtcMs + utcOffsetSec * 1000 + offsetMin * 60_000;
  const d = new Date(localMs);
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

/**
 * Build a smooth 3-hour (13 x 15-minute) Storm Arrival Probability Distribution Curve.
 * Fuses baseline hourly exact probabilities with a physically-grounded radar advection-dispersion
 * bell curve whose peak amplitude increases as an approaching storm closes distance (exp(-max(0, d - 4)/28))
 * and whose timing spread widens linearly with lead time (Lagrangian spatial skill decay).
 */
export function buildArrivalDistributionTimeline(params: {
  hourly: Pick<
    HourlyConsensusPoint,
    'epochMs' | 'consensusRainProb' | 'precipMm' | 'rainVerdict' | 'kinematics'
  >[];
  currIdx: number;
  nowUtcMs: number;
  utcOffsetSeconds: number;
  radarNowcast: RadarNowcastTelemetry;
  minuteInHour?: number;
}): ArrivalDistribution {
  const { hourly, currIdx, nowUtcMs, utcOffsetSeconds, radarNowcast } = params;
  const slice = hourly.slice(currIdx, currIdx + 5);
  const minInHour =
    params.minuteInHour ??
    Math.max(0, Math.min(59, new Date(nowUtcMs + utcOffsetSeconds * 1000).getUTCMinutes()));

  // Smooth cosine interpolation of baseline hourly probabilities anchored at hour midpoints
  const interpBaseline = (offsetMin: number): { prob: number; mm: number } => {
    if (!slice.length) return { prob: 0, mm: 0 };
    const absHourPos = (minInHour + offsetMin) / 60;
    // Anchor each hour's probability at its center (h + 0.5)
    const shifted = absHourPos - 0.5;
    const i0 = clampVal(Math.floor(shifted), 0, slice.length - 1);
    const i1 = clampVal(i0 + 1, 0, slice.length - 1);
    const frac = clampVal(shifted - i0, 0, 1);
    const smooth = 0.5 - 0.5 * Math.cos(Math.PI * frac);
    const p = slice[i0].consensusRainProb * (1 - smooth) + slice[i1].consensusRainProb * smooth;
    const mm = slice[i0].precipMm * (1 - smooth) + slice[i1].precipMm * smooth;
    return { prob: clampVal(p / 100, 0, 0.98), mm: Math.max(0, mm) };
  };

  const verdict = radarNowcast.verdict;
  const distKm = radarNowcast.nearestUpwindKm;
  const etaMin = radarNowcast.rainEtaMinutes;
  const overheadDbz = radarNowcast.overheadDbz;
  const approachingDbz = radarNowcast.approachingDbz1h;
  const speedKmh = Math.max(8, radarNowcast.steeringSpeedKmh || 18);

  const rawPoints: ArrivalDistributionPoint[] = [];
  const offsets = Array.from({ length: 13 }, (_, idx) => idx * 15); // 0..180 min

  // Check if any upcoming 2h hour is strictly locked WILL_RAIN
  const hasNearWillRain = slice.slice(0, 2).some((h) => h.rainVerdict === 'WILL_RAIN');

  for (const offsetMin of offsets) {
    const base = interpBaseline(offsetMin);
    let radarWave = 0;
    let combined = base.prob;

    if (verdict === 'confirmed_overhead' && overheadDbz >= 25) {
      const amp = clampVal(0.76 + (overheadDbz - 25) / 55, 0.76, 0.96);
      const sigma = 38;
      radarWave = amp * Math.exp(-0.5 * Math.pow(offsetMin / sigma, 2));
      combined = Math.max(base.prob, 1 - (1 - base.prob * 0.6) * (1 - radarWave));
    } else if (verdict === 'approaching') {
      const mu = clampVal(
        etaMin != null ? etaMin : distKm != null ? (distKm / speedKmh) * 60 : 45,
        15,
        140
      );
      const dEff = distKm != null ? distKm : (mu / 60) * speedKmh;
      // Progressive proximity amplitude: closer storm = sharper, taller peak!
      const distAmp = clampVal(0.32 + 0.58 * Math.exp(-Math.max(0, dEff - 4) / 28), 0.3, 0.93);
      const dbzMult = approachingDbz >= 45 ? 1.06 : approachingDbz >= 35 ? 1.0 : 0.85;
      const peakAmp = clampVal(distAmp * dbzMult, 0.28, 0.94);

      // Right-skewed advection-dispersion bell (narrower leading edge, gentler trailing stratiform tail)
      const sigmaLeft = Math.max(16, 0.34 * mu);
      const sigmaRight = Math.max(22, 0.44 * mu);
      const sigma = offsetMin <= mu ? sigmaLeft : sigmaRight;
      radarWave = peakAmp * Math.exp(-0.5 * Math.pow((offsetMin - mu) / sigma, 2));

      // When overhead is currently dry/light (<24 dBZ) and ETA >= 25 min, keep t=0 honestly low
      // so the curve visually ramps UP as the storm closes in!
      let effBase = base.prob;
      if (overheadDbz < 24 && mu >= 25 && offsetMin < mu * 0.55) {
        const dryNowAnchor = clampVal(0.55 + 0.45 * (offsetMin / (mu * 0.55)), 0.55, 1.0);
        effBase *= dryNowAnchor;
      }

      combined = 1 - (1 - effBase * 0.68) * (1 - radarWave);

      // Honesty envelope: if storm is still > 12 km away and not locked WILL_RAIN, keep peak <= 72% (below strict lock)
      if (!hasNearWillRain && dEff > 12) {
        combined = Math.min(combined, 0.72);
      }
    } else if (verdict === 'dry_veto') {
      // Clear sky overhead & 45 km upwind -> suppress first 45-60 min smoothly
      const clearDamp = 0.45 + 0.55 * clampVal(offsetMin / 75, 0, 1);
      combined = base.prob * clearDamp;
    }

    const probPct = Math.round(clampVal(combined, 0, 0.97) * 100);
    const wavePct = Math.round(clampVal(radarWave, 0, 0.96) * 100);
    const estMm = Number(
      Math.max(
        base.mm * (combined / Math.max(0.15, base.prob || 0.15)),
        radarWave >= 0.45 ? (approachingDbz >= 45 ? 3.2 : approachingDbz >= 35 ? 1.4 : 0.5) * radarWave : 0
      ).toFixed(2)
    );

    rawPoints.push({
      offsetMin,
      timeLabel: formatOffsetLocalTime(nowUtcMs, utcOffsetSeconds, offsetMin),
      rainProbPct: probPct,
      baselineProbPct: Math.round(base.prob * 100),
      radarWavePct: wavePct,
      expectedMmPerHr: estMm,
      phase: 'baseline',
    });
  }

  // Locate peak point across the 3-hour curve and assign human-readable phases
  let peakIdx = 0;
  for (let i = 1; i < rawPoints.length; i++) {
    if (rawPoints[i].rainProbPct > rawPoints[peakIdx].rainProbPct) {
      peakIdx = i;
    }
  }
  const peakPt = rawPoints[peakIdx] ?? {
    offsetMin: 0,
    timeLabel: formatOffsetLocalTime(nowUtcMs, utcOffsetSeconds, 0),
    rainProbPct: 0,
  };
  const nowPt = rawPoints[0] ?? peakPt;

  const points: ArrivalDistributionPoint[] = rawPoints.map((pt, idx) => {
    let phase: ArrivalDistributionPoint['phase'] = 'baseline';
    if (verdict === 'confirmed_overhead' && idx <= 2) {
      phase = 'overhead';
    } else if (peakPt.rainProbPct >= 35 && idx === peakIdx) {
      phase = 'peak_arrival';
    } else if (peakPt.rainProbPct >= 35 && idx < peakIdx && peakPt.rainProbPct - nowPt.rainProbPct >= 8) {
      phase = 'ramping';
    } else if (peakPt.rainProbPct >= 35 && idx > peakIdx && pt.rainProbPct < peakPt.rainProbPct - 6) {
      phase = 'trailing';
    }
    return { ...pt, phase };
  });

  const vectorLabel = slice[0]?.kinematics?.cloudVectorLabel ?? `${speedKmh} km/h`;
  let trend: ArrivalDistribution['trend'] = 'steady_dry';
  let headline = 'Calm & mostly dry over the next 3 hours';
  let caption = 'No active radar cells tracking overhead or upwind; probability remains low across the next 180 minutes.';

  if (verdict === 'confirmed_overhead' && overheadDbz >= 25) {
    trend = 'raining_now';
    headline = `Active rain overhead now (${nowPt.rainProbPct}%) — easing after ${points[Math.min(points.length - 1, 4)].timeLabel}`;
    caption = `Live Doppler detects ${overheadDbz} dBZ overhead (${radarNowcast.echoTrend}); curve peaks now and tapers as the cell moves ${vectorLabel}.`;
  } else if (verdict === 'approaching' && peakPt.offsetMin > 0 && peakPt.rainProbPct - nowPt.rainProbPct >= 6) {
    trend = 'rising_storm';
    headline = `Storm approaching · Probability rises ${nowPt.rainProbPct}% → ${peakPt.rainProbPct}% around ${peakPt.timeLabel}`;
    caption = `${overheadDbz < 24 ? `Dry/light overhead now (${overheadDbz} dBZ)` : `Leading edge (${overheadDbz} dBZ)`} · ${approachingDbz} dBZ cell ${distKm != null ? `${distKm.toFixed(1)} km` : 'upwind'} at ${speedKmh} km/h (${vectorLabel}). Probability climbs as distance shrinks, peaking near ETA ~${etaMin ?? peakPt.offsetMin} min.`;
  } else if (peakPt.rainProbPct >= 38 && peakPt.offsetMin >= 30) {
    trend = 'later_risk';
    headline = `Low risk now (${nowPt.rainProbPct}%) · Builds toward ${peakPt.rainProbPct}% around ${peakPt.timeLabel}`;
    caption = `Current hour stays drier while models/moisture indicate higher shower potential later in the 3-hour window (${vectorLabel}).`;
  } else if (nowPt.rainProbPct >= 45 && rawPoints[rawPoints.length - 1].rainProbPct < nowPt.rainProbPct - 12) {
    trend = 'clearing';
    headline = `Rain risk tapering from ${nowPt.rainProbPct}% now → ${rawPoints[rawPoints.length - 1].rainProbPct}% by ${rawPoints[rawPoints.length - 1].timeLabel}`;
    caption = `Highest rain chance is early in the window before conditions gradually dry out.`;
  } else if (peakPt.rainProbPct >= 28) {
    trend = 'later_risk';
    headline = `Scattered watch (${nowPt.rainProbPct}%–${peakPt.rainProbPct}%) over the next 3 hours`;
    caption = `Borderline shower signals without a tight locked radar cell — monitor live Doppler updates.`;
  }

  return {
    points,
    peakTimeLabel: peakPt.timeLabel,
    peakOffsetMin: peakPt.offsetMin,
    peakProbPct: peakPt.rainProbPct,
    nowProbPct: nowPt.rainProbPct,
    trend,
    headline,
    caption,
  };
}
