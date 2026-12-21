import { Router, type Request, type Response } from 'express';
import { fetchAllWeatherUpstreams } from './upstreams.js';
import { fuseWeatherSources } from './fusionEngine.js';
import type { FusedWeatherResponse, GeocodeResult } from '../src/types/weather.js';

const weatherCache = new Map<string, { expiresAt: number; payload: FusedWeatherResponse }>();

export function createWeatherApiRouter(): Router {
  const router = Router();

  router.get('/health', (_req: Request, res: Response) => {
    res.json({ ok: true, service: 'crimson-atmos-fusion', timestamp: new Date().toISOString() });
  });

  router.get('/weather', async (req: Request, res: Response) => {
    try {
      const lat = Number(req.query.lat ?? -6.2088);
      const lon = Number(req.query.lon ?? 106.8456);
      const name = String(req.query.name ?? '').trim();
      const admin1 = req.query.admin1 ? String(req.query.admin1).trim() : undefined;
      const country = String(req.query.country ?? '').trim();

      if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
        res.status(400).json({ error: 'Invalid latitude or longitude' });
        return;
      }

      const key = `${lat.toFixed(2)},${lon.toFixed(2)}`;
      const bypassCache = req.query.refresh === '1';
      const cached = weatherCache.get(key);

      if (!bypassCache && cached && cached.expiresAt > Date.now()) {
        res.json({
          ...cached.payload,
          location: {
            ...cached.payload.location,
            name: name || cached.payload.location.name,
            admin1: admin1 ?? cached.payload.location.admin1,
            country: country || cached.payload.location.country,
          },
        });
        return;
      }

      const raw = await fetchAllWeatherUpstreams(lat, lon);
      const fused = fuseWeatherSources(raw, {
        name: name || `${lat.toFixed(2)}°, ${lon.toFixed(2)}°`,
        admin1,
        country: country || 'Global Station',
        latitude: lat,
        longitude: lon,
      });

      weatherCache.set(key, {
        expiresAt: Date.now() + 10 * 60_000,
        payload: fused,
      });

      res.json(fused);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to fuse weather sources';
      res.status(502).json({ error: message });
    }
  });

  router.get('/geocode', async (req: Request, res: Response) => {
    try {
      const q = String(req.query.q ?? '').trim();
      if (q.length < 2) {
        res.json({ results: [] });
        return;
      }
      const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=8&language=en&format=json`;
      const upstream = await fetch(url, { signal: AbortSignal.timeout(7000) });
      if (!upstream.ok) {
        res.json({ results: [] });
        return;
      }
      const json = (await upstream.json()) as {
        results?: Array<{
          name: string;
          admin1?: string;
          country?: string;
          latitude: number;
          longitude: number;
          timezone?: string;
        }>;
      };
      const results: GeocodeResult[] = (json.results ?? []).map((r) => ({
        name: r.name,
        admin1: r.admin1,
        country: r.country ?? '',
        latitude: r.latitude,
        longitude: r.longitude,
        timezone: r.timezone,
      }));
      res.json({ results });
    } catch {
      res.json({ results: [] });
    }
  });

  router.get('/reverse-geocode', async (req: Request, res: Response) => {
    const lat = Number(req.query.lat);
    const lon = Number(req.query.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      res.status(400).json({ error: 'Invalid coordinates' });
      return;
    }
    try {
      const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lon}`;
      const upstream = await fetch(url, {
        headers: {
          'User-Agent': 'CrimsonAtmosWeather/1.0 (https://open-meteo.com)',
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(5000),
      });
      if (!upstream.ok) throw new Error('reverse failed');
      const data = (await upstream.json()) as {
        address?: {
          city?: string;
          town?: string;
          village?: string;
          municipality?: string;
          county?: string;
          state?: string;
          country?: string;
        };
      };
      const a = data.address ?? {};
      const name = a.city || a.town || a.village || a.municipality || a.county || `${lat.toFixed(2)}°, ${lon.toFixed(2)}°`;
      res.json({
        name,
        admin1: a.state,
        country: a.country ?? '',
        latitude: lat,
        longitude: lon,
      });
    } catch {
      res.json({
        name: `${lat.toFixed(2)}°, ${lon.toFixed(2)}°`,
        country: 'GPS Location',
        latitude: lat,
        longitude: lon,
      });
    }
  });

  router.get('/ip-location', async (_req: Request, res: Response) => {
    try {
      const upstream = await fetch('https://get.geojs.io/v1/ip/geo.json', {
        signal: AbortSignal.timeout(4500),
      });
      if (!upstream.ok) throw new Error('geojs failed');
      const data = (await upstream.json()) as {
        city?: string;
        region?: string;
        country?: string;
        latitude?: string;
        longitude?: string;
      };
      const lat = Number(data.latitude);
      const lon = Number(data.longitude);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) throw new Error('invalid geo');
      res.json({
        name: data.city || 'Jakarta',
        admin1: data.region,
        country: data.country || 'Indonesia',
        latitude: lat,
        longitude: lon,
      });
    } catch {
      res.json({
        name: 'Jakarta',
        admin1: 'Jakarta',
        country: 'Indonesia',
        latitude: -6.2088,
        longitude: 106.8456,
      });
    }
  });

  return router;
}
