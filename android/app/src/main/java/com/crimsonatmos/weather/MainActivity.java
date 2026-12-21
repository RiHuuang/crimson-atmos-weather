package com.crimsonatmos.weather;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.location.Location;
import android.location.LocationManager;
import android.os.Bundle;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;

import androidx.annotation.NonNull;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;

import com.getcapacitor.BridgeActivity;

import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
    private static final int REQ_LOCATION_CODE = 1001;
    public static final String PREFS_NAME = "crimson_precise_loc";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        attachNativeLocationBridge();
        ensureLocationPermissionAndSeedWidget();
    }

    @Override
    public void onStart() {
        super.onStart();
        attachNativeLocationBridge();
    }

    private void attachNativeLocationBridge() {
        try {
            if (getBridge() != null && getBridge().getWebView() != null) {
                WebView webView = getBridge().getWebView();
                webView.addJavascriptInterface(new CrimsonLocationBridge(this), "CrimsonNativeLocation");
            }
        } catch (Exception ignored) {
            // Bridge not yet ready
        }
    }

    private void ensureLocationPermissionAndSeedWidget() {
        boolean fine = ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_FINE_LOCATION)
            == PackageManager.PERMISSION_GRANTED;
        boolean coarse = ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_COARSE_LOCATION)
            == PackageManager.PERMISSION_GRANTED;

        if (!fine && !coarse) {
            ActivityCompat.requestPermissions(
                this,
                new String[]{
                    Manifest.permission.ACCESS_FINE_LOCATION,
                    Manifest.permission.ACCESS_COARSE_LOCATION
                },
                REQ_LOCATION_CODE
            );
        } else {
            syncBestLastLocationToPrefs(this);
        }
    }

    @Override
    public void onRequestPermissionsResult(
        int requestCode,
        @NonNull String[] permissions,
        @NonNull int[] grantResults
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == REQ_LOCATION_CODE) {
            boolean granted = false;
            for (int res : grantResults) {
                if (res == PackageManager.PERMISSION_GRANTED) {
                    granted = true;
                    break;
                }
            }
            if (granted) {
                syncBestLastLocationToPrefs(this);
                Intent refresh = new Intent(this, CrimsonAtmosWidgetProvider.class);
                refresh.setAction(CrimsonAtmosWidgetProvider.ACTION_REFRESH);
                sendBroadcast(refresh);
            }
        }
    }

    public static Location getBestLastKnownLocation(Context context) {
        boolean fine = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION)
            == PackageManager.PERMISSION_GRANTED;
        boolean coarse = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_COARSE_LOCATION)
            == PackageManager.PERMISSION_GRANTED;
        if (!fine && !coarse) return null;

        LocationManager lm = (LocationManager) context.getSystemService(Context.LOCATION_SERVICE);
        if (lm == null) return null;

        String[] providers = new String[]{
            LocationManager.GPS_PROVIDER,
            LocationManager.NETWORK_PROVIDER,
            LocationManager.PASSIVE_PROVIDER
        };
        Location best = null;
        for (String provider : providers) {
            try {
                Location loc = lm.getLastKnownLocation(provider);
                if (loc == null) continue;
                if (best == null) {
                    best = loc;
                } else {
                    long ageDiffMs = loc.getTime() - best.getTime();
                    boolean significantlyNewer = ageDiffMs > 120_000;
                    boolean significantlyOlder = ageDiffMs < -120_000;
                    boolean moreAccurate = loc.getAccuracy() < best.getAccuracy();
                    if (significantlyNewer || (!significantlyOlder && moreAccurate)) {
                        best = loc;
                    }
                }
            } catch (SecurityException ignored) {
                // Permission revoked mid-flight
            } catch (Exception ignored) {
                // Provider unavailable
            }
        }
        return best;
    }

    private static void syncBestLastLocationToPrefs(Context context) {
        Location loc = getBestLastKnownLocation(context);
        if (loc == null) return;
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit()
            .putString("lat", String.valueOf(loc.getLatitude()))
            .putString("lon", String.valueOf(loc.getLongitude()))
            .putFloat("accuracy", loc.getAccuracy())
            .putLong("updatedAt", loc.getTime())
            .apply();
    }

    private static final class CrimsonLocationBridge {
        private final Context appContext;

        CrimsonLocationBridge(Context context) {
            this.appContext = context.getApplicationContext();
        }

        @JavascriptInterface
        public void saveLocation(double lat, double lon, String label, double accuracyM) {
            if (!Double.isFinite(lat) || !Double.isFinite(lon)) return;
            SharedPreferences prefs = appContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            prefs.edit()
                .putString("lat", String.valueOf(lat))
                .putString("lon", String.valueOf(lon))
                .putString("label", label != null ? label : "")
                .putFloat("accuracy", (float) accuracyM)
                .putLong("updatedAt", System.currentTimeMillis())
                .apply();

            Intent refresh = new Intent(appContext, CrimsonAtmosWidgetProvider.class);
            refresh.setAction(CrimsonAtmosWidgetProvider.ACTION_REFRESH);
            appContext.sendBroadcast(refresh);
        }

        @JavascriptInterface
        public String getNativeLocation() {
            try {
                Location live = getBestLastKnownLocation(appContext);
                if (live != null) {
                    JSONObject obj = new JSONObject();
                    obj.put("lat", live.getLatitude());
                    obj.put("lon", live.getLongitude());
                    obj.put("accuracy", live.getAccuracy());
                    return obj.toString();
                }

                SharedPreferences prefs = appContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
                String latStr = prefs.getString("lat", null);
                String lonStr = prefs.getString("lon", null);
                if (latStr != null && lonStr != null) {
                    JSONObject obj = new JSONObject();
                    obj.put("lat", Double.parseDouble(latStr));
                    obj.put("lon", Double.parseDouble(lonStr));
                    obj.put("accuracy", prefs.getFloat("accuracy", 0f));
                    return obj.toString();
                }
            } catch (Exception ignored) {
                // Return null on failure
            }
            return null;
        }
    }
}
