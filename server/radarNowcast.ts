import type { RadarNowcastTelemetry, RadarNowcastVerdict } from '../src/types/weather.js';
import { isInWestJavaRegion } from '../src/constants/westJava.js';

export interface RainViewerTileMeta {
  host?: string;
  radar?: {
    past?: Array<{ time: number; path: string }>;
    nowcast?: Array<{ time: number; path: string }>;
  };
}

export interface TilePixelCoords {
  tileX: number;
  tileY: number;
  px: number;
  py: number;
  kmPerPx: number;
}

/**
 * Convert geographic (lat, lon) into Web Mercator slippy-map tile (tileX, tileY)
 * and exact pixel offset (px, py) within a 256x256 PNG tile at the given zoom.
 */
export function latLonToTilePixel(lat: number, lon: number, zoom = 7): TilePixelCoords {
  const clampedLat = Math.max(-85.0511, Math.min(85.0511, lat));
  const latRad = (clampedLat * Math.PI) / 180;
  const n = Math.pow(2, zoom);
  const xFloat = ((lon + 180) / 360) * n;
  const yFloat = ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n;

  const tileX = Math.floor(xFloat);
  const tileY = Math.floor(yFloat);
  const px = Math.max(0, Math.min(255, Math.floor((xFloat - tileX) * 256)));
  const py = Math.max(0, Math.min(255, Math.floor((yFloat - tileY) * 256)));
  const kmPerPx = (156.54303392 * Math.cos(latRad)) / Math.pow(2, zoom);

  return { tileX, tileY, px, py, kmPerPx };
}

/**
 * Decode RainViewer Scheme 0 ("Original", smooth=0, snow=0) RGBA pixels
 * into approximate Doppler reflectivity in dBZ.
 * Verified empirically against live RainViewer 8-bit RGBA PNG tiles:
 *  - alpha == 0: no echo (0 dBZ)
 *  - alpha < 200: tan/beige semi-transparent mist/virga (~15 dBZ, <0.3 mm/h)
 *  - #88DDEE light cyan: ~22 dBZ (~0.6 mm/h light rain)
 *  - #00A3E0 sky blue: ~28 dBZ (~2 mm/h moderate rain)
 *  - #0077AA / #005588 deep blue: ~35 dBZ (~6 mm/h steady/heavy rain)
 *  - #FFEE00 yellow: ~43 dBZ (~18 mm/h heavy storm)
 *  - orange / red / magenta: 46..55+ dBZ (intense storm / hail)
 */
export function classifyRainViewerPixel(r: number, g: number, b: number, a: number): number {
  if (a < 20) return 0;
  if (a < 200) return 15; // Mist / virga / sub-measurable light trace

  // Magenta / extreme hail core
  if (r >= 170 && b >= 170 && g < 120) return 55;
  // Red core
  if (r >= 180 && g < 85 && b < 85) return 50;
  // Orange heavy storm
  if (r >= 200 && g >= 85 && g < 200 && b < 90) return 46;
  // Yellow intense rain
  if (r >= 200 && g >= 200 && b < 110) return 43;
  // Green moderate-heavy
  if (g >= 145 && r < 140 && b < 140) return 36;
  // Deep blue steady/heavy rain (#005588, #0077AA)
  if (b >= 110 && g < 145 && r < 70) return 35;
  // Sky blue moderate rain (#00A3E0)
  if (b >= 180 && g >= 140 && r < 80) return 28;
  // Light cyan light rain (#88DDEE)
  if (b >= 185 && g >= 180 && r >= 80) return 22;
  // Any other opaque non-zero echo
  return 20;
}

async function decodePngRgbaBrowser(url: string): Promise<Uint8ClampedArray | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timer = setTimeout(() => resolve(null), 4500);
    img.onload = () => {
      clearTimeout(timer);
      try {
        const canvas = document.createElement('canvas');
        canvas.width = 256;
        canvas.height = 256;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.drawImage(img, 0, 0, 256, 256);
        const data = ctx.getImageData(0, 0, 256, 256).data;
        resolve(data);
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => {
      clearTimeout(timer);
      resolve(null);
    };
    img.src = url;
  });
}

