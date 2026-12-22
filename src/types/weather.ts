export type WeatherSourceId =
  | 'ecmwf_ifs'
  | 'ecmwf_aifs025_single'
  | 'icon_seamless'
  | 'gfs_seamless'
  | 'ukmo_seamless'
  | 'meteofrance_seamless'
  | 'gem_seamless'
  | 'jma_seamless'
  | 'cma_grapes_global'
  | 'knmi_seamless'
  | 'dmi_seamless'
  | 'met_norway'
  | 'bmkg_official'
  | 'us_nws'
  | 'seven_timer'
  | 'ensemble_206'
  | 'minutely_15'
  | 'previous_runs'
  | 'rainviewer_radar'
  | 'spatial_ring'
  | 'bmkg_nowcast_cap'
  | 'aviation_metar'
  | 'upper_air_steering';

export type RainVerdict = 'WILL_RAIN' | 'LIKELY_RAIN' | 'RAIN_WATCH' | 'DRY';
export type CostLossProfile = 'strict' | 'commute' | 'outdoor';
export type SelectiveVerdict = 'DEFINITE_RAIN' | 'UNCERTAIN_ABSTAIN' | 'DEFINITE_DRY';
export type MicrophysicsRegime =
  | 'warm_coalescence'
  | 'mixed_wbf_convective'
  | 'capped_cin'
  | 'dry_stable';

export interface CsgdCalibration {
  dryProbPct: number;
  drizzleOnsetProbPct: number;
  measurableRainProbPct: number;
  heavyRainProbPct: number;
  shapeK: number;
  scaleTheta: number;
  shiftDelta: number;
}

export interface ArrivalDistributionPoint {
  offsetMin: number;
  timeLabel: string;
  rainProbPct: number;
  baselineProbPct: number;
  radarWavePct: number;
  expectedMmPerHr: number;
  phase: 'overhead' | 'ramping' | 'peak_arrival' | 'trailing' | 'baseline';
}

export interface ArrivalDistribution {
  points: ArrivalDistributionPoint[];
  peakTimeLabel: string;
  peakOffsetMin: number;
  peakProbPct: number;
  nowProbPct: number;
  trend: 'rising_storm' | 'raining_now' | 'clearing' | 'steady_dry' | 'later_risk';
  headline: string;
  caption: string;
}

export interface CsgdPdfPoint {
  mmPerHr: number;
  density: number;
  normDensity: number;
  tier: 'drizzle' | 'rain' | 'heavy';
}

export interface CsgdPdfCurve {
  drySpikePct: number;
  wetAreaPct: number;
  maxMmAxis: number;
  points: CsgdPdfPoint[];
  modeMmPerHr: number;
}

export type SourceCategory =
  | 'Global NWP (1h Sharp)'
  | 'Global NWP'
  | 'AI Model'
  | 'Regional High-Res'
  | 'Independent Agency'
  | 'Super-Ensemble'
  | 'Nowcast/Radar'
  | 'Ground Observation';

export type RainRegime = 'stratiform' | 'convective' | 'mixed' | 'dry';
export type RunStability = 'locked' | 'trending_wet' | 'flip_flop' | 'unknown';
export type RadarNowcastVerdict = 'confirmed_overhead' | 'approaching' | 'dry_veto' | 'no_coverage';

export interface JudgementGate {
  id: string;
  label: string;
  status: 'pass' | 'warn' | 'veto';
  detail: string;
}

export interface RadarNowcastTelemetry {
  coverageActive: boolean;
  overheadDbz: number;
  approachingDbz1h: number;
  nearestUpwindKm: number | null;
  steeringSpeedKmh: number;
  steeringFromDeg: number;
  rainEtaMinutes: number | null;
  opticalFlowSpeedKmh: number | null;
  opticalFlowToDeg: number | null;
  motionSource: 'radar_optical_flow' | '700_850hpa';
  echoTrend: 'intensifying' | 'steady' | 'clearing' | 'dry' | 'unavailable';
  verdict: RadarNowcastVerdict;
  summary: string;
  sampledAt: string | null;
}

