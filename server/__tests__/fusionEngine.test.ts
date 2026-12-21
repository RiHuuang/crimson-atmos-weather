import { describe, it, expect } from 'vitest';
import {
  calibrateFromPreviousRuns,
  computeModelRainSignal,
  fuseWeatherSources,
  isFlatBlockAt,
  localIsoToEpochHour,
} from '../fusionEngine.js';
import { classifyRainViewerPixel, latLonToTilePixel, unavailableRadarTelemetry } from '../radarNowcast.js';
import { findNearestBmkgStation, isInWestJavaRegion } from '../../src/constants/westJava.js';
import type { PreviousRunsPayload, RawUpstreamBundle } from '../upstreams.js';

function makeHourlyTimes(hours = 192, startIso = '2026-12-21T00:00'): string[] {
  const startMs = Date.parse(`${startIso}:00Z`);
  return Array.from({ length: hours }, (_, i) =>
    new Date(startMs + i * 3600_000).toISOString().slice(0, 16)
  );
}

describe('fusionEngine v2.0 7-Gate Meteorological Judgement Engine', () => {
  it('aligns local ISO timestamps accurately across UTC offsets', () => {
    const jktHour = localIsoToEpochHour('2026-12-21T18:00', 7 * 3600);
    const utcHour = localIsoToEpochHour('2026-12-21T11:00', 0);
    expect(jktHour).toBe(utcHour);

    const nycHour = localIsoToEpochHour('2026-12-21T12:00', -5 * 3600);
    const utc17 = localIsoToEpochHour('2026-12-21T17:00', 0);
    expect(nycHour).toBe(utc17);
  });

  it('uses exact forward-hour alignment (index i+1) with ZERO temporal blur from prior hour storms', () => {
    const times = makeHourlyTimes(192);
    // Huge storm in 17:00-17:59 (Open-Meteo index 18 -> "18:00"),
    // completely DRY in 18:00-18:59 (Open-Meteo index 19 -> "19:00")!
    const precip = times.map((_, idx) => (idx === 18 ? 8.5 : 0));
    const wetModels = ['ecmwf_ifs', 'icon_seamless', 'gfs_seamless', 'ukmo_seamless', 'meteofrance_seamless'];
    const hourlyData: { time: string[]; [key: string]: (number | null)[] | string[] } = { time: times };
    for (const m of wetModels) {
      hourlyData[`temperature_2m_${m}`] = times.map(() => 24);
      hourlyData[`dew_point_2m_${m}`] = times.map(() => 22.5);
      hourlyData[`relative_humidity_2m_${m}`] = times.map(() => 90);
      hourlyData[`cloud_cover_${m}`] = times.map(() => 95);
      hourlyData[`cloud_cover_low_${m}`] = times.map(() => 85);
      hourlyData[`cloud_cover_mid_${m}`] = times.map(() => 75);
      hourlyData[`precipitation_${m}`] = precip;
      hourlyData[`rain_${m}`] = precip;
      hourlyData[`showers_${m}`] = times.map(() => 0);
      hourlyData[`weather_code_${m}`] = times.map((_, idx) => (idx === 18 ? 65 : 2));
    }

    // 40 ensemble members confirming storm at index 18 (17:00-17:59) and dry at index 19 (18:00-18:59)
    const ensHourly: { time: string[]; [key: string]: (number | null)[] | string[] } = { time: times };
    for (let k = 1; k <= 40; k++) {
      ensHourly[`precipitation_member${String(k).padStart(2, '0')}_ecmwf_ifs025_ensemble`] = precip;
    }

    const raw: RawUpstreamBundle = {
      multiModel: {
        latitude: 51.5,
        longitude: -0.1,
        timezone: 'UTC',
        utc_offset_seconds: 0,
        hourly: hourlyData,
      },
      ensemble: { utc_offset_seconds: 0, hourly: ensHourly },
      currentAndNowcast: null,
      airQuality: null,
      metNorway: null,
      bmkg: null,
      usNws: null,
      sevenTimer: null,
      rainViewer: null,
      radarNowcast: unavailableRadarTelemetry(),
      previousRuns: null,
      backtestPeriodLabel: 'Alignment fixture',
    };

    const fused = fuseWeatherSources(raw, {
      name: 'London',
      country: 'UK',
      latitude: 51.5,
      longitude: -0.1,
    });

    const h17 = fused.hourly[17]; // 17:00-17:59 reads Open-Meteo index 18
    const h18 = fused.hourly[18]; // 18:00-18:59 reads Open-Meteo index 19
    expect(h17.windowLabel).toBe('17:00–17:59');
    expect(h17.rainVerdict).toBe('WILL_RAIN');
    expect(h17.precipMm).toBeGreaterThan(5);

    // Must NOT bleed 17:00 storm into dry 18:00-18:59!
    expect(h18.windowLabel).toBe('18:00–18:59');
    expect(h18.rainVerdict).toBe('DRY');
    expect(h18.precipMm).toBe(0);
  });

  it('detects 3-hour / 6-hour flat disaggregation plateaus accurately', () => {
    const flat6h = [0, 1.23, 1.23, 1.23, 1.23, 1.23, 1.23, 0];
    expect(isFlatBlockAt(flat6h, 1)).toBe(true);
    expect(isFlatBlockAt(flat6h, 3)).toBe(true);
    expect(isFlatBlockAt(flat6h, 6)).toBe(true);

    const sharp1h = [0, 0.2, 1.8, 0.5, 0];
    expect(isFlatBlockAt(sharp1h, 2)).toBe(false);
  });

  it('vetoes false rain under arid virga (large T-Td) or high-cirrus-only sky', () => {
    const times = makeHourlyTimes(192);
    const models = ['ecmwf_ifs', 'icon_seamless', 'gfs_seamless', 'ukmo_seamless'];
    const hourlyData: { time: string[]; [key: string]: (number | null)[] | string[] } = { time: times };

    for (const m of models) {
      hourlyData[`temperature_2m_${m}`] = times.map(() => 34);
      hourlyData[`dew_point_2m_${m}`] = times.map(() => 25); // T - Td = 9°C -> dry virga!
      hourlyData[`relative_humidity_2m_${m}`] = times.map(() => 58);
      hourlyData[`cloud_cover_${m}`] = times.map(() => 90);
      hourlyData[`cloud_cover_low_${m}`] = times.map(() => 10); // Cirrus only!
      hourlyData[`cloud_cover_mid_${m}`] = times.map(() => 15);
      hourlyData[`precipitation_${m}`] = times.map((_, idx) => (idx === 19 ? 0.9 : 0));
      hourlyData[`rain_${m}`] = times.map((_, idx) => (idx === 19 ? 0.9 : 0));
      hourlyData[`showers_${m}`] = times.map(() => 0);
      hourlyData[`weather_code_${m}`] = times.map((_, idx) => (idx === 19 ? 61 : 2));
    }

    const ensHourly: { time: string[]; [key: string]: (number | null)[] | string[] } = { time: times };
    for (let k = 1; k <= 30; k++) {
      ensHourly[`precipitation_member${String(k).padStart(2, '0')}_icon_seamless_eps`] = times.map((_, idx) =>
        idx === 19 ? 0.9 : 0
      );
    }

    const fused = fuseWeatherSources(
      {
        multiModel: { latitude: 33.4, longitude: -112.0, timezone: 'UTC', utc_offset_seconds: 0, hourly: hourlyData },
        ensemble: { utc_offset_seconds: 0, hourly: ensHourly },
        currentAndNowcast: null,
        airQuality: null,
        metNorway: null,
        bmkg: null,
        usNws: null,
        sevenTimer: null,
        rainViewer: null,
        radarNowcast: unavailableRadarTelemetry(),
        previousRuns: null,
        backtestPeriodLabel: 'Virga fixture',
      },
      { name: 'Phoenix', country: 'USA', latitude: 33.4, longitude: -112.0 }
    );

    const h18 = fused.hourly[18];
    expect(h18.rainVerdict).not.toBe('WILL_RAIN');
    expect(h18.judgementGates.some((g) => g.id === 'physics' && g.status === 'veto')).toBe(true);
  });

  it('applies Live Doppler clear-sky veto at current hour and confirms overhead storm echoes', () => {
    const nowHourIso = new Date(Math.floor(Date.now() / 3600_000) * 3600_000).toISOString().slice(0, 16);
    const times = makeHourlyTimes(192, nowHourIso);
    const models = ['ecmwf_ifs', 'icon_seamless', 'gfs_seamless', 'ukmo_seamless'];
    const hourlyData: { time: string[]; [key: string]: (number | null)[] | string[] } = { time: times };

    for (const m of models) {
      hourlyData[`temperature_2m_${m}`] = times.map(() => 27);
      hourlyData[`dew_point_2m_${m}`] = times.map(() => 25);
      hourlyData[`relative_humidity_2m_${m}`] = times.map(() => 88);
      hourlyData[`cloud_cover_low_${m}`] = times.map(() => 80);
      hourlyData[`cloud_cover_mid_${m}`] = times.map(() => 80);
      hourlyData[`precipitation_${m}`] = times.map((_, idx) => (idx === 1 ? 1.5 : 0));
      hourlyData[`rain_${m}`] = times.map((_, idx) => (idx === 1 ? 1.5 : 0));
      hourlyData[`showers_${m}`] = times.map(() => 0);
    }

    const ensHourly: { time: string[]; [key: string]: (number | null)[] | string[] } = { time: times };
    for (let k = 1; k <= 30; k++) {
      ensHourly[`precipitation_member${String(k).padStart(2, '0')}_gfs`] = times.map((_, idx) => (idx === 1 ? 1.5 : 0));
    }

    // Case 1: Live Doppler online and bone dry overhead & 45km upwind -> VETO
    const vetoed = fuseWeatherSources(
      {
        multiModel: { latitude: -6.2, longitude: 106.8, timezone: 'UTC', utc_offset_seconds: 0, hourly: hourlyData },
        ensemble: { utc_offset_seconds: 0, hourly: ensHourly },
        currentAndNowcast: null,
        airQuality: null,
        metNorway: null,
        bmkg: null,
        usNws: null,
        sevenTimer: null,
        rainViewer: null,
        radarNowcast: {
          coverageActive: true,
          overheadDbz: 0,
          approachingDbz1h: 0,
          echoTrend: 'dry',
          verdict: 'dry_veto',
          summary: 'Live Doppler radar online — sky echo-free',
          sampledAt: new Date().toISOString(),
        },
        previousRuns: null,
        backtestPeriodLabel: 'Radar veto fixture',
      },
      { name: 'Jakarta', country: 'Indonesia', latitude: -6.2, longitude: 106.8 }
    );
    expect(vetoed.hourly[0].rainVerdict).not.toBe('WILL_RAIN');
    expect(vetoed.hourly[0].judgementGates.some((g) => g.id === 'radar' && g.status === 'veto')).toBe(true);

    // Case 2: Live Doppler confirms 35 dBZ overhead -> WILL_RAIN
    const confirmed = fuseWeatherSources(
      {
        multiModel: { latitude: -6.2, longitude: 106.8, timezone: 'UTC', utc_offset_seconds: 0, hourly: hourlyData },
        ensemble: { utc_offset_seconds: 0, hourly: ensHourly },
        currentAndNowcast: null,
        airQuality: null,
        metNorway: null,
        bmkg: null,
        usNws: null,
        sevenTimer: null,
        rainViewer: null,
        radarNowcast: {
          coverageActive: true,
          overheadDbz: 35,
          approachingDbz1h: 28,
          echoTrend: 'steady',
          verdict: 'confirmed_overhead',
          summary: 'Active rain overhead (35 dBZ)',
          sampledAt: new Date().toISOString(),
        },
        previousRuns: null,
        backtestPeriodLabel: 'Radar confirm fixture',
      },
      { name: 'Jakarta', country: 'Indonesia', latitude: -6.2, longitude: 106.8 }
    );
    expect(confirmed.hourly[0].rainVerdict).toBe('WILL_RAIN');
  });

  it('calibrates strict-hour 24h-ahead threshold with floor >= 72%', () => {
    const startMs = Date.now() - 8 * 86400_000;
    const times = Array.from({ length: 180 }, (_, i) =>
      new Date(startMs + i * 3600_000).toISOString().slice(0, 16)
    );
    const prevHourly: Record<string, (number | null)[] | string[]> = { time: times };
    for (const m of ['ecmwf_ifs', 'icon_seamless', 'gfs_seamless', 'ukmo_seamless', 'meteofrance_seamless']) {
      const wet = times.map((_, i) => (i % 12 === 6 ? 2.4 : 0));
      prevHourly[`precipitation_${m}`] = wet;
      prevHourly[`precipitation_previous_day1_${m}`] = wet;
      prevHourly[`precipitation_previous_day2_${m}`] = wet;
      prevHourly[`temperature_2m_${m}`] = times.map(() => 25);
      prevHourly[`temperature_2m_previous_day1_${m}`] = times.map(() => 25.4);
    }

    const cal = calibrateFromPreviousRuns({ hourly: prevHourly } as PreviousRunsPayload, '10d strict');
    expect(cal.calibratedThreshold).toBeGreaterThanOrEqual(0.72);
    expect(cal.summary.strictHourPrecisionPct).toBeGreaterThanOrEqual(90);
    expect(cal.summary.isCalibratedFromArchive).toBe(true);
  });

  it('decodes RainViewer Scheme 0 RGBA pixels and tile coordinates accurately', () => {
    expect(classifyRainViewerPixel(0, 0, 0, 0)).toBe(0);
    expect(classifyRainViewerPixel(146, 136, 113, 100)).toBe(15); // mist
    expect(classifyRainViewerPixel(136, 221, 238, 255)).toBe(22); // light cyan
    expect(classifyRainViewerPixel(0, 163, 224, 255)).toBe(28); // moderate blue
    expect(classifyRainViewerPixel(0, 85, 136, 255)).toBe(35); // deep blue heavy
    expect(classifyRainViewerPixel(255, 238, 0, 255)).toBe(43); // yellow storm

    const coords = latLonToTilePixel(-6.2088, 106.8456, 7);
    expect(coords.tileX).toBe(101);
    expect(coords.tileY).toBe(66);
    expect(coords.px).toBeGreaterThanOrEqual(0);
    expect(coords.px).toBeLessThanOrEqual(255);
  });

  it('keeps phantom trace drizzle below 10% and ignores stale prob on dry hours', () => {
    expect(computeModelRainSignal(0.03, 3, null)!).toBeLessThan(0.08);
    expect(computeModelRainSignal(0.0, 2, 80)!).toBeLessThanOrEqual(0.35);
    expect(computeModelRainSignal(2.2, 63, 95)!).toBeGreaterThan(0.9);
  });

  it('matches West Java BMKG stations and fuses official BMKG weather codes', () => {
    expect(isInWestJavaRegion(-6.9175, 107.6191)).toBe(true);
    expect(isInWestJavaRegion(51.5074, -0.1278)).toBe(false);

    const bdg = findNearestBmkgStation(-6.9175, 107.6191);
    expect(bdg?.station.adm4).toBe('32.73.05.1001');
    const crb = findNearestBmkgStation(-6.732, 108.5523);
    expect(crb?.station.name).toBe('Cirebon');
    expect(findNearestBmkgStation(51.5074, -0.1278)).toBeNull();

    const times = makeHourlyTimes(192);
    const hourlyData: { time: string[]; [key: string]: (number | null)[] | string[] } = {
      time: times,
      temperature_2m_ecmwf_ifs: times.map(() => 23),
      precipitation_ecmwf_ifs: times.map(() => 1.5),
      dew_point_2m_ecmwf_ifs: times.map(() => 22),
      cloud_cover_low_ecmwf_ifs: times.map(() => 85),
      cloud_cover_mid_ecmwf_ifs: times.map(() => 80),
    };
    const fused = fuseWeatherSources(
      {
        multiModel: {
          latitude: -6.9175,
          longitude: 107.6191,
          timezone: 'Asia/Jakarta',
          utc_offset_seconds: 25200,
          hourly: hourlyData,
        },
        ensemble: null,
        currentAndNowcast: null,
        airQuality: null,
        metNorway: null,
        bmkg: {
          station: bdg!.station,
          distanceKm: 0,
          payload: {
            data: [
              {
                cuaca: [
                  [
                    {
                      datetime: '2026-12-21T11:00:00Z', // 18:00 WIB
                      t: 22,
                      hu: 92,
                      tcc: 98,
                      ws: 3.5,
                      weather: 63,
                      weather_desc: 'Hujan Sedang',
                      weather_desc_en: 'Moderate Rain',
                    },
                  ],
                ],
              },
            ],
          },
        },
        usNws: null,
        sevenTimer: null,
        rainViewer: null,
        radarNowcast: unavailableRadarTelemetry(),
        previousRuns: null,
        backtestPeriodLabel: 'BMKG fixture',
      },
      { name: 'Bandung', admin1: 'Jawa Barat', country: 'Indonesia', latitude: -6.9175, longitude: 107.6191 }
    );

    expect(fused.westJava.inWestJava).toBe(true);
    expect(fused.westJava.bmkgAdm4).toBe('32.73.05.1001');
    expect(fused.sourcesAudit.some((s) => s.id === 'bmkg_official' && s.weightPct === 14)).toBe(true);
    expect(fused.hourly[18].perSourceBreakdown.some((b) => b.sourceId === 'bmkg_official' && b.agreesRain)).toBe(true);
  });
});
