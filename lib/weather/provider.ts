/**
 * Weather for Joy Wellbeing (convex/wellbeingEngine.ts), behind one small interface so the provider can
 * change. Set WEATHER_PROVIDER = "openweather" (free plan: 5-day forecast + Air Pollution; OPENWEATHER_API_KEY)
 * or "openmeteo" (commercial plan; OPENMETEO_API_KEY — the free Open-Meteo API is non-commercial
 * only, so no key means no fetch).
 *
 * Runs in Convex's default runtime: fetch only, no Node modules.
 */

export type WeatherDay = {
  date: string; // YYYY-MM-DD, local to the place
  tMaxC: number;
  tMinC: number;
  feelsMaxC: number; // apparent temperature, used as the heat index
  rainMm: number;
  rainChance: number; // 0–100
  uvMax: number;
};

export type Forecast = {
  provider: string;
  days: WeatherDay[];
  /** US AQI (0–500), from PM2.5, when known */
  aqi?: number;
  /** Saharan dust (µg/m³, Open-Meteo), when known — harmattan */
  dust?: number;
};

const round1 = (n: unknown) => (typeof n === "number" && Number.isFinite(n) ? Math.round(n * 10) / 10 : 0);

/** US EPA AQI from a PM2.5 concentration (µg/m³). */
export function aqiFromPm25(pm: number): number {
  const bands: [number, number, number, number][] = [
    [0, 12, 0, 50], [12.1, 35.4, 51, 100], [35.5, 55.4, 101, 150], [55.5, 150.4, 151, 200],
    [150.5, 250.4, 201, 300], [250.5, 350.4, 301, 400], [350.5, 500.4, 401, 500],
  ];
  const c = Math.max(0, Math.floor(pm * 10) / 10);
  for (const [cl, ch, il, ih] of bands) {
    if (c <= ch) return Math.round(((ih - il) / (ch - cl)) * (c - cl) + il);
  }
  return 500;
}

function localDate(unixSeconds: number, offsetSeconds: number): string {
  return new Date((unixSeconds + offsetSeconds) * 1000).toISOString().slice(0, 10);
}

async function getJson(url: string): Promise<any> {
  const response = await fetch(url, { signal: AbortSignal.timeout(15_000) });
  if (!response.ok) throw new Error(`weather_${response.status}`);
  return response.json();
}

/** One 3-hour step of OpenWeather's free 5-day forecast (/data/2.5/forecast). */
export type ForecastStep = {
  dt: number;
  main?: { temp?: number; feels_like?: number; temp_min?: number; temp_max?: number };
  pop?: number;
  rain?: { "3h"?: number };
};

/** The 3-hour steps folded into local days: highs, lows, how hot it feels, rain total and chance. */
export function dailyFromForecast(steps: ForecastStep[], offsetSeconds: number): WeatherDay[] {
  const byDate = new Map<string, ForecastStep[]>();
  for (const step of steps) {
    if (typeof step?.dt !== "number") continue;
    const date = localDate(step.dt, offsetSeconds);
    byDate.set(date, [...(byDate.get(date) ?? []), step]);
  }
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
  return [...byDate.entries()].slice(0, 3).map(([date, list]) => {
    const highs = list.map((s) => num(s.main?.temp_max) ?? num(s.main?.temp)).filter((n): n is number => n !== undefined);
    const lows = list.map((s) => num(s.main?.temp_min) ?? num(s.main?.temp)).filter((n): n is number => n !== undefined);
    const feels = list.map((s) => num(s.main?.feels_like)).filter((n): n is number => n !== undefined);
    return {
      date,
      tMaxC: round1(highs.length ? Math.max(...highs) : 0),
      tMinC: round1(lows.length ? Math.min(...lows) : 0),
      feelsMaxC: round1(feels.length ? Math.max(...feels) : highs.length ? Math.max(...highs) : 0),
      rainMm: round1(list.reduce((sum, s) => sum + (num(s.rain?.["3h"]) ?? 0), 0)),
      rainChance: Math.round(Math.max(0, ...list.map((s) => num(s.pop) ?? 0)) * 100),
      uvMax: 0, // not on the free plan (Joy doesn't alert on UV)
    };
  });
}

/**
 * OpenWeather's FREE plan (no card needed, owner 16 Dec 2026): the 5-day / 3-hour forecast and air
 * pollution. One Call 3.0/4.0 needs the paid "One Call by Call" subscription, so we don't use it.
 */
async function openWeather(lat: number, lng: number, key: string): Promise<Forecast> {
  const base = "https://api.openweathermap.org";
  const forecast = await getJson(`${base}/data/2.5/forecast?lat=${lat}&lon=${lng}&units=metric&appid=${encodeURIComponent(key)}`);
  const offset = Number(forecast.city?.timezone) || 0;
  const days = dailyFromForecast(Array.isArray(forecast.list) ? forecast.list : [], offset);
  let aqi: number | undefined;
  try {
    const air = await getJson(`${base}/data/2.5/air_pollution?lat=${lat}&lon=${lng}&appid=${encodeURIComponent(key)}`);
    const pm = air.list?.[0]?.components?.pm2_5;
    if (typeof pm === "number") aqi = aqiFromPm25(pm);
  } catch {
    // Air quality is a bonus: the forecast still counts
  }
  return { provider: "openweather", days, aqi };
}

async function openMeteo(lat: number, lng: number, key: string): Promise<Forecast> {
  const q = `latitude=${lat}&longitude=${lng}&timezone=auto&apikey=${encodeURIComponent(key)}`;
  const f = await getJson(
    `https://customer-api.open-meteo.com/v1/forecast?${q}&forecast_days=3&daily=temperature_2m_max,temperature_2m_min,apparent_temperature_max,precipitation_sum,precipitation_probability_max,uv_index_max`
  );
  const d = f.daily ?? {};
  const days: WeatherDay[] = (d.time ?? []).map((date: string, i: number) => ({
    date,
    tMaxC: round1(d.temperature_2m_max?.[i]),
    tMinC: round1(d.temperature_2m_min?.[i]),
    feelsMaxC: round1(d.apparent_temperature_max?.[i]),
    rainMm: round1(d.precipitation_sum?.[i]),
    rainChance: Math.round(Number(d.precipitation_probability_max?.[i]) || 0),
    uvMax: round1(d.uv_index_max?.[i]),
  }));
  let aqi: number | undefined;
  let dust: number | undefined;
  try {
    const air = await getJson(`https://customer-air-quality-api.open-meteo.com/v1/air-quality?${q}&forecast_days=1&hourly=us_aqi,dust`);
    const aqis = (air.hourly?.us_aqi ?? []).filter((n: unknown) => typeof n === "number") as number[];
    const dusts = (air.hourly?.dust ?? []).filter((n: unknown) => typeof n === "number") as number[];
    if (aqis.length) aqi = Math.max(...aqis);
    if (dusts.length) dust = Math.max(...dusts);
  } catch {
    // optional
  }
  return { provider: "openmeteo", days, aqi, dust };
}

/** The configured provider's forecast for a place, or null when none is configured. */
export async function fetchForecast(lat: number, lng: number, env: Record<string, string | undefined>): Promise<Forecast | null> {
  const provider = (env.WEATHER_PROVIDER ?? "openweather").toLowerCase();
  if (provider === "openmeteo") {
    return env.OPENMETEO_API_KEY ? openMeteo(lat, lng, env.OPENMETEO_API_KEY) : null;
  }
  return env.OPENWEATHER_API_KEY ? openWeather(lat, lng, env.OPENWEATHER_API_KEY) : null;
}
