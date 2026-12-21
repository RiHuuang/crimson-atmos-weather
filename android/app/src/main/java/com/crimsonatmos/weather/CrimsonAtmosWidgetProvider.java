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
                loading.setTextViewText(R.id.widget_verdict, "Syncing 4 global models…");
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

                String url = "https://api.open-meteo.com/v1/forecast?latitude=" + lat
                    + "&longitude=" + lon
                    + "&current=temperature_2m,weather_code"
                    + "&hourly=precipitation,precipitation_probability"
                    + "&daily=temperature_2m_max,temperature_2m_min"
                    + "&models=ecmwf_ifs025,gfs_seamless,icon_seamless,best_match"
                    + "&forecast_days=2&timezone=auto";

                JSONObject data = httpGetJson(url);
                JSONObject current = data.optJSONObject("current");
                double temp = current != null ? current.optDouble("temperature_2m", 0) : 0;
                int wmo = current != null ? current.optInt("weather_code", 2) : 2;

                double hi = temp;
                double lo = temp;
                JSONObject daily = data.optJSONObject("daily");
                if (daily != null) {
                    JSONArray maxArr = daily.optJSONArray("temperature_2m_max_best_match");
                    if (maxArr == null) maxArr = daily.optJSONArray("temperature_2m_max");
                    JSONArray minArr = daily.optJSONArray("temperature_2m_min_best_match");
                    if (minArr == null) minArr = daily.optJSONArray("temperature_2m_min");
                    if (maxArr != null && maxArr.length() > 0 && !maxArr.isNull(0)) hi = maxArr.getDouble(0);
                    if (minArr != null && minArr.length() > 0 && !minArr.isNull(0)) lo = minArr.getDouble(0);
                }

                String verdictText = "Clear next 24h · Multi-Model Dry Lock";
                JSONObject hourly = data.optJSONObject("hourly");
                if (hourly != null) {
                    JSONArray times = hourly.optJSONArray("time");
                    String[] models = new String[]{"ecmwf_ifs025", "gfs_seamless", "icon_seamless", "best_match"};
                    if (times != null) {
                        int n = Math.min(24, times.length());
                        for (int i = 0; i < n; i++) {
                            int votes = 0;
                            int active = 0;
                            double mmSum = 0;
                            for (String m : models) {
                                JSONArray pArr = hourly.optJSONArray("precipitation_" + m);
                                if (pArr != null && i < pArr.length() && !pArr.isNull(i)) {
                                    double mm = pArr.optDouble(i, 0);
                                    mmSum += mm;
                                    active++;
                                    if (mm >= 0.25) votes++;
                                }
                            }
                            if (active > 0 && ((double) votes / active) >= 0.65 && (mmSum / active) >= 0.25) {
                                String tIso = times.getString(i);
                                String hhmm = tIso.length() >= 16 ? tIso.substring(11, 16) : tIso;
                                verdictText = hhmm + " WILL RAIN · " + votes + "/" + active + " models agree";
                                break;
                            }
                        }
                    }
                }

                RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.crimson_weather_widget);
                views.setTextViewText(R.id.widget_city, cityName.toUpperCase() + " · 4-MODEL WIDGET");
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
