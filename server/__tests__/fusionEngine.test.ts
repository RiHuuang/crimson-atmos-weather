import { describe, it, expect } from 'vitest';
import {
  calibrateFromPreviousRuns,
  computeLclMeters,
  computeModelRainSignal,
  computeSurfaceConvergence1e5,
  fuseWeatherSources,
  isFlatBlockAt,
  localIsoToEpochHour,
  uvToCompass,
  windToUv,
} from '../fusionEngine.js';
import {
  analyzeTilePatch,
  classifyRainViewerPixel,
  computeRainEtaMinutes,
  getRequiredTileOffsets,
  latLonToTilePixel,
  stitchRadarTiles,
  unavailableRadarTelemetry,
} from '../radarNowcast.js';
import { findNearestBmkgStation, isInWestJavaRegion } from '../../src/constants/westJava.js';
import {
  emptyBackupObservations,
  parseBmkgCapWarningXml,
  parseMetarObservation,
  pointInPolygon,
} from '../backupObservations.js';
import {
  buildArrivalDistributionTimeline,
  computeRompsLcl,
  evaluateSelectiveVerdict,
  fitCsgdFromEnsemble,
  sampleCsgdPdfCurve,
} from '../atmosphericPhysics.js';
import {
  applyLocalGroundTruthToHour,
  stepKalmanBias,
  type LocalVerificationStats,
} from '../../src/lib/groundTruthKalman.js';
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
      spatialRing: null,
      upperAir: null,
      backupObservations: emptyBackupObservations(false),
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
        spatialRing: null,
        upperAir: null,
        backupObservations: emptyBackupObservations(false),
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
          nearestUpwindKm: null,
          steeringSpeedKmh: 18,
          steeringFromDeg: 225,
          rainEtaMinutes: null,
          opticalFlowSpeedKmh: null,
          opticalFlowToDeg: null,
          motionSource: '700_850hpa',
          echoTrend: 'dry',
          verdict: 'dry_veto',
          summary: 'Live Doppler radar online — sky echo-free',
          sampledAt: new Date().toISOString(),
        },
        spatialRing: null,
        upperAir: null,
        backupObservations: emptyBackupObservations(false),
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
          nearestUpwindKm: 12,
          steeringSpeedKmh: 24,
          steeringFromDeg: 225,
          rainEtaMinutes: 0,
          opticalFlowSpeedKmh: null,
          opticalFlowToDeg: null,
          motionSource: '700_850hpa',
          echoTrend: 'steady',
          verdict: 'confirmed_overhead',
          summary: 'Active rain overhead (35 dBZ)',
          sampledAt: new Date().toISOString(),
        },
        spatialRing: null,
        upperAir: null,
        backupObservations: emptyBackupObservations(false),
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
        spatialRing: null,
        upperAir: null,
        backupObservations: emptyBackupObservations(false),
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

  it('does NOT virga-veto humid tropical air (Bekasi 15:30 -TSRA regression)', () => {
    const times = makeHourlyTimes(192);
    const models = ['ecmwf_ifs', 'icon_seamless', 'gfs_seamless', 'ukmo_seamless'];
    const hourlyData: { time: string[]; [key: string]: (number | null)[] | string[] } = { time: times };

    for (const m of models) {
      hourlyData[`temperature_2m_${m}`] = times.map(() => 32);
      hourlyData[`dew_point_2m_${m}`] = times.map(() => 25); // T-Td = 7°C in humid tropical air!
      hourlyData[`relative_humidity_2m_${m}`] = times.map(() => 68);
      hourlyData[`cloud_cover_low_${m}`] = times.map(() => 62);
      hourlyData[`cloud_cover_mid_${m}`] = times.map(() => 68);
      hourlyData[`precipitation_${m}`] = times.map((_, idx) => (idx === 16 ? 0.1 : 0)); // det grid miss
      hourlyData[`rain_${m}`] = times.map((_, idx) => (idx === 16 ? 0.1 : 0));
      hourlyData[`showers_${m}`] = times.map(() => 0);
      hourlyData[`cape_${m}`] = times.map(() => 850);
    }

    // 67% of ensemble members wet at index 16 (15:00-15:59), dry at index 20 (19:00-19:59)
    const ensHourly: { time: string[]; [key: string]: (number | null)[] | string[] } = { time: times };
    for (let k = 1; k <= 60; k++) {
      ensHourly[`precipitation_member${String(k).padStart(2, '0')}_ecmwf`] = times.map((_, idx) =>
        idx === 16 && k <= 40 ? 1.4 : idx === 20 && k <= 6 ? 0.3 : 0
      );
    }

    const fused = fuseWeatherSources(
      {
        multiModel: {
          latitude: -6.2383,
          longitude: 106.9756,
          timezone: 'Asia/Jakarta',
          utc_offset_seconds: 25200,
          hourly: hourlyData,
        },
        ensemble: { utc_offset_seconds: 25200, hourly: ensHourly },
        currentAndNowcast: null,
        airQuality: null,
        metNorway: null,
        bmkg: null,
        usNws: null,
        sevenTimer: null,
        rainViewer: null,
        radarNowcast: unavailableRadarTelemetry(),
        spatialRing: null,
        upperAir: null,
        backupObservations: emptyBackupObservations(false),
        previousRuns: null,
        backtestPeriodLabel: 'Bekasi tropical regression',
      },
      { name: 'Bekasi', admin1: 'Jawa Barat', country: 'Indonesia', latitude: -6.2383, longitude: 106.9756 }
    );

    const h15 = fused.hourly[15]; // 15:00-15:59 reads accIdx 16
    const h19 = fused.hourly[19]; // 19:00-19:59 reads accIdx 20
    expect(h15.judgementGates.some((g) => g.id === 'physics' && g.status === 'veto')).toBe(false);
    expect(h15.rainVerdict === 'LIKELY_RAIN' || h15.rainVerdict === 'WILL_RAIN').toBe(true);
    expect(h19.rainVerdict).toBe('DRY');
  });

  it('rescues convective grid misses via 5-point ±11km spatial neighborhood ring without inflating dry hours', () => {
    const times = makeHourlyTimes(96);
    const models = ['ecmwf_ifs', 'icon_seamless', 'gfs_seamless'];
    const centerHourly: { time: string[]; [key: string]: (number | null)[] | string[] } = { time: times };
    for (const m of models) {
      centerHourly[`temperature_2m_${m}`] = times.map(() => 30);
      centerHourly[`dew_point_2m_${m}`] = times.map(() => 24);
      centerHourly[`cloud_cover_low_${m}`] = times.map(() => 65);
      centerHourly[`cloud_cover_mid_${m}`] = times.map(() => 60);
      centerHourly[`precipitation_${m}`] = times.map((_, idx) => (idx === 16 ? 0.1 : 0));
      centerHourly[`cape_${m}`] = times.map(() => 700);
    }

    const makeRingPt = (wetAt16: boolean, windDirDeg = 0) => ({
      latitude: -6.2,
      longitude: 106.9,
      timezone: 'Asia/Jakarta',
      utc_offset_seconds: 25200,
      hourly: {
        time: times,
        precipitation_ecmwf_ifs: times.map((_, idx) => (wetAt16 && idx === 16 ? 0.9 : 0)),
        precipitation_icon_seamless: times.map((_, idx) => (wetAt16 && idx === 16 ? 0.6 : 0)),
        precipitation_gfs_seamless: times.map(() => 0),
        wind_speed_10m_ecmwf_ifs: times.map(() => 18),
        wind_direction_10m_ecmwf_ifs: times.map(() => windDirDeg),
      },
    });

    const ensHourly: { time: string[]; [key: string]: (number | null)[] | string[] } = { time: times };
    for (let k = 1; k <= 40; k++) {
      ensHourly[`precipitation_member${String(k).padStart(2, '0')}_gfs`] = times.map((_, idx) =>
        idx === 16 && k <= 22 ? 0.7 : 0 // 55% wet at 15:00-15:59, 0% at 19:00-19:59
      );
    }

    const runWithWind = (dirFromDeg: number) =>
      fuseWeatherSources(
        {
          multiModel: {
            latitude: -6.2383,
            longitude: 106.9756,
            timezone: 'Asia/Jakarta',
            utc_offset_seconds: 25200,
            hourly: {
              ...centerHourly,
              wind_speed_10m_ecmwf_ifs: times.map(() => 18),
              wind_direction_10m_ecmwf_ifs: times.map(() => dirFromDeg),
            },
          },
          ensemble: { utc_offset_seconds: 25200, hourly: ensHourly },
          currentAndNowcast: null,
          airQuality: null,
          metNorway: null,
          bmkg: null,
          usNws: null,
          sevenTimer: null,
          rainViewer: null,
          radarNowcast: unavailableRadarTelemetry(),
          spatialRing: [
            makeRingPt(false, dirFromDeg),
            makeRingPt(true, dirFromDeg), // North storm cell
            makeRingPt(true, dirFromDeg), // South storm cell
            makeRingPt(false, dirFromDeg),
            makeRingPt(false, dirFromDeg),
          ],
          upperAir: null,
          backupObservations: emptyBackupObservations(true),
          previousRuns: null,
          backtestPeriodLabel: 'Spatial ring fixture',
        },
        { name: 'Bekasi', country: 'Indonesia', latitude: -6.2383, longitude: 106.9756 }
      );

    // Wind FROM North (0°) pushes the North storm straight AT the user -> LIKELY_RAIN!
    const upwindFused = runWithWind(0);
    const h15Up = upwindFused.hourly[15];
    const h19Up = upwindFused.hourly[19];
    expect(h15Up.spatialWetPoints).toBe(2);
    expect(h15Up.spatialMaxMm).toBe(0.9);
    expect(h15Up.kinematics.upwindAdvectionSignal).toBeGreaterThan(0.5);
    expect(h15Up.rainVerdict).toBe('LIKELY_RAIN');
    expect(h15Up.consensusRainProb).toBeLessThanOrEqual(72);
    expect(h19Up.spatialWetPoints).toBe(0);
    expect(h19Up.rainVerdict).toBe('DRY');

    // Wind FROM West (270°) pushes N/S cells sideways -> NO false rescue!
    const crosswindFused = runWithWind(270);
    expect(crosswindFused.hourly[15].kinematics.upwindAdvectionSignal).toBe(0);
    expect(crosswindFused.hourly[15].rainVerdict).not.toBe('WILL_RAIN');
  });

  it('matches BMKG CAP 1.2 polygons and applies live warnings strictly within effective window', () => {
    const poly = [
      { lat: -6.3, lon: 106.9 },
      { lat: -6.3, lon: 107.1 },
      { lat: -6.1, lon: 107.1 },
      { lat: -6.1, lon: 106.9 },
    ];
    expect(pointInPolygon(-6.2383, 106.9756, poly)).toBe(true);
    expect(pointInPolygon(-6.9175, 107.6191, poly)).toBe(false);

    const nowMs = Date.now();
    const effIso = new Date(nowMs - 15 * 60_000).toISOString();
    const expIso = new Date(nowMs + 75 * 60_000).toISOString();
    const capXml = `<alert><identifier>id-1</identifier><event>Hujan Lebat dan Petir</event><headline>Hujan Lebat di Bekasi</headline><severity>Moderate</severity><certainty>Observed</certainty><effective>${effIso}</effective><expires>${expIso}</expires><areaDesc>Jawa Barat</areaDesc><description>Hujan lebat di Bekasi Barat</description><polygon>-6.30,106.90 -6.30,107.10 -6.10,107.10 -6.10,106.90 -6.30,106.90</polygon></alert>`;

    const warning = parseBmkgCapWarningXml(capXml, -6.2383, 106.9756, { name: 'Bekasi', kotkab: 'Kota Bekasi' }, nowMs);
    expect(warning).not.toBeNull();
    expect(warning!.matchLevel).toBe('inside_polygon');
    expect(warning!.nearestPolygonKm).toBe(0);

    const startIso = new Date(Math.floor(nowMs / 3600_000) * 3600_000).toISOString().slice(0, 16);
    const times = makeHourlyTimes(48, startIso);
    const corrHourly: { time: string[]; [key: string]: (number | null)[] | string[] } = {
      time: times,
      temperature_2m_ecmwf_ifs: times.map(() => 29),
      dew_point_2m_ecmwf_ifs: times.map(() => 25),
      cloud_cover_low_ecmwf_ifs: times.map(() => 80),
      cloud_cover_mid_ecmwf_ifs: times.map(() => 75),
      precipitation_ecmwf_ifs: times.map((_, idx) => (idx === 1 ? 1.1 : 0)),
    };

    const corroborated = fuseWeatherSources(
      {
        multiModel: { latitude: -6.2383, longitude: 106.9756, timezone: 'UTC', utc_offset_seconds: 0, hourly: corrHourly },
        ensemble: null,
        currentAndNowcast: null,
        airQuality: null,
        metNorway: null,
        bmkg: null,
        usNws: null,
        sevenTimer: null,
        rainViewer: null,
        radarNowcast: unavailableRadarTelemetry(),
        spatialRing: null,
        upperAir: null,
        backupObservations: {
          ...emptyBackupObservations(false),
          bmkgWarnings: [warning!],
          activeLocalWarning: warning,
        },
        previousRuns: null,
        backtestPeriodLabel: 'BMKG CAP corroborated fixture',
      },
      { name: 'Bekasi', country: 'Indonesia', latitude: -6.2383, longitude: 106.9756 }
    );

    expect(corroborated.hourly[0].rainVerdict).toBe('WILL_RAIN');
    expect(corroborated.hourly[0].judgementGates.some((g) => g.id === 'bmkg_cap' && g.status === 'pass')).toBe(true);
    // 10 hours later (outside CAP window) must remain DRY
    expect(corroborated.hourly[10].rainVerdict).toBe('DRY');
  });

  it('prevents Pagedangan-style false WILL_RAIN and phantom drizzle under uncorroborated BMKG watch + distant upwind storm', () => {
    const nowMs = Date.now();
    const curHourMs = Math.floor(nowMs / 3600_000) * 3600_000;
    const prevHourIso = new Date(curHourMs - 3600_000).toISOString().slice(0, 16);
    const curHourIso = new Date(curHourMs).toISOString().slice(0, 16);
    const times = makeHourlyTimes(48, prevHourIso); // idx 0 = -1h (11:00), idx 1 = 0h (12:00), idx 2 = +1h (13:00)

    const sharpModels = ['ecmwf_ifs', 'icon_seamless', 'gfs_seamless', 'ukmo_seamless', 'meteofrance_seamless', 'knmi_seamless', 'dmi_seamless'];
    const hourlyData: { time: string[]; [key: string]: (number | null)[] | string[] } = { time: times };
    sharpModels.forEach((m, mIdx) => {
      hourlyData[`temperature_2m_${m}`] = times.map(() => 31);
      hourlyData[`dew_point_2m_${m}`] = times.map(() => 24);
      hourlyData[`relative_humidity_2m_${m}`] = times.map(() => 68);
      hourlyData[`cloud_cover_${m}`] = times.map(() => 82);
      hourlyData[`cloud_cover_low_${m}`] = times.map(() => 65);
      hourlyData[`cloud_cover_mid_${m}`] = times.map(() => 60);
      // Open-Meteo preceding-hour: accIdx = i+1 ->
      // idx 1 (11:00): all dry; idx 2 (12:00): only 1/7 wet; idx 3 (13:00): 5/7 wet!
      hourlyData[`precipitation_${m}`] = times.map((_, idx) =>
        idx === 2 && mIdx < 1 ? 0.5 : idx === 3 && mIdx < 5 ? 2.1 : 0
      );
    });

    // 20% EPS wet at 11:00/12:00, 50% wet at 13:00
    const ensHourly: { time: string[]; [key: string]: (number | null)[] | string[] } = { time: times };
    for (let k = 1; k <= 40; k++) {
      ensHourly[`precipitation_member${String(k).padStart(2, '0')}_gfs`] = times.map((_, idx) =>
        (idx === 1 || idx === 2) && k <= 8 ? 0.4 : idx === 3 && k <= 20 ? 1.4 : 0
      );
    }

    // 1/5 spatial ring wet at 12:00 (1.0 mm), 4/5 wet at 13:00 (5.0 mm)
    const makeRing = (wet12: boolean, wet13: boolean) => ({
      latitude: -6.295,
      longitude: 106.645,
      timezone: 'UTC',
      utc_offset_seconds: 0,
      hourly: {
        time: times,
        precipitation_ecmwf_ifs: times.map((_, idx) => (wet12 && idx === 2 ? 1.0 : wet13 && idx === 3 ? 5.0 : 0)),
        precipitation_icon_seamless: times.map((_, idx) => (wet13 && idx === 3 ? 2.5 : 0)),
        precipitation_gfs_seamless: times.map(() => 0),
        wind_speed_10m_ecmwf_ifs: times.map(() => 15),
        wind_direction_10m_ecmwf_ifs: times.map(() => 260),
      },
    });

    const effIso = new Date(curHourMs - 15 * 60_000).toISOString();
    const expIso = new Date(curHourMs + 120 * 60_000).toISOString();
    const capXml = `<alert><identifier>pgd-1</identifier><event>Hujan Lebat dan Petir</event><headline>Hujan Lebat di Jakarta</headline><severity>Moderate</severity><certainty>Observed</certainty><effective>${effIso}</effective><expires>${expIso}</expires><areaDesc>Jakarta</areaDesc><description>PAGEDANGAN, CISAUK</description><polygon>-6.40,106.50 -6.40,106.80 -6.15,106.80 -6.15,106.50 -6.40,106.50</polygon></alert>`;
    const warning = parseBmkgCapWarningXml(capXml, -6.295, 106.645, { name: 'Pagedangan', kotkab: 'Tangerang' }, nowMs)!;

    const fused = fuseWeatherSources(
      {
        multiModel: { latitude: -6.295, longitude: 106.645, timezone: 'UTC', utc_offset_seconds: 0, hourly: hourlyData },
        ensemble: { utc_offset_seconds: 0, hourly: ensHourly },
        currentAndNowcast: {
          timezone: 'UTC',
          utc_offset_seconds: 0,
          current: {
            time: curHourIso,
            temperature_2m: 30.7,
            relative_humidity_2m: 70,
            apparent_temperature: 34,
            is_day: 1,
            precipitation: 0.05, // coarse mist
            rain: 0.05,
            weather_code: 51, // phantom Light Drizzle!
            cloud_cover: 80,
            pressure_msl: 1008,
            wind_speed_10m: 14,
            wind_direction_10m: 260,
            wind_gusts_10m: 22,
          },
        },
        airQuality: null,
        metNorway: null,
        bmkg: null,
        usNws: null,
        sevenTimer: null,
        rainViewer: null,
        radarNowcast: {
          coverageActive: true,
          overheadDbz: 0,
          approachingDbz1h: 50,
          nearestUpwindKm: 25.6,
          steeringSpeedKmh: 21,
          steeringFromDeg: 257,
          rainEtaMinutes: 71, // lands NEXT hour (+1h), NOT this hour!
          opticalFlowSpeedKmh: 22.2,
          opticalFlowToDeg: 81,
          motionSource: 'radar_optical_flow',
          echoTrend: 'steady',
          verdict: 'approaching',
          summary: 'Live Doppler tracking 46 dBZ storm 26 km upwind · ETA ~71 min',
          sampledAt: new Date().toISOString(),
        },
        spatialRing: [makeRing(false, true), makeRing(false, true), makeRing(false, true), makeRing(true, true), makeRing(false, false)],
        upperAir: null,
        backupObservations: {
          ...emptyBackupObservations(true),
          bmkgWarnings: [warning],
          activeLocalWarning: warning,
        },
        previousRuns: null,
        backtestPeriodLabel: 'Pagedangan false-alarm regression',
      },
      { name: 'Kecamatan Pagedangan', admin1: 'Banten', country: 'Indonesia', latitude: -6.295, longitude: 106.645 }
    );

    const hPrev = fused.hourly[0]; // 11:00 (-1h)
    const hCurr = fused.hourly[1]; // 12:00 (0h)
    const hNext = fused.hourly[2]; // 13:00 (+1h)

    // 11:00 and 12:00 MUST NOT lie WILL_RAIN and MUST stay <= 52%
    expect(hPrev.rainVerdict).not.toBe('WILL_RAIN');
    expect(hPrev.consensusRainProb).toBeLessThanOrEqual(52);
    expect(hCurr.rainVerdict).not.toBe('WILL_RAIN');
    expect(hCurr.consensusRainProb).toBeLessThanOrEqual(52);

    // 1/5 wet ring point MUST NOT inflate vicinity to 79%!
    expect(hCurr.vicinityRainProb).toBeLessThanOrEqual(45);

    // Hero phantom "Light Drizzle" cleared when live Doppler overhead is 0 dBZ
    expect(fused.current.weatherCode).toBe(3);
    expect(fused.current.precipMm).toBe(0);

    // 13:00 (+1h) where ETA ~71 min lands with 5/7 sharp models DOES catch rain accurately!
    expect(hNext.rainVerdict === 'WILL_RAIN' || hNext.rainVerdict === 'LIKELY_RAIN').toBe(true);
  });

  it('parses METAR ground tokens accurately and confirms active rain at +0h', () => {
    const nowSec = Math.floor(Date.now() / 1000) - 600;
    const rainObs = parseMetarObservation(
      {
        icaoId: 'WIHH',
        name: 'Jakarta/Perdanakusum, JK, ID',
        obsTime: nowSec,
        rawOb: 'METAR WIHH 210830Z 25008KT 4000 -TSRA FEW018CB 27/25 Q1009',
        temp: 27,
        dewp: 25,
        wxString: '-TSRA',
      },
      12.2
    );
    expect(rainObs?.status).toBe('raining_now');

    const vcObs = parseMetarObservation(
      {
        icaoId: 'WIHH',
        obsTime: nowSec,
        rawOb: 'METAR WIHH 210900Z 25005KT 8000 VCSH SCT020 27/25 Q1009 RMK CB TO S',
        temp: 27,
        dewp: 25,
        wxString: 'VCSH',
      },
      12.2
    );
    expect(vcObs?.status).toBe('storm_vicinity');

    const dryObs = parseMetarObservation(
      {
        icaoId: 'WIHH',
        obsTime: nowSec,
        rawOb: 'METAR WIHH 211330Z 26005KT 8000 FEW020 27/25 Q1009 NOSIG',
        temp: 27,
        dewp: 25,
      },
      12.2
    );
    expect(dryObs?.status).toBe('dry_observed');

    const nowHourIso = new Date(Math.floor(Date.now() / 3600_000) * 3600_000).toISOString().slice(0, 16);
    const times = makeHourlyTimes(48, nowHourIso);
    const fused = fuseWeatherSources(
      {
        multiModel: {
          latitude: -6.2383,
          longitude: 106.9756,
          timezone: 'UTC',
          utc_offset_seconds: 0,
          hourly: {
            time: times,
            temperature_2m_ecmwf_ifs: times.map(() => 28),
            dew_point_2m_ecmwf_ifs: times.map(() => 25),
            cloud_cover_low_ecmwf_ifs: times.map(() => 70),
            cloud_cover_mid_ecmwf_ifs: times.map(() => 65),
            precipitation_ecmwf_ifs: times.map(() => 0.1),
          },
        },
        ensemble: null,
        currentAndNowcast: null,
        airQuality: null,
        metNorway: null,
        bmkg: null,
        usNws: null,
        sevenTimer: null,
        rainViewer: null,
        radarNowcast: unavailableRadarTelemetry(),
        spatialRing: null,
        upperAir: null,
        backupObservations: { ...emptyBackupObservations(false), metar: rainObs },
        previousRuns: null,
        backtestPeriodLabel: 'METAR confirm fixture',
      },
      { name: 'Bekasi', country: 'Indonesia', latitude: -6.2383, longitude: 106.9756 }
    );

    expect(fused.hourly[0].rainVerdict).toBe('WILL_RAIN');
    expect(fused.hourly[0].judgementGates.some((g) => g.id === 'metar' && g.status === 'pass')).toBe(true);
    expect(fused.sourcesAudit.some((s) => s.id === 'aviation_metar' && s.status === 'online')).toBe(true);
    // Dry +10h stays DRY
    expect(fused.hourly[10].rainVerdict).toBe('DRY');
  });

  it('computes accurate cloud steering vector, convergence (-div V), LCL, and radar kinematic ETA', () => {
    // Wind FROM 225° (SW) at 20 km/h blows TOWARD 45° (NE) -> u > 0, v > 0
    const uv = windToUv(20, 225);
    expect(uv.u).toBeGreaterThan(13);
    expect(uv.v).toBeGreaterThan(13);
    const vec = uvToCompass(uv.u, uv.v);
    expect(vec.vectorLabel).toBe('SW → NE · 20 km/h');

    // Converging winds: W blows E (90°->270° from W), E blows W (from E=90°), N blows S (from N=0°), S blows N (from S=180°)
    const cConv = computeSurfaceConvergence1e5(
      -6.3,
      { speedKmh: 18, dirFromDeg: 0 },
      { speedKmh: 18, dirFromDeg: 180 },
      { speedKmh: 18, dirFromDeg: 270 },
      { speedKmh: 18, dirFromDeg: 90 }
    );
    expect(cConv).toBeGreaterThan(40); // strong positive convergence = rising air!

    // Diverging winds (exact opposite) -> negative convergence = sinking air!
    const cDiv = computeSurfaceConvergence1e5(
      -6.3,
      { speedKmh: 18, dirFromDeg: 180 },
      { speedKmh: 18, dirFromDeg: 0 },
      { speedKmh: 18, dirFromDeg: 90 },
      { speedKmh: 18, dirFromDeg: 270 }
    );
    expect(cDiv).toBeLessThan(-40);

    // Espy LCL: 30°C - 26°C = 4°C -> 500 m
    expect(computeLclMeters(30, 26)).toBe(500);

    // Kinematic ETA: 15 km upwind at 30 km/h -> 30 minutes
    expect(computeRainEtaMinutes(15, 30, false)).toBe(30);
    expect(computeRainEtaMinutes(4, 30, false)).toBe(0);
    expect(computeRainEtaMinutes(20, 30, true)).toBe(0);
  });

  it('caps Cisauk-style non-locked LIKELY_RAIN honestly <= 72% while keeping vicinity risk distinct', () => {
    const times = makeHourlyTimes(96);
    const models = ['ecmwf_ifs', 'icon_seamless', 'gfs_seamless', 'ukmo_seamless', 'meteofrance_seamless'];
    const hourlyData: { time: string[]; [key: string]: (number | null)[] | string[] } = { time: times };
    for (let mIdx = 0; mIdx < models.length; mIdx++) {
      const m = models[mIdx];
      hourlyData[`temperature_2m_${m}`] = times.map(() => 31);
      hourlyData[`dew_point_2m_${m}`] = times.map(() => 24);
      hourlyData[`cloud_cover_low_${m}`] = times.map(() => 70);
      hourlyData[`cloud_cover_mid_${m}`] = times.map(() => 65);
      // 3 of 5 models wet at accIdx 13 (12:00-12:59), 2 dry
      hourlyData[`precipitation_${m}`] = times.map((_, idx) => (idx === 13 && mIdx < 3 ? 0.6 : 0));
      hourlyData[`cape_${m}`] = times.map(() => 650);
    }

    const makeRingPt = (mm: number) => ({
      latitude: -6.32,
      longitude: 106.64,
      timezone: 'Asia/Jakarta',
      utc_offset_seconds: 25200,
      hourly: {
        time: times,
        precipitation_ecmwf_ifs: times.map((_, idx) => (idx === 13 ? mm : 0)),
        precipitation_icon_seamless: times.map((_, idx) => (idx === 13 ? mm * 0.7 : 0)),
        precipitation_gfs_seamless: times.map((_, idx) => (idx === 13 ? mm * 0.5 : 0)),
        wind_speed_10m_ecmwf_ifs: times.map(() => 10),
        wind_direction_10m_ecmwf_ifs: times.map(() => 240),
      },
    });

    // 65% EPS wet with p25 ≈ 0.1 mm (35% dry worlds!)
    const ensHourly: { time: string[]; [key: string]: (number | null)[] | string[] } = { time: times };
    for (let k = 1; k <= 40; k++) {
      ensHourly[`precipitation_member${String(k).padStart(2, '0')}_gfs`] = times.map((_, idx) =>
        idx === 13 && k <= 26 ? 0.6 : idx === 13 && k <= 30 ? 0.1 : 0
      );
    }

    const fused = fuseWeatherSources(
      {
        multiModel: {
          latitude: -6.322,
          longitude: 106.642,
          timezone: 'Asia/Jakarta',
          utc_offset_seconds: 25200,
          hourly: hourlyData,
        },
        ensemble: { utc_offset_seconds: 25200, hourly: ensHourly },
        currentAndNowcast: null,
        airQuality: null,
        metNorway: null,
        bmkg: null,
        usNws: null,
        sevenTimer: null,
        rainViewer: null,
        radarNowcast: unavailableRadarTelemetry(),
        spatialRing: [makeRingPt(0.5), makeRingPt(3.5), makeRingPt(2.8), makeRingPt(2.1), makeRingPt(1.9)],
        upperAir: null,
        backupObservations: emptyBackupObservations(true),
        previousRuns: null,
        backtestPeriodLabel: 'Cisauk honesty regression',
      },
      { name: 'Cisauk', admin1: 'Banten', country: 'Indonesia', latitude: -6.322, longitude: 106.642 }
    );

    const h12 = fused.hourly[12];
    expect(h12.rainVerdict).toBe('LIKELY_RAIN');
    expect(h12.consensusRainProb).toBeLessThanOrEqual(72); // MUST NOT inflate to 88%!
    expect(h12.vicinityRainProb).toBeGreaterThanOrEqual(75); // Nearby storm risk clearly preserved!
  });

  it('allows live Doppler/METAR observations to override NWP virga veto', () => {
    const nowHourIso = new Date(Math.floor(Date.now() / 3600_000) * 3600_000).toISOString().slice(0, 16);
    const times = makeHourlyTimes(48, nowHourIso);
    const fused = fuseWeatherSources(
      {
        multiModel: {
          latitude: -6.2383,
          longitude: 106.9756,
          timezone: 'UTC',
          utc_offset_seconds: 0,
          hourly: {
            time: times,
            temperature_2m_ecmwf_ifs: times.map(() => 34),
            dew_point_2m_ecmwf_ifs: times.map(() => 24), // T-Td = 10°C -> triggers NWP virgaVeto!
            cloud_cover_low_ecmwf_ifs: times.map(() => 15),
            cloud_cover_mid_ecmwf_ifs: times.map(() => 20),
            precipitation_ecmwf_ifs: times.map(() => 0.1),
          },
        },
        ensemble: null,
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
          nearestUpwindKm: 0,
          steeringSpeedKmh: 20,
          steeringFromDeg: 225,
          rainEtaMinutes: 0,
          opticalFlowSpeedKmh: null,
          opticalFlowToDeg: null,
          motionSource: '700_850hpa',
          echoTrend: 'intensifying',
          verdict: 'confirmed_overhead',
          summary: 'Active rain overhead (35 dBZ)',
          sampledAt: new Date().toISOString(),
        },
        spatialRing: null,
        upperAir: null,
        backupObservations: emptyBackupObservations(false),
        previousRuns: null,
        backtestPeriodLabel: 'Live observation override fixture',
      },
      { name: 'Bekasi', country: 'Indonesia', latitude: -6.2383, longitude: 106.9756 }
    );

    expect(fused.hourly[0].rainVerdict).toBe('WILL_RAIN');
  });

  it('damps rain probability when 700 hPa mid-level air is dry (<48%) and surface air diverges', () => {
    const times = makeHourlyTimes(48);
    const makeUpper = (rh700: number) => ({
      latitude: -6.322,
      longitude: 106.642,
      timezone: 'UTC',
      utc_offset_seconds: 0,
      hourly: {
        time: times,
        wind_speed_850hPa_gfs_seamless: times.map(() => 20),
        wind_direction_850hPa_gfs_seamless: times.map(() => 225),
        wind_speed_700hPa_gfs_seamless: times.map(() => 18),
        wind_direction_700hPa_gfs_seamless: times.map(() => 225),
        relative_humidity_850hPa_gfs_seamless: times.map(() => 55),
        relative_humidity_700hPa_gfs_seamless: times.map(() => rh700),
        temperature_850hPa_gfs_seamless: times.map(() => 19),
        temperature_700hPa_gfs_seamless: times.map(() => 10),
      },
    });
    const makeBase = (rh700: number) =>
      fuseWeatherSources(
        {
          multiModel: {
            latitude: -6.322,
            longitude: 106.642,
            timezone: 'UTC',
            utc_offset_seconds: 0,
            hourly: {
              time: times,
              temperature_2m_ecmwf_ifs: times.map(() => 31),
              dew_point_2m_ecmwf_ifs: times.map(() => 24), // LCL = 875 m (>750m)
              cloud_cover_low_ecmwf_ifs: times.map(() => 65),
              cloud_cover_mid_ecmwf_ifs: times.map(() => 65),
              precipitation_ecmwf_ifs: times.map(() => 0.8),
            },
          },
          ensemble: null,
          currentAndNowcast: null,
          airQuality: null,
          metNorway: null,
          bmkg: null,
          usNws: null,
          sevenTimer: null,
          rainViewer: null,
          radarNowcast: unavailableRadarTelemetry(),
          spatialRing: null,
          upperAir: makeUpper(rh700),
          backupObservations: emptyBackupObservations(false),
          previousRuns: null,
          backtestPeriodLabel: 'Mid-air dryness fixture',
        },
        { name: 'Cisauk', country: 'Indonesia', latitude: -6.322, longitude: 106.642 }
      );

    const moist = makeBase(82);
    const dryMidAir = makeBase(38);
    expect(dryMidAir.hourly[12].consensusRainProb).toBeLessThan(moist.hourly[12].consensusRainProb);
    expect(dryMidAir.hourly[12].kinematics.rh700Pct).toBe(38);
    expect(dryMidAir.hourly[12].kinematics.cloudVectorLabel).toBe('SW → NE · 19 km/h');
  });

  it('matches Romps (2017) exact analytical LCL benchmarks within <= 5 m across tropical, midlatitude, and arid regimes', () => {
    const bekasi = computeRompsLcl(33.0, 75, 1008);
    expect(Math.abs(bekasi.zLclM - 658)).toBeLessThanOrEqual(3);
    expect(Math.abs(bekasi.tLclC - 26.71)).toBeLessThanOrEqual(0.1);
    expect(Math.abs(bekasi.pLclHpa - 936.9)).toBeLessThanOrEqual(0.5);

    const midlat = computeRompsLcl(20.0, 60, 1013.25);
    expect(Math.abs(midlat.zLclM - 1012.5)).toBeLessThanOrEqual(3);

    const arid = computeRompsLcl(30.0, 20, 1005);
    expect(Math.abs(arid.zLclM - 3157.1)).toBeLessThanOrEqual(5);
  });

  it('fits Censored Shifted Gamma Distribution (CSGD) monotonically across dry, mixed, and heavy ensembles', () => {
    const dryEns = Array.from({ length: 100 }, () => 0);
    const cDry = fitCsgdFromEnsemble(dryEns, 0);
    expect(cDry.dryProbPct).toBeGreaterThanOrEqual(95);
    expect(cDry.measurableRainProbPct).toBeLessThanOrEqual(2);
    expect(cDry.heavyRainProbPct).toBe(0);

    // Mixed convective ensemble (40% dry, 45% moderate 0.5-2mm, 15% heavy 3-6mm)
    const mixedEns = [
      ...Array.from({ length: 40 }, () => 0),
      ...Array.from({ length: 45 }, (_, i) => 0.4 + (i / 45) * 1.6),
      ...Array.from({ length: 15 }, (_, i) => 2.8 + (i / 15) * 3.2),
    ];
    const cMix = fitCsgdFromEnsemble(mixedEns, 0.9);
    expect(cMix.drizzleOnsetProbPct).toBeGreaterThanOrEqual(cMix.measurableRainProbPct);
    expect(cMix.measurableRainProbPct).toBeGreaterThanOrEqual(cMix.heavyRainProbPct);
    expect(cMix.measurableRainProbPct).toBeGreaterThan(35);
    expect(cMix.heavyRainProbPct).toBeGreaterThan(5);
    expect(Number.isFinite(cMix.shapeK)).toBe(true);

    const heavyEns = Array.from({ length: 100 }, (_, i) => 3.0 + (i / 100) * 8.0);
    const cHeavy = fitCsgdFromEnsemble(heavyEns, 6.0);
    expect(cHeavy.measurableRainProbPct).toBeGreaterThanOrEqual(90);
    expect(cHeavy.heavyRainProbPct).toBeGreaterThanOrEqual(65);
  });

  it('applies Chow 3-state selective classification across Strict, Commute, and Outdoor Cost–Loss presets', () => {
    // Cisauk 12:00-style uncertain 65% LIKELY_RAIN
    const strictMid = evaluateSelectiveVerdict(65, 85, 'LIKELY_RAIN', 'strict', false);
    expect(strictMid.state).toBe('UNCERTAIN_ABSTAIN');
    expect(strictMid.shouldAct).toBe(false);

    const outdoorMid = evaluateSelectiveVerdict(65, 85, 'LIKELY_RAIN', 'outdoor', false);
    expect(outdoorMid.state).toBe('DEFINITE_RAIN');
    expect(outdoorMid.shouldAct).toBe(true);

    // Strict definite rain lock (92% WILL_RAIN) & definite dry lock (4% DRY)
    expect(evaluateSelectiveVerdict(92, 95, 'WILL_RAIN', 'strict', true).state).toBe('DEFINITE_RAIN');
    expect(evaluateSelectiveVerdict(4, 0, 'DRY', 'strict', false).state).toBe('DEFINITE_DRY');
  });

  it('computes strictly proper verification metrics (POD/FAR/CSI/ETS/FB/Brier/BSS/CRPS) and applies CIN cap suppression', () => {
    const startMs = Date.now() - 8 * 86400_000;
    const times = Array.from({ length: 180 }, (_, i) =>
      new Date(startMs + i * 3600_000).toISOString().slice(0, 16)
    );
    const prevHourly: Record<string, (number | null)[] | string[]> = { time: times };
    for (const m of ['ecmwf_ifs', 'icon_seamless', 'gfs_seamless', 'ukmo_seamless', 'meteofrance_seamless']) {
      const wet = times.map((_, i) => (i % 10 === 4 ? 2.8 : 0));
      prevHourly[`precipitation_${m}`] = wet;
      prevHourly[`precipitation_previous_day1_${m}`] = wet;
      prevHourly[`precipitation_previous_day2_${m}`] = wet;
      prevHourly[`temperature_2m_${m}`] = times.map(() => 26);
      prevHourly[`temperature_2m_previous_day1_${m}`] = times.map(() => 26.3);
    }
    const cal = calibrateFromPreviousRuns({ hourly: prevHourly } as PreviousRunsPayload, '10d proper');
    expect(cal.summary.podPct).toBeGreaterThanOrEqual(90);
    expect(cal.summary.farPct).toBeLessThanOrEqual(5);
    expect(cal.summary.csiPct).toBeGreaterThanOrEqual(90);
    expect(cal.summary.etsPct).toBeGreaterThanOrEqual(85);
    expect(cal.summary.frequencyBias).toBeCloseTo(1.0, 1);
    expect(cal.summary.brierScore).toBeLessThan(0.05);
    expect(cal.summary.brierSkillScorePct).toBeGreaterThan(50);
    expect(cal.summary.meanCrpsMm).toBeLessThan(0.1);

    // CIN cap suppression check (CIN = 180 J/kg suppresses convective afternoon shower)
    const fTimes = makeHourlyTimes(48);
    const makeCinRun = (cinVal: number) =>
      fuseWeatherSources(
        {
          multiModel: {
            latitude: -6.2383,
            longitude: 106.9756,
            timezone: 'UTC',
            utc_offset_seconds: 0,
            hourly: {
              time: fTimes,
              temperature_2m_ecmwf_ifs: fTimes.map(() => 31),
              dew_point_2m_ecmwf_ifs: fTimes.map(() => 25),
              relative_humidity_2m_ecmwf_ifs: fTimes.map(() => 72),
              cloud_cover_low_ecmwf_ifs: fTimes.map(() => 65),
              cloud_cover_mid_ecmwf_ifs: fTimes.map(() => 60),
              precipitation_ecmwf_ifs: fTimes.map(() => 0.7),
              cape_ecmwf_ifs: fTimes.map(() => 900),
              convective_inhibition_ecmwf_ifs: fTimes.map(() => cinVal),
            },
          },
          ensemble: null,
          currentAndNowcast: null,
          airQuality: null,
          metNorway: null,
          bmkg: null,
          usNws: null,
          sevenTimer: null,
          rainViewer: null,
          radarNowcast: unavailableRadarTelemetry(),
          spatialRing: null,
          upperAir: null,
          backupObservations: emptyBackupObservations(false),
          previousRuns: null,
          backtestPeriodLabel: 'CIN fixture',
        },
        { name: 'Bekasi', country: 'Indonesia', latitude: -6.2383, longitude: 106.9756 }
      );
    const uncapped = makeCinRun(10);
    const capped = makeCinRun(180);
    expect(capped.hourly[12].consensusRainProb).toBeLessThan(uncapped.hourly[12].consensusRainProb);
    expect(capped.hourly[12].kinematics.microphysicsRegime).toBe('capped_cin');
  });

  it('updates 1D recursive Kalman local bias cleanly on ground-truth reports', () => {
    let state = { biasOffset: 0, variance: 0.05, reportCount: 0, updatedAtMs: 0 };
    // Three false alarms (issued 70%, observed dry 0%) -> negative bias correction
    for (let k = 0; k < 3; k++) {
      state = stepKalmanBias(state, 0 - 0.7);
    }
    expect(state.biasOffset).toBeLessThan(-0.1);
    expect(state.biasOffset).toBeGreaterThanOrEqual(-0.18);
    expect(state.variance).toBeLessThan(0.05);

    // Five missed rainstorms (issued 20%, observed rain 100%) -> shifts positive
    for (let k = 0; k < 5; k++) {
      state = stepKalmanBias(state, 1.0 - 0.2);
    }
    expect(state.biasOffset).toBeGreaterThan(0.05);
    expect(state.biasOffset).toBeLessThanOrEqual(0.18);
  });

  it('does NOT force WILL_RAIN from a crosswind 19 km METAR or flat-smeared m15 with dry 31% EPS (Pagedangan 13:34 regression)', () => {
    const nowMs = Date.now();
    const nowHourMs = Math.floor(nowMs / 3600_000) * 3600_000;
    const nowHourIso = new Date(nowHourMs).toISOString().slice(0, 16);
    const times = makeHourlyTimes(48, nowHourIso);
    const models = ['ecmwf_ifs', 'icon_seamless', 'gfs_seamless', 'ukmo_seamless'];
    const hourlyData: { time: string[]; [key: string]: (number | null)[] | string[] } = { time: times };
    for (let mIdx = 0; mIdx < models.length; mIdx++) {
      const m = models[mIdx];
      hourlyData[`temperature_2m_${m}`] = times.map(() => 29);
      hourlyData[`dew_point_2m_${m}`] = times.map(() => 24);
      hourlyData[`relative_humidity_2m_${m}`] = times.map(() => 76);
      hourlyData[`cloud_cover_low_${m}`] = times.map(() => 65);
      hourlyData[`cloud_cover_mid_${m}`] = times.map(() => 60);
      // 2 of 4 sharp models light rain (50%), 2 dry
      hourlyData[`precipitation_${m}`] = times.map((_, idx) => ((idx === 1 || idx === 2) && mIdx < 2 ? 0.5 : 0));
      hourlyData[`wind_speed_10m_${m}`] = times.map(() => 14);
      hourlyData[`wind_direction_10m_${m}`] = times.map(() => 260); // W -> E flow!
    }

    // Only 31% of EPS members wet (69% DRY!)
    const ensHourly: { time: string[]; [key: string]: (number | null)[] | string[] } = { time: times };
    for (let k = 1; k <= 40; k++) {
      ensHourly[`precipitation_member${String(k).padStart(2, '0')}_gfs`] = times.map((_, idx) =>
        (idx === 1 || idx === 2) && k <= 12 ? 0.5 : 0
      );
    }

    // Flat-smeared coarse m15 blocks (0.48 x 4 for +0h, 0.08 x 4 for +1h -> sum 0.32 >= 0.25!)
    const m15Times: string[] = [];
    const m15Precip: number[] = [];
    for (let step = 1; step <= 8; step++) {
      const t = new Date(nowHourMs + step * 15 * 60_000).toISOString().slice(0, 16);
      m15Times.push(t);
      m15Precip.push(step <= 4 ? 0.48 : 0.08);
    }

    // WIII Soekarno-Hatta 19 km due NORTH (bearing 2 deg -> crosswind to 260 deg W->E flow!)
    const crosswindMetar = parseMetarObservation(
      {
        icaoId: 'WIII',
        name: 'Soekarno-Hatta',
        obsTime: Math.floor(nowMs / 1000) - 600,
        rawOb: 'METAR WIII 220600Z 26008KT 4000 +RA 26/25 Q1008',
        temp: 26,
        dewp: 25,
        wxString: '+RA',
      },
      19.0,
      nowMs,
      2 // Due North -> 102 deg crosswind from 260 deg W->E steering!
    );
    expect(crosswindMetar?.compassFromUser).toBe('N');

    const fused = fuseWeatherSources(
      {
        multiModel: {
          latitude: -6.295,
          longitude: 106.645,
          timezone: 'UTC',
          utc_offset_seconds: 0,
          hourly: hourlyData,
        },
        ensemble: { utc_offset_seconds: 0, hourly: ensHourly },
        currentAndNowcast: {
          timezone: 'UTC',
          utc_offset_seconds: 0,
          minutely_15: { time: m15Times, precipitation: m15Precip, rain: m15Precip },
        },
        airQuality: null,
        metNorway: null,
        bmkg: null,
        usNws: null,
        sevenTimer: null,
        rainViewer: null,
        radarNowcast: {
          coverageActive: true,
          overheadDbz: 22,
          approachingDbz1h: 55,
          nearestUpwindKm: 18.2,
          steeringSpeedKmh: 22,
          steeringFromDeg: 257,
          rainEtaMinutes: 49,
          opticalFlowSpeedKmh: 22.2,
          opticalFlowToDeg: 81,
          motionSource: 'radar_optical_flow',
          echoTrend: 'intensifying',
          verdict: 'approaching',
          summary: '55 dBZ storm 18.2 km upwind · ETA ~49 min',
          sampledAt: new Date(nowMs).toISOString(),
        },
        spatialRing: null,
        upperAir: null,
        backupObservations: { ...emptyBackupObservations(false), metar: crosswindMetar },
        previousRuns: null,
        backtestPeriodLabel: 'Pagedangan 13:34 regression',
      },
      { name: 'Pagedangan', country: 'Indonesia', latitude: -6.295, longitude: 106.645 }
    );

    // Neither current hour (+0h) nor next hour (+1h) should falsely scream WILL_RAIN!
    expect(fused.hourly[0].rainVerdict).not.toBe('WILL_RAIN');
    expect(fused.hourly[1].rainVerdict).not.toBe('WILL_RAIN');
    expect(fused.hourly[1].consensusRainProb).toBeLessThanOrEqual(72);
    expect(fused.hourly[0].judgementGates.some((g) => g.id === 'metar' && g.detail.includes('crosswind'))).toBe(true);
  });

  it('builds a progressive Storm Arrival Distribution Curve & valid CSGD PDF density curve', () => {
    const baseMs = Date.UTC(2026, 11, 22, 6, 35, 0); // 13:35 WIB
    const mockHourly = [0, 1, 2, 3, 4].map((h) => ({
      epochMs: Date.UTC(2026, 11, 22, 6 + h, 0, 0),
      consensusRainProb: h === 1 ? 46 : 24,
      precipMm: h === 1 ? 0.6 : 0.1,
      rainVerdict: (h === 1 ? 'RAIN_WATCH' : 'DRY') as 'RAIN_WATCH' | 'DRY',
      kinematics: {
        cloudSpeedKmh: 22,
        cloudFromDeg: 257,
        cloudToDeg: 77,
        cloudVectorLabel: 'W → E · 22 km/h',
        steeringLayerSource: '700_850hpa' as const,
        airConvergence1e5: 0.5,
        airMotionState: 'neutral' as const,
        cloudBaseLclM: 680,
        lclTempC: 24,
        lclPressureHpa: 935,
        cin: 10,
        freezingLevelM: 4800,
        microphysicsRegime: 'warm_coalescence' as const,
        rh850Pct: 80,
        rh700Pct: 62,
        lapseRate850To700C: 5.5,
        upwindAdvectionSignal: 0.4,
        rainEtaMinutes: 49,
        mathSummary: 'Test',
      },
    }));

    const farStorm = buildArrivalDistributionTimeline({
      hourly: mockHourly,
      currIdx: 0,
      nowUtcMs: baseMs,
      utcOffsetSeconds: 7 * 3600,
      minuteInHour: 35,
      radarNowcast: {
        coverageActive: true,
        overheadDbz: 15,
        approachingDbz1h: 46,
        nearestUpwindKm: 26,
        steeringSpeedKmh: 22,
        steeringFromDeg: 257,
        rainEtaMinutes: 71,
        opticalFlowSpeedKmh: 22,
        opticalFlowToDeg: 77,
        motionSource: 'radar_optical_flow',
        echoTrend: 'intensifying',
        verdict: 'approaching',
        summary: 'Far storm',
        sampledAt: new Date(baseMs).toISOString(),
      },
    });

    const closeStorm = buildArrivalDistributionTimeline({
      hourly: mockHourly,
      currIdx: 0,
      nowUtcMs: baseMs,
      utcOffsetSeconds: 7 * 3600,
      minuteInHour: 35,
      radarNowcast: {
        coverageActive: true,
        overheadDbz: 20,
        approachingDbz1h: 46,
        nearestUpwindKm: 9,
        steeringSpeedKmh: 22,
        steeringFromDeg: 257,
        rainEtaMinutes: 25,
        opticalFlowSpeedKmh: 22,
        opticalFlowToDeg: 77,
        motionSource: 'radar_optical_flow',
        echoTrend: 'intensifying',
        verdict: 'approaching',
        summary: 'Close storm',
        sampledAt: new Date(baseMs).toISOString(),
      },
    });

    expect(farStorm.points.length).toBe(13);
    // Dry overhead now -> probability climbs progressively toward Peak ETA!
    expect(farStorm.peakProbPct).toBeGreaterThan(farStorm.nowProbPct + 12);
    expect(farStorm.peakOffsetMin).toBeGreaterThanOrEqual(45);
    expect(farStorm.peakOffsetMin).toBeLessThanOrEqual(90);
    expect(farStorm.trend).toBe('rising_storm');
    // Closer storm produces a STRICTLY higher peak probability than a distant storm!
    expect(closeStorm.peakProbPct).toBeGreaterThan(farStorm.peakProbPct);

    // CSGD PDF curve check
    const csgd = fitCsgdFromEnsemble(
      [...Array.from({ length: 65 }, () => 0), ...Array.from({ length: 35 }, (_, i) => 0.3 + i * 0.1)],
      0.6
    );
    const pdf = sampleCsgdPdfCurve(csgd, 2.4, 24);
    expect(pdf.points.length).toBe(24);
    expect(pdf.drySpikePct).toBe(csgd.dryProbPct);
    expect(pdf.wetAreaPct).toBe(100 - csgd.dryProbPct);
    expect(pdf.points.every((p) => Number.isFinite(p.density) && p.density >= 0 && p.normDensity <= 1)).toBe(true);
    expect(pdf.points.some((p) => p.tier === 'drizzle')).toBe(true);
    expect(pdf.points.some((p) => p.tier === 'rain')).toBe(true);
    expect(pdf.points.some((p) => p.tier === 'heavy')).toBe(true);
  });

  it('prevents false CONFIRMED DRY during Bekasi Utara 06:38 saturated tropical warm rain while keeping bone-dry tropical mornings DRY', () => {
    const nowMs = Date.now();
    const nowHourMs = Math.floor(nowMs / 3600_000) * 3600_000;
    const nowHourIso = new Date(nowHourMs).toISOString().slice(0, 16);
    const times = makeHourlyTimes(48, nowHourIso);

    const allModels = [
      'ecmwf_ifs',
      'ecmwf_aifs025_single',
      'icon_seamless',
      'gfs_seamless',
      'ukmo_seamless',
      'meteofrance_seamless',
      'knmi_seamless',
      'dmi_seamless',
      'gem_seamless',
      'jma_seamless',
      'cma_grapes_global',
    ];
    const hourlyData: { time: string[]; [key: string]: (number | null)[] | string[] } = { time: times };

    for (const m of allModels) {
      hourlyData[`temperature_2m_${m}`] = times.map(() => 26);
      hourlyData[`dew_point_2m_${m}`] = times.map(() => 25); // T-Td = 1°C, saturated!
      hourlyData[`relative_humidity_2m_${m}`] = times.map(() => 94);
      hourlyData[`cloud_cover_${m}`] = times.map(() => 98);
      hourlyData[`cloud_cover_low_${m}`] = times.map(() => 60);
      hourlyData[`cloud_cover_mid_${m}`] = times.map(() => 75);
      // Only 2 of 11 models (ECMWF AIFS + GEM) wet at accIdx 1 (current hour 06:00-06:59); hour +10 (accIdx 11) completely dry!
      const isWetModel = m === 'ecmwf_aifs025_single' || m === 'gem_seamless';
      hourlyData[`precipitation_${m}`] = times.map((_, idx) => (idx === 1 && isWetModel ? 0.35 : 0));
      hourlyData[`weather_code_${m}`] = times.map((_, idx) => (idx === 1 && isWetModel ? 61 : 3));
    }

    // 206-EPS mimicking Bekasi 06:38: 16% >= 0.30 mm, 30% in 0.08–0.28 mm (~46% drizzle >= 0.05 mm), p25=0, p50=0, p75=0.1, p90=0.5
    // Hour +10 (accIdx 11) is bone dry (0% wet)!
    const ensHourly: { time: string[]; [key: string]: (number | null)[] | string[] } = { time: times };
    for (let k = 1; k <= 100; k++) {
      ensHourly[`precipitation_member${String(k).padStart(2, '0')}_ecmwf`] = times.map((_, idx) => {
        if (idx !== 1) return 0;
        if (k <= 16) return 0.35 + (k / 16) * 0.45;
        if (k <= 46) return 0.08 + ((k - 16) / 30) * 0.18;
        return 0;
      });
    }

    // Flat-zero minutely_15 (coarse global NWP with no local radar)
    const m15Times = [1, 2, 3, 4].map((step) =>
      new Date(nowHourMs + step * 15 * 60_000).toISOString().slice(0, 16)
    );
    const m15Zeros = [0, 0, 0, 0];

    // 5-point spatial ring with coastal diverging wind (C ~ -4.0) and peak 0.2 mm light trace
    const makeRingPt = (windDirDeg: number, peakMm: number) => ({
      latitude: -6.205,
      longitude: 107.005,
      timezone: 'UTC',
      utc_offset_seconds: 0,
      hourly: {
        time: times,
        precipitation_ecmwf_ifs: times.map((_, idx) => (idx === 1 ? peakMm : 0)),
        precipitation_icon_seamless: times.map(() => 0),
        precipitation_gfs_seamless: times.map(() => 0),
        wind_speed_10m_ecmwf_ifs: times.map(() => 10),
        wind_direction_10m_ecmwf_ifs: times.map(() => windDirDeg),
      },
    });

    // Upper-air W -> E 30 km/h, moist RH700 = 73%
    const upperAir = {
      latitude: -6.205,
      longitude: 107.005,
      timezone: 'UTC',
      utc_offset_seconds: 0,
      hourly: {
        time: times,
        wind_speed_850hPa_gfs_seamless: times.map(() => 30),
        wind_direction_850hPa_gfs_seamless: times.map(() => 270),
        wind_speed_700hPa_gfs_seamless: times.map(() => 30),
        wind_direction_700hPa_gfs_seamless: times.map(() => 270),
        relative_humidity_850hPa_gfs_seamless: times.map(() => 84),
        relative_humidity_700hPa_gfs_seamless: times.map(() => 73),
        temperature_850hPa_gfs_seamless: times.map(() => 18),
        temperature_700hPa_gfs_seamless: times.map(() => 10),
      },
    };

    // WIHH Halim 14.5 km SW reporting Dry FEW020 26/25
    const wihhDry = parseMetarObservation(
      {
        icaoId: 'WIHH',
        name: 'Jakarta/Perdanakusum, JK, ID',
        obsTime: Math.floor(nowMs / 1000) - 600,
        rawOb: 'METAR WIHH 272330Z 23005KT 9999 FEW020 26/25 Q1012 NOSIG',
        temp: 26,
        dewp: 25,
      },
      14.5,
      nowMs,
      241
    );

    const fused = fuseWeatherSources(
      {
        multiModel: {
          latitude: -6.205,
          longitude: 107.005,
          timezone: 'UTC',
          utc_offset_seconds: 0,
          hourly: hourlyData,
        },
        ensemble: { utc_offset_seconds: 0, hourly: ensHourly },
        currentAndNowcast: {
          timezone: 'UTC',
          utc_offset_seconds: 0,
          minutely_15: { time: m15Times, precipitation: m15Zeros, rain: m15Zeros },
        },
        airQuality: null,
        metNorway: null,
        bmkg: null,
        usNws: null,
        sevenTimer: null,
        rainViewer: { host: 'https://tilecache.rainviewer.com', radar: { past: [{ time: Math.floor(nowMs / 1000), path: '/v2/radar/test' }] } } as unknown as RawUpstreamBundle['rainViewer'],
        radarNowcast: unavailableRadarTelemetry(), // No Doppler coverage in Java tile!
        spatialRing: [
          makeRingPt(270, 0.2),
          makeRingPt(180, 0.1), // N blows N (diverging!)
          makeRingPt(0, 0.1),   // S blows S (diverging!)
          makeRingPt(90, 0.2),  // W blows W (diverging!)
          makeRingPt(270, 0.0), // E blows E (diverging!)
        ],
        upperAir,
        backupObservations: { ...emptyBackupObservations(true), metar: wihhDry },
        previousRuns: null,
        backtestPeriodLabel: 'Bekasi Utara 06:38 regression',
      },
      { name: 'Kecamatan Bekasi Utara, Bekasi', admin1: 'Jawa Barat', country: 'Indonesia', latitude: -6.205, longitude: 107.005 }
    );

    const hNow = fused.hourly[0];
    const hDryLater = fused.hourly[10];

    // 1. Current Bekasi warm-rain hour MUST be RAIN_WATCH (NOT DRY / CONFIRMED DRY!)
    expect(hNow.rainVerdict).toBe('RAIN_WATCH');
    expect(hNow.consensusRainProb).toBeGreaterThanOrEqual(32);
    expect(hNow.consensusRainProb).toBeLessThanOrEqual(52);
    expect(hNow.selectiveVerdict).toBe('UNCERTAIN_ABSTAIN');
    // 2. Saturated coastal outflow MUST NOT trigger physics veto or false sinking suppression
    expect(hNow.judgementGates.some((g) => g.id === 'physics' && g.status === 'veto')).toBe(false);
    // 3. Explicit radar-offline warning gate & partial audit status
    expect(hNow.judgementGates.some((g) => g.id === 'radar' && g.status === 'warn')).toBe(true);
    expect(fused.sourcesAudit.find((s) => s.id === 'rainviewer_radar')?.status).toBe('partial');
    // 4. Distant 14.5 km humid dry METAR MUST be 'warn', NOT green 'pass'
    expect(hNow.judgementGates.some((g) => g.id === 'metar' && g.status === 'warn')).toBe(true);
    // 5. Bone-dry tropical hour later (0% EPS, 0 models wet, 0 spatial) MUST remain DRY!
    expect(hDryLater.rainVerdict).toBe('DRY');
    expect(hDryLater.consensusRainProb).toBeLessThanOrEqual(10);
  });

  it('decodes RainViewer Universal Blue dark navy heavy rain & stitches neighboring tile west of Bekasi Utara', () => {
    // Dark navy heavy rain pixel observed live in Universal Blue (#004768)
    expect(classifyRainViewerPixel(0, 71, 104, 255)).toBe(38);

    // Bekasi Utara (-6.205, 107.005) sits near western edge (px ~ 11) of z=7 tile (102, 66)
    const coords = latLonToTilePixel(-6.205, 107.005, 7);
    expect(coords.tileX).toBe(102);
    expect(coords.px).toBeLessThan(20);
    const { dxList, dyList } = getRequiredTileOffsets(coords.px, coords.py, 37);
    expect(dxList).toEqual([-1, 0]);
    expect(dyList).toEqual([0]);

    // Place a 43 dBZ yellow storm cluster on the WESTERN neighbor tile (dx=-1) ~20 px west of Bekasi
    const westTile = new Uint8ClampedArray(256 * 256 * 4);
    const centerTile = new Uint8ClampedArray(256 * 256 * 4);
    for (let y = coords.py - 8; y <= coords.py + 8; y++) {
      for (let x = 236; x <= 252; x++) {
        const i = (y * 256 + x) * 4;
        westTile[i] = 255;
        westTile[i + 1] = 238;
        westTile[i + 2] = 0;
        westTile[i + 3] = 255;
      }
    }

    const patch = stitchRadarTiles(
      [
        { dx: -1, dy: 0, rgba: westTile },
        { dx: 0, dy: 0, rgba: centerTile },
      ],
      dxList,
      dyList,
      coords.px,
      coords.py,
      coords.kmPerPx
    );
    expect(patch).not.toBeNull();
    expect(patch!.width).toBe(512);
    // Wind FROM West (270°) -> storm in western tile is directly upwind and detected!
    const sample = analyzeTilePatch(patch!, 270, true);
    expect(sample.tileHasAnyEcho).toBe(true);
    expect(sample.upwindMaxDbz).toBe(43);
    expect(sample.upwindWetFrac).toBeGreaterThan(0.06);
    expect(sample.nearestUpwindKm).not.toBeNull();
  });

  it('matches Bekasi Utara BMKG adm4 station and never awards vacuous 100% precision for 0 backtest rain calls', () => {
    const nearest = findNearestBmkgStation(-6.205, 107.005);
    expect(nearest?.station.adm4).toBe('32.75.03.1001');
    expect(nearest?.station.name).toBe('Bekasi Utara');

    // Backtest where actual rain occurs (0.5 mm) every 6h, but all 24h-ahead models predict 0 mm -> 0 calls made
    const startMs = Date.now() - 8 * 86400_000;
    const times = Array.from({ length: 180 }, (_, i) =>
      new Date(startMs + i * 3600_000).toISOString().slice(0, 16)
    );
    const prevHourly: Record<string, (number | null)[] | string[]> = { time: times };
    for (const m of ['ecmwf_ifs', 'icon_seamless', 'gfs_seamless', 'ukmo_seamless', 'meteofrance_seamless']) {
      prevHourly[`precipitation_${m}`] = times.map((_, i) => (i % 6 === 0 ? 0.5 : 0));
      prevHourly[`precipitation_previous_day1_${m}`] = times.map(() => 0);
      prevHourly[`precipitation_previous_day2_${m}`] = times.map(() => 0);
      prevHourly[`temperature_2m_${m}`] = times.map(() => 26);
      prevHourly[`temperature_2m_previous_day1_${m}`] = times.map(() => 26);
    }
    const cal = calibrateFromPreviousRuns({ hourly: prevHourly } as PreviousRunsPayload, '0-call test');
    expect(cal.summary.rainCallsMade).toBe(0);
    expect(cal.summary.strictHourPrecisionPct).toBe(0);
    expect(cal.summary.podPct).toBe(0);
  });

  it('keeps verdict badge, Exact %, reason text, Chow 3-state, Kalman bias, and live mPING check-ins 100% consistent', () => {
    const nowMs = Date.UTC(2026, 11, 27, 23, 38, 0);
    const curHourMs = Date.UTC(2026, 11, 27, 23, 0, 0);
    const baseHour = {
      epochMs: curHourMs,
      consensusRainProb: 6,
      vicinityRainProb: 0,
      rainVerdict: 'DRY' as const,
      judgementReason: 'Low rain risk (6%) across active models.',
      judgementGates: [],
      csgd: {
        dryProbPct: 57,
        drizzleOnsetProbPct: 43,
        measurableRainProbPct: 27,
        heavyRainProbPct: 3,
        shapeK: 0.9,
        scaleTheta: 0.6,
        shiftDelta: 0.4,
      },
      dewSpreadC: 1.0,
      cloudCover: 96,
      cloudLowMidPct: 65,
      kinematics: {
        cloudSpeedKmh: 30,
        cloudFromDeg: 270,
        cloudToDeg: 90,
        cloudVectorLabel: 'W → E · 30 km/h',
        steeringLayerSource: '700_850hpa' as const,
        airConvergence1e5: -4.0,
        airMotionState: 'diverging_sinking' as const,
        cloudBaseLclM: 378,
        lclTempC: 24.5,
        lclPressureHpa: 970,
        cin: 10,
        freezingLevelM: 4800,
        microphysicsRegime: 'warm_coalescence' as const,
        rh850Pct: 84,
        rh700Pct: 73,
        lapseRate850To700C: 5.5,
        upwindAdvectionSignal: 0,
        rainEtaMinutes: null,
        mathSummary: 'Test',
      },
    };

    const kalmanOnlyStats: LocalVerificationStats = {
      totalReports: 6,
      brierScore: 0.399,
      hitCount: 1,
      falseAlarmCount: 0,
      missCount: 3,
      correctDryCount: 2,
      biasOffsetPct: 10,
      recentReport: null,
    };

    // Even if raw verdict were DRY with 6% + 10% Kalman = 16% and 43% CSGD drizzle:
    // MUST NEVER display "CONFIRMED DRY" or "Low rain risk (6%)"!
    const eff1 = applyLocalGroundTruthToHour({
      hour: baseHour,
      stats: kalmanOnlyStats,
      costLossProfile: 'strict',
      radarCoverageActive: false,
      nowMs,
    });
    expect(eff1.adjustedProbPct).toBe(16);
    expect(eff1.badgeLabel).not.toBe('CONFIRMED DRY');
    expect(eff1.badgeLabel).toBe('DRIZZLE RISK');
    expect(eff1.selectiveDecision.state).toBe('UNCERTAIN_ABSTAIN');
    expect(eff1.effectiveReason).toContain('16%');

    // Fresh mPING "Rain" report 3 minutes ago IMMEDIATELY overrides current hour to RAINING NOW!
    const liveRainStats: LocalVerificationStats = {
      ...kalmanOnlyStats,
      recentReport: {
        id: 'rep-1',
        timestampMs: nowMs - 3 * 60_000,
        lat: -6.205,
        lon: 107.005,
        locationName: 'Bekasi Utara',
        issuedProbPct: 16,
        issuedMm: 0.1,
        issuedVerdict: 'DRY',
        observed: 'rain',
      },
    };
    const effLive = applyLocalGroundTruthToHour({
      hour: baseHour,
      stats: liveRainStats,
      costLossProfile: 'strict',
      radarCoverageActive: false,
      nowMs,
    });
    expect(effLive.liveCheckInActive).toBe(true);
    expect(effLive.effectiveVerdict).toBe('WILL_RAIN');
    expect(effLive.badgeLabel).toBe('RAINING NOW');
    expect(effLive.adjustedProbPct).toBeGreaterThanOrEqual(90);
    expect(effLive.selectiveDecision.state).toBe('DEFINITE_RAIN');

    // Truly bone-dry clear hour STILL earns CONFIRMED DRY
    const clearHour = {
      ...baseHour,
      consensusRainProb: 2,
      dewSpreadC: 8.5,
      cloudCover: 15,
      cloudLowMidPct: 10,
      csgd: {
        dryProbPct: 99,
        drizzleOnsetProbPct: 1,
        measurableRainProbPct: 0,
        heavyRainProbPct: 0,
        shapeK: 0.5,
        scaleTheta: 0.2,
        shiftDelta: 1.5,
      },
      kinematics: { ...baseHour.kinematics, cloudBaseLclM: 1200 },
    };
    const effDry = applyLocalGroundTruthToHour({
      hour: clearHour,
      stats: {
        totalReports: 0,
        brierScore: null,
        hitCount: 0,
        falseAlarmCount: 0,
        missCount: 0,
        correctDryCount: 0,
        biasOffsetPct: 0,
        recentReport: null,
      },
      costLossProfile: 'strict',
      radarCoverageActive: true,
      nowMs,
    });
    expect(effDry.selectiveDecision.state).toBe('DEFINITE_DRY');
    expect(effDry.badgeLabel).toBe('CONFIRMED DRY');
  });

  it('does NOT cirrus-veto live upwind WIHH -RA rain in Bekasi Utara when NWP underreports low/mid clouds (23%)', () => {
    const nowMs = Date.now();
    const nowHourIso = new Date(Math.floor(nowMs / 3600_000) * 3600_000).toISOString().slice(0, 16);
    const times = makeHourlyTimes(192, nowHourIso);
    const models = ['ecmwf_ifs', 'icon_seamless', 'gfs_seamless', 'ukmo_seamless'];
    const hourlyData: { time: string[]; [key: string]: (number | null)[] | string[] } = { time: times };

    for (const m of models) {
      hourlyData[`temperature_2m_${m}`] = times.map(() => 26.8);
      hourlyData[`dew_point_2m_${m}`] = times.map(() => 24.1);
      hourlyData[`relative_humidity_2m_${m}`] = times.map(() => 85);
      hourlyData[`cloud_cover_${m}`] = times.map(() => 88);
      hourlyData[`cloud_cover_low_${m}`] = times.map(() => 12); // NWP underreports low+mid = 23% < 30%
      hourlyData[`cloud_cover_mid_${m}`] = times.map(() => 11);
      hourlyData[`precipitation_${m}`] = times.map(() => 0.05);
      hourlyData[`rain_${m}`] = times.map(() => 0.05);
      hourlyData[`showers_${m}`] = times.map(() => 0);
      hourlyData[`weather_code_${m}`] = times.map(() => 3);
    }

    const ensHourly: { time: string[]; [key: string]: (number | null)[] | string[] } = { time: times };
    for (let k = 1; k <= 50; k++) {
      ensHourly[`precipitation_member${String(k).padStart(2, '0')}_ecmwf`] = times.map(() =>
        k <= 7 ? 0.35 : k <= 18 ? 0.08 : 0
      );
    }

    const wihhUpwindRain = parseMetarObservation(
      {
        icaoId: 'WIHH',
        name: 'Jakarta/Perdanakusum, JK, ID',
        obsTime: Math.floor(nowMs / 1000) - 300,
        rawOb: 'METAR WIHH 280000Z 24006KT 9999 -RA FEW020 26/25 Q1012 NOSIG',
        temp: 26,
        dewp: 25,
      },
      14.4,
      nowMs,
      241
    );

    const fused = fuseWeatherSources(
      {
        multiModel: { latitude: -6.205, longitude: 107.005, timezone: 'UTC', utc_offset_seconds: 0, hourly: hourlyData },
        ensemble: { utc_offset_seconds: 0, hourly: ensHourly },
        currentAndNowcast: null,
        airQuality: null,
        metNorway: null,
        bmkg: null,
        usNws: null,
        sevenTimer: null,
        rainViewer: null,
        radarNowcast: unavailableRadarTelemetry(),
        spatialRing: null,
        upperAir: {
          latitude: -6.205,
          longitude: 107.005,
          timezone: 'UTC',
          utc_offset_seconds: 0,
          hourly: {
            time: times,
            wind_speed_850hPa_gfs_seamless: times.map(() => 28),
            wind_direction_850hPa_gfs_seamless: times.map(() => 270),
            wind_speed_700hPa_gfs_seamless: times.map(() => 28),
            wind_direction_700hPa_gfs_seamless: times.map(() => 270),
            relative_humidity_850hPa_gfs_seamless: times.map(() => 82),
            relative_humidity_700hPa_gfs_seamless: times.map(() => 69),
            temperature_850hPa_gfs_seamless: times.map(() => 18),
            temperature_700hPa_gfs_seamless: times.map(() => 10),
          },
        },
        backupObservations: { ...emptyBackupObservations(true), metar: wihhUpwindRain },
        previousRuns: null,
        backtestPeriodLabel: 'Bekasi 07:00 live WIHH -RA regression',
      },
      { name: 'Kecamatan Bekasi Utara, Bekasi', admin1: 'Jawa Barat', country: 'Indonesia', latitude: -6.205, longitude: 107.005 }
    );

    const hNow = fused.hourly[0];
    expect(hNow.judgementGates.some((g) => g.id === 'physics' && g.status === 'veto')).toBe(false);
    expect(hNow.rainVerdict).toBe('RAIN_WATCH');
    expect(hNow.consensusRainProb).toBeGreaterThanOrEqual(40);
    expect(hNow.consensusRainProb).toBeLessThanOrEqual(52);
    expect(hNow.selectiveVerdict).toBe('UNCERTAIN_ABSTAIN');
    expect(hNow.judgementReason).toContain('WIHH');
  });
});