export interface AtmosphericKinematics {
  cloudSpeedKmh: number;
  cloudFromDeg: number;
  cloudToDeg: number;
  cloudVectorLabel: string;
  steeringLayerSource: '700_850hpa' | 'surface_fallback';
  airConvergence1e5: number;
  airMotionState: 'converging_rising' | 'neutral' | 'diverging_sinking';
  cloudBaseLclM: number;
  lclTempC: number;
  lclPressureHpa: number;
  cin: number;
  freezingLevelM: number | null;
  microphysicsRegime: MicrophysicsRegime;
  rh850Pct: number | null;
  rh700Pct: number | null;
  lapseRate850To700C: number | null;
  upwindAdvectionSignal: number;
  rainEtaMinutes: number | null;
  mathSummary: string;
}

export interface MetarObservation {
  icaoId: string;
  stationName: string;
  distanceKm: number;
  bearingFromUserDeg?: number | null;
  compassFromUser?: string | null;
  observedAt: string;
  ageMinutes: number;
  rawOb: string;
  tempC: number | null;
  dewPointC: number | null;
  status: 'raining_now' | 'storm_vicinity' | 'dry_observed';
  wxTokens: string[];
  summary: string;
}

export interface BmkgNowcastWarning {
  id: string;
  headline: string;
  event: string;
  severity: string;
  certainty: string;
  effectiveIso: string;
  expiresIso: string;
  effectiveMs: number;
  expiresMs: number;
  areaDesc: string;
  description: string;
  matchLevel: 'inside_polygon' | 'near_polygon' | 'province_only';
  nearestPolygonKm: number | null;
  webUrl: string | null;
}

export interface BackupObservationsTelemetry {
  metar: MetarObservation | null;
  bmkgWarnings: BmkgNowcastWarning[];
  activeLocalWarning: BmkgNowcastWarning | null;
  spatialRingActive: boolean;
  spatialRadiusKm: number;
}

export interface SourceReading {
  sourceId: WeatherSourceId;
  label: string;
  tempC: number | null;
  precipMm: number | null;
  probPct: number | null;
  rainSignal: number | null;
  agreesRain: boolean;
  isSharpHourly: boolean;
  isFlatBlock: boolean;
  weatherCode: number | null;
}

export interface HourlyConsensusPoint {
  time: string;
  hourLabel: string;
  windowLabel: string;
  dateKey: string;
  epochMs: number;
  tempC: number;
  feelsLikeC: number;
  tempMinSpreadC: number;
  tempMaxSpreadC: number;
  dewPointC: number;
  dewSpreadC: number;
  cloudLowMidPct: number;
  cape: number;
  convectiveFraction: number;
  precipMm: number;
  precipP10Mm: number;
  precipP25Mm: number;
  precipP50Mm: number;
  precipP75Mm: number;
  precipP90Mm: number;
  csgd: CsgdCalibration;
  consensusRainProb: number;
  vicinityRainProb: number;
  ensembleRainProb: number | null;
  rainVerdict: RainVerdict;
  selectiveVerdict: SelectiveVerdict;
  regime: RainRegime;
  runStability: RunStability;
  radarVerdict: RadarNowcastVerdict | null;
  spatialMaxMm: number;
  spatialWetPoints: number;
  kinematics: AtmosphericKinematics;
  judgementScore: number;
  judgementGates: JudgementGate[];
  judgementReason: string;
  modelsAgreeingRain: number;
  totalActiveModels: number;
  sharpModelsAgreeing: number;
  sharpModelsTotal: number;
  perSourceBreakdown: SourceReading[];
  weatherCode: number;
  humidity: number;
  cloudCover: number;
  windKmh: number;
  windDir: number;
  windGustKmh: number;
  pressureHpa: number;
  uvIndex: number;
  aqi: number | null;
}

export interface Minutely15Point {
  time: string;
  timeLabel: string;
  windowLabel: string;
  precipMm: number;
  isRaining: boolean;
}

