package com.crimsonatmos.weather;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.location.Location;
import android.widget.RemoteViews;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Arrays;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class CrimsonAtmosWidgetProvider extends AppWidgetProvider {
    public static final String ACTION_REFRESH = "com.crimsonatmos.weather.ACTION_REFRESH_WIDGET";
    private static final ExecutorService EXECUTOR = Executors.newSingleThreadExecutor();

    @Override
    public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {
        for (int appWidgetId : appWidgetIds) {
            bindBaseIntents(context, appWidgetManager, appWidgetId);
            fetchAndUpdate(context, appWidgetManager, appWidgetId);
        }
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        super.onReceive(context, intent);
        if (ACTION_REFRESH.equals(intent.getAction())) {
            AppWidgetManager mgr = AppWidgetManager.getInstance(context);
            int[] ids = mgr.getAppWidgetIds(new ComponentName(context, CrimsonAtmosWidgetProvider.class));
            for (int id : ids) {
                RemoteViews loading = new RemoteViews(context.getPackageName(), R.layout.crimson_weather_widget);
                loading.setTextViewText(R.id.widget_verdict, "Running 5-model strict judgement…");
                mgr.partiallyUpdateAppWidget(id, loading);
                fetchAndUpdate(context, mgr, id);
            }
        }
    }

    private void bindBaseIntents(Context context, AppWidgetManager mgr, int appWidgetId) {
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.crimson_weather_widget);

        Intent openApp = new Intent(context, MainActivity.class);
        PendingIntent openPi = PendingIntent.getActivity(
            context,
            appWidgetId,
            openApp,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        views.setOnClickPendingIntent(R.id.widget_root, openPi);

        Intent refreshIntent = new Intent(context, CrimsonAtmosWidgetProvider.class);
        refreshIntent.setAction(ACTION_REFRESH);
        PendingIntent refreshPi = PendingIntent.getBroadcast(
            context,
            appWidgetId + 1000,
            refreshIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        views.setOnClickPendingIntent(R.id.widget_refresh, refreshPi);

        mgr.updateAppWidget(appWidgetId, views);
    }

    private void fetchAndUpdate(Context context, AppWidgetManager mgr, int appWidgetId) {
        EXECUTOR.execute(() -> {
            try {
                // Priority 1: Live native Android GPS / Network fix
                // Priority 2: Saved precise GPS fix from MainActivity / web UI
                // Priority 3: IP GeoJS (only if inside West Java) -> Bandung fallback
                double lat = -6.9175;
                double lon = 107.6191;
                String cityName = "Bandung";
                boolean usingPreciseGps = false;

                Location nativeLoc = MainActivity.getBestLastKnownLocation(context);
                if (nativeLoc != null) {
                    lat = nativeLoc.getLatitude();
                    lon = nativeLoc.getLongitude();
                    usingPreciseGps = true;
                } else {
                    SharedPreferences prefs = context.getSharedPreferences(MainActivity.PREFS_NAME, Context.MODE_PRIVATE);
                    String savedLat = prefs.getString("lat", null);
                    String savedLon = prefs.getString("lon", null);
                    String savedLabel = prefs.getString("label", "");
                    if (savedLat != null && savedLon != null) {
                        lat = Double.parseDouble(savedLat);
                        lon = Double.parseDouble(savedLon);
                        if (savedLabel != null && !savedLabel.isEmpty()) cityName = savedLabel;
                        usingPreciseGps = true;
                    }
                }

                if (usingPreciseGps) {
                    // Reverse geocode precise GPS coordinates to neighborhood / kecamatan name
                    try {
                        JSONObject rev = httpGetJson(
                            "https://api.bigdatacloud.net/data/reverse-geocode-client?latitude="
                                + lat + "&longitude=" + lon + "&localityLanguage=en"
                        );
                        String locality = rev.optString("locality", "");
                        String city = rev.optString("city", "");
                        if (!locality.isEmpty()) cityName = locality;
                        else if (!city.isEmpty()) cityName = city;
                    } catch (Exception ignored) {
                        // Keep saved label or fallback
                    }
                } else {
                    try {
                        JSONObject ip = httpGetJson("https://get.geojs.io/v1/ip/geo.json");
                        if (ip.has("latitude") && ip.has("longitude")) {
                            double ipLat = Double.parseDouble(ip.getString("latitude"));
                            double ipLon = Double.parseDouble(ip.getString("longitude"));
                            if (ipLat >= -8.0 && ipLat <= -5.7 && ipLon >= 105.0 && ipLon <= 108.95) {
                                lat = ipLat;
                                lon = ipLon;
                                String c = ip.optString("city", "");
                                if (!c.isEmpty()) cityName = c;
                            }
                        }
                    } catch (Exception ignored) {
                        // Keep Bandung fallback
                    }
                }

                // Nearest official BMKG West Java station lookup
                String bmkgAdm4 = findNearestBmkgAdm4(lat, lon);
                String bmkgDesc = null;
                boolean bmkgWetSoon = false;
                if (bmkgAdm4 != null) {
                    try {
                        JSONObject bmkgJson = httpGetJson("https://api.bmkg.go.id/publik/prakiraan-cuaca?adm4=" + bmkgAdm4);
                        JSONArray dataArr = bmkgJson.optJSONArray("data");
                        if (dataArr != null && dataArr.length() > 0) {
                            JSONArray days = dataArr.getJSONObject(0).optJSONArray("cuaca");
                            if (days != null && days.length() > 0) {
                                JSONArray day0 = days.getJSONArray(0);
                                if (day0.length() > 0) {
                                    JSONObject first = day0.getJSONObject(0);
                                    bmkgDesc = first.optString("weather_desc_en", first.optString("weather_desc", ""));
                                    int bCode = first.optInt("weather", 2);
                                    bmkgWetSoon = bCode == 60 || bCode == 61 || bCode == 63 || bCode == 65 || bCode == 80 || bCode == 95 || bCode == 97;
                                }
                            }
                        }
                    } catch (Exception ignored) {
                        // Graceful degradation to 5 global models
                    }
                }

                // 5 true 1-hourly sharp flagship models + thermodynamic physics (dew point, low/mid cloud)
                String[] models = new String[]{
                    "ecmwf_ifs", "icon_seamless", "gfs_seamless", "ukmo_seamless", "meteofrance_seamless"
                };
                String url = "https://api.open-meteo.com/v1/forecast?latitude=" + lat
                    + "&longitude=" + lon
                    + "&current=temperature_2m,weather_code"
                    + "&hourly=temperature_2m,dew_point_2m,precipitation,cloud_cover_low,cloud_cover_mid"
                    + "&daily=temperature_2m_max,temperature_2m_min"
                    + "&models=" + String.join(",", models)
                    + "&forecast_days=2&timezone=auto";

                JSONObject data = httpGetJson(url);
                JSONObject current = data.optJSONObject("current");
                double temp = current != null ? current.optDouble("temperature_2m", 0) : 0;
                int wmo = current != null ? current.optInt("weather_code", 2) : 2;
                String currIso = current != null ? current.optString("time", "") : "";
                String currPrefix = currIso.length() >= 13 ? currIso.substring(0, 13) : "";

                double hi = temp;
                double lo = temp;
                JSONObject daily = data.optJSONObject("daily");
                if (daily != null) {
                    JSONArray maxArr = daily.optJSONArray("temperature_2m_max_ecmwf_ifs");
                    if (maxArr == null) maxArr = daily.optJSONArray("temperature_2m_max");
                    JSONArray minArr = daily.optJSONArray("temperature_2m_min_ecmwf_ifs");
                    if (minArr == null) minArr = daily.optJSONArray("temperature_2m_min");
                    if (maxArr != null && maxArr.length() > 0 && !maxArr.isNull(0)) hi = maxArr.getDouble(0);
                    if (minArr != null && minArr.length() > 0 && !minArr.isNull(0)) lo = minArr.getDouble(0);
                }

                String verdictText = "Confirmed Dry next 24h · 5-Model Lock";
                String fallbackLikely = null;
                JSONObject hourly = data.optJSONObject("hourly");
                if (hourly != null) {
                    JSONArray times = hourly.optJSONArray("time");
                    if (times != null && times.length() > 2) {
                        int startIdx = 0;
                        for (int k = 0; k < times.length(); k++) {
                            if (times.getString(k).startsWith(currPrefix)) {
                                startIdx = k;
                                break;
                            }
                        }
                        int endIdx = Math.min(times.length() - 1, startIdx + 24);
                        for (int i = startIdx; i < endIdx; i++) {
                            // Open-Meteo preceding-hour convention: HH:00-HH:59 rain is at index i + 1
                            int accIdx = i + 1;
                            int votes = 0;
                            int active = 0;
                            double[] mmBuf = new double[models.length];
                            double spreadSum = 0;
                            double dewSum = 0;
                            int spreadN = 0;
                            double clmSum = 0;
                            int clmN = 0;

                            for (String m : models) {
                                JSONArray pArr = hourly.optJSONArray("precipitation_" + m);
                                if (pArr != null && accIdx < pArr.length() && !pArr.isNull(accIdx)) {
                                    double mm = pArr.optDouble(accIdx, 0);
                                    mmBuf[active++] = mm;
                                    if (mm >= 0.25) votes++;
                                }
                                JSONArray tArr = hourly.optJSONArray("temperature_2m_" + m);
                                JSONArray dArr = hourly.optJSONArray("dew_point_2m_" + m);
                                if (tArr != null && dArr != null && i < tArr.length() && !tArr.isNull(i) && !dArr.isNull(i)) {
                                    double tv = tArr.optDouble(i, 20);
                                    double dv = dArr.optDouble(i, 18);
                                    spreadSum += Math.max(0, tv - dv);
                                    dewSum += dv;
                                    spreadN++;
                                }
                                JSONArray clArr = hourly.optJSONArray("cloud_cover_low_" + m);
                                JSONArray cmArr = hourly.optJSONArray("cloud_cover_mid_" + m);
                                if (clArr != null && cmArr != null && i < clArr.length() && (!clArr.isNull(i) || !cmArr.isNull(i))) {
                                    double cl = clArr.isNull(i) ? 0 : clArr.optDouble(i, 0);
                                    double cm = cmArr.isNull(i) ? 0 : cmArr.optDouble(i, 0);
                                    clmSum += Math.max(cl, cm);
                                    clmN++;
                                }
                            }

                            if (active >= 3) {
                                double[] sorted = Arrays.copyOf(mmBuf, active);
                                Arrays.sort(sorted);
                                double medianMm = sorted[active / 2];
                                double p25Mm = sorted[active / 4];
                                double ratio = (double) votes / active;
                                double avgSpread = spreadN > 0 ? spreadSum / spreadN : 2.0;
                                double avgDew = spreadN > 0 ? dewSum / spreadN : 22.0;
                                double avgClm = clmN > 0 ? clmSum / clmN : 70.0;
                                // Tropical-safe virga veto: humid tropical air (Td >= 18°C) is convective fuel, not dry virga
                                boolean virgaVeto = ((avgDew < 18.0 && avgSpread > 5.5) || avgSpread > 8.8) && medianMm < 1.8;
                                boolean physicsOk = avgClm >= 30.0 && !virgaVeto;

                                String tIso = times.getString(i);
                                String hh = tIso.length() >= 13 ? tIso.substring(11, 13) : "00";
                                String win = hh + ":00–" + hh + ":59";

                                if (physicsOk && ratio >= 0.78 && medianMm >= 0.45 && p25Mm >= 0.15) {
                                    verdictText = win + " WILL RAIN · " + votes + "/" + active + " sharp 1h";
                                    break;
                                } else if (fallbackLikely == null && physicsOk && ratio >= 0.58 && medianMm >= 0.25) {
                                    fallbackLikely = win + " LIKELY RAIN · " + votes + "/" + active + " models";
                                }
                            }
                        }
                    }
                }
                if (verdictText.startsWith("Confirmed Dry") && fallbackLikely != null) {
                    verdictText = fallbackLikely;
                }

                String gpsTag = usingPreciseGps ? " · GPS" : "";
                String titleTag = bmkgAdm4 != null ? (gpsTag + " · BMKG + 5-MODEL") : (gpsTag + " · 5-MODEL JUDGE");
                String condLabel = (bmkgDesc != null && !bmkgDesc.isEmpty()) ? bmkgDesc + " (BMKG)" : wmoLabel(wmo);

                // Native METAR ground observation backup (Java has zero CORS restrictions)
                String metarAlert = fetchNearbyMetarRainAlert(lat, lon);
                if (metarAlert != null && verdictText.startsWith("Confirmed Dry")) {
                    verdictText = metarAlert;
                } else if (bmkgWetSoon && verdictText.startsWith("Confirmed Dry")) {
                    verdictText = "BMKG local rain alert · Watching West Java corridor";
                }

                RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.crimson_weather_widget);
                views.setTextViewText(R.id.widget_city, cityName.toUpperCase() + titleTag);
                views.setTextViewText(R.id.widget_temp, Math.round(temp) + "°");
                views.setTextViewText(R.id.widget_condition, condLabel);
                views.setTextViewText(R.id.widget_hilo, "H " + Math.round(hi) + "°  ·  L " + Math.round(lo) + "°");
                views.setTextViewText(R.id.widget_verdict, verdictText);

                Intent openApp = new Intent(context, MainActivity.class);
                PendingIntent openPi = PendingIntent.getActivity(
                    context,
                    appWidgetId,
                    openApp,
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
                );
                views.setOnClickPendingIntent(R.id.widget_root, openPi);

                Intent refreshIntent = new Intent(context, CrimsonAtmosWidgetProvider.class);
                refreshIntent.setAction(ACTION_REFRESH);
                PendingIntent refreshPi = PendingIntent.getBroadcast(
                    context,
                    appWidgetId + 1000,
                    refreshIntent,
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
                );
                views.setOnClickPendingIntent(R.id.widget_refresh, refreshPi);

                mgr.updateAppWidget(appWidgetId, views);
            } catch (Exception e) {
                RemoteViews errViews = new RemoteViews(context.getPackageName(), R.layout.crimson_weather_widget);
                errViews.setTextViewText(R.id.widget_verdict, "Offline — tap ↻ Sync when online");
                mgr.partiallyUpdateAppWidget(appWidgetId, errViews);
            }
        });
    }

    private static String findNearestBmkgAdm4(double lat, double lon) {
        if (lat < -8.0 || lat > -5.7 || lon < 105.0 || lon > 108.95) return null;
        double[][] coords = new double[][]{
            {-6.9175, 107.6191}, // Bandung
            {-6.8117, 107.6175}, // Lembang
            {-6.5971, 106.8060}, // Bogor
            {-6.6756, 106.9477}, // Puncak
            {-6.1764, 106.8267}, // Jakarta Pusat
            {-6.4025, 106.7942}, // Depok
            {-6.2383, 106.9756}, // Bekasi
            {-6.1783, 106.6319}, // Tangerang
            {-6.8222, 107.1425}, // Cianjur
            {-6.9277, 106.9300}, // Sukabumi
            {-6.3227, 107.3376}, // Karawang
            {-6.7320, 108.5523}, // Cirebon
            {-7.2279, 107.9087}, // Garut
            {-7.3274, 108.2207}, // Tasikmalaya
            {-7.6848, 108.6503}, // Pangandaran
            {-6.1200, 106.1503}, // Serang
        };
        String[] codes = new String[]{
            "32.73.05.1001", "32.17.01.2001", "32.71.03.1001", "32.01.25.2001",
            "31.71.01.1001", "32.76.06.1001", "32.75.01.1001", "36.71.01.1001",
            "32.03.01.1009", "32.72.01.1001", "32.15.01.1001", "32.74.01.1001",
            "32.05.01.1001", "32.78.01.1001", "32.18.09.2001", "36.73.01.1001",
        };
        int bestIdx = -1;
        double bestDistSq = Double.MAX_VALUE;
        for (int i = 0; i < coords.length; i++) {
            double dLat = lat - coords[i][0];
            double dLon = lon - coords[i][1];
            double distSq = dLat * dLat + dLon * dLon;
            if (distSq < bestDistSq) {
                bestDistSq = distSq;
                bestIdx = i;
            }
        }
        return bestIdx >= 0 ? codes[bestIdx] : null;
    }

    private static String fetchNearbyMetarRainAlert(double lat, double lon) {
        try {
            String url = "https://aviationweather.gov/api/data/metar?bbox="
                + String.format(java.util.Locale.US, "%.3f,%.3f,%.3f,%.3f", lat - 0.35, lon - 0.35, lat + 0.35, lon + 0.35)
                + "&hours=2&format=json";
            HttpURLConnection conn = (HttpURLConnection) new URL(url).openConnection();
            conn.setConnectTimeout(4000);
            conn.setReadTimeout(4000);
            conn.setRequestProperty("Accept", "application/json");
            conn.setRequestProperty("User-Agent", "CrimsonAtmosWidget/2.2");
            String body;
            try (BufferedReader br = new BufferedReader(new InputStreamReader(conn.getInputStream()))) {
                StringBuilder sb = new StringBuilder();
                String line;
                while ((line = br.readLine()) != null) sb.append(line);
                body = sb.toString();
            } finally {
                conn.disconnect();
            }
            JSONArray arr = new JSONArray(body);
            for (int i = 0; i < arr.length(); i++) {
                JSONObject o = arr.getJSONObject(i);
                double mLat = o.optDouble("lat", 999);
                double mLon = o.optDouble("lon", 999);
                double dLatKm = (mLat - lat) * 111.0;
                double dLonKm = (mLon - lon) * 111.0 * Math.cos(Math.toRadians(lat));
                double distKm = Math.hypot(dLatKm, dLonKm);
                if (distKm > 28.0) continue;
                String raw = o.optString("rawOb", "");
                int rmkIdx = raw.indexOf(" RMK ");
                String mainBody = rmkIdx >= 0 ? raw.substring(0, rmkIdx) : raw;
                String wx = (o.optString("wxString", "") + " " + mainBody).toUpperCase();
                if (wx.matches(".*(^|\\s)(\\+|-)?(TSRA|TSGR|SHRA|RA|DZ|TS)(\\s|$).*")) {
                    String icao = o.optString("icaoId", "METAR");
                    return "LIVE METAR " + icao + ": Rain observed nearby (" + Math.round(distKm) + " km)";
                }
            }
        } catch (Exception ignored) {
            // Optional backup only
        }
        return null;
    }

    private static JSONObject httpGetJson(String urlStr) throws Exception {
        HttpURLConnection conn = (HttpURLConnection) new URL(urlStr).openConnection();
        conn.setConnectTimeout(8000);
        conn.setReadTimeout(8000);
        conn.setRequestProperty("Accept", "application/json");
        try (BufferedReader br = new BufferedReader(new InputStreamReader(conn.getInputStream()))) {
            StringBuilder sb = new StringBuilder();
            String line;
            while ((line = br.readLine()) != null) sb.append(line);
            return new JSONObject(sb.toString());
        } finally {
            conn.disconnect();
        }
    }

    private static String wmoLabel(int code) {
        if (code == 0) return "Clear Sky";
        if (code == 1 || code == 2) return "Partly Cloudy";
        if (code == 3) return "Overcast";
        if (code == 45 || code == 48) return "Misty Fog";
        if (code >= 51 && code <= 57) return "Light Drizzle";
        if (code >= 61 && code <= 67) return "Rain";
        if (code >= 71 && code <= 77) return "Snowfall";
        if (code >= 80 && code <= 82) return "Rain Showers";
        if (code >= 95) return "Thunderstorm";
        return "Variable Clouds";
    }
}
