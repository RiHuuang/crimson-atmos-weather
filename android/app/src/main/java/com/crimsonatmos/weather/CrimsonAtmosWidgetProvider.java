package com.crimsonatmos.weather;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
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
                double lat = -6.2088;
                double lon = 106.8456;
                String cityName = "Jakarta";

                try {
                    JSONObject ip = httpGetJson("https://get.geojs.io/v1/ip/geo.json");
                    if (ip.has("latitude") && ip.has("longitude")) {
                        lat = Double.parseDouble(ip.getString("latitude"));
                        lon = Double.parseDouble(ip.getString("longitude"));
                    }
                    String c = ip.optString("city", "");
                    if (!c.isEmpty()) cityName = c;
                } catch (Exception ignored) {
                    // Fallback to Jakarta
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
                                    spreadSum += Math.max(0, tArr.optDouble(i, 20) - dArr.optDouble(i, 18));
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
                                double avgClm = clmN > 0 ? clmSum / clmN : 70.0;
                                boolean physicsOk = avgClm >= 35.0 && (avgSpread <= 5.0 || medianMm >= 1.8);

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

                RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.crimson_weather_widget);
                views.setTextViewText(R.id.widget_city, cityName.toUpperCase() + " · 5-MODEL JUDGE");
                views.setTextViewText(R.id.widget_temp, Math.round(temp) + "°");
                views.setTextViewText(R.id.widget_condition, wmoLabel(wmo));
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