async function decodePngRgbaNode(url: string): Promise<Uint8ClampedArray | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(4500) });
    if (!res.ok) return null;
    const buf = new Uint8Array(await res.arrayBuffer());
    if (buf.length < 33) return null;

    const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    const width = view.getUint32(16);
    const height = view.getUint32(20);
    const bitDepth = buf[24];
    const colorType = buf[25];
    if (width !== 256 || height !== 256 || bitDepth !== 8 || colorType !== 6) return null;

    const idatParts: Uint8Array[] = [];
    let off = 8;
    while (off + 8 < buf.length) {
      const len = view.getUint32(off);
      const type = String.fromCharCode(buf[off + 4], buf[off + 5], buf[off + 6], buf[off + 7]);
      if (type === 'IDAT') {
        idatParts.push(buf.subarray(off + 8, off + 8 + len));
      }
      off += 12 + len;
    }
    const totalLen = idatParts.reduce((s, p) => s + p.length, 0);
    const merged = new Uint8Array(totalLen);
    let pos = 0;
    for (const p of idatParts) {
      merged.set(p, pos);
      pos += p.length;
    }

    // Dynamic import string prevents Vite browser bundler from trying to bundle node:zlib
    const zlibSpecifier = 'node:' + 'zlib';
    const zlibMod = (await import(/* @vite-ignore */ zlibSpecifier)) as {
      inflateSync: (input: Uint8Array) => Uint8Array;
    };
    const raw = zlibMod.inflateSync(merged);

    const stride = 256 * 4;
    const recon = new Uint8ClampedArray(256 * stride);
    for (let y = 0; y < 256; y++) {
      const f = raw[y * (stride + 1)];
      const src = y * (stride + 1) + 1;
      const dst = y * stride;
      for (let x = 0; x < stride; x++) {
        let v = raw[src + x];
        const a = x >= 4 ? recon[dst + x - 4] : 0;
        const b = y > 0 ? recon[dst - stride + x] : 0;
        const c = x >= 4 && y > 0 ? recon[dst - stride + x - 4] : 0;
        if (f === 1) v = (v + a) & 255;
        else if (f === 2) v = (v + b) & 255;
        else if (f === 3) v = (v + ((a + b) >> 1)) & 255;
        else if (f === 4) {
          const p = a + b - c;
          const pa = Math.abs(p - a);
          const pb = Math.abs(p - b);
          const pc = Math.abs(p - c);
          const pr = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
          v = (v + pr) & 255;
        }
        recon[dst + x] = v;
      }
    }
    return recon;
  } catch {
    return null;
  }
}

async function fetchTileRgba(url: string): Promise<Uint8ClampedArray | null> {
  if (typeof document !== 'undefined') {
    return decodePngRgbaBrowser(url);
  }
  return decodePngRgbaNode(url);
}

interface FrameSample {
  tileHasAnyEcho: boolean;
  overheadMaxDbz: number;
  overheadMeanDbz: number;
  overheadWetFrac: number;
  near15kmMeanDbz: number;
  upwindMaxDbz: number;
  upwindWetFrac: number;
  nearestUpwindKm: number | null;
  corridorMaxDbz: number;
  corridorWetFrac: number;
}

