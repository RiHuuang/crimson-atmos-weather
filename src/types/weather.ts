export type WeatherSourceId =
  | 'best_match'
  | 'ecmwf_ifs025'
  | 'ecmwf_aifs025_single'
  | 'gfs_seamless'
  | 'icon_seamless'
  | 'ukmo_seamless'
  | 'jma_seamless'
  | 'gem_seamless'
  | 'meteofrance_seamless'
  | 'cma_grapes_global'
  | 'met_norway'
  | 'seven_timer'
  | 'knmi_seamless'
  | 'ensemble_122'
  | 'minutely_15'
  | 'rainviewer_era5';

export type RainVerdict = 'WILL_RAIN' | 'RAIN_WATCH' | 'DRY';

export type SourceCategory =
  | 'Global NWP'
  | 'AI Model'
  | 'Regional High-Res'
  | 'Independent Agency'
  | 'Super-Ensemble'
  | 'Nowcast/Radar';

export interface SourceReading {
  sourceId: WeatherSourceId;
  label: string;
  tempC: number | null;
  precipMm: number | null;
  probPct: number | null;
  rainSignal: number | null;
  agreesRain: boolean;
  weatherCode: number | null;
}

export interface HourlyConsensusPoint {
  time: string;
  hourLabel: string;
  dateKey: string;
  epochMs: number;
  tempC: number;
  feelsLikeC: number;
  tempMinSpreadC: number;
  tempMaxSpreadC: number;
  precipMm: number;
  precipP10Mm: number;
  precipP90Mm: number;
  consensusRainProb: number;
  ensembleRainProb: number | null;
  rainVerdict: RainVerdict;
  modelsAgreeingRain: number;
  totalActiveModels: number;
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
  rainCallsMade: number;
  rainCallsHit: number;
  calibratedThresholdPct: number;
  backtestPeriodLabel: string;
  ensembleMemberCount: number;
  activeSourcesCount: number;
  isCalibratedFromArchive: boolean;
}

export interface NextRainAlert {
  verdict: RainVerdict;
  headline: string;
  subline: string;
  targetHourLabel: string | null;
  targetDateKey: string | null;
  targetEpochMs: number | null;
  consensusRainProb: number;
  expectedMm: number;
  modelsAgreeing: number;
  totalModels: number;
  ensemblePct: number | null;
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
  admin1?: string;
  country: string;
  latitude: number;
  longitude: number;
  timezone: string;
  utcOffsetSeconds: number;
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

export interface FusedWeatherResponse {
  location: LocationInfo;
  fetchedAt: string;
  current: CurrentConditions;
  nextRainAlert: NextRainAlert;
  minutely15: Minutely15Point[];
  hourly: HourlyConsensusPoint[];
  daily: DailyConsensusPoint[];
  sourcesAudit: SourceSkillAudit[];
  backtest: BacktestAuditSummary;
  radar: RadarMetadata;
}

export interface GeocodeResult {
  name: string;
  admin1?: string;
  country: string;
  latitude: number;
  longitude: number;
  timezone?: string;
}
