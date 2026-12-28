import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Activity,
  ArrowLeft,
  LayoutGrid,
  Loader2,
  MapPin,
  Navigation,
  Palette,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  X,
} from 'lucide-react';
import {
  WEST_JAVA_PRESET_CITIES,
} from './constants/westJava';
import {
  acquirePreciseLocation,
  detectIpLocationClient,
  getFusedWeather,
  getSavedPreciseLocation,
  searchCitiesClient,
} from './lib/weatherService';
import {
  getLocalVerificationStats,
  type LocalVerificationStats,
} from './lib/groundTruthKalman';
import { MobileDownloadModal } from './components/widgets/MobileDownloadModal';
import type {
  CostLossProfile,
  DailyConsensusPoint,
  FusedWeatherResponse,
  GeocodeResult,
  HourlyConsensusPoint,
} from './types/weather';
import {
  EASE_IN_ACCEL,
  EASE_OUT_EXPO,
  MAROON_THEMES,
  TACTILE_SPRING,
  type MaroonThemeId,
  type MotionFeelId,
} from './lib/motionPresets';
import { HeroWeatherWidget } from './components/widgets/HeroWeatherWidget';
import { PinpointRainClockWidget } from './components/widgets/PinpointRainClockWidget';
import { SevenDayForecastWidget } from './components/widgets/SevenDayForecastWidget';
import { SourceConsensusAuditWidget } from './components/widgets/SourceConsensusAuditWidget';
import { LiveRadarWidget } from './components/widgets/LiveRadarWidget';
import { WindCompassWidget } from './components/widgets/WindCompassWidget';
import { AirQualityUvWidget } from './components/widgets/AirQualityUvWidget';
import { AtmosphereMetricsWidget } from './components/widgets/AtmosphereMetricsWidget';
import { SunHorizonWidget } from './components/widgets/SunHorizonWidget';
import { CloudMotionPhysicsWidget } from './components/widgets/CloudMotionPhysicsWidget';
import {
  StandaloneWidgetCard,
  WidgetStudioShowcase,
  type StandaloneWidgetKind,
} from './components/widgets/WidgetStudioShowcase';
import { FullSourceAuditPanel } from './components/widgets/FullSourceAuditPanel';

type ActiveTab = 'dashboard' | 'studio' | 'audit';
type ExpandedWidgetId =
  | null
  | 'hero'
  | 'rainClock'
  | 'sevenDay'
  | 'audit'
  | 'radar'
  | 'physics'
  | 'wind'
  | 'aqi'
  | 'atmo'
  | 'sun';

const PRESET_CITIES: GeocodeResult[] = WEST_JAVA_PRESET_CITIES;

// Content-first defaults: keep heavy backend telemetry (physics & model audit) out of the main forecast view
const DEFAULT_VISIBLE_WIDGETS: Record<string, boolean> = {
  hero: true,
  rainClock: true,
  sevenDay: true,
  radar: true,
  wind: true,
  aqi: true,
  atmo: true,
  sun: true,
  audit: false,
  physics: false,
};

function readInitialQueryParams() {
  if (typeof window === 'undefined') {
    return { widget: null as StandaloneWidgetKind | null, lat: null, lon: null, name: null, country: null, theme: null };
  }
  const sp = new URLSearchParams(window.location.search);
  const w = sp.get('widget');
  const validWidget: StandaloneWidgetKind | null =
    w === 'square' || w === 'rain-pill' || w === 'duo' || w === 'week' ? w : null;
  const latRaw = sp.get('lat');
  const lonRaw = sp.get('lon');
  const themeRaw = sp.get('theme');
  const validTheme: MaroonThemeId | null =
    themeRaw === 'royal' || themeRaw === 'obsidian' || themeRaw === 'bordeaux' ? themeRaw : null;

  return {
    widget: validWidget,
    lat: latRaw != null && Number.isFinite(Number(latRaw)) ? Number(latRaw) : null,
    lon: lonRaw != null && Number.isFinite(Number(lonRaw)) ? Number(lonRaw) : null,
    name: sp.get('name'),
    country: sp.get('country'),
    theme: validTheme,
  };
}