function analyzeTileFrame(
  rgba: Uint8ClampedArray,
  coords: TilePixelCoords,
  windDirFromDeg: number,
  westJavaCorridor: boolean
): FrameSample {
  const { px, py, kmPerPx } = coords;
  const overheadRadiusPx = Math.max(3, Math.round(6 / kmPerPx));
  const nearRadiusPx = Math.max(6, Math.round(16 / kmPerPx));
  const corridorRadiusPx = Math.max(12, Math.round(28 / kmPerPx));
  const upwindMaxPx = Math.max(18, Math.round(45 / kmPerPx));

  // Meteorological wind direction is where wind comes FROM (0°=North -> upwind is North -> -Y on tile)
  const rad = (windDirFromDeg * Math.PI) / 180;
  const upwindUx = Math.sin(rad);
  const upwindUy = -Math.cos(rad);

  let nonZeroTilePixels = 0;
  for (let i = 3; i < rgba.length; i += 16) {
    if (rgba[i] >= 20) nonZeroTilePixels++;
  }

  let overheadMax = 0;
  let overheadSum = 0;
  let overheadCount = 0;
  let overheadWet = 0;

  let nearSum = 0;
  let nearCount = 0;

  let upwindMax = 0;
  let upwindWet = 0;
  let upwindCount = 0;
  let nearestUpwindDistPx = Infinity;

  let corridorMax = 0;
  let corridorWet = 0;
  let corridorCount = 0;

  const yMin = Math.max(0, py - upwindMaxPx);
  const yMax = Math.min(255, py + upwindMaxPx);
  const xMin = Math.max(0, px - upwindMaxPx);
  const xMax = Math.min(255, px + upwindMaxPx);

  for (let y = yMin; y <= yMax; y++) {
    for (let x = xMin; x <= xMax; x++) {
      const dx = x - px;
      const dy = y - py;
      const dist = Math.hypot(dx, dy);
      if (dist > upwindMaxPx) continue;

      const idx = (y * 256 + x) * 4;
      const dbz = classifyRainViewerPixel(rgba[idx], rgba[idx + 1], rgba[idx + 2], rgba[idx + 3]);

      if (dist <= overheadRadiusPx) {
        overheadCount++;
        overheadSum += dbz;
        if (dbz > overheadMax) overheadMax = dbz;
        if (dbz >= 20) overheadWet++;
      }

      if (dist <= nearRadiusPx) {
        nearCount++;
        nearSum += dbz;
      }

      // West Java 360° orographic/sea-breeze convective storm ring (6–28 km)
      if (westJavaCorridor && dist > overheadRadiusPx && dist <= corridorRadiusPx) {
        corridorCount++;
        if (dbz > corridorMax) corridorMax = dbz;
        if (dbz >= 26) corridorWet++;
      }

      if (dist > overheadRadiusPx && dist <= upwindMaxPx) {
        // Check angular alignment within ±50° of upwind steering vector (cos(50°) ≈ 0.64)
        const dot = (dx * upwindUx + dy * upwindUy) / dist;
        if (dot >= 0.64) {
          upwindCount++;
          if (dbz > upwindMax) upwindMax = dbz;
          if (dbz >= 22) {
            upwindWet++;
            if (dist < nearestUpwindDistPx) nearestUpwindDistPx = dist;
          }
        }
      }
    }
  }

  return {
    tileHasAnyEcho: nonZeroTilePixels >= 10,
    overheadMaxDbz: overheadMax,
    overheadMeanDbz: overheadCount > 0 ? overheadSum / overheadCount : 0,
    overheadWetFrac: overheadCount > 0 ? overheadWet / overheadCount : 0,
    near15kmMeanDbz: nearCount > 0 ? nearSum / nearCount : 0,
    upwindMaxDbz: upwindMax,
    upwindWetFrac: upwindCount > 0 ? upwindWet / upwindCount : 0,
    nearestUpwindKm: Number.isFinite(nearestUpwindDistPx)
      ? Number((nearestUpwindDistPx * kmPerPx).toFixed(1))
      : null,
    corridorMaxDbz: corridorMax,
    corridorWetFrac: corridorCount > 0 ? corridorWet / corridorCount : 0,
  };
}

export function computeRainEtaMinutes(
  nearestUpwindKm: number | null,
  steeringSpeedKmh: number,
  overheadActive = false
): number | null {
  if (overheadActive) return 0;
  if (nearestUpwindKm == null || !Number.isFinite(nearestUpwindKm)) return null;
  if (nearestUpwindKm <= 6) return 0;
  return Math.max(5, Math.round((60 * nearestUpwindKm) / Math.max(steeringSpeedKmh, 6)));
}

export function unavailableRadarTelemetry(): RadarNowcastTelemetry {
  return {
    coverageActive: false,
    overheadDbz: 0,
    approachingDbz1h: 0,
    nearestUpwindKm: null,
    steeringSpeedKmh: 0,
    steeringFromDeg: 0,
    rainEtaMinutes: null,
    echoTrend: 'unavailable',
    verdict: 'no_coverage',
    summary: 'Doppler radar tile telemetry unavailable',
    sampledAt: null,
  };
}

