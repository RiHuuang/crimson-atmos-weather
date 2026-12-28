import type { GeocodeResult } from '../types/weather.js';

export type WestJavaZone =
  | 'Jabodetabek Sea-Breeze Basin'
  | 'Bogor–Puncak Orographic Belt'
  | 'Parahyangan Highland & Basin'
  | 'Pantura North Coast'
  | 'South Java Indian Ocean'
  | 'Banten & Sunda Strait';

export interface BmkgWestJavaStation {
  adm4: string;
  name: string;
  kotkab: string;
  province: string;
  latitude: number;
  longitude: number;
  elevationM: number;
  zone: WestJavaZone;
  featured?: boolean;
}

/**
 * 32 verified live official BMKG (api.bmkg.go.id/publik/prakiraan-cuaca) adm4 stations
 * covering West Java Island (Jawa Barat, DKI Jakarta, and Banten).
 */
export const BMKG_WEST_JAVA_STATIONS: readonly BmkgWestJavaStation[] = [
  // Parahyangan Highland & Bandung Basin
  {
    adm4: '32.73.05.1001',
    name: 'Bandung',
    kotkab: 'Kota Bandung',
    province: 'Jawa Barat',
    latitude: -6.9175,
    longitude: 107.6191,
    elevationM: 768,
    zone: 'Parahyangan Highland & Basin',
    featured: true,
  },
  {
    adm4: '32.77.01.1001',
    name: 'Cimahi',
    kotkab: 'Kota Cimahi',
    province: 'Jawa Barat',
    latitude: -6.8841,
    longitude: 107.5413,
    elevationM: 780,
    zone: 'Parahyangan Highland & Basin',
  },
  {
    adm4: '32.17.01.2001',
    name: 'Lembang',
    kotkab: 'Bandung Barat',
    province: 'Jawa Barat',
    latitude: -6.8117,
    longitude: 107.6175,
    elevationM: 1312,
    zone: 'Parahyangan Highland & Basin',
    featured: true,
  },
  {
    adm4: '32.11.17.1001',
    name: 'Sumedang',
    kotkab: 'Sumedang',
    province: 'Jawa Barat',
    latitude: -6.8586,
    longitude: 107.9206,
    elevationM: 460,
    zone: 'Parahyangan Highland & Basin',
  },
  {
    adm4: '32.05.01.1001',
    name: 'Garut',
    kotkab: 'Garut',
    province: 'Jawa Barat',
    latitude: -7.2279,
    longitude: 107.9087,
    elevationM: 717,
    zone: 'Parahyangan Highland & Basin',
    featured: true,
  },
  {
    adm4: '32.78.01.1001',
    name: 'Tasikmalaya',
    kotkab: 'Kota Tasikmalaya',
    province: 'Jawa Barat',
    latitude: -7.3274,
    longitude: 108.2207,
    elevationM: 351,
    zone: 'Parahyangan Highland & Basin',
    featured: true,
  },
  {
    adm4: '32.79.01.1001',
    name: 'Banjar',
    kotkab: 'Kota Banjar',
    province: 'Jawa Barat',
    latitude: -7.37,
    longitude: 108.534,
    elevationM: 45,
    zone: 'Parahyangan Highland & Basin',
  },
  {
    adm4: '32.10.07.1001',
    name: 'Majalengka',
    kotkab: 'Majalengka',
    province: 'Jawa Barat',
    latitude: -6.8364,
    longitude: 108.2278,
    elevationM: 145,
    zone: 'Parahyangan Highland & Basin',
  },
  {
    adm4: '32.08.09.1001',
    name: 'Kuningan',
    kotkab: 'Kuningan',
    province: 'Jawa Barat',
    latitude: -6.976,
    longitude: 108.4831,
    elevationM: 540,
    zone: 'Parahyangan Highland & Basin',
  },

  // Bogor–Puncak–Sukabumi Orographic Rain Belt
  {
    adm4: '32.71.03.1001',
    name: 'Bogor',
    kotkab: 'Kota Bogor',
    province: 'Jawa Barat',
    latitude: -6.5971,
    longitude: 106.806,
    elevationM: 265,
    zone: 'Bogor–Puncak Orographic Belt',
    featured: true,
  },
  {
    adm4: '32.01.25.2001',
    name: 'Puncak',
    kotkab: 'Cisarua, Bogor',
    province: 'Jawa Barat',
    latitude: -6.6756,
    longitude: 106.9477,
    elevationM: 1150,
    zone: 'Bogor–Puncak Orographic Belt',
    featured: true,
  },
  {
    adm4: '32.03.01.1009',
    name: 'Cianjur',
    kotkab: 'Cianjur',
    province: 'Jawa Barat',
    latitude: -6.8222,
    longitude: 107.1425,
    elevationM: 460,
    zone: 'Bogor–Puncak Orographic Belt',
    featured: true,
  },
  {
    adm4: '32.72.01.1001',
    name: 'Sukabumi',
    kotkab: 'Kota Sukabumi',
    province: 'Jawa Barat',
    latitude: -6.9277,
    longitude: 106.93,
    elevationM: 584,
    zone: 'Bogor–Puncak Orographic Belt',
    featured: true,
  },

  // Jabodetabek Sea-Breeze Basin
  {
    adm4: '31.71.01.1001',
    name: 'Jakarta',
    kotkab: 'Jakarta Pusat',
    province: 'DKI Jakarta',
    latitude: -6.1764,
    longitude: 106.8267,
    elevationM: 8,
    zone: 'Jabodetabek Sea-Breeze Basin',
    featured: true,
  },
  {
    adm4: '31.74.01.1001',
    name: 'Jakarta Selatan',
    kotkab: 'Jakarta Selatan',
    province: 'DKI Jakarta',
    latitude: -6.2615,
    longitude: 106.8106,
    elevationM: 28,
    zone: 'Jabodetabek Sea-Breeze Basin',
  },
  {
    adm4: '31.73.01.1001',
    name: 'Jakarta Barat',
    kotkab: 'Jakarta Barat',
    province: 'DKI Jakarta',
    latitude: -6.1683,
    longitude: 106.7588,
    elevationM: 7,
    zone: 'Jabodetabek Sea-Breeze Basin',
  },
  {
    adm4: '31.75.01.1001',
    name: 'Jakarta Timur',
    kotkab: 'Jakarta Timur',
    province: 'DKI Jakarta',
    latitude: -6.225,
    longitude: 106.9004,
    elevationM: 18,
    zone: 'Jabodetabek Sea-Breeze Basin',
  },
  {
    adm4: '31.72.01.1001',
    name: 'Jakarta Utara',
    kotkab: 'Jakarta Utara',
    province: 'DKI Jakarta',
    latitude: -6.1214,
    longitude: 106.845,
    elevationM: 4,
    zone: 'Jabodetabek Sea-Breeze Basin',
  },
  {
    adm4: '32.76.06.1001',
    name: 'Depok',
    kotkab: 'Kota Depok',
    province: 'Jawa Barat',
    latitude: -6.4025,
    longitude: 106.7942,
    elevationM: 85,
    zone: 'Jabodetabek Sea-Breeze Basin',
    featured: true,
  },
  {
    adm4: '32.75.03.1001',
    name: 'Bekasi Utara',
    kotkab: 'Kota Bekasi',
    province: 'Jawa Barat',
    latitude: -6.19,
    longitude: 107.0037,
    elevationM: 12,
    zone: 'Jabodetabek Sea-Breeze Basin',
  },
  {
    adm4: '32.75.01.1001',
    name: 'Bekasi',
    kotkab: 'Kota Bekasi',
    province: 'Jawa Barat',
    latitude: -6.2383,
    longitude: 106.9756,
    elevationM: 19,
    zone: 'Jabodetabek Sea-Breeze Basin',
    featured: true,
  },
  {
    adm4: '32.16.08.2001',
    name: 'Cikarang',
    kotkab: 'Kab. Bekasi',
    province: 'Jawa Barat',
    latitude: -6.2615,
    longitude: 107.1529,
    elevationM: 22,
    zone: 'Jabodetabek Sea-Breeze Basin',
  },
  {
    adm4: '36.71.01.1001',
    name: 'Tangerang',
    kotkab: 'Kota Tangerang',
    province: 'Banten',
    latitude: -6.1783,
    longitude: 106.6319,
    elevationM: 14,
    zone: 'Jabodetabek Sea-Breeze Basin',
    featured: true,
  },
  {
    adm4: '36.74.01.1001',
    name: 'Tangerang Selatan',
    kotkab: 'Tangerang Selatan',
    province: 'Banten',
    latitude: -6.3223,
    longitude: 106.6943,
    elevationM: 48,
    zone: 'Jabodetabek Sea-Breeze Basin',
  },

  // Pantura North Coast
  {
    adm4: '32.15.01.1001',
    name: 'Karawang',
    kotkab: 'Karawang',
    province: 'Jawa Barat',
    latitude: -6.3227,
    longitude: 107.3376,
    elevationM: 18,
    zone: 'Pantura North Coast',
    featured: true,
  },
  {
    adm4: '32.14.01.1001',
    name: 'Purwakarta',
    kotkab: 'Purwakarta',
    province: 'Jawa Barat',
    latitude: -6.5569,
    longitude: 107.4433,
    elevationM: 84,
    zone: 'Pantura North Coast',
  },
  {
    adm4: '32.13.03.1001',
    name: 'Subang',
    kotkab: 'Subang',
    province: 'Jawa Barat',
    latitude: -6.5716,
    longitude: 107.7587,
    elevationM: 110,
    zone: 'Pantura North Coast',
  },
  {
    adm4: '32.12.15.1001',
    name: 'Indramayu',
    kotkab: 'Indramayu',
    province: 'Jawa Barat',
    latitude: -6.3264,
    longitude: 108.32,
    elevationM: 6,
    zone: 'Pantura North Coast',
  },
  {
    adm4: '32.74.01.1001',
    name: 'Cirebon',
    kotkab: 'Kota Cirebon',
    province: 'Jawa Barat',
    latitude: -6.732,
    longitude: 108.5523,
    elevationM: 7,
    zone: 'Pantura North Coast',
    featured: true,
  },

  // South Java Indian Ocean
  {
    adm4: '32.02.01.1001',
    name: 'Pelabuhan Ratu',
    kotkab: 'Sukabumi Selatan',
    province: 'Jawa Barat',
    latitude: -6.9964,
    longitude: 106.5543,
    elevationM: 15,
    zone: 'South Java Indian Ocean',
  },
  {
    adm4: '32.18.09.2001',
    name: 'Pangandaran',
    kotkab: 'Pangandaran',
    province: 'Jawa Barat',
    latitude: -7.6848,
    longitude: 108.6503,
    elevationM: 10,
    zone: 'South Java Indian Ocean',
    featured: true,
  },

  // Banten & Sunda Strait
  {
    adm4: '36.73.01.1001',
    name: 'Serang',
    kotkab: 'Kota Serang',
    province: 'Banten',
    latitude: -6.12,
    longitude: 106.1503,
    elevationM: 25,
    zone: 'Banten & Sunda Strait',
    featured: true,
  },
  {
    adm4: '36.72.01.1001',
    name: 'Cilegon',
    kotkab: 'Kota Cilegon',
    province: 'Banten',
    latitude: -6.0174,
    longitude: 106.0538,
    elevationM: 18,
    zone: 'Banten & Sunda Strait',
  },
] as const;

