import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import { Pause, Play, Radio } from 'lucide-react';
import type { FusedWeatherResponse, GeocodeResult } from '../../types/weather';
import { BMKG_WEST_JAVA_STATIONS } from '../../constants/westJava';
import { InteractiveWidgetCard } from '../motion/InteractiveWidgetCard';
import type { MotionFeelId } from '../../lib/motionPresets';

interface LiveRadarWidgetProps {
  data: FusedWeatherResponse;
  motionFeel: MotionFeelId;
  spanClass?: string;
  onExpand?: () => void;
  onSelectCity?: (city: GeocodeResult) => void;
  heightClass?: string;
}

export const LiveRadarWidget: React.FC<LiveRadarWidgetProps> = ({
  data,
  motionFeel,
  spanClass = 'md:col-span-2 lg:col-span-2',
  onExpand,
  onSelectCity,
  heightClass = 'h-[195px]',
}) => {
  const mapElRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const radarLayerRef = useRef<L.TileLayer | null>(null);
  const markerRef = useRef<L.CircleMarker | null>(null);
  const gpsCircleRef = useRef<L.Circle | null>(null);
  const stationsLayerRef = useRef<L.LayerGroup | null>(null);
  const onSelectCityRef = useRef(onSelectCity);
  onSelectCityRef.current = onSelectCity;

  const frames = [...data.radar.past, ...data.radar.nowcast];
  const [frameIdx, setFrameIdx] = useState(Math.max(0, frames.length - 1));
  const [playing, setPlaying] = useState(true);

  useEffect(() => {
    setFrameIdx(Math.max(0, frames.length - 1));
  }, [data.radar.generated, frames.length]);

  useEffect(() => {
    const container = mapElRef.current;
    if (!container || mapRef.current) return;

    const initialZoom = data.westJava.inWestJava ? 8 : 6;
    const map = L.map(container, {
      center: [data.location.latitude, data.location.longitude],
      zoom: initialZoom,
      zoomControl: true,
      scrollWheelZoom: false,
      attributionControl: true,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 12,
      className: 'maroon-base-tiles',
      attribution: '&copy; OSM · RainViewer · BMKG',
    }).addTo(map);

    // Interactive West Java BMKG station pins
    const group = L.layerGroup().addTo(map);
    for (const s of BMKG_WEST_JAVA_STATIONS) {
      if (!s.featured) continue;
      const pin = L.circleMarker([s.latitude, s.longitude], {
        radius: 4.5,
        color: '#F3A68E',
        fillColor: '#800020',
        fillOpacity: 0.9,
        weight: 1.3,
      });
      pin.bindTooltip(`${s.name} · ${s.elevationM}m`, {
        direction: 'top',
        offset: [0, -6],
        opacity: 0.92,
      });
      pin.on('click', () => {
        onSelectCityRef.current?.({
          name: s.name,
          admin1: s.province,
          country: 'Indonesia',
          latitude: s.latitude,
          longitude: s.longitude,
          timezone: 'Asia/Jakarta',
        });
      });
      pin.addTo(group);
    }
    stationsLayerRef.current = group;

    markerRef.current = L.circleMarker([data.location.latitude, data.location.longitude], {
      radius: 7,
      color: '#FFF3EE',
      fillColor: '#D9385A',
      fillOpacity: 0.98,
      weight: 2.2,
    }).addTo(map);

    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      radarLayerRef.current = null;
      gpsCircleRef.current = null;
      stationsLayerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.setView([data.location.latitude, data.location.longitude], data.westJava.inWestJava ? 8 : 6, {
      animate: true,
    });
    markerRef.current?.setLatLng([data.location.latitude, data.location.longitude]);
    markerRef.current?.bringToFront();

    if (gpsCircleRef.current) {
      map.removeLayer(gpsCircleRef.current);
      gpsCircleRef.current = null;
    }
    if (data.location.source === 'gps') {
      const radiusMeters = Math.max(450, Math.min(8000, data.location.accuracyMeters ?? 600));
      gpsCircleRef.current = L.circle([data.location.latitude, data.location.longitude], {
        radius: radiusMeters,
        color: '#5EF2B6',
        weight: 1.4,
        fillColor: '#5EF2B6',
        fillOpacity: 0.14,
      }).addTo(map);
    }
  }, [data.location.latitude, data.location.longitude, data.location.source, data.location.accuracyMeters, data.westJava.inWestJava]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || frames.length === 0) return;

    const safeIdx = Math.min(frameIdx, frames.length - 1);
    const frame = frames[safeIdx];
    const url = `${data.radar.host}${frame.path}/256/{z}/{x}/{y}/2/1_1.png`;

    if (radarLayerRef.current) {
      map.removeLayer(radarLayerRef.current);
    }
    radarLayerRef.current = L.tileLayer(url, {
      opacity: 0.68,
      maxZoom: 10,
      zIndex: 10,
    }).addTo(map);
  }, [frameIdx, data.radar.host, frames.length]);

  useEffect(() => {
    if (!playing || frames.length <= 1) return;
    const id = setInterval(() => {
      setFrameIdx((prev) => (prev + 1) % frames.length);
    }, 850);
    return () => clearInterval(id);
  }, [playing, frames.length]);

  const currentFrameTime = frames[Math.min(frameIdx, Math.max(0, frames.length - 1))]?.time;
  const timeLabel = currentFrameTime
    ? new Date((currentFrameTime + data.location.utcOffsetSeconds) * 1000)
        .toISOString()
        .slice(11, 16)
    : '--:--';

  return (
    <InteractiveWidgetCard
      motionFeel={motionFeel}
      spanClass={spanClass}
      title={data.westJava.inWestJava ? 'West Java Doppler Radar & City Pins' : 'Live Doppler Precipitation Radar'}
      badge={frames.length > 0 ? `${timeLabel} local` : 'RainViewer'}
      layoutId="widget-radar"
      onExpand={onExpand}
      testId="radar-widget"
    >
      <div className="flex flex-col gap-2.5">
        <div
          ref={mapElRef}
          className={`maroon-radar-map relative ${heightClass} w-full overflow-hidden rounded-2xl border border-[var(--border-subtle)]`}
        />

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setPlaying((p) => !p)}
            disabled={frames.length <= 1}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[var(--border-strong)] bg-[var(--maroon-primary)]/80 text-[var(--text-primary)] transition hover:scale-105 cursor-pointer disabled:opacity-40"
            aria-label={playing ? 'Pause radar animation' : 'Play radar animation'}
          >
            {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5 pl-0.5" />}
          </button>

          <input
            type="range"
            min={0}
            max={Math.max(0, frames.length - 1)}
            value={Math.min(frameIdx, Math.max(0, frames.length - 1))}
            onChange={(e) => {
              setPlaying(false);
              setFrameIdx(Number(e.target.value));
            }}
            aria-label="Radar frame timeline"
            className="h-1.5 flex-1 cursor-pointer accent-[#D9385A]"
          />

          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-white/[0.06] px-2.5 py-1 font-mono-num text-[10px] text-[var(--text-secondary)]">
            <Radio className="h-3 w-3 text-[var(--rain-ice)]" />
            {frames.length ? `${frameIdx + 1}/${frames.length}` : 'No frames'}
          </span>
        </div>
      </div>
    </InteractiveWidgetCard>
  );
};
