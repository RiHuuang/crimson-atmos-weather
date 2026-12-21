import { fetchAllWeatherUpstreams } from '../../server/upstreams';
import { fuseWeatherSources } from '../../server/fusionEngine';
import {
  haversineKm,
  isInWestJavaRegion,
  searchWestJavaStations,
} from '../constants/westJava';
import type { FusedWeatherResponse, GeocodeResult } from '../types/weather';

const memoryCache = new Map<string, { expiresAt: number; payload: FusedWeatherResponse }>();
const STORAGE_KEY = 'crimson-last-weather-v2';
const PRECISE_GPS_KEY = 'crimson-precise-gps-v1';

interface CrimsonNativeLocationBridge {
  getNativeLocation?: () => string | null;
  saveLocation?: (lat: number, lon: number, label: string, accuracyM: number) => void;
}

function getNativeBridge(): CrimsonNativeLocationBridge | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { CrimsonNativeLocation?: CrimsonNativeLocationBridge };
  return w.CrimsonNativeLocation ?? null;
}

export const FALLBACK_CITY: GeocodeResult = {
  name: 'Bandung',
  admin1: 'Jawa Barat',
  country: 'Indonesia',
  latitude: -6.9175,
  longitude: 107.6191,
  timezone: 'Asia/Jakarta',
  source: 'manual',
};

export function getSavedPreciseLocation(): GeocodeResult | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(PRECISE_GPS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as GeocodeResult;
    if (
      parsed &&
      Number.isFinite(parsed.latitude) &&
      Number.isFinite(parsed.longitude) &&
      Math.abs(parsed.latitude) <= 90 &&
      Math.abs(parsed.longitude) <= 180
    ) {
      return { ...parsed, source: 'gps' };
    }
  } catch {
    // ignore invalid cache
  }
  return null;
}

function savePreciseLocation(loc: GeocodeResult) {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(PRECISE_GPS_KEY, JSON.stringify(loc));
  } catch {
    // ignore storage quota errors
  }
  try {
    getNativeBridge()?.saveLocation?.(
      loc.latitude,
      loc.longitude,
      loc.locality || loc.name,
      loc.accuracyMeters ?? 0
    );
  } catch {
    // ignore bridge errors
  }
}

export async function getFusedWeather(
  city: GeocodeResult,
  forceRefresh = false
): Promise<FusedWeatherResponse> {
  // ~110 m cache granularity so moving across neighborhoods fetches pinpoint grid & radar pixel data
  const key = `${city.latitude.toFixed(3)},${city.longitude.toFixed(3)}`;
  const cached = memoryCache.get(key);

  if (!forceRefresh && cached && cached.expiresAt > Date.now()) {
    return {
      ...cached.payload,
      location: {
        ...cached.payload.location,
        name: city.name || cached.payload.location.name,
        locality: city.locality ?? cached.payload.location.locality,
        admin1: city.admin1 ?? cached.payload.location.admin1,
        country: city.country || cached.payload.location.country,
        source: city.source ?? cached.payload.location.source,
        accuracyMeters: city.accuracyMeters ?? cached.payload.location.accuracyMeters,
      },
    };
  }

  try {
    const raw = await fetchAllWeatherUpstreams(city.latitude, city.longitude);
    const fused = fuseWeatherSources(raw, {
      name: city.name || `${city.latitude.toFixed(4)}°, ${city.longitude.toFixed(4)}°`,
      admin1: city.admin1,
      country: city.country || 'Pinpoint Location',
      latitude: city.latitude,
      longitude: city.longitude,
    });

    fused.location = {
      ...fused.location,
      locality: city.locality,
      source: city.source ?? 'manual',
      accuracyMeters: city.accuracyMeters ?? null,
    };

    memoryCache.set(key, {
      expiresAt: Date.now() + 10 * 60_000,
      payload: fused,
    });

    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(fused));
    } catch {
      // Ignore quota errors on restricted WebViews
    }

    return fused;
  } catch (err) {
    // Offline fallback: return last synced forecast from localStorage
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as FusedWeatherResponse;
        if (parsed?.hourly?.length && parsed?.daily?.length) {
          return parsed;
        }
      }
    } catch {
      // Fall through to throw original error
    }
    throw err;
  }
}