export const WEST_JAVA_PRESET_CITIES: GeocodeResult[] = BMKG_WEST_JAVA_STATIONS.filter(
  (s) => s.featured
).map((s) => ({
  name: s.name,
  admin1: s.province,
  country: 'Indonesia',
  latitude: s.latitude,
  longitude: s.longitude,
  timezone: 'Asia/Jakarta',
}));

export function isInWestJavaRegion(lat: number, lon: number): boolean {
  return lat >= -8.0 && lat <= -5.7 && lon >= 105.0 && lon <= 108.95;
}

export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function findNearestBmkgStation(
  lat: number,
  lon: number,
  maxDistanceKm = 65
): { station: BmkgWestJavaStation; distanceKm: number } | null {
  if (!isInWestJavaRegion(lat, lon)) return null;
  let best: BmkgWestJavaStation | null = null;
  let bestDist = Infinity;

  for (const s of BMKG_WEST_JAVA_STATIONS) {
    const d = haversineKm(lat, lon, s.latitude, s.longitude);
    if (d < bestDist) {
      bestDist = d;
      best = s;
    }
  }
  if (!best || bestDist > maxDistanceKm) return null;
  return { station: best, distanceKm: Number(bestDist.toFixed(1)) };
}

export function searchWestJavaStations(query: string): GeocodeResult[] {
  const q = query.trim().toLowerCase();
  if (!q) return WEST_JAVA_PRESET_CITIES;
  return BMKG_WEST_JAVA_STATIONS.filter(
    (s) =>
      s.name.toLowerCase().includes(q) ||
      s.kotkab.toLowerCase().includes(q) ||
      s.province.toLowerCase().includes(q) ||
      s.zone.toLowerCase().includes(q)
  ).map((s) => ({
    name: s.name,
    admin1: s.province,
    country: 'Indonesia',
    latitude: s.latitude,
    longitude: s.longitude,
    timezone: 'Asia/Jakarta',
  }));
}
