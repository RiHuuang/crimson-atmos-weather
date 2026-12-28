import type {
  BackupObservationsTelemetry,
  RadarNowcastTelemetry,
  SourceCategory,
  WeatherSourceId,
} from '../src/types/weather.js';
import { findNearestBmkgStation, type BmkgWestJavaStation } from '../src/constants/westJava.js';
import {
  emptyBackupObservations,
  fetchBmkgNowcastWarnings,
  fetchNearestMetar,
} from './backupObservations.js';
import { sampleLiveRadarNowcast, unavailableRadarTelemetry } from './radarNowcast.js';

export interface DeterministicModelMeta {
  id: WeatherSourceId;
  name: string;
  shortName: string;
  provider: string;
  category: SourceCategory;
  licenseNote: string;
  baseWeight: number;
  isSharpNative: boolean;
}

export const DETERMINISTIC_MODELS: readonly DeterministicModelMeta[] = [
  {
    id: 'ecmwf_ifs',
    name: 'ECMWF IFS 9km HRES (1h Sharp)',
    shortName: 'ECMWF 9km',
    provider: 'ECMWF (Europe)',
    category: 'Global NWP (1h Sharp)',
    licenseNote: 'Open Data CC BY 4.0',
    baseWeight: 1.5,
    isSharpNative: true,
  },
  {
    id: 'ecmwf_aifs025_single',
    name: 'ECMWF AIFS 0.25° AI Model',
    shortName: 'ECMWF AIFS',
    provider: 'ECMWF Machine Learning',
    category: 'AI Model',
    licenseNote: 'Open Data CC BY 4.0',
    baseWeight: 1.25,
    isSharpNative: false,
  },
  {
    id: 'icon_seamless',
    name: 'DWD ICON Seamless (Global + 2km)',
    shortName: 'ICON',
    provider: 'Deutscher Wetterdienst',
    category: 'Global NWP (1h Sharp)',
    licenseNote: 'Open Data CC BY 4.0',
    baseWeight: 1.3,
    isSharpNative: true,
  },
  {
    id: 'gfs_seamless',
    name: 'NOAA GFS + HRRR 3km',
    shortName: 'NOAA GFS',
    provider: 'NOAA / NCEP (USA)',
    category: 'Global NWP (1h Sharp)',
    licenseNote: 'Public Domain',
    baseWeight: 1.2,
    isSharpNative: true,
  },
  {
    id: 'ukmo_seamless',
    name: 'UK Met Office Seamless (10km/2km)',
    shortName: 'UKMO',
    provider: 'UK Met Office',
    category: 'Global NWP (1h Sharp)',
    licenseNote: 'OGL Open Data',
    baseWeight: 1.25,
    isSharpNative: true,
  },
  {
    id: 'meteofrance_seamless',
    name: 'Météo-France ARPEGE / AROME 1.3km',
    shortName: 'AROME',
    provider: 'Météo-France',
    category: 'Regional High-Res',
    licenseNote: 'Etalab Open License',
    baseWeight: 1.18,
    isSharpNative: true,
  },
  {
    id: 'knmi_seamless',
    name: 'KNMI HARMONIE / IFS Seamless',
    shortName: 'KNMI',
    provider: 'Royal Netherlands Met Inst.',
    category: 'Regional High-Res',
    licenseNote: 'KNMI Open Data CC BY 4.0',
    baseWeight: 1.1,
    isSharpNative: true,
  },
  {
    id: 'dmi_seamless',
    name: 'DMI HARMONIE Seamless',
    shortName: 'DMI',
    provider: 'Danish Met Institute',
    category: 'Regional High-Res',
    licenseNote: 'DMI Open Data CC BY 4.0',
    baseWeight: 1.05,
    isSharpNative: true,
  },
  {
    id: 'gem_seamless',
    name: 'GEM Seamless (GDPS / RDPS)',
    shortName: 'GEM',
    provider: 'Environment Canada',
    category: 'Global NWP',
    licenseNote: 'Open Gov Canada',
    baseWeight: 1.0,
    isSharpNative: false,
  },
  {
    id: 'jma_seamless',
    name: 'JMA GSM / MSM Seamless',
    shortName: 'JMA',
    provider: 'Japan Meteorological Agency',
    category: 'Global NWP',
    licenseNote: 'JMA Open Data',
    baseWeight: 0.96,
    isSharpNative: false,
  },
  {
    id: 'cma_grapes_global',
    name: 'CMA GRAPES Global',
    shortName: 'GRAPES',
    provider: 'China Meteorological Admin',
    category: 'Global NWP',
    licenseNote: 'Open-Meteo Mirror',
    baseWeight: 0.85,
    isSharpNative: false,
  },
] as const;

