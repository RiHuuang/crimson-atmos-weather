import { fetchAllWeatherUpstreams } from '../../server/upstreams';
import { fuseWeatherSources } from '../../server/fusionEngine';
import type { FusedWeatherResponse, GeocodeResult } from '../types/weather';

const memoryCache = new Map<string, { expiresAt: number; payload: FusedWeatherResponse }>();
const STORAGE_KEY = 'crimson-last-weather-v1';

export const FALLBACK_CITY: GeocodeResult = {
  name: 'Jakarta',
  admin1: 'Jakarta',
  country: 'Indonesia',
  latitude: -6.2088,
  longitude: 106.8456,
};

export async function getFusedWeather(
  city: GeocodeResult,
  forceRefresh = false
): Promise<FusedWeatherResponse> {
  const key = `${city.latitude.toFixed(2)},${city.longitude.toFixed(2)}`;
  const cached = memoryCache.get(key);

  if (!forceRefresh && cached && cached.expiresAt > Date.now()) {
    return {
      ...cached.payload,
      location: {
        ...cached.payload.location,
        name: city.name || cached.payload.location.name,
        admin1: city.admin1 ?? cached.payload.location.admin1,
        country: city.country || cached.payload.location.country,
      },
    };
  }

  try {
    const raw = await fetchAllWeatherUpstreams(city.latitude, city.longitude);
    const fused = fuseWeatherSources(raw, {
      name: city.name || `${city.latitude.toFixed(2)}°, ${city.longitude.toFixed(2)}°`,
      admin1: city.admin1,
      country: city.country || 'Global Station',
      latitude: city.latitude,
      longitude: city.longitude,
    });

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
  try {
    const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=8&language=en&format=json`;
    const res = await fetch(url, { signal: AbortSignal.timeout(7000) });
    if (!res.ok) return [];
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
    return (json.results ?? []).map((r) => ({
      name: r.name,
      admin1: r.admin1,
      country: r.country ?? '',
      latitude: r.latitude,
      longitude: r.longitude,
      timezone: r.timezone,
    }));
  } catch {
    return [];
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
    const name = data.city || data.locality || data.principalSubdivision || `${lat.toFixed(2)}°, ${lon.toFixed(2)}°`;
    return {
      name,
      admin1: data.principalSubdivision || undefined,
      country: data.countryName || '',
      latitude: lat,
      longitude: lon,
    };
  } catch {
    return {
      name: `${lat.toFixed(2)}°, ${lon.toFixed(2)}°`,
      country: 'GPS Location',
      latitude: lat,
      longitude: lon,
    };
  }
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
    return {
      name: data.city || FALLBACK_CITY.name,
      admin1: data.region || undefined,
      country: data.country || FALLBACK_CITY.country,
      latitude: lat,
      longitude: lon,
    };
  } catch {
    return FALLBACK_CITY;
  }
}
