import type {
  BackupObservationsTelemetry,
  BmkgNowcastWarning,
  MetarObservation,
} from '../src/types/weather.js';
import { haversineKm, isInWestJavaRegion, type BmkgWestJavaStation } from '../src/constants/westJava.js';

export interface LatLonPoint {
  lat: number;
  lon: number;
}

interface RawAwcMetar {
  icaoId?: string;
  name?: string;
  lat?: number;
  lon?: number;
  obsTime?: number;
  reportTime?: string;
  rawOb?: string;
  temp?: number | null;
  dewp?: number | null;
  wxString?: string | null;
  clouds?: Array<{ cover?: string; base?: number }>;
}

const WEST_JAVA_ALERT_PATTERN =
  /jawa barat|jakarta|banten|bekasi|bogor|bandung|depok|tangerang|sukabumi|cirebon|karawang|garut|tasikmalaya|cianjur|subang|purwakarta|indramayu|majalengka|kuningan|sumedang|cimahi|banjar|serang|cilegon|lebak|pandeglang/i;

function isNativeCapacitor(): boolean {
  const g = globalThis as {
    Capacitor?: { isNativePlatform?: () => boolean };
  };
  try {
    return Boolean(g.Capacitor?.isNativePlatform?.());
  } catch {
    return false;
  }
}

function getCapacitorHttp(): {
  get: (opts: {
    url: string;
    connectTimeout?: number;
    readTimeout?: number;
    headers?: Record<string, string>;
    responseType?: 'text' | 'json';
  }) => Promise<{ status: number; data: unknown }>;
} | null {
  const g = globalThis as {
    Capacitor?: {
      Plugins?: {
        CapacitorHttp?: {
          get: (opts: {
            url: string;
            connectTimeout?: number;
            readTimeout?: number;
            headers?: Record<string, string>;
            responseType?: 'text' | 'json';
          }) => Promise<{ status: number; data: unknown }>;
        };
      };
    };
  };
  return g.Capacitor?.Plugins?.CapacitorHttp ?? null;
}

async function fetchCrossOriginText(
  url: string,
  timeoutMs: number,
  options?: { requiresNativeInBrowser?: boolean; headers?: Record<string, string> }
): Promise<string | null> {
  const isBrowser = typeof window !== 'undefined';

  if (isBrowser && isNativeCapacitor()) {
    let capHttp = getCapacitorHttp();
    if (!capHttp) {
      try {
        const mod = await import('@capacitor/core');
        if (mod?.CapacitorHttp) {
          capHttp = mod.CapacitorHttp;
        }
      } catch {
        capHttp = null;
      }
    }
    if (capHttp) {
      try {
        const res = await capHttp.get({
          url,
          connectTimeout: timeoutMs,
          readTimeout: timeoutMs,
          headers: options?.headers,
          responseType: 'text',
        });
        if (res.status >= 200 && res.status < 300) {
          return typeof res.data === 'string' ? res.data : JSON.stringify(res.data);
        }
        return null;
      } catch {
        // Fall through only if endpoint supports browser CORS
        if (options?.requiresNativeInBrowser) return null;
      }
    }
  }

  if (isBrowser && options?.requiresNativeInBrowser) {
    return null;
  }

  try {
    const headers: Record<string, string> = {
      ...options?.headers,
    };
    if (!isBrowser && !headers['User-Agent']) {
      headers['User-Agent'] = 'CrimsonAtmosWeather/2.2';
    }
    const res = await fetch(url, {
      headers,
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return null;
    return await res.text();
  } catch {
    return null;
  }
}

export function emptyBackupObservations(spatialRingActive = false): BackupObservationsTelemetry {
  return {
    metar: null,
    bmkgWarnings: [],
    activeLocalWarning: null,
    spatialRingActive,
    spatialRadiusKm: 11,
  };
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .trim();
}

function extractFirstTag(xml: string, tag: string): string {
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'i');
  const m = re.exec(xml);
  return m ? decodeXmlEntities(m[1]) : '';
}

function extractAllTags(xml: string, tag: string): string[] {
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'gi');
  const out: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml)) !== null) {
    out.push(decodeXmlEntities(m[1]));
  }
  return out;
}