export const PREVIOUS_RUNS_MODELS = [
  'ecmwf_ifs',
  'icon_seamless',
  'gfs_seamless',
  'ukmo_seamless',
  'meteofrance_seamless',
] as const;

export const DETERMINISTIC_MODEL_IDS: WeatherSourceId[] = DETERMINISTIC_MODELS.map((m) => m.id);
const MULTI_MODEL_QUERY = DETERMINISTIC_MODEL_IDS.join(',');
const PREVIOUS_RUNS_QUERY = PREVIOUS_RUNS_MODELS.join(',');

export interface OpenMeteoMultiModelPayload {
  latitude: number;
  longitude: number;
  timezone: string;
  utc_offset_seconds: number;
  hourly: {
    time: string[];
    [key: string]: (number | null)[] | string[];
  };
}

export interface OpenMeteoEnsemblePayload {
  utc_offset_seconds: number;
  hourly: {
    time: string[];
    [key: string]: (number | null)[] | string[];
  };
}

export interface OpenMeteoCurrentPayload {
  timezone: string;
  utc_offset_seconds: number;
  current?: {
    time: string;
    temperature_2m: number;
    relative_humidity_2m: number;
    apparent_temperature: number;
    is_day: number;
    precipitation: number;
    rain: number;
    weather_code: number;
    cloud_cover: number;
    pressure_msl: number;
    wind_speed_10m: number;
    wind_direction_10m: number;
    wind_gusts_10m: number;
    dew_point_2m?: number;
  };
  minutely_15?: {
    time: string[];
    precipitation: (number | null)[];
    rain: (number | null)[];
  };
  daily?: {
    time: string[];
    sunrise: string[];
    sunset: string[];
    uv_index_max: (number | null)[];
  };
}

export interface OpenMeteoAirQualityPayload {
  current?: {
    us_aqi?: number | null;
    pm2_5?: number | null;
    pm10?: number | null;
    uv_index?: number | null;
  };
  hourly?: {
    time: string[];
    us_aqi?: (number | null)[];
    uv_index?: (number | null)[];
  };
}

export interface MetNorwayPayload {
  properties?: {
    timeseries: Array<{
      time: string;
      data: {
        instant?: {
          details?: {
            air_temperature?: number;
            relative_humidity?: number;
            cloud_area_fraction?: number;
            air_pressure_at_sea_level?: number;
            wind_speed?: number;
            wind_from_direction?: number;
          };
        };
        next_1_hours?: {
          summary?: { symbol_code?: string };
          details?: { precipitation_amount?: number };
        };
        next_6_hours?: {
          summary?: { symbol_code?: string };
          details?: { precipitation_amount?: number };
        };
      };
    }>;
  };
}

export interface UsNwsHourlyPayload {
  properties?: {
    periods?: Array<{
      startTime: string;
      temperature: number;
      temperatureUnit: string;
      probabilityOfPrecipitation?: { value: number | null };
      shortForecast?: string;
    }>;
  };
}

export interface SevenTimerPayload {
  init?: string;
  dataseries?: Array<{
    timepoint: number;
    cloudcover: number;
    prec_type: string;
    prec_amount: number;
    temp2m: number;
    rh2m: string;
    weather: string;
    wind10m?: { speed: number; direction: string };
  }>;
}

export interface RainViewerPayload {
  generated?: number;
  host?: string;
  radar?: {
    past?: Array<{ time: number; path: string }>;
    nowcast?: Array<{ time: number; path: string }>;
  };
}

export interface PreviousRunsPayload {
  hourly: {
    time: string[];
    [key: string]: (number | null)[] | string[];
  };
}

