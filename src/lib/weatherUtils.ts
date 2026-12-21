export interface WmoInfo {
  label: string;
  short: string;
  kind: 'clear' | 'partly' | 'cloudy' | 'fog' | 'rain' | 'heavy-rain' | 'snow' | 'storm';
}

export function describeWmoCode(code: number): WmoInfo {
  if (code === 0) return { label: 'Clear Sky', short: 'Clear', kind: 'clear' };
  if (code === 1) return { label: 'Mainly Clear', short: 'Mostly Clear', kind: 'partly' };
  if (code === 2) return { label: 'Partly Cloudy', short: 'Partly Cloudy', kind: 'partly' };
  if (code === 3) return { label: 'Overcast', short: 'Overcast', kind: 'cloudy' };
  if (code === 45 || code === 48) return { label: 'Misty Fog', short: 'Fog', kind: 'fog' };
  if (code >= 51 && code <= 55) return { label: 'Light Drizzle', short: 'Drizzle', kind: 'rain' };
  if (code === 56 || code === 57) return { label: 'Freezing Drizzle', short: 'Frz Drizzle', kind: 'rain' };
  if (code === 61 || code === 80) return { label: 'Light Rain', short: 'Light Rain', kind: 'rain' };
  if (code === 63 || code === 81) return { label: 'Moderate Rain', short: 'Rain', kind: 'rain' };
  if (code === 65 || code === 67 || code === 82) return { label: 'Heavy Downpour', short: 'Heavy Rain', kind: 'heavy-rain' };
  if (code >= 71 && code <= 77) return { label: 'Snowfall', short: 'Snow', kind: 'snow' };
  if (code >= 85 && code <= 86) return { label: 'Snow Showers', short: 'Snow Showers', kind: 'snow' };
  if (code >= 95 && code <= 99) return { label: 'Thunderstorm', short: 'Thunderstorm', kind: 'storm' };
  return { label: 'Variable Clouds', short: 'Cloudy', kind: 'partly' };
}

export function formatTemp(tempC: number, unit: 'C' | 'F', decimals = 0): string {
  const val = unit === 'F' ? (tempC * 9) / 5 + 32 : tempC;
  return `${val.toFixed(decimals)}°`;
}

export function formatWind(kmh: number, unit: 'kmh' | 'mph'): string {
  const val = unit === 'mph' ? kmh * 0.621371 : kmh;
  return `${val.toFixed(0)} ${unit === 'mph' ? 'mph' : 'km/h'}`;
}

export function compassLabel(deg: number): string {
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  return dirs[Math.round(deg / 45) % 8];
}

export function beaufortLabel(kmh: number): string {
  if (kmh < 2) return 'Calm';
  if (kmh < 12) return 'Light Breeze';
  if (kmh < 20) return 'Gentle Breeze';
  if (kmh < 29) return 'Moderate Breeze';
  if (kmh < 39) return 'Fresh Breeze';
  if (kmh < 50) return 'Strong Breeze';
  if (kmh < 62) return 'Near Gale';
  return 'Gale Force';
}

export function aqiLabel(aqi: number | null): { text: string; tone: 'good' | 'mod' | 'warn' } {
  if (aqi == null) return { text: 'Unavailable', tone: 'mod' };
  if (aqi <= 50) return { text: 'Good', tone: 'good' };
  if (aqi <= 100) return { text: 'Moderate', tone: 'mod' };
  if (aqi <= 150) return { text: 'Sensitive', tone: 'warn' };
  return { text: 'Unhealthy', tone: 'warn' };
}

export function uvLabel(uv: number): string {
  if (uv < 3) return 'Low';
  if (uv < 6) return 'Moderate';
  if (uv < 8) return 'High';
  if (uv < 11) return 'Very High';
  return 'Extreme';
}

export function formatCityClock(utcOffsetSeconds: number): string {
  const nowUtcMs = Date.now();
  const cityMs = nowUtcMs + utcOffsetSeconds * 1000;
  const d = new Date(cityMs);
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function minutesFromClock(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}
