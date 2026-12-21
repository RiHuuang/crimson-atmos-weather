import type { WeatherSourceId, SourceCategory } from '../src/types/weather.js';

export const DETERMINISTIC_MODELS = [
  {
    id: 'ecmwf_ifs025' as const,
    name: 'ECMWF IFS 0.25°',
    shortName: 'ECMWF IFS',
    provider: 'ECMWF (Europe)',
    category: 'Global NWP' as SourceCategory,
    licenseNote: 'Open Data CC BY 4.0',
    baseWeight: 1.35,
  },
  {
    id: 'ecmwf_aifs025_single' as const,
    name: 'ECMWF AIFS 0.25° AI',
    shortName: 'ECMWF AIFS',
    provider: 'ECMWF Machine Learning',
    category: 'AI Model' as SourceCategory,
    licenseNote: 'Open Data CC BY 4.0',
    baseWeight: 1.3,
  },
  {
    id: 'icon_seamless' as const,
    name: 'DWD ICON Seamless',
    shortName: 'ICON',
    provider: 'Deutscher Wetterdienst',
    category: 'Global NWP' as SourceCategory,
    licenseNote: 'Open Data CC BY 4.0',
    baseWeight: 1.15,
  },
  {
    id: 'gfs_seamless' as const,
    name: 'NOAA GFS + HRRR',
    shortName: 'NOAA GFS',
    provider: 'NOAA / NCEP (USA)',
    category: 'Global NWP' as SourceCategory,
    licenseNote: 'Public Domain',
    baseWeight: 1.08,
  },
  {
    id: 'ukmo_seamless' as const,
    name: 'UK Met Office Seamless',
    shortName: 'UKMO',
    provider: 'UK Met Office',
    category: 'Global NWP' as SourceCategory,
    licenseNote: 'OGL Open Data',
    baseWeight: 1.1,
  },
  {
    id: 'gem_seamless' as const,
    name: 'GEM Seamless',
    shortName: 'GEM',
    provider: 'Environment Canada',
    category: 'Global NWP' as SourceCategory,
    licenseNote: 'Open Gov Canada',
    baseWeight: 0.98,
  },
  {
    id: 'jma_seamless' as const,
    name: 'JMA GSM/MSM Seamless',
    shortName: 'JMA',
    provider: 'Japan Meteorological Agency',
    category: 'Regional High-Res' as SourceCategory,
    licenseNote: 'JMA Open Data',
    baseWeight: 0.96,
  },
  {
    id: 'meteofrance_seamless' as const,
    name: 'Météo-France ARPEGE/AROME',
    shortName: 'AROME',
    provider: 'Météo-France',
    category: 'Regional High-Res' as SourceCategory,
    licenseNote: 'Etalab Open License',
    baseWeight: 1.05,
  },
  {
    id: 'cma_grapes_global' as const,
    name: 'CMA GRAPES Global',
    shortName: 'GRAPES',
    provider: 'China Meteorological Admin',
    category: 'Global NWP' as SourceCategory,
    licenseNote: 'Open-Meteo Mirror',
    baseWeight: 0.85,
  },
  {
    id: 'best_match' as const,
    name: 'Open-Meteo Local Best-Match',
    shortName: 'Best-Match',
    provider: 'Open-Meteo Mosaic',
    category: 'Regional High-Res' as SourceCategory,
    licenseNote: 'CC BY 4.0',
    baseWeight: 1.2,
  },
] as const;

export const DETERMINISTIC_MODEL_IDS: WeatherSourceId[] = DETERMINISTIC_MODELS.map((m) => m.id);
const MODEL_QUERY_STRING = DETERMINISTIC_MODEL_IDS.join(',');
const MULTI_MODEL_FETCH_STRING = `${MODEL_QUERY_STRING},knmi_seamless`;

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

export interface ArchivePayload {
  hourly: {
    time: string[];
    temperature_2m: (number | null)[];
    precipitation: (number | null)[];
  };
}

export interface RawUpstreamBundle {
  multiModel: OpenMeteoMultiModelPayload | null;
  ensemble: OpenMeteoEnsemblePayload | null;
  currentAndNowcast: OpenMeteoCurrentPayload | null;
  airQuality: OpenMeteoAirQualityPayload | null;
  metNorway: MetNorwayPayload | null;
  sevenTimer: SevenTimerPayload | null;
  rainViewer: RainViewerPayload | null;
  historicalArchive: ArchivePayload | null;
  historicalForecast: OpenMeteoMultiModelPayload | null;
  backtestPeriodLabel: string;
}

