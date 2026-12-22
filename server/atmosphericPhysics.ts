import type {
  CostLossProfile,
  CsgdCalibration,
  MicrophysicsRegime,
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

/**
 * Chow's (1970) 3-State Selective Classification paired with Richardson's (2000) Cost–Loss theorem.
 */
export function evaluateSelectiveVerdict(
  exactProbPct: number,
  vicinityProbPct: number,
  rainVerdict: RainVerdict,
  profile: CostLossProfile,
  hasLiveConfirm = false
): SelectiveDecision {
  const cfg = COST_LOSS_PRESETS[profile];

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

  if (exactProbPct <= cfg.pLow && vicinityProbPct < 35 && rainVerdict === 'DRY') {
    return {
      state: 'DEFINITE_DRY',
      shouldAct: false,
      label: 'DEFINITE DRY',
      guidance: 'Below lower dry cutoff — safe to plan outdoor activities.',
    };
  }

  const shouldAct =
    exactProbPct >= cfg.actionThreshold ||
    (profile === 'outdoor' && vicinityProbPct >= 55);

  return {
    state: 'UNCERTAIN_ABSTAIN',
    shouldAct,
    label: 'UNCERTAIN — CHECK RADAR',
    guidance:
      profile === 'strict'
        ? `In abstention band (${cfg.pLow}%–${cfg.pHigh}%) — no binary promise; inspect live radar & p25–p75 range.`
        : shouldAct
          ? `Above your ${cfg.actionThreshold}% C/L action line — carry an umbrella, but dry pockets remain.`
          : `Below your ${cfg.actionThreshold}% C/L line — watch live radar before leaving.`,
  };
}
