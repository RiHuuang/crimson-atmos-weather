import { describe, it, expect } from 'vitest';
import {
  calibrateSkillsAndThreshold,
  computeModelRainSignal,
  fuseWeatherSources,
  localIsoToEpochHour,
} from '../fusionEngine.js';
import type { ArchivePayload, OpenMeteoMultiModelPayload, RawUpstreamBundle } from '../upstreams.js';

describe('fusionEngine mathematical helpers', () => {
  it('aligns local ISO timestamps accurately across UTC offsets', () => {
    // 2026-12-21T17:00 in Jakarta (UTC+7 = 25200s) == 2026-12-21T10:00 UTC
    const jktHour = localIsoToEpochHour('2026-12-21T17:00', 7 * 3600);
    const utcHour = localIsoToEpochHour('2026-12-21T10:00', 0);
    expect(jktHour).toBe(utcHour);

    // 2026-12-21T12:00 in New York (UTC-5 = -18000s) == 2026-12-21T17:00 UTC
    const nycHour = localIsoToEpochHour('2026-12-21T12:00', -5 * 3600);
    const utc17 = localIsoToEpochHour('2026-12-21T17:00', 0);
    expect(nycHour).toBe(utc17);
  });

  it('suppresses phantom light drizzle while capturing confident rainfall', () => {
    const phantom = computeModelRainSignal(0, 0.03, 0, 3, null);
    expect(phantom).not.toBeNull();
    expect(phantom!).toBeLessThan(0.1);

    const storm = computeModelRainSignal(0.8, 3.2, 1.5, 95, null);
    expect(storm).not.toBeNull();
    expect(storm!).toBeGreaterThan(0.85);

    // Null explicit probability (like JMA/AIFS/CMA) should still yield valid signal
    const jmaSignal = computeModelRainSignal(0, 1.8, 0.4, 61, null);
    expect(jmaSignal).not.toBeNull();
    expect(jmaSignal!).toBeGreaterThan(0.8);
  });

  it('calibrates skill weights & achieves >80% accuracy on historical fixture', () => {
    const hours = 120;
    const times: string[] = [];
    const obsTemp: number[] = [];
    const obsPrecip: number[] = [];
    const goodTemp: number[] = [];
    const goodPrecip: number[] = [];
    const noisyTemp: number[] = [];
    const noisyPrecip: number[] = [];

    const startMs = Date.UTC(2026, 11, 14, 0, 0);
    for (let i = 0; i < hours; i++) {
      const iso = new Date(startMs + i * 3600_000).toISOString().slice(0, 16);
      times.push(iso);
      const isRain = i % 10 === 5 || i % 10 === 6;
      obsTemp.push(27);
      obsPrecip.push(isRain ? 2.4 : 0);

      goodTemp.push(27.2);
      goodPrecip.push(isRain ? 2.1 : 0.02);

      noisyTemp.push(31.5);
      noisyPrecip.push(isRain ? 0.05 : 1.5);
    }

    const archive: ArchivePayload = {
      hourly: { time: times, temperature_2m: obsTemp, precipitation: obsPrecip },
    };
    const historicalForecast: OpenMeteoMultiModelPayload = {
      latitude: -6.2,
      longitude: 106.8,
      timezone: 'UTC',
      utc_offset_seconds: 0,
      hourly: {
        time: times,
        temperature_2m_ecmwf_ifs025: goodTemp,
        precipitation_ecmwf_ifs025: goodPrecip,
        precipitation_probability_ecmwf_ifs025: times.map((_, i) => (i % 10 === 5 || i % 10 === 6 ? 90 : 5)),
        temperature_2m_ecmwf_aifs025_single: goodTemp,
        precipitation_ecmwf_aifs025_single: goodPrecip,
        temperature_2m_cma_grapes_global: noisyTemp,
        precipitation_cma_grapes_global: noisyPrecip,
      },
    };

    const res = calibrateSkillsAndThreshold(archive, historicalForecast, '2026-12-14 to 2026-12-19');
    expect(res.summary.isCalibratedFromArchive).toBe(true);
    expect(res.summary.overallAccuracyPct).toBeGreaterThan(80);
    expect(res.summary.rainCallPrecisionPct).toBeGreaterThanOrEqual(85);
    expect(res.weights.ecmwf_ifs025).toBeGreaterThan(res.weights.cma_grapes_global);
  });

  it('converts MET Norway m/s wind to km/h and handles partial horizons cleanly', () => {
    const startMs = Date.UTC(2026, 11, 21, 0, 0);
    const times = Array.from({ length: 168 }, (_, i) => {
      const dt = new Date(startMs + i * 3600_000);
      return dt.toISOString().slice(0, 16);
    });

    const raw: RawUpstreamBundle = {
      multiModel: {
        latitude: -6.2,
        longitude: 106.8,
        timezone: 'UTC',
        utc_offset_seconds: 0,
        hourly: {
          time: times,
          temperature_2m_ecmwf_ifs025: times.map(() => 28),
          precipitation_ecmwf_ifs025: times.map((_, i) => (i === 17 ? 3.5 : 0)),
          precipitation_probability_ecmwf_ifs025: times.map((_, i) => (i === 17 ? 95 : 5)),
          weather_code_ecmwf_ifs025: times.map((_, i) => (i === 17 ? 65 : 1)),
          relative_humidity_2m_ecmwf_ifs025: times.map(() => 85),
          cloud_cover_ecmwf_ifs025: times.map(() => 80),
          wind_speed_10m_ecmwf_ifs025: times.map(() => 18),
          // JMA lacks precipitation_probability
          temperature_2m_jma_seamless: times.map(() => 27.5),
          precipitation_jma_seamless: times.map((_, i) => (i === 17 ? 2.8 : 0)),
          weather_code_jma_seamless: times.map((_, i) => (i === 17 ? 63 : 2)),
          // Meteofrance drops off after 48h
          temperature_2m_meteofrance_seamless: times.map((_, i) => (i < 48 ? 28.2 : null)),
          precipitation_meteofrance_seamless: times.map((_, i) => (i < 48 ? (i === 17 ? 3.0 : 0) : null)),
        },
      },
      ensemble: null,
      currentAndNowcast: null,
      airQuality: null,
      metNorway: {
        properties: {
          timeseries: [
            {
              time: `${times[17]}:00Z`,
              data: {
                instant: {
                  details: {
                    air_temperature: 26.8,
                    wind_speed: 5.0, // 5.0 m/s -> 18.0 km/h
                    relative_humidity: 90,
                  },
                },
                next_1_hours: {
                  summary: { symbol_code: 'heavyrain' },
                  details: { precipitation_amount: 4.2 },
                },
              },
            },
          ],
        },
      },
      sevenTimer: null,
      rainViewer: null,
      historicalArchive: null,
      historicalForecast: null,
      backtestPeriodLabel: 'Unit fixture',
    };

    const fused = fuseWeatherSources(raw, {
      name: 'Jakarta',
      country: 'Indonesia',
      latitude: -6.2,
      longitude: 106.8,
    });

    expect(fused.daily.length).toBe(7);
    expect(fused.hourly.length).toBe(168);

    const h17 = fused.hourly[17];
    expect(h17.hourLabel).toBe('17:00');
    expect(h17.rainVerdict).toBe('WILL_RAIN');
    expect(h17.windKmh).toBeCloseTo(18.0, 1);

    // Horizon past 48h still computes valid temperature without NaN
    expect(Number.isFinite(fused.hourly[120].tempC)).toBe(true);
    expect(fused.hourly[120].rainVerdict).toBe('DRY');
  });

  it('uses KNMI seamless as a CORS-safe substitute when 7Timer is unavailable', () => {
    const startMs = Date.UTC(2026, 11, 21, 0, 0);
    const times = Array.from({ length: 168 }, (_, i) => new Date(startMs + i * 3600_000).toISOString().slice(0, 16));
    const raw: RawUpstreamBundle = {
      multiModel: {
        latitude: 51.5,
        longitude: -0.1,
        timezone: 'UTC',
        utc_offset_seconds: 0,
        hourly: {
          time: times,
          temperature_2m_ecmwf_ifs025: times.map(() => 10),
          precipitation_ecmwf_ifs025: times.map((_, i) => (i === 17 ? 2.5 : 0)),
          temperature_2m_knmi_seamless: times.map(() => 10.4),
          precipitation_knmi_seamless: times.map((_, i) => (i === 17 ? 2.1 : 0)),
          weather_code_knmi_seamless: times.map((_, i) => (i === 17 ? 61 : 2)),
        },
      },
      ensemble: null,
      currentAndNowcast: null,
      airQuality: null,
      metNorway: null,
      sevenTimer: null,
      rainViewer: null,
      historicalArchive: null,
      historicalForecast: null,
      backtestPeriodLabel: 'CORS substitute fixture',
    };
    const fused = fuseWeatherSources(raw, {
      name: 'London',
      country: 'UK',
      latitude: 51.5,
      longitude: -0.1,
    });
    const knmiAudit = fused.sourcesAudit.find((s) => s.id === 'knmi_seamless');
    expect(knmiAudit).toBeDefined();
    expect(knmiAudit?.status).toBe('online');
    expect(fused.hourly[17].perSourceBreakdown.some((b) => b.sourceId === 'knmi_seamless')).toBe(true);
  });
});