export interface DailyConsensusPoint {
  date: string;
  dayLabel: string;
  shortDate: string;
  tempMinC: number;
  tempMaxC: number;
  precipSumMm: number;
  maxRainProb: number;
  peakRainHour: string;
  peakRainWindow: string;
  peakRainEpochMs: number;
  rainVerdict: RainVerdict;
  agreeingSourcesCount: number;
  totalSourcesCount: number;
  weatherCode: number;
  sunrise: string;
  sunset: string;
  uvMax: number;
  windMaxKmh: number;
}

export interface SourceSkillAudit {
  id: WeatherSourceId;
  name: string;
  shortName: string;
  provider: string;
  category: SourceCategory;
  weightPct: number;
  tempMaeC: number | null;
  brierScore: number | null;
  status: 'online' | 'partial' | 'degraded';
  currentTempC: number | null;
  currentPrecipMm: number | null;
  horizonHours: number;
  licenseNote: string;
}

export interface BacktestAuditSummary {
  verifiedHours: number;
  overallAccuracyPct: number;
  rainCallPrecisionPct: number;
  strictHourPrecisionPct: number;
  rainCallsMade: number;
  rainCallsHit: number;
  podPct: number;
  farPct: number;
  csiPct: number;
  etsPct: number;
  frequencyBias: number;
  brierScore: number;
  brierSkillScorePct: number;
  meanCrpsMm: number;
  calibratedThresholdPct: number;
  backtestPeriodLabel: string;
  evalMethod: string;
  ensembleMemberCount: number;
  activeSourcesCount: number;
  totalSourcesTracked: number;
  isCalibratedFromArchive: boolean;
}

export interface NextRainAlert {
  verdict: RainVerdict;
  headline: string;
  subline: string;
  targetHourLabel: string | null;
  targetWindowLabel: string | null;
  targetDateKey: string | null;
  targetEpochMs: number | null;
  consensusRainProb: number;
  expectedMm: number;
  modelsAgreeing: number;
  totalModels: number;
  ensemblePct: number | null;
  judgementReason: string;
}

export interface RadarFrame {
  time: number;
  path: string;
}

export interface RadarMetadata {
  host: string;
  past: RadarFrame[];
  nowcast: RadarFrame[];
  generated: number;
}

export interface LocationInfo {
  name: string;
  locality?: string;
  admin1?: string;
  country: string;
  latitude: number;
  longitude: number;
  timezone: string;
  utcOffsetSeconds: number;
  source?: 'gps' | 'ip' | 'manual';
  accuracyMeters?: number | null;
}

export interface CurrentConditions {
  time: string;
  tempC: number;
  feelsLikeC: number;
  humidity: number;
  dewPointC: number;
  cloudCover: number;
  precipMm: number;
  rainMm: number;
  weatherCode: number;
  windKmh: number;
  windDir: number;
  windGustKmh: number;
  pressureHpa: number;
  pressureTrend: 'rising' | 'steady' | 'falling';
  aqi: number | null;
  pm25: number | null;
  pm10: number | null;
  uvIndex: number;
  isDay: boolean;
}

export interface WestJavaRegionalContext {
  inWestJava: boolean;
  zone: string | null;
  bmkgStationName: string | null;
  bmkgAdm4: string | null;
  bmkgDistanceKm: number | null;
  bmkgCurrentDesc: string | null;
  bmkgCurrentDescEn: string | null;
  elevationM: number | null;
}

export interface FusedWeatherResponse {
  location: LocationInfo;
  fetchedAt: string;
  current: CurrentConditions;
  nextRainAlert: NextRainAlert;
  arrivalDistribution: ArrivalDistribution;
  minutely15: Minutely15Point[];
  hourly: HourlyConsensusPoint[];
  daily: DailyConsensusPoint[];
  sourcesAudit: SourceSkillAudit[];
  backtest: BacktestAuditSummary;
  radar: RadarMetadata;
  radarNowcast: RadarNowcastTelemetry;
  backupObservations: BackupObservationsTelemetry;
  westJava: WestJavaRegionalContext;
}

export interface GeocodeResult {
  name: string;
  locality?: string;
  admin1?: string;
  country: string;
  latitude: number;
  longitude: number;
  timezone?: string;
  source?: 'gps' | 'ip' | 'manual';
  accuracyMeters?: number | null;
}