export interface BmkgWeatherEntry {
  datetime: string;
  local_datetime?: string;
  t?: number;
  tcc?: number;
  tp?: number | null;
  hu?: number;
  ws?: number;
  wd_deg?: number;
  weather?: number;
  weather_desc?: string;
  weather_desc_en?: string;
}

export interface BmkgPayload {
  lokasi?: {
    adm4?: string;
    desa?: string;
    kecamatan?: string;
    kotkab?: string;
    provinsi?: string;
    lat?: number;
    lon?: number;
  };
  data?: Array<{
    cuaca?: BmkgWeatherEntry[][];
  }>;
}

export interface BmkgStationMatch {
  station: BmkgWestJavaStation;
  distanceKm: number;
  payload: BmkgPayload;
}

export interface RawUpstreamBundle {
  multiModel: OpenMeteoMultiModelPayload | null;
  ensemble: OpenMeteoEnsemblePayload | null;
  currentAndNowcast: OpenMeteoCurrentPayload | null;
  airQuality: OpenMeteoAirQualityPayload | null;
  metNorway: MetNorwayPayload | null;
  bmkg: BmkgStationMatch | null;
  usNws: UsNwsHourlyPayload | null;
  sevenTimer: SevenTimerPayload | null;
  rainViewer: RainViewerPayload | null;
  radarNowcast: RadarNowcastTelemetry;
  spatialRing: OpenMeteoMultiModelPayload[] | null;
  upperAir: OpenMeteoMultiModelPayload | null;
  backupObservations: BackupObservationsTelemetry;
  previousRuns: PreviousRunsPayload | null;
  backtestPeriodLabel: string;
}