export async function sampleLiveRadarNowcast(
  lat: number,
  lon: number,
  windDirFromDeg: number,
  meta: RainViewerTileMeta | null,
  steeringSpeedKmh = 18
): Promise<RadarNowcastTelemetry> {
  const past = meta?.radar?.past ?? [];
  const host = meta?.host ?? 'https://tilecache.rainviewer.com';
  if (!past.length) return unavailableRadarTelemetry();

  const recentFrames = past.slice(-3); // t-20m, t-10m, t-0m
  const coords = latLonToTilePixel(lat, lon, 7);
  const westJavaCorridor = isInWestJavaRegion(lat, lon);

  const urls = recentFrames.map(
    (f) => `${host}${f.path}/256/7/${coords.tileX}/${coords.tileY}/0/0_0.png`
  );

  const decoded = await Promise.all(urls.map((u) => fetchTileRgba(u)));
  const validSamples: FrameSample[] = [];
  for (const rgba of decoded) {
    if (rgba) {
      validSamples.push(analyzeTileFrame(rgba, coords, windDirFromDeg, westJavaCorridor));
    }
  }

  if (!validSamples.length) return unavailableRadarTelemetry();

  const latest = validSamples[validSamples.length - 1];
  const earliest = validSamples[0];
  const coverageActive = validSamples.some((s) => s.tileHasAnyEcho);

  const overheadDbz = Math.round(latest.overheadMaxDbz);
  const upwindDbz = latest.upwindWetFrac >= 0.04 ? latest.upwindMaxDbz : Math.min(latest.upwindMaxDbz, 18);
  const corridorDbz =
    westJavaCorridor && latest.corridorWetFrac >= 0.04
      ? latest.corridorMaxDbz
      : 0;
  const approachingDbz1h = Math.round(Math.max(upwindDbz, corridorDbz));

  let echoTrend: RadarNowcastTelemetry['echoTrend'] = 'dry';
  if (latest.near15kmMeanDbz > earliest.near15kmMeanDbz + 2.5) {
    echoTrend = 'intensifying';
  } else if (latest.near15kmMeanDbz < earliest.near15kmMeanDbz - 2.5) {
    echoTrend = 'clearing';
  } else if (latest.overheadMaxDbz >= 20 || approachingDbz1h >= 22) {
    echoTrend = 'steady';
  }

  let verdict: RadarNowcastVerdict = 'no_coverage';
  let summary = 'No active Doppler echoes in surrounding 300 km tile';
  const overheadConfirmed = overheadDbz >= 22 && latest.overheadWetFrac >= 0.12;
  const upwindKm = latest.nearestUpwindKm;
  const rainEtaMinutes = computeRainEtaMinutes(
    overheadConfirmed ? 0 : upwindDbz >= 24 && latest.upwindWetFrac >= 0.05 ? upwindKm : null,
    steeringSpeedKmh,
    overheadConfirmed
  );

  if (overheadConfirmed) {
    verdict = 'confirmed_overhead';
    summary = `Live Doppler confirms active rain overhead (${overheadDbz} dBZ, ${echoTrend}) · ETA 0 min`;
  } else if (upwindDbz >= 24 && latest.upwindWetFrac >= 0.06) {
    verdict = 'approaching';
    const etaPart = rainEtaMinutes != null ? ` · ETA ~${rainEtaMinutes} min` : '';
    const distPart = upwindKm != null ? `${upwindKm.toFixed(0)} km` : '6–45 km';
    summary = `Live Doppler tracking ${Math.round(upwindDbz)} dBZ storm ${distPart} upwind${etaPart}`;
  } else if (westJavaCorridor && corridorDbz >= 28 && latest.corridorWetFrac >= 0.05) {
    verdict = 'approaching';
    summary = `West Java corridor: ${Math.round(corridorDbz)} dBZ convective cell within 28 km (${echoTrend})`;
  } else if (coverageActive && overheadDbz < 18 && approachingDbz1h < 18) {
    verdict = 'dry_veto';
    summary = westJavaCorridor
      ? 'West Java Doppler online — sky echo-free overhead & 45 km upwind'
      : 'Live Doppler radar online — sky echo-free overhead & 45 km upwind';
  } else if (coverageActive) {
    verdict = 'no_coverage';
    summary = `Weak/scattered radar trace (${Math.max(overheadDbz, approachingDbz1h)} dBZ) nearby`;
  }

  const latestTs = recentFrames[recentFrames.length - 1]?.time;
  return {
    coverageActive,
    overheadDbz,
    approachingDbz1h,
    nearestUpwindKm: upwindKm,
    steeringSpeedKmh: Math.round(steeringSpeedKmh),
    steeringFromDeg: Math.round((windDirFromDeg + 360) % 360),
    rainEtaMinutes,
    echoTrend,
    verdict,
    summary,
    sampledAt: latestTs ? new Date(latestTs * 1000).toISOString() : new Date().toISOString(),
  };
}