async function fetchJsonWithTimeout<T>(url: string, timeoutMs: number, headers?: Record<string, string>): Promise<T> {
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

const backtestCache = new Map<
  string,
  { expiresAt: number; archive: ArchivePayload | null; forecast: OpenMeteoMultiModelPayload | null; periodLabel: string }
>();

function formatUtcDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

async function fetchHistoricalBacktest(lat: number, lon: number) {
  const cacheKey = `${lat.toFixed(2)},${lon.toFixed(2)}`;
  const cached = backtestCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return {
      archive: cached.archive,
      forecast: cached.forecast,
      periodLabel: cached.periodLabel,
    };
  }

  const now = new Date();
  const startDateObj = new Date(now.getTime() - 7 * 86400_000);
  const endDateObj = new Date(now.getTime() - 3 * 86400_000);
  const startDate = formatUtcDate(startDateObj);
  const endDate = formatUtcDate(endDateObj);
  const periodLabel = `${startDate} to ${endDate} (UTC ERA5)`;

  const archiveUrl = `https://archive-api.open-meteo.com/v1/archive?latitude=${lat}&longitude=${lon}&start_date=${startDate}&end_date=${endDate}&hourly=temperature_2m,precipitation&timezone=UTC`;
  const fcUrl = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&start_date=${startDate}&end_date=${endDate}&hourly=temperature_2m,precipitation,precipitation_probability,weather_code&models=${MODEL_QUERY_STRING}&timezone=UTC`;

  const [archRes, fcRes] = await Promise.allSettled([
    fetchJsonWithTimeout<ArchivePayload>(archiveUrl, 12000),
    fetchJsonWithTimeout<OpenMeteoMultiModelPayload>(fcUrl, 12000),
  ]);

  const archive = archRes.status === 'fulfilled' ? archRes.value : null;
  const forecast = fcRes.status === 'fulfilled' ? fcRes.value : null;

  if (archive && forecast) {
    backtestCache.set(cacheKey, {
      expiresAt: Date.now() + 6 * 3600_000,
      archive,
      forecast,
      periodLabel,
    });
  }

  return { archive, forecast, periodLabel };
}

export async function fetchAllWeatherUpstreams(lat: number, lon: number): Promise<RawUpstreamBundle> {
  const multiModelUrl =
    `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
    `&hourly=temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,precipitation_probability,weather_code,cloud_cover,pressure_msl,wind_speed_10m,wind_direction_10m,wind_gusts_10m` +
    `&models=${MULTI_MODEL_FETCH_STRING}&forecast_days=7&timezone=auto`;

  const ensembleUrl =
    `https://ensemble-api.open-meteo.com/v1/ensemble?latitude=${lat}&longitude=${lon}` +
    `&hourly=precipitation&models=icon_seamless,gfs025,ecmwf_ifs025&forecast_days=7&timezone=auto`;

  const currentUrl =
    `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
    `&current=temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,rain,weather_code,cloud_cover,pressure_msl,wind_speed_10m,wind_direction_10m,wind_gusts_10m,dew_point_2m` +
    `&minutely_15=precipitation,rain&forecast_minutely_15=24` +
    `&daily=sunrise,sunset,uv_index_max&forecast_days=7&timezone=auto`;

  const aqiUrl =
    `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${lat}&longitude=${lon}` +
    `&current=us_aqi,pm2_5,pm10,uv_index&hourly=us_aqi,uv_index&forecast_days=7&timezone=auto`;

  const metNorwayUrl = `https://api.met.no/weatherapi/locationforecast/2.0/complete?lat=${lat.toFixed(4)}&lon=${lon.toFixed(4)}`;
  const sevenTimerUrl = `https://www.7timer.info/bin/civil.php?lon=${lon.toFixed(3)}&lat=${lat.toFixed(3)}&ac=0&unit=metric&output=json&tzshift=0`;
  const rainViewerUrl = 'https://api.rainviewer.com/public/weather-maps.json';

  const isBrowser = typeof window !== 'undefined';
  const metHeaders = isBrowser
    ? undefined
    : {
        'User-Agent': 'CrimsonAtmosWeather/1.0 (https://open-meteo.com; open-source-weather-dashboard)',
      };

  const [multiRes, ensRes, currRes, aqiRes, metRes, timerRes, radarRes, histRes] = await Promise.allSettled([
    fetchJsonWithTimeout<OpenMeteoMultiModelPayload>(multiModelUrl, 12000),
    fetchJsonWithTimeout<OpenMeteoEnsemblePayload>(ensembleUrl, 12000),
    fetchJsonWithTimeout<OpenMeteoCurrentPayload>(currentUrl, 10000),
    fetchJsonWithTimeout<OpenMeteoAirQualityPayload>(aqiUrl, 10000),
    fetchJsonWithTimeout<MetNorwayPayload>(metNorwayUrl, 9000, metHeaders),
    fetchJsonWithTimeout<SevenTimerPayload>(sevenTimerUrl, 3500),
    fetchJsonWithTimeout<RainViewerPayload>(rainViewerUrl, 7000),
    fetchHistoricalBacktest(lat, lon),
  ]);

  const hist = histRes.status === 'fulfilled'
    ? histRes.value
    : { archive: null, forecast: null, periodLabel: 'Historical archive unavailable' };

  return {
    multiModel: multiRes.status === 'fulfilled' ? multiRes.value : null,
    ensemble: ensRes.status === 'fulfilled' ? ensRes.value : null,
    currentAndNowcast: currRes.status === 'fulfilled' ? currRes.value : null,
    airQuality: aqiRes.status === 'fulfilled' ? aqiRes.value : null,
    metNorway: metRes.status === 'fulfilled' ? metRes.value : null,
    sevenTimer: timerRes.status === 'fulfilled' ? timerRes.value : null,
    rainViewer: radarRes.status === 'fulfilled' ? radarRes.value : null,
    historicalArchive: hist.archive,
    historicalForecast: hist.forecast,
    backtestPeriodLabel: hist.periodLabel,
  };
}