async function fetchJsonWithTimeout<T>(
  url: string,
  timeoutMs: number,
  headers?: Record<string, string>
): Promise<T> {
  const res = await fetch(url, {
    headers: {
      Accept: 'application/json',
      ...headers,
    },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} for ${url}`);
  }
  return (await res.json()) as T;
}

const prevRunsCache = new Map<
  string,
  { expiresAt: number; payload: PreviousRunsPayload | null; periodLabel: string }
>();

async function fetchPreviousRunsCached(lat: number, lon: number) {
  const key = `${lat.toFixed(2)},${lon.toFixed(2)}`;
  const cached = prevRunsCache.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    return { payload: cached.payload, periodLabel: cached.periodLabel };
  }

  const now = new Date();
  const startLabel = new Date(now.getTime() - 10 * 86400_000).toISOString().slice(0, 10);
  const endLabel = now.toISOString().slice(0, 10);
  const periodLabel = `${startLabel} to ${endLabel} (10-Day 24h-Ahead Strict)`;

  const url =
    `https://previous-runs-api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
    `&hourly=precipitation,precipitation_previous_day1,precipitation_previous_day2,temperature_2m,temperature_2m_previous_day1` +
    `&models=${PREVIOUS_RUNS_QUERY}&past_days=7&forecast_days=4&timezone=UTC`;

  try {
    const payload = await fetchJsonWithTimeout<PreviousRunsPayload>(url, 22000);
    prevRunsCache.set(key, {
      expiresAt: Date.now() + 3 * 3600_000,
      payload,
      periodLabel,
    });
    return { payload, periodLabel };
  } catch {
    return { payload: null, periodLabel: 'Previous-runs archive unavailable' };
  }
}

async function fetchBmkgWestJava(lat: number, lon: number): Promise<BmkgStationMatch | null> {
  const nearest = findNearestBmkgStation(lat, lon);
  if (!nearest) return null;
  // www.bmkg.go.id/publik/cuaca/<adm4> returns HTTP 200 with Access-Control-Allow-Origin: *
  // (legacy api.bmkg.go.id/publik/prakiraan-cuaca 301-redirects without ACAO, breaking browser/WebView CORS)
  const directUrl = `https://www.bmkg.go.id/publik/cuaca/${nearest.station.adm4}`;
  try {
    const payload = await fetchJsonWithTimeout<BmkgPayload>(directUrl, 7500);
    if (!payload?.data?.[0]?.cuaca?.length) return null;
    return {
      station: nearest.station,
      distanceKm: nearest.distanceKm,
      payload,
    };
  } catch {
    // Non-browser fallback to legacy endpoint
    if (typeof window !== 'undefined') return null;
    try {
      const legacyUrl = `https://api.bmkg.go.id/publik/prakiraan-cuaca?adm4=${nearest.station.adm4}`;
      const payload = await fetchJsonWithTimeout<BmkgPayload>(legacyUrl, 6000);
      if (!payload?.data?.[0]?.cuaca?.length) return null;
      return {
        station: nearest.station,
        distanceKm: nearest.distanceKm,
        payload,
      };
    } catch {
      return null;
    }
  }
}

async function fetchUsNwsHourly(lat: number, lon: number): Promise<UsNwsHourlyPayload | null> {
  // US bounding box (CONUS + Alaska + Hawaii + Puerto Rico)
  const inUs = lat >= 17.5 && lat <= 72 && lon >= -179 && lon <= -64;
  if (!inUs) return null;

  const isBrowser = typeof window !== 'undefined';
  const headers = isBrowser
    ? undefined
    : { 'User-Agent': 'CrimsonAtmosWeather/2.0 (https://github.com/RiHuuang/crimson-atmos-weather)' };

  try {
    const pt = await fetchJsonWithTimeout<{ properties?: { forecastHourly?: string } }>(
      `https://api.weather.gov/points/${lat.toFixed(4)},${lon.toFixed(4)}`,
      5500,
      headers
    );
    const hourlyUrl = pt?.properties?.forecastHourly;
    if (!hourlyUrl) return null;
    return await fetchJsonWithTimeout<UsNwsHourlyPayload>(hourlyUrl, 6500, headers);
  } catch {
    return null;
  }
}

export async function fetchAllWeatherUpstreams(lat: number, lon: number): Promise<RawUpstreamBundle> {
  // Split into two fast parallel calls (~1.2s + ~0.25s instead of 16s single bloated query)
  // Request 8 days (192h) so exact forward-hour alignment (index i+1) covers all 168h of Week 1 cleanly
  const coreMultiModelUrl =
    `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
    `&hourly=temperature_2m,precipitation,precipitation_probability,weather_code` +
    `&models=${MULTI_MODEL_QUERY}&forecast_days=8&timezone=auto`;

  const physicsUrl =
    `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
    `&hourly=rain,showers,dew_point_2m,relative_humidity_2m,apparent_temperature,cloud_cover,cloud_cover_low,cloud_cover_mid,pressure_msl,wind_speed_10m,wind_direction_10m,wind_gusts_10m,cape,convective_inhibition,freezing_level_height` +
    `&models=ecmwf_ifs,icon_seamless,gfs_seamless&forecast_days=8&timezone=auto`;

  // 6-Center 206-Member Super-Ensemble (ECMWF IFS 50 + ECMWF AIFS AI 50 + ICON 39 + GEFS 30 + GEM 20 + UKMO 17)
  const ensembleUrl =
    `https://ensemble-api.open-meteo.com/v1/ensemble?latitude=${lat}&longitude=${lon}` +
    `&hourly=precipitation&models=ecmwf_ifs025,ecmwf_aifs025,icon_seamless,gfs025,gem_global,ukmo_global_ensemble_20km&forecast_days=8&timezone=auto`;

  const currentUrl =
    `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
    `&current=temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,rain,weather_code,cloud_cover,pressure_msl,wind_speed_10m,wind_direction_10m,wind_gusts_10m,dew_point_2m` +
    `&minutely_15=precipitation,rain&forecast_minutely_15=28` +
    `&daily=sunrise,sunset,uv_index_max&forecast_days=8&timezone=auto`;

  const aqiUrl =
    `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${lat}&longitude=${lon}` +
    `&current=us_aqi,pm2_5,pm10,uv_index&hourly=us_aqi,uv_index&forecast_days=7&timezone=auto`;

  const metNorwayUrl = `https://api.met.no/weatherapi/locationforecast/2.0/complete?lat=${lat.toFixed(4)}&lon=${lon.toFixed(4)}`;
  const sevenTimerUrl = `https://www.7timer.info/bin/civil.php?lon=${lon.toFixed(3)}&lat=${lat.toFixed(3)}&ac=0&unit=metric&output=json&tzshift=0`;
  const rainViewerUrl = 'https://api.rainviewer.com/public/weather-maps.json';

  // 5-point ±0.10° (~11 km) spatial neighborhood batch query (center + N/S/W/E) with 10m wind for convergence (-div V)
  const spatialLats = [lat, lat + 0.1, lat - 0.1, lat, lat].map((v) => v.toFixed(4)).join(',');
  const spatialLons = [lon, lon, lon, lon - 0.1, lon + 0.1].map((v) => v.toFixed(4)).join(',');
  const spatialRingUrl =
    `https://api.open-meteo.com/v1/forecast?latitude=${spatialLats}&longitude=${spatialLons}` +
    `&hourly=precipitation,showers,weather_code,wind_speed_10m,wind_direction_10m&models=ecmwf_ifs,icon_seamless,gfs_seamless&forecast_days=4&timezone=auto`;

  // Upper-air 700–850 hPa cloud steering winds, mid-level humidity & lapse rate (gfs_seamless & icon_seamless)
  const upperAirUrl =
    `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
    `&hourly=wind_speed_850hPa,wind_direction_850hPa,wind_speed_700hPa,wind_direction_700hPa,relative_humidity_850hPa,relative_humidity_700hPa,temperature_850hPa,temperature_700hPa` +
    `&models=gfs_seamless,icon_seamless&forecast_days=4&timezone=auto`;

  const nearestStation = findNearestBmkgStation(lat, lon)?.station ?? null;

  const isBrowser = typeof window !== 'undefined';
  const metHeaders = isBrowser
    ? undefined
    : {
        'User-Agent': 'CrimsonAtmosWeather/2.3 (https://open-meteo.com; open-source-weather-dashboard)',
      };

  const [
    coreRes,
    physRes,
    ensRes,
    currRes,
    aqiRes,
    metRes,
    bmkgRes,
    nwsRes,
    timerRes,
    radarRes,
    prevRes,
    spatialRes,
    upperAirRes,
    bmkgCapRes,
    metarRes,
  ] = await Promise.allSettled([
    fetchJsonWithTimeout<OpenMeteoMultiModelPayload>(coreMultiModelUrl, 20000),
    fetchJsonWithTimeout<OpenMeteoMultiModelPayload>(physicsUrl, 16000),
    fetchJsonWithTimeout<OpenMeteoEnsemblePayload>(ensembleUrl, 18000),
    fetchJsonWithTimeout<OpenMeteoCurrentPayload>(currentUrl, 12000),
    fetchJsonWithTimeout<OpenMeteoAirQualityPayload>(aqiUrl, 12000),
    fetchJsonWithTimeout<MetNorwayPayload>(metNorwayUrl, 9000, metHeaders),
    fetchBmkgWestJava(lat, lon),
    fetchUsNwsHourly(lat, lon),
    // Skip 7Timer in browser since its server omits Access-Control-Allow-Origin
    isBrowser ? Promise.resolve(null) : fetchJsonWithTimeout<SevenTimerPayload>(sevenTimerUrl, 3200),
    fetchJsonWithTimeout<RainViewerPayload>(rainViewerUrl, 7000),
    fetchPreviousRunsCached(lat, lon),
    fetchJsonWithTimeout<OpenMeteoMultiModelPayload[] | OpenMeteoMultiModelPayload>(spatialRingUrl, 10000),
    fetchJsonWithTimeout<OpenMeteoMultiModelPayload>(upperAirUrl, 9000),
    fetchBmkgNowcastWarnings(lat, lon, nearestStation),
    fetchNearestMetar(lat, lon),
  ]);

  // Merge split core 11-model and 3-model deep physics payloads cleanly
  let multiModel: OpenMeteoMultiModelPayload | null =
    coreRes.status === 'fulfilled' ? coreRes.value : null;
  const physPayload = physRes.status === 'fulfilled' ? physRes.value : null;
  if (multiModel && physPayload?.hourly) {
    multiModel = {
      ...multiModel,
      hourly: {
        ...physPayload.hourly,
        ...multiModel.hourly,
      },
    };
  } else if (!multiModel && physPayload) {
    multiModel = physPayload;
  }

  const currentAndNowcast = currRes.status === 'fulfilled' ? currRes.value : null;
  const rainViewer = radarRes.status === 'fulfilled' ? radarRes.value : null;
  const upperAir = upperAirRes.status === 'fulfilled' ? upperAirRes.value : null;

  // Derive true 700–850 hPa cloud steering wind for live Doppler radar cone + ETA
  let steeringWindDir = currentAndNowcast?.current?.wind_direction_10m ?? 270;
  let steeringSpeedKmh = Math.max(currentAndNowcast?.current?.wind_speed_10m ?? 15, 8);
  if (upperAir?.hourly?.time?.length) {
    const currPrefix = (currentAndNowcast?.current?.time ?? '').slice(0, 13);
    const uIdx = Math.max(
      0,
      upperAir.hourly.time.findIndex((t) => currPrefix && t.slice(0, 13) === currPrefix)
    );
    let uSum = 0;
    let vSum = 0;
    let wCount = 0;
    for (const mdl of ['gfs_seamless', 'icon_seamless'] as const) {
      for (const lvl of ['850hPa', '700hPa'] as const) {
        const spd = (upperAir.hourly[`wind_speed_${lvl}_${mdl}`] as (number | null)[] | undefined)?.[uIdx];
        const dir = (upperAir.hourly[`wind_direction_${lvl}_${mdl}`] as (number | null)[] | undefined)?.[uIdx];
        if (spd != null && dir != null && Number.isFinite(spd) && Number.isFinite(dir)) {
          const rad = (dir * Math.PI) / 180;
          uSum += -spd * Math.sin(rad);
          vSum += -spd * Math.cos(rad);
          wCount++;
        }
      }
    }
    if (wCount > 0) {
      const meanU = uSum / wCount;
      const meanV = vSum / wCount;
      const mag = Math.hypot(meanU, meanV);
      if (mag > 0.5) {
        const toDeg = (Math.atan2(meanU, meanV) * (180 / Math.PI) + 360) % 360;
        steeringWindDir = (toDeg + 180) % 360;
        steeringSpeedKmh = mag;
      }
    }
  }

  let radarNowcast = unavailableRadarTelemetry();
  if (rainViewer) {
    try {
      radarNowcast = await sampleLiveRadarNowcast(
        lat,
        lon,
        steeringWindDir,
        rainViewer,
        steeringSpeedKmh
      );
    } catch {
      radarNowcast = unavailableRadarTelemetry();
    }
  }

  const prev =
    prevRes.status === 'fulfilled'
      ? prevRes.value
      : { payload: null, periodLabel: 'Previous-runs archive unavailable' };

  const rawSpatial = spatialRes.status === 'fulfilled' ? spatialRes.value : null;
  const spatialRing: OpenMeteoMultiModelPayload[] | null = rawSpatial
    ? Array.isArray(rawSpatial)
      ? rawSpatial.filter((loc) => Boolean(loc?.hourly?.time?.length))
      : rawSpatial?.hourly?.time?.length
        ? [rawSpatial]
        : null
    : null;

  const bmkgWarnings = bmkgCapRes.status === 'fulfilled' ? bmkgCapRes.value : [];
  const activeLocalWarning =
    bmkgWarnings.find((w) => w.matchLevel === 'inside_polygon' || w.matchLevel === 'near_polygon') ?? null;
  const metar = metarRes.status === 'fulfilled' ? metarRes.value : null;

  const backupObservations: BackupObservationsTelemetry = {
    ...emptyBackupObservations(Boolean(spatialRing && spatialRing.length >= 2)),
    metar,
    bmkgWarnings,
    activeLocalWarning,
  };

  return {
    multiModel,
    ensemble: ensRes.status === 'fulfilled' ? ensRes.value : null,
    currentAndNowcast,
    airQuality: aqiRes.status === 'fulfilled' ? aqiRes.value : null,
    metNorway: metRes.status === 'fulfilled' ? metRes.value : null,
    bmkg: bmkgRes.status === 'fulfilled' ? bmkgRes.value : null,
    usNws: nwsRes.status === 'fulfilled' ? nwsRes.value : null,
    sevenTimer: timerRes.status === 'fulfilled' ? timerRes.value : null,
    rainViewer,
    radarNowcast,
    spatialRing,
    upperAir,
    backupObservations,
    previousRuns: prev.payload,
    backtestPeriodLabel: prev.periodLabel,
  };
}