export default function App() {
  const initialParams = useMemo(() => readInitialQueryParams(), []);
  const settingsPopoverId = useId();
  const settingsPopoverRef = useRef<HTMLDivElement | null>(null);
  const [fallbackMenuOpen, setFallbackMenuOpen] = useState(false);

  const [themeId, setThemeId] = useState<MaroonThemeId>(() => {
    if (initialParams.theme) return initialParams.theme;
    const saved = localStorage.getItem('crimson-theme');
    return saved === 'obsidian' || saved === 'bordeaux' ? saved : 'royal';
  });
  const [motionFeel, setMotionFeel] = useState<MotionFeelId>(() => {
    const saved = localStorage.getItem('crimson-motion');
    return saved === 'spring' || saved === 'ease-in-out' || saved === 'back-out' ? saved : 'ease-out';
  });
  const [tempUnit, setTempUnit] = useState<'C' | 'F'>(() =>
    localStorage.getItem('crimson-unit') === 'F' ? 'F' : 'C'
  );
  const [windUnit, setWindUnit] = useState<'kmh' | 'mph'>(() =>
    localStorage.getItem('crimson-wind') === 'mph' ? 'mph' : 'kmh'
  );
  const [costLossProfile, setCostLossProfile] = useState<CostLossProfile>(() => {
    const saved = localStorage.getItem('crimson-cost-loss');
    return saved === 'strict' || saved === 'outdoor' ? saved : 'commute';
  });
  const [visibleWidgets, setVisibleWidgets] = useState<Record<string, boolean>>(() => {
    try {
      const saved = localStorage.getItem('crimson-visible-widgets-v2');
      return saved ? { ...DEFAULT_VISIBLE_WIDGETS, ...JSON.parse(saved) } : DEFAULT_VISIBLE_WIDGETS;
    } catch {
      return DEFAULT_VISIBLE_WIDGETS;
    }
  });

  const [activeTab, setActiveTab] = useState<ActiveTab>('dashboard');
  const [weather, setWeather] = useState<FusedWeatherResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [selectedCity, setSelectedCity] = useState<GeocodeResult>(() => {
    if (initialParams.lat != null && initialParams.lon != null) {
      return {
        name: initialParams.name || 'Location',
        country: initialParams.country || '',
        latitude: initialParams.lat,
        longitude: initialParams.lon,
      };
    }
    return PRESET_CITIES[0];
  });

  const [selectedDate, setSelectedDate] = useState<string>('');
  const [selectedEpochMs, setSelectedEpochMs] = useState<number>(0);
  const [expandedWidget, setExpandedWidget] = useState<ExpandedWidgetId>(null);
  const [downloadModalOpen, setDownloadModalOpen] = useState(false);
  const [localStats, setLocalStats] = useState<LocalVerificationStats>(() =>
    getLocalVerificationStats(selectedCity.latitude, selectedCity.longitude)
  );
  const [installPromptEvent, setInstallPromptEvent] = useState<
    (Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> }) | null
  >(null);

  useEffect(() => {
    const lat = weather?.location.latitude ?? selectedCity.latitude;
    const lon = weather?.location.longitude ?? selectedCity.longitude;
    setLocalStats(getLocalVerificationStats(lat, lon));
  }, [weather?.location.latitude, weather?.location.longitude, selectedCity.latitude, selectedCity.longitude]);

  useEffect(() => {
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPromptEvent(
        e as Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> }
      );
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    return () => window.removeEventListener('beforeinstallprompt', onBeforeInstall);
  }, []);

  // Search state
  const [query, setQuery] = useState('');
  const [searchResults, setSearchResults] = useState<GeocodeResult[]>([]);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searching, setSearching] = useState(false);
  const searchBoxRef = useRef<HTMLElement | null>(null);
  const userPickedCityRef = useRef(false);
  const [locatingGps, setLocatingGps] = useState(false);

  useEffect(() => {
    document.documentElement.setAttribute('data-maroon-theme', themeId);
    localStorage.setItem('crimson-theme', themeId);
  }, [themeId]);

  useEffect(() => {
    if (initialParams.widget) {
      document.body.classList.add('widget-popout-mode');
    } else {
      document.body.classList.remove('widget-popout-mode');
    }
  }, [initialParams.widget]);

  useEffect(() => {
    localStorage.setItem('crimson-motion', motionFeel);
  }, [motionFeel]);

  useEffect(() => {
    localStorage.setItem('crimson-unit', tempUnit);
  }, [tempUnit]);

  useEffect(() => {
    localStorage.setItem('crimson-wind', windUnit);
  }, [windUnit]);

  useEffect(() => {
    localStorage.setItem('crimson-cost-loss', costLossProfile);
  }, [costLossProfile]);

  useEffect(() => {
    localStorage.setItem('crimson-visible-widgets-v2', JSON.stringify(visibleWidgets));
  }, [visibleWidgets]);

  const fetchWeather = useCallback(async (city: GeocodeResult, forceRefresh = false) => {
    if (forceRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const data = await getFusedWeather(city, forceRefresh);
      setWeather(data);

      const defaultDate = data.nextRainAlert.targetDateKey || data.daily[0]?.date || '';
      setSelectedDate(defaultDate);

      if (data.nextRainAlert.targetEpochMs) {
        setSelectedEpochMs(data.nextRainAlert.targetEpochMs);
      } else {
        const eighteen = data.hourly.find((h) => h.dateKey === defaultDate && h.hourLabel === '18:00');
        setSelectedEpochMs(eighteen?.epochMs ?? data.hourly[0]?.epochMs ?? 0);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load multi-source forecast');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  // Bootstrap quickly from saved precise GPS or IP location, then automatically upgrade to live precise GPS
  useEffect(() => {
    let active = true;
    const bootstrap = async () => {
      if (initialParams.lat != null && initialParams.lon != null) {
        await fetchWeather(selectedCity);
        return;
      }

      const savedGps = getSavedPreciseLocation();
      if (savedGps) {
        setSelectedCity(savedGps);
        await fetchWeather(savedGps);
      } else {
        const detected = await detectIpLocationClient();
        if (active && !userPickedCityRef.current) {
          setSelectedCity(detected);
          await fetchWeather(detected);
        }
      }

      // Auto-request high-accuracy GPS in the background and switch seamlessly if user hasn't picked a city
      if (!active || userPickedCityRef.current) return;
      setLocatingGps(true);
      const gpsLoc = await acquirePreciseLocation({ forceFresh: false });
      if (active) {
        setLocatingGps(false);
        if (gpsLoc && !userPickedCityRef.current) {
          setSelectedCity(gpsLoc);
          await fetchWeather(gpsLoc, false);
        }
      }
    };
    bootstrap();
    return () => {
      active = false;
    };
  }, []);

  // Auto-refresh every 10 min for standalone floating widget popout
  useEffect(() => {
    if (!initialParams.widget) return;
    const id = setInterval(() => fetchWeather(selectedCity, false), 10 * 60_000);
    return () => clearInterval(id);
  }, [initialParams.widget, selectedCity, fetchWeather]);

  // Debounced city search
  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setSearchResults([]);
      return;
    }
    const timer = setTimeout(async () => {
      setSearching(true);
      const results = await searchCitiesClient(trimmed);
      setSearchResults(results);
      setSearching(false);
    }, 280);
    return () => clearTimeout(timer);
  }, [query]);

  // Close search dropdown on outside click & Escape key for modal
  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(e.target as Node)) {
        setSearchOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setExpandedWidget(null);
        setSearchOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  const handleChooseCity = (city: GeocodeResult) => {
    userPickedCityRef.current = true;
    const manualCity: GeocodeResult = { ...city, source: city.source ?? 'manual' };
    setSelectedCity(manualCity);
    setQuery('');
    setSearchOpen(false);
    fetchWeather(manualCity, false);
  };

  const handleUseMyLocation = async () => {
    userPickedCityRef.current = false;
    setLocatingGps(true);
    setRefreshing(true);
    const gpsLoc = await acquirePreciseLocation({ forceFresh: true });
    setLocatingGps(false);
    if (gpsLoc) {
      setSelectedCity(gpsLoc);
      await fetchWeather(gpsLoc, true);
      return;
    }
    // Fallback to IP location if GPS is blocked or unavailable
    const fallbackLoc = await detectIpLocationClient();
    setSelectedCity(fallbackLoc);
    await fetchWeather(fallbackLoc, false);
  };

  const handleSelectDay = (day: DailyConsensusPoint) => {
    setSelectedDate(day.date);
    setSelectedEpochMs(day.peakRainEpochMs);
  };

  const handleSelectHour = (pt: HourlyConsensusPoint) => {
    setSelectedDate(pt.dateKey);
    setSelectedEpochMs(pt.epochMs);
  };

  const handleJumpToAlertHour = () => {
    if (!weather) return;
    if (weather.nextRainAlert.targetDateKey && weather.nextRainAlert.targetEpochMs) {
      setSelectedDate(weather.nextRainAlert.targetDateKey);
      setSelectedEpochMs(weather.nextRainAlert.targetEpochMs);
    }
    setExpandedWidget('rainClock');
  };

  const cycleTheme = () => {
    const idx = MAROON_THEMES.findIndex((t) => t.id === themeId);
    setThemeId(MAROON_THEMES[(idx + 1) % MAROON_THEMES.length].id);
  };

  const toggleWidgetVisibility = (id: string) => {
    setVisibleWidgets((prev) => ({ ...prev, [id]: prev[id] === false }));
  };

  const closeSettingsPopover = () => {
    const el = settingsPopoverRef.current as (HTMLDivElement & { hidePopover?: () => void }) | null;
    if (el && typeof el.hidePopover === 'function') {
      try {
        el.hidePopover();
      } catch {
        // Already closed
      }
    }
    setFallbackMenuOpen(false);
  };

  const toggleSettingsPopover = () => {
    const el = settingsPopoverRef.current as (HTMLDivElement & { togglePopover?: () => void }) | null;
    if (el && typeof el.togglePopover === 'function') {
      el.togglePopover();
    } else {
      setFallbackMenuOpen((prev) => !prev);
    }
  };

  const supportsNativePopover =
    typeof HTMLElement !== 'undefined' && Object.hasOwn(HTMLElement.prototype, 'popover');

  // Standalone Floating Mini-Widget Popout Route (?widget=square|rain-pill|duo|week)
  if (initialParams.widget) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0D0407] p-4">
        {weather ? (
          <StandaloneWidgetCard
            kind={initialParams.widget}
            data={weather}
            tempUnit={tempUnit}
            motionFeel={motionFeel}
          />
        ) : (
          <div className="maroon-glass flex items-center gap-3 rounded-3xl px-6 py-4 text-sm text-[var(--text-secondary)]">
            <Loader2 className="h-4 w-4 animate-spin text-[var(--accent-warm)]" aria-hidden="true" />
            Loading forecast…
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="bg-grain relative min-h-screen pb-14">
      <div className="relative z-10 mx-auto flex max-w-[1280px] flex-col gap-4 px-4 pt-[max(0.75rem,env(safe-area-inset-top,0px))] sm:px-6 lg:px-8">
        {/* Compact Single-Row Scroll-Aware Header (expands Search full-width on mobile when active) */}
        <header
          className={`crimson-top-bar maroon-glass sticky top-[calc(env(safe-area-inset-top,0px)+0.5rem)] z-40 flex items-center justify-between gap-2 rounded-2xl px-2.5 py-2 sm:px-3 ${
            searchOpen ? 'max-sm:bg-[#17060b] max-sm:backdrop-blur-none' : ''
          }`}
        >
          {/* Brand (hidden on mobile while typing in search to give full width) */}
          <button
            type="button"
            onClick={() => setActiveTab('dashboard')}
            className={`flex shrink-0 items-center gap-2 rounded-xl pr-1 text-left cursor-pointer ${
              searchOpen ? 'hidden sm:flex' : ''
            }`}
            aria-label="Crimson Atmos home"
          >
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-[#D9385A] via-[#800020] to-[#3B0614] shadow-[0_6px_16px_rgba(217,56,90,0.4)]">
              <Sparkles className="h-4 w-4 text-[#FFF3EE]" aria-hidden="true" />
            </div>
            <div className="hidden md:block leading-tight">
              <div className="font-display text-sm font-bold tracking-tight text-[var(--text-primary)]">
                Crimson Atmos
              </div>
              <div className="text-[10px] font-medium text-[var(--accent-warm)]">
                Rain Forecast
              </div>
            </div>
          </button>

          {/* Semantic City Search */}
          <search
            ref={searchBoxRef}
            className={`relative flex-1 min-w-0 ${searchOpen ? 'flex items-center gap-2 sm:block sm:max-w-[420px]' : 'max-w-[420px]'}`}
          >
            <div className="search-pill flex min-h-[42px] flex-1 items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[#14040A]/90 px-3 transition-colors">
              <Search className="h-4 w-4 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
              <label htmlFor="city-search-input" className="sr-only">
                Search city
              </label>
              <input
                id="city-search-input"
                type="search"
                inputMode="search"
                enterKeyHint="search"
                autoComplete="off"
                value={query}
                onFocus={() => setSearchOpen(true)}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setSearchOpen(true);
                }}
                placeholder="Search city…"
                className="search-input w-full min-w-0 bg-transparent text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none sm:text-xs"
              />
              {searching && (
                <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[var(--accent-warm)]" aria-hidden="true" />
              )}
              {query && !searching && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery('');
                    document.getElementById('city-search-input')?.focus();
                  }}
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white/10 text-[var(--text-primary)] hover:bg-white/20 cursor-pointer"
                  aria-label="Clear search"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </div>

            {searchOpen && (
              <button
                type="button"
                onClick={() => {
                  setSearchOpen(false);
                  (document.activeElement as HTMLElement | null)?.blur?.();
                }}
                className="shrink-0 rounded-xl px-2.5 py-2 text-xs font-semibold text-[var(--accent-warm)] hover:text-[var(--text-primary)] cursor-pointer sm:hidden"
              >
                Cancel
              </button>
            )}

            <AnimatePresence>
              {searchOpen && (
                <>
                  {/* Dark backdrop scrim on mobile so background text never bleeds through */}
                  <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.16 }}
                    onClick={() => setSearchOpen(false)}
                    className="fixed inset-0 z-40 bg-black/65 sm:hidden"
                    aria-hidden="true"
                  />

                  <motion.div
                    initial={{ opacity: 0, y: 6, scale: 0.99 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 4, scale: 0.99 }}
                    transition={{ duration: 0.18, ease: EASE_OUT_EXPO }}
                    className="maroon-surface-solid fixed left-3 right-3 top-[calc(env(safe-area-inset-top,0px)+4.65rem)] z-50 max-h-[46dvh] overflow-y-auto overscroll-contain rounded-2xl p-2 sm:absolute sm:left-0 sm:right-0 sm:top-13 sm:max-h-[380px]"
                  >
                    <div className="sticky -top-2 z-10 -mx-2 -mt-2 mb-1 flex items-center justify-between border-b border-white/[0.08] bg-[#17060b] px-3.5 py-2 text-[10px] font-bold uppercase tracking-wider text-[var(--accent-warm)]">
                      <span>{query.trim().length < 2 ? 'Quick Cities' : 'Search Results'}</span>
                      {query.trim().length >= 2 && !searching && (
                        <span className="font-mono-num text-[var(--text-muted)]">
                          {searchResults.length} found
                        </span>
                      )}
                    </div>

                    {query.trim().length >= 2 && searching && searchResults.length === 0 ? (
                      <div className="flex items-center justify-center gap-2 px-3 py-6 text-xs text-[var(--text-secondary)]">
                        <Loader2 className="h-4 w-4 animate-spin text-[var(--accent-warm)]" aria-hidden="true" />
                        Searching places…
                      </div>
                    ) : query.trim().length >= 2 && !searching && searchResults.length === 0 ? (
                      <div className="px-3 py-6 text-center text-xs text-[var(--text-secondary)]">
                        No matching city found for “{query.trim()}”.
                      </div>
                    ) : (
                      <div className="flex flex-col gap-0.5">
                        {(query.trim().length < 2 ? PRESET_CITIES : searchResults).map((city) => (
                          <button
                            key={`${city.name}-${city.latitude}-${city.longitude}`}
                            type="button"
                            onClick={() => handleChooseCity(city)}
                            className="flex min-h-[48px] w-full items-center gap-3 rounded-xl px-3 py-2 text-left transition-colors hover:bg-[var(--maroon-primary)]/70 active:bg-[var(--maroon-primary)] cursor-pointer"
                          >
                            <MapPin className="h-4 w-4 shrink-0 text-[var(--accent-warm)]" aria-hidden="true" />
                            <div className="min-w-0 flex-1">
                              <div className="truncate text-sm font-semibold text-[var(--text-primary)]">
                                {city.name}
                              </div>
                              <div className="truncate text-xs text-[var(--text-secondary)]">
                                {city.admin1 ? `${city.admin1}, ` : ''}
                                {city.country}
                              </div>
                            </div>
                          </button>
                        ))}
                      </div>
                    )}
                  </motion.div>
                </>
              )}
            </AnimatePresence>
          </search>

          {/* Compact Action Controls (hidden on mobile while typing in search) */}
          <div className={`flex shrink-0 items-center gap-1.5 ${searchOpen ? 'hidden sm:flex' : ''}`}>
            <button
              type="button"
              onClick={handleUseMyLocation}
              className={`maroon-chip inline-flex min-h-[40px] min-w-[40px] items-center justify-center gap-1.5 rounded-xl px-2.5 text-xs font-semibold cursor-pointer ${
                selectedCity.source === 'gps'
                  ? 'border-[#5EF2B6]/45 text-[#DFFCF0]'
                  : 'text-[var(--text-primary)]'
              }`}
              aria-label="Use my current location"
            >
              {locatingGps ? (
                <Loader2 className="h-4 w-4 animate-spin text-[var(--ok-mint)]" aria-hidden="true" />
              ) : (
                <Navigation
                  className={`h-4 w-4 ${
                    selectedCity.source === 'gps'
                      ? 'text-[var(--ok-mint)]'
                      : 'text-[var(--accent-warm)]'
                  }`}
                  aria-hidden="true"
                />
              )}
              <span className="hidden sm:inline text-[11px]">
                {locatingGps ? 'Locating…' : 'My Location'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => fetchWeather(selectedCity, true)}
              className="maroon-chip flex h-10 w-10 items-center justify-center rounded-xl text-[var(--text-primary)] cursor-pointer"
              aria-label="Refresh forecast"
            >
              <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin text-[var(--accent-warm)]' : ''}`} aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={supportsNativePopover ? undefined : toggleSettingsPopover}
              {...(supportsNativePopover ? ({ popovertarget: settingsPopoverId } as Record<string, string>) : {})}
              className="maroon-chip flex h-10 w-10 items-center justify-center rounded-xl text-[var(--text-primary)] cursor-pointer"
              aria-label="Settings and views"
              aria-haspopup="true"
            >
              <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </header>

        {/* Native Popover Settings & Secondary Controls Sheet (with Fallback) */}
        <div
          id={settingsPopoverId}
          ref={settingsPopoverRef}
          {...(supportsNativePopover ? ({ popover: 'auto' } as Record<string, string>) : {})}
          className={`crimson-popover ${!supportsNativePopover ? (fallbackMenuOpen ? 'fixed z-50 block' : 'hidden') : ''}`}
        >
          <div className="maroon-glass flex flex-col gap-3 rounded-2xl p-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-[var(--accent-warm)]">
                Settings &amp; Views
              </span>
              <button
                type="button"
                onClick={closeSettingsPopover}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                aria-label="Close settings"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {/* View Switcher */}
            <div className="flex flex-col gap-1">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                View
              </span>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { id: 'dashboard' as const, label: 'Forecast', icon: LayoutGrid },
                    { id: 'studio' as const, label: 'Widgets', icon: Sparkles },
                    { id: 'audit' as const, label: 'Technical', icon: Activity },
                  ]
                ).map(({ id, label, icon: Icon }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      setActiveTab(id);
                      closeSettingsPopover();
                    }}
                    className={`flex min-h-[38px] flex-col items-center justify-center gap-0.5 rounded-xl border px-2 py-1.5 text-[11px] font-semibold transition cursor-pointer ${
                      activeTab === id
                        ? 'border-[var(--border-strong)] bg-[var(--maroon-primary)] text-[#FFF3EE]'
                        : 'border-[var(--border-subtle)] bg-white/[0.03] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{label}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Units & Theme */}
            <div className="grid grid-cols-3 gap-1.5">
              <button
                type="button"
                onClick={() => setTempUnit((u) => (u === 'C' ? 'F' : 'C'))}
                className="maroon-chip min-h-[38px] rounded-xl font-mono-num text-xs font-bold text-[var(--text-primary)] cursor-pointer"
              >
                °{tempUnit}
              </button>
              <button
                type="button"
                onClick={() => setWindUnit((u) => (u === 'kmh' ? 'mph' : 'kmh'))}
                className="maroon-chip min-h-[38px] rounded-xl font-mono-num text-xs font-semibold text-[var(--text-secondary)] cursor-pointer"
              >
                {windUnit === 'mph' ? 'mph' : 'km/h'}
              </button>
              <button
                type="button"
                onClick={cycleTheme}
                className="maroon-chip inline-flex min-h-[38px] items-center justify-center gap-1 rounded-xl px-2 text-xs font-semibold text-[var(--accent-warm)] cursor-pointer"
              >
                <Palette className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Theme</span>
              </button>
            </div>

            {/* Rain Alert Sensitivity */}
            <div className="flex flex-col gap-1">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Rain alert sensitivity
              </span>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { id: 'strict' as const, label: 'High' },
                    { id: 'commute' as const, label: 'Balanced' },
                    { id: 'outdoor' as const, label: 'Early' },
                  ]
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setCostLossProfile(m.id)}
                    className={`min-h-[36px] rounded-xl border text-[11px] font-semibold transition cursor-pointer ${
                      costLossProfile === m.id
                        ? 'border-[var(--border-strong)] bg-[var(--maroon-primary)] text-[#FFF3EE]'
                        : 'border-[var(--border-subtle)] bg-white/[0.03] text-[var(--text-secondary)]'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Install App Button */}
            <button
              type="button"
              onClick={() => {
                closeSettingsPopover();
                setDownloadModalOpen(true);
              }}
              className="flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl border border-[var(--border-strong)] bg-gradient-to-r from-[#D9385A] to-[#800020] px-3 py-2 text-xs font-bold text-[#FFF3EE] cursor-pointer"
            >
              <Smartphone className="h-4 w-4" aria-hidden="true" />
              <span>Install Phone App / PWA</span>
            </button>
          </div>
        </div>

        {/* Swipeable Quick City Strip */}
        <div className="hour-scroller flex items-center gap-2 overflow-x-auto pb-1">
          {PRESET_CITIES.map((city) => {
            const active = selectedCity.name.toLowerCase() === city.name.toLowerCase();
            return (
              <button
                key={city.name}
                type="button"
                aria-pressed={active}
                onClick={() => handleChooseCity(city)}
                className={`hour-snap-item min-h-[34px] shrink-0 rounded-full border px-3.5 py-1 text-xs font-semibold transition-all cursor-pointer ${
                  active
                    ? 'border-[var(--border-strong)] bg-[var(--maroon-primary)]/80 text-[#FFF3EE]'
                    : 'border-[var(--border-subtle)] bg-[#19050B]/60 text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {city.name}
              </button>
            );
          })}
        </div>

        {/* Secondary View Back Bar */}
        {activeTab !== 'dashboard' && (
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setActiveTab('dashboard')}
              className="maroon-chip inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3 text-xs font-semibold text-[var(--text-primary)] cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Back to Forecast</span>
            </button>
            <span className="text-xs font-medium text-[var(--text-muted)]">
              {activeTab === 'audit' ? 'Technical Model Breakdown' : 'Widgets & Appearance'}
            </span>
          </div>
        )}

        {/* Error Banner */}
        {error && (
          <div className="rounded-2xl border border-[#D9385A]/50 bg-[#3B0A17]/80 px-4 py-3 text-xs text-[#FFD6DF]">
            {error} — tap refresh to try again.
          </div>
        )}

        {/* Loading Skeleton */}
        {loading && !weather && (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
            <div className="maroon-skeleton h-[280px] rounded-[28px] md:col-span-2" />
            <div className="maroon-skeleton h-[320px] rounded-[28px] md:col-span-2" />
            <div className="maroon-skeleton h-[340px] rounded-[28px] md:col-span-2" />
            <div className="maroon-skeleton h-[240px] rounded-[28px] md:col-span-2" />
          </div>
        )}

        {/* Main Content Views */}
        {weather && (
          <AnimatePresence mode="wait">
            {activeTab === 'dashboard' && (
              <motion.main
                key="tab-dashboard"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.28, ease: EASE_OUT_EXPO }}
                className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4"
              >
                {visibleWidgets.hero !== false && (
                  <HeroWeatherWidget
                    data={weather}
                    tempUnit={tempUnit}
                    motionFeel={motionFeel}
                    localStats={localStats}
                    onExpand={() => setExpandedWidget('hero')}
                    onJumpToAlertHour={handleJumpToAlertHour}
                  />
                )}

                {visibleWidgets.rainClock !== false && (
                  <PinpointRainClockWidget
                    data={weather}
                    selectedDate={selectedDate || weather.daily[0]?.date}
                    selectedEpochMs={selectedEpochMs}
                    onSelectHour={handleSelectHour}
                    tempUnit={tempUnit}
                    motionFeel={motionFeel}
                    costLossProfile={costLossProfile}
                    localStats={localStats}
                    onGroundTruthChange={setLocalStats}
                    onOpenAudit={() => setActiveTab('audit')}
                    onExpand={() => setExpandedWidget('rainClock')}
                  />
                )}

                {visibleWidgets.sevenDay !== false && (
                  <SevenDayForecastWidget
                    data={weather}
                    selectedDate={selectedDate || weather.daily[0]?.date}
                    onSelectDay={handleSelectDay}
                    tempUnit={tempUnit}
                    motionFeel={motionFeel}
                    onExpand={() => setExpandedWidget('sevenDay')}
                  />
                )}

                {visibleWidgets.radar !== false && (
                  <LiveRadarWidget
                    data={weather}
                    motionFeel={motionFeel}
                    onExpand={() => setExpandedWidget('radar')}
                    onSelectCity={handleChooseCity}
                  />
                )}

                {visibleWidgets.physics === true && (
                  <CloudMotionPhysicsWidget
                    data={weather}
                    selectedEpochMs={selectedEpochMs}
                    motionFeel={motionFeel}
                    costLossProfile={costLossProfile}
                    onExpand={() => setExpandedWidget('physics')}
                  />
                )}

                {visibleWidgets.audit === true && (
                  <SourceConsensusAuditWidget
                    data={weather}
                    motionFeel={motionFeel}
                    spanClass="md:col-span-2 lg:col-span-2"
                    onExpand={() => setExpandedWidget('audit')}
                    onOpenAuditTab={() => setActiveTab('audit')}
                  />
                )}

                {visibleWidgets.wind !== false && (
                  <WindCompassWidget
                    data={weather}
                    windUnit={windUnit}
                    motionFeel={motionFeel}
                    onExpand={() => setExpandedWidget('wind')}
                  />
                )}

                {visibleWidgets.aqi !== false && (
                  <AirQualityUvWidget
                    data={weather}
                    motionFeel={motionFeel}
                    onExpand={() => setExpandedWidget('aqi')}
                  />
                )}

                {visibleWidgets.atmo !== false && (
                  <AtmosphereMetricsWidget
                    data={weather}
                    tempUnit={tempUnit}
                    motionFeel={motionFeel}
                    onExpand={() => setExpandedWidget('atmo')}
                  />
                )}

                {visibleWidgets.sun !== false && (
                  <SunHorizonWidget
                    data={weather}
                    motionFeel={motionFeel}
                    onExpand={() => setExpandedWidget('sun')}
                  />
                )}
              </motion.main>
            )}

            {activeTab === 'studio' && (
              <WidgetStudioShowcase
                key="tab-studio"
                data={weather}
                tempUnit={tempUnit}
                themeId={themeId}
                onChangeTheme={setThemeId}
                motionFeel={motionFeel}
                onChangeMotionFeel={setMotionFeel}
                visibleWidgets={visibleWidgets}
                onToggleWidget={toggleWidgetVisibility}
              />
            )}

            {activeTab === 'audit' && (
              <FullSourceAuditPanel key="tab-audit" data={weather} tempUnit={tempUnit} />
            )}
          </AnimatePresence>
        )}

        {/* Minimal Footer */}
        <footer className="mt-2 flex flex-col gap-1 border-t border-[var(--border-subtle)] pt-4 text-[11px] text-[var(--text-muted)]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>Crimson Atmos v2.7 · Multi-source rain forecast</span>
            <span className="font-mono-num">
              {weather ? `Updated ${new Date(weather.fetchedAt).toLocaleTimeString()}` : ''}
            </span>
          </div>
          <span className="text-[10px] opacity-80">
            Forecasts complement official severe weather advisories from BMKG and local authorities.
          </span>
        </footer>
      </div>

      {/* Shared-Element Expanded Widget Modal */}
      <AnimatePresence>
        {expandedWidget && weather && (
          <motion.div
            key="modal-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.22, ease: EASE_IN_ACCEL }}
            onClick={() => setExpandedWidget(null)}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-md"
          >
            <motion.div
              key="modal-body"
              initial={{ opacity: 0, scale: 0.94, y: 18 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 12 }}
              transition={TACTILE_SPRING}
              onClick={(e) => e.stopPropagation()}
              className="relative max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-[32px] border border-[var(--border-strong)] bg-[#14040A]/95 p-4 shadow-2xl"
            >
              <button
                type="button"
                onClick={() => setExpandedWidget(null)}
                aria-label="Close expanded widget"
                className="absolute right-4 top-4 z-20 flex h-9 w-9 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[#250812]/90 text-[var(--text-primary)] hover:border-[var(--border-strong)] cursor-pointer"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>

              {expandedWidget === 'hero' && (
                <HeroWeatherWidget
                  data={weather}
                  tempUnit={tempUnit}
                  motionFeel={motionFeel}
                  localStats={localStats}
                  spanClass=""
                />
              )}
              {expandedWidget === 'rainClock' && (
                <PinpointRainClockWidget
                  data={weather}
                  selectedDate={selectedDate || weather.daily[0]?.date}
                  selectedEpochMs={selectedEpochMs}
                  onSelectHour={handleSelectHour}
                  tempUnit={tempUnit}
                  motionFeel={motionFeel}
                  costLossProfile={costLossProfile}
                  localStats={localStats}
                  onGroundTruthChange={setLocalStats}
                  onOpenAudit={() => {
                    setExpandedWidget(null);
                    setActiveTab('audit');
                  }}
                  spanClass=""
                />
              )}
              {expandedWidget === 'sevenDay' && (
                <SevenDayForecastWidget
                  data={weather}
                  selectedDate={selectedDate || weather.daily[0]?.date}
                  onSelectDay={handleSelectDay}
                  tempUnit={tempUnit}
                  motionFeel={motionFeel}
                  spanClass=""
                />
              )}
              {expandedWidget === 'audit' && (
                <FullSourceAuditPanel data={weather} tempUnit={tempUnit} />
              )}
              {expandedWidget === 'radar' && (
                <LiveRadarWidget
                  data={weather}
                  motionFeel={motionFeel}
                  spanClass=""
                  heightClass="h-[360px]"
                  onSelectCity={(city) => {
                    handleChooseCity(city);
                    setExpandedWidget(null);
                  }}
                />
              )}
              {expandedWidget === 'physics' && (
                <CloudMotionPhysicsWidget
                  data={weather}
                  selectedEpochMs={selectedEpochMs}
                  motionFeel={motionFeel}
                  costLossProfile={costLossProfile}
                  spanClass=""
                />
              )}
              {expandedWidget === 'wind' && (
                <WindCompassWidget data={weather} windUnit={windUnit} motionFeel={motionFeel} spanClass="" />
              )}
              {expandedWidget === 'aqi' && (
                <AirQualityUvWidget data={weather} motionFeel={motionFeel} spanClass="" />
              )}
              {expandedWidget === 'atmo' && (
                <AtmosphereMetricsWidget data={weather} tempUnit={tempUnit} motionFeel={motionFeel} spanClass="" />
              )}
              {expandedWidget === 'sun' && (
                <SunHorizonWidget data={weather} motionFeel={motionFeel} spanClass="" />
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
      <MobileDownloadModal
        open={downloadModalOpen}
        onClose={() => setDownloadModalOpen(false)}
        installPromptEvent={installPromptEvent}
        onClearInstallPrompt={() => setInstallPromptEvent(null)}
      />
    </div>
  );
}