export async function searchCitiesClient(query: string): Promise<GeocodeResult[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  const localMatches = searchWestJavaStations(q).map((s) => ({ ...s, source: 'manual' as const }));
  try {
    const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=8&language=en&format=json`;
    const res = await fetch(url, { signal: AbortSignal.timeout(7000) });
    if (!res.ok) return localMatches;
    const json = (await res.json()) as {
      results?: Array<{
        name: string;
        admin1?: string;
        country?: string;
        latitude: number;
        longitude: number;
        timezone?: string;
      }>;
    };
    const globalMatches: GeocodeResult[] = (json.results ?? [])
      .map((r) => ({
        name: r.name,
        admin1: r.admin1,
        country: r.country ?? '',
        latitude: r.latitude,
        longitude: r.longitude,
        timezone: r.timezone,
        source: 'manual' as const,
      }))
      .filter(
        (g) => !localMatches.some((l) => haversineKm(l.latitude, l.longitude, g.latitude, g.longitude) < 8)
      );
    return [...localMatches, ...globalMatches].slice(0, 10);
  } catch {
    return localMatches;
  }
}

export async function reverseGeocodeClient(lat: number, lon: number): Promise<GeocodeResult> {
  try {
    const url = `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lon}&localityLanguage=en`;
    const res = await fetch(url, { signal: AbortSignal.timeout(6000) });
    if (!res.ok) throw new Error('reverse failed');
    const data = (await res.json()) as {
      city?: string;
      locality?: string;
      principalSubdivision?: string;
      countryName?: string;
    };

    const locality = data.locality?.trim() || '';
    const city = data.city?.trim() || '';
    const subdiv = data.principalSubdivision?.trim() || '';

    let name = `${lat.toFixed(4)}°, ${lon.toFixed(4)}°`;
    if (locality && city && locality.toLowerCase() !== city.toLowerCase()) {
      name = `${locality}, ${city}`;
    } else if (locality) {
      name = locality;
    } else if (city) {
      name = city;
    } else if (subdiv) {
      name = subdiv;
    }

    return {
      name,
      locality: locality || undefined,
      admin1: subdiv || undefined,
      country: data.countryName || '',
      latitude: lat,
      longitude: lon,
    };
  } catch {
    return {
      name: `${lat.toFixed(4)}°, ${lon.toFixed(4)}°`,
      country: 'GPS Location',
      latitude: lat,
      longitude: lon,
    };
  }
}

export async function acquirePreciseLocation(options?: {
  forceFresh?: boolean;
}): Promise<GeocodeResult | null> {
  const forceFresh = options?.forceFresh ?? false;

  // 1. Instant native Android LocationManager fix (inside CrimsonAtmos.apk)
  if (!forceFresh) {
    try {
      const nativeRaw = getNativeBridge()?.getNativeLocation?.();
      if (nativeRaw) {
        const parsed = JSON.parse(nativeRaw) as { lat?: number; lon?: number; accuracy?: number };
        if (
          parsed &&
          typeof parsed.lat === 'number' &&
          typeof parsed.lon === 'number' &&
          Number.isFinite(parsed.lat) &&
          Number.isFinite(parsed.lon)
        ) {
          const rev = await reverseGeocodeClient(parsed.lat, parsed.lon);
          const result: GeocodeResult = {
            ...rev,
            latitude: parsed.lat,
            longitude: parsed.lon,
            source: 'gps',
            accuracyMeters:
              typeof parsed.accuracy === 'number' && parsed.accuracy > 0
                ? Math.round(parsed.accuracy)
                : null,
          };
          savePreciseLocation(result);
          return result;
        }
      }
    } catch {
      // Fall through to browser geolocation
    }
  }

  // 2. High-accuracy browser / iOS Safari / Android WebView geolocation
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    return null;
  }

  return new Promise<GeocodeResult | null>((resolve) => {
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = pos.coords.latitude;
        const lon = pos.coords.longitude;
        const acc = Number.isFinite(pos.coords.accuracy) ? Math.round(pos.coords.accuracy) : null;
        const rev = await reverseGeocodeClient(lat, lon);
        const result: GeocodeResult = {
          ...rev,
          latitude: lat,
          longitude: lon,
          source: 'gps',
          accuracyMeters: acc,
        };
        savePreciseLocation(result);
        resolve(result);
      },
      async () => {
        // Fallback: if fresh browser fix failed, try native Android cached fix once
        if (forceFresh) {
          try {
            const nativeRaw = getNativeBridge()?.getNativeLocation?.();
            if (nativeRaw) {
              const parsed = JSON.parse(nativeRaw) as { lat?: number; lon?: number; accuracy?: number };
              if (
                parsed &&
                typeof parsed.lat === 'number' &&
                typeof parsed.lon === 'number' &&
                Number.isFinite(parsed.lat) &&
                Number.isFinite(parsed.lon)
              ) {
                const rev = await reverseGeocodeClient(parsed.lat, parsed.lon);
                const result: GeocodeResult = {
                  ...rev,
                  latitude: parsed.lat,
                  longitude: parsed.lon,
                  source: 'gps',
                  accuracyMeters:
                    typeof parsed.accuracy === 'number' && parsed.accuracy > 0
                      ? Math.round(parsed.accuracy)
                      : null,
                };
                savePreciseLocation(result);
                resolve(result);
                return;
              }
            }
          } catch {
            // ignore
          }
        }
        resolve(null);
      },
      {
        enableHighAccuracy: true,
        timeout: 10_000,
        maximumAge: forceFresh ? 0 : 45_000,
      }
    );
  });
}

export async function detectIpLocationClient(): Promise<GeocodeResult> {
  try {
    const res = await fetch('https://get.geojs.io/v1/ip/geo.json', {
      signal: AbortSignal.timeout(4500),
    });
    if (!res.ok) throw new Error('geojs failed');
    const data = (await res.json()) as {
      city?: string;
      region?: string;
      country?: string;
      latitude?: string;
      longitude?: string;
    };
    const lat = Number(data.latitude);
    const lon = Number(data.longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) throw new Error('invalid coords');
    // Keep detected location if inside West Java Island; otherwise default to Bandung, West Java
    if (!isInWestJavaRegion(lat, lon)) {
      return FALLBACK_CITY;
    }
    return {
      name: data.city || FALLBACK_CITY.name,
      admin1: data.region || undefined,
      country: data.country || FALLBACK_CITY.country,
      latitude: lat,
      longitude: lon,
      timezone: 'Asia/Jakarta',
      source: 'ip',
    };
  } catch {
    return FALLBACK_CITY;
  }
}