export function parsePolygonString(raw: string): LatLonPoint[] {
  const pts: LatLonPoint[] = [];
  const pairs = raw.trim().split(/\s+/);
  for (const pair of pairs) {
    const [latStr, lonStr] = pair.split(',');
    const lat = Number(latStr);
    const lon = Number(lonStr);
    if (Number.isFinite(lat) && Number.isFinite(lon)) {
      pts.push({ lat, lon });
    }
  }
  return pts;
}

/**
 * Ray-casting point-in-polygon check (latitude = y, longitude = x).
 */
export function pointInPolygon(lat: number, lon: number, polygon: LatLonPoint[]): boolean {
  if (polygon.length < 3) return false;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const yi = polygon[i].lat;
    const xi = polygon[i].lon;
    const yj = polygon[j].lat;
    const xj = polygon[j].lon;

    const intersects =
      yi > lat !== yj > lat &&
      lon < ((xj - xi) * (lat - yi)) / (yj - yi === 0 ? 1e-12 : yj - yi) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

export function minDistanceToPolygonsKm(
  lat: number,
  lon: number,
  polygons: LatLonPoint[][]
): number | null {
  let minKm = Infinity;
  for (const poly of polygons) {
    for (const pt of poly) {
      const d = haversineKm(lat, lon, pt.lat, pt.lon);
      if (d < minKm) minKm = d;
    }
  }
  return Number.isFinite(minKm) ? Number(minKm.toFixed(1)) : null;
}

export function parseBmkgRssItems(xml: string): Array<{
  title: string;
  link: string;
  description: string;
  pubDate: string;
}> {
  const blocks = extractAllTags(xml, 'item');
  return blocks
    .map((block) => ({
      title: extractFirstTag(block, 'title'),
      link: extractFirstTag(block, 'link'),
      description: extractFirstTag(block, 'description'),
      pubDate: extractFirstTag(block, 'pubDate'),
    }))
    .filter((item) => item.link.startsWith('http'));
}

export function parseBmkgCapWarningXml(
  xml: string,
  lat: number,
  lon: number,
  stationHint?: Pick<BmkgWestJavaStation, 'name' | 'kotkab'> | null,
  nowMs = Date.now()
): BmkgNowcastWarning | null {
  const id = extractFirstTag(xml, 'identifier');
  const event = extractFirstTag(xml, 'event') || extractFirstTag(xml, 'headline') || 'Cuaca Ekstrem';
  const headline = extractFirstTag(xml, 'headline') || event;
  const severity = extractFirstTag(xml, 'severity') || 'Moderate';
  const certainty = extractFirstTag(xml, 'certainty') || 'Observed';
  const effectiveIso = extractFirstTag(xml, 'effective') || extractFirstTag(xml, 'sent');
  const expiresIso = extractFirstTag(xml, 'expires');
  const areaDesc = extractFirstTag(xml, 'areaDesc');
  const description = extractFirstTag(xml, 'description').replace(/\s+/g, ' ').trim();
  const webUrl = extractFirstTag(xml, 'web') || null;

  const effectiveMs = Date.parse(effectiveIso);
  const expiresMs = Date.parse(expiresIso);
  if (!Number.isFinite(effectiveMs) || !Number.isFinite(expiresMs)) return null;
  if (expiresMs <= nowMs - 30 * 60_000) return null;

  const polyStrings = extractAllTags(xml, 'polygon');
  const polygons = polyStrings.map(parsePolygonString).filter((p) => p.length >= 3);

  const inside = polygons.some((poly) => pointInPolygon(lat, lon, poly));
  const nearestPolygonKm = inside ? 0 : minDistanceToPolygonsKm(lat, lon, polygons);

  const descLower = `${headline} ${areaDesc} ${description}`.toLowerCase();
  const stationMentioned = Boolean(
    stationHint &&
      ((stationHint.name && descLower.includes(stationHint.name.toLowerCase())) ||
        (stationHint.kotkab &&
          descLower.includes(stationHint.kotkab.replace(/^(kota|kab\.?)\s+/i, '').trim().toLowerCase())))
  );

  let matchLevel: BmkgNowcastWarning['matchLevel'] = 'province_only';
  if (inside) {
    matchLevel = 'inside_polygon';
  } else if ((nearestPolygonKm != null && nearestPolygonKm <= 15) || stationMentioned) {
    matchLevel = 'near_polygon';
  }

  return {
    id: id || `${effectiveIso}-${areaDesc}`,
    headline,
    event,
    severity,
    certainty,
    effectiveIso,
    expiresIso,
    effectiveMs,
    expiresMs,
    areaDesc,
    description,
    matchLevel,
    nearestPolygonKm,
    webUrl,
  };
}

export async function fetchBmkgNowcastWarnings(
  lat: number,
  lon: number,
  stationHint?: Pick<BmkgWestJavaStation, 'name' | 'kotkab'> | null
): Promise<BmkgNowcastWarning[]> {
  // Only query BMKG alerts when inside Indonesia bounding box
  const inIndonesia = lat >= -11.5 && lat <= 6.5 && lon >= 94.5 && lon <= 141.5;
  if (!inIndonesia) return [];

  const rssXml = await fetchCrossOriginText('https://www.bmkg.go.id/alerts/nowcast/id', 5500);
  if (!rssXml) return [];

  const items = parseBmkgRssItems(rssXml);
  if (!items.length) return [];

  const inWestJava = isInWestJavaRegion(lat, lon);
  const stationNameClean = stationHint?.name?.toLowerCase() ?? '';
  const kotkabClean = stationHint?.kotkab?.replace(/^(kota|kab\.?)\s+/i, '').trim().toLowerCase() ?? '';

  const matchingItems = items
    .filter((item) => {
      const hay = `${item.title} ${item.description}`;
      if (inWestJava) return WEST_JAVA_ALERT_PATTERN.test(hay);
      if (stationNameClean && hay.toLowerCase().includes(stationNameClean)) return true;
      if (kotkabClean && hay.toLowerCase().includes(kotkabClean)) return true;
      return false;
    })
    .slice(0, 6);

  if (!matchingItems.length) return [];

  const capResults = await Promise.allSettled(
    matchingItems.map((it) => fetchCrossOriginText(it.link, 5000))
  );

  const nowMs = Date.now();
  const warnings: BmkgNowcastWarning[] = [];
  for (const res of capResults) {
    if (res.status === 'fulfilled' && res.value) {
      const parsed = parseBmkgCapWarningXml(res.value, lat, lon, stationHint, nowMs);
      if (parsed) warnings.push(parsed);
    }
  }

  const rank: Record<BmkgNowcastWarning['matchLevel'], number> = {
    inside_polygon: 0,
    near_polygon: 1,
    province_only: 2,
  };
  warnings.sort((a, b) => {
    if (rank[a.matchLevel] !== rank[b.matchLevel]) {
      return rank[a.matchLevel] - rank[b.matchLevel];
    }
    return (a.nearestPolygonKm ?? 999) - (b.nearestPolygonKm ?? 999);
  });

  return warnings;
}

function cleanStationShortName(icaoId: string, name?: string): string {
  if (icaoId === 'WIHH') return 'Halim Perdanakusuma';
  if (icaoId === 'WIII') return 'Soekarno-Hatta';
  if (icaoId === 'WICC') return 'Husein Bandung';
  if (icaoId === 'WICA') return 'Kertajati';
  if (!name) return icaoId;
  return name.split(',')[0].replace(/^[^/]+\//, '').trim() || icaoId;
}

function computeBearingDeg(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const rad = Math.PI / 180;
  const dLon = (lon2 - lon1) * rad;
  const y = Math.sin(dLon) * Math.cos(lat2 * rad);
  const x =
    Math.cos(lat1 * rad) * Math.sin(lat2 * rad) -
    Math.sin(lat1 * rad) * Math.cos(lat2 * rad) * Math.cos(dLon);
  return Math.round(((Math.atan2(y, x) * 180) / Math.PI + 360) % 360);
}

function bearingToCompass8(deg: number): string {
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  return dirs[Math.round((((deg % 360) + 360) % 360) / 45) % 8];
}

export function parseMetarObservation(
  raw: RawAwcMetar,
  distanceKm: number,
  nowMs = Date.now(),
  bearingFromUserDeg: number | null = null
): MetarObservation | null {
  const icaoId = (raw.icaoId ?? '').trim().toUpperCase();
  const rawOb = (raw.rawOb ?? '').trim();
  if (!icaoId || !rawOb) return null;

  const obsMs =
    typeof raw.obsTime === 'number' && Number.isFinite(raw.obsTime)
      ? raw.obsTime * 1000
      : raw.reportTime
        ? Date.parse(raw.reportTime)
        : NaN;
  if (!Number.isFinite(obsMs)) return null;

  const ageMinutes = Math.max(0, Math.round((nowMs - obsMs) / 60_000));
  if (ageMinutes > 120) return null;

  // Separate main body from RMK section so distant remarks don't trigger active overhead rain
  const rmkIdx = rawOb.indexOf(' RMK ');
  const mainBody = rmkIdx >= 0 ? rawOb.slice(0, rmkIdx) : rawOb;
  const rmkBody = rmkIdx >= 0 ? rawOb.slice(rmkIdx + 5) : '';

  const wxSource = `${raw.wxString ?? ''} ${mainBody}`;
  const tokens: string[] = [];
  const activeRegex = /(?:^|\s)((?:\+|-)?(?:TSRA|TSGR|TSPL|SHRA|SHGR|DZ|RA|TS))(?=\s|$)/g;
  const vicinityRegex = /(?:^|\s)((?:VCSH|VCTS|RE(?:TSRA|SHRA|RA|TS|DZ)|(?:FEW|SCT|BKN|OVC)\d{3}(?:CB|TCU)))(?=\s|$)/g;

  let m: RegExpExecArray | null;
  while ((m = activeRegex.exec(wxSource)) !== null) {
    if (!tokens.includes(m[1])) tokens.push(m[1]);
  }
  const hasActiveRain = tokens.length > 0;

  let hasVicinity = false;
  while ((m = vicinityRegex.exec(mainBody)) !== null) {
    hasVicinity = true;
    if (!tokens.includes(m[1])) tokens.push(m[1]);
  }
  if (!hasActiveRain && /\b(RA|TS|CB|SHRA|VCSH|VCTS)\b/.test(rmkBody)) {
    hasVicinity = true;
    if (!tokens.includes('RMK-CB/RA')) tokens.push('RMK-CB/RA');
  }

  let status: MetarObservation['status'] = 'dry_observed';
  if (hasActiveRain) {
    status = 'raining_now';
  } else if (hasVicinity) {
    status = 'storm_vicinity';
  }

  const stationName = cleanStationShortName(icaoId, raw.name);
  const roundedDist = Number(distanceKm.toFixed(1));
  const tempPart =
    raw.temp != null
      ? ` · ${Math.round(raw.temp)}°C${raw.dewp != null ? `/${Math.round(raw.dewp)}°C` : ''}`
      : '';

  let condText = '';
  if (status === 'raining_now') {
    condText = tokens.filter((t) => /^(?:\+|-)?(?:TSRA|TSGR|TSPL|SHRA|SHGR|DZ|RA|TS)$/.test(t)).join(' ');
  } else if (status === 'storm_vicinity') {
    condText = tokens.join(' ');
  } else {
    const cloudToken = /\b(CAVOK|CLR|SKC|NSC|(?:FEW|SCT|BKN|OVC)\d{3})\b/.exec(mainBody)?.[1] ?? 'Dry';
    condText = `Dry ${cloudToken}`;
  }

  const compassFromUser =
    bearingFromUserDeg != null && Number.isFinite(bearingFromUserDeg)
      ? bearingToCompass8(bearingFromUserDeg)
      : null;
  const distTag = compassFromUser
    ? `${roundedDist.toFixed(0)} km ${compassFromUser}`
    : `${roundedDist.toFixed(0)} km`;

  return {
    icaoId,
    stationName,
    distanceKm: roundedDist,
    bearingFromUserDeg:
      bearingFromUserDeg != null && Number.isFinite(bearingFromUserDeg)
        ? Math.round(((bearingFromUserDeg % 360) + 360) % 360)
        : null,
    compassFromUser,
    observedAt: new Date(obsMs).toISOString(),
    ageMinutes,
    rawOb,
    tempC: raw.temp != null ? Number(raw.temp.toFixed(1)) : null,
    dewPointC: raw.dewp != null ? Number(raw.dewp.toFixed(1)) : null,
    status,
    wxTokens: tokens,
    summary: `${icaoId} ${stationName} (${distTag}): ${condText}${tempPart}`,
  };
}

export async function fetchNearestMetar(lat: number, lon: number): Promise<MetarObservation | null> {
  const bbox = `${(lat - 0.65).toFixed(3)},${(lon - 0.65).toFixed(3)},${(lat + 0.65).toFixed(3)},${(lon + 0.65).toFixed(3)}`;
  const url = `https://aviationweather.gov/api/data/metar?bbox=${bbox}&hours=3&format=json`;

  const text = await fetchCrossOriginText(url, 4500, {
    requiresNativeInBrowser: true,
    headers: { Accept: 'application/json' },
  });
  if (!text) return null;

  let records: RawAwcMetar[];
  try {
    const parsed = JSON.parse(text) as unknown;
    if (!Array.isArray(parsed) || parsed.length === 0) return null;
    records = parsed as RawAwcMetar[];
  } catch {
    return null;
  }

  const nowMs = Date.now();
  // Group latest observation per ICAO station within 38 km
  const latestByStation = new Map<string, MetarObservation>();
  for (const r of records) {
    if (r.lat == null || r.lon == null) continue;
    const distKm = haversineKm(lat, lon, r.lat, r.lon);
    if (distKm > 38) continue;
    const bearingDeg = computeBearingDeg(lat, lon, r.lat, r.lon);
    const parsed = parseMetarObservation(r, distKm, nowMs, bearingDeg);
    if (!parsed) continue;
    const existing = latestByStation.get(parsed.icaoId);
    if (!existing || parsed.ageMinutes < existing.ageMinutes) {
      latestByStation.set(parsed.icaoId, parsed);
    }
  }

  const candidates = Array.from(latestByStation.values());
  if (!candidates.length) return null;

  // Prefer active weather within 28 km over a dry station so nearby storms are not hidden
  const sevRank = (o: MetarObservation) => {
    if (o.distanceKm <= 28 && o.status === 'raining_now') return 0;
    if (o.distanceKm <= 28 && o.status === 'storm_vicinity') return 1;
    if (o.status === 'raining_now') return 2;
    if (o.status === 'storm_vicinity') return 3;
    return 4;
  };
  candidates.sort((a, b) => {
    const sr = sevRank(a) - sevRank(b);
    if (sr !== 0) return sr;
    const distDiff = a.distanceKm - b.distanceKm;
    if (Math.abs(distDiff) > 5) return distDiff;
    return a.ageMinutes - b.ageMinutes;
  });

  return candidates[0];
}
