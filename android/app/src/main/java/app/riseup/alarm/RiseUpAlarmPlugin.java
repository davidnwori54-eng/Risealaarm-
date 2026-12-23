package app.riseup.alarm;

import android.Manifest;
import android.app.AlarmManager;
import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Capacitor plugin exposing native Android exact alarms, foreground ringing service,
 * full-screen intent checks, and runtime camera/microphone/notification permissions.
 */
@CapacitorPlugin(
    name = "RiseUpAlarm",
    permissions = {
        @Permission(alias = "notifications", strings = {Manifest.permission.POST_NOTIFICATIONS}),
        @Permission(alias = "camera", strings = {Manifest.permission.CAMERA}),
        @Permission(alias = "microphone", strings = {Manifest.permission.RECORD_AUDIO})
    }
)
public class RiseUpAlarmPlugin extends Plugin {
    private static RiseUpAlarmPlugin activeInstance;

    @Override
    public void load() {
        super.load();
        activeInstance = this;
    }

    @Override
    protected void handleOnDestroy() {
        if (activeInstance == this) {
            activeInstance = null;
        }
        super.handleOnDestroy();
    }

    public static void notifyAlarmTriggered(JSONObject trigger) {
        RiseUpAlarmPlugin instance = activeInstance;
        if (instance == null || trigger == null) return;
        JSObject data = new JSObject();
        try {
            data = new JSObject(trigger.toString());
        } catch (Exception ignored) {}
        instance.notifyListeners("alarmTriggered", data, true);
    }

    @PluginMethod
    public void syncAlarms(PluginCall call) {
        JSArray alarms = call.getArray("alarms", new JSArray());
        JSONArray jsonAlarms = new JSONArray();
        for (int i = 0; i < alarms.length(); i++) {
            JSONObject obj = alarms.optJSONObject(i);
            if (obj != null) jsonAlarms.put(obj);
        }
        AlarmScheduler.syncAndSchedule(getContext(), jsonAlarms);
        call.resolve();
    }

    @PluginMethod
    public void startRinging(PluginCall call) {
        JSONObject trigger = new JSONObject();
        try {
            trigger.put("alarmId", call.getString("alarmId", "active"));
            trigger.put("label", call.getString("label", "Wake up"));
            trigger.put("tone", call.getString("tone", "baby_cry"));
            trigger.put("volume", call.getInt("volume", 100));
            trigger.put("vibrateEnabled", call.getBoolean("vibrateEnabled", true));
        } catch (Exception ignored) {}

        Intent intent = new Intent(getContext(), AlarmForegroundService.class);
        intent.setAction(AlarmForegroundService.ACTION_START_RINGING);
        intent.putExtra(AlarmForegroundService.EXTRA_TRIGGER_JSON, trigger.toString());
        ContextCompat.startForegroundService(getContext(), intent);
        call.resolve();
    }

    @PluginMethod
    public void stopRinging(PluginCall call) {
        Intent intent = new Intent(getContext(), AlarmForegroundService.class);
        intent.setAction(AlarmForegroundService.ACTION_STOP_RINGING);
        try {
            getContext().startService(intent);
        } catch (Exception ignored) {
            getContext().stopService(intent);
        }
        call.resolve();
    }

    @PluginMethod
    public void setVolume(PluginCall call) {
        int volume = call.getInt("volume", 100);
        Intent intent = new Intent(getContext(), AlarmForegroundService.class);
        intent.setAction(AlarmForegroundService.ACTION_SET_VOLUME);
        intent.putExtra(AlarmForegroundService.EXTRA_VOLUME, volume);
        try {
            getContext().startService(intent);
        } catch (Exception ignored) {}
        call.resolve();
    }

    @PluginMethod
    public void getPendingTrigger(PluginCall call) {
        JSONObject trigger = AlarmStore.loadPendingTrigger(getContext());
        JSObject result = new JSObject();
        if (trigger != null) {
            try {
                result.put("trigger", new JSObject(trigger.toString()));
            } catch (Exception ignored) {
                result.put("trigger", JSObject.NULL);
            }
        } else {
            result.put("trigger", JSObject.NULL);
        }
        call.resolve(result);
    }

    @PluginMethod
    public void clearPendingTrigger(PluginCall call) {
        AlarmStore.clearPendingTrigger(getContext());
        call.resolve();
    }

    @PluginMethod
    public void checkAlarmPermissions(PluginCall call) {
        Context ctx = getContext();
        JSObject status = new JSObject();

        boolean notificationsGranted = true;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            notificationsGranted = ContextCompat.checkSelfPermission(
                ctx,
                Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED;
        }
        status.put("notifications", notificationsGranted);

        boolean exactAlarmGranted = true;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
            exactAlarmGranted = am != null && am.canScheduleExactAlarms();
        }
        status.put("exactAlarm", exactAlarmGranted);

        boolean fullScreenGranted = true;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
            fullScreenGranted = nm != null && nm.canUseFullScreenIntent();
        }
        status.put("fullScreenIntent", fullScreenGranted);

        boolean cameraGranted = ContextCompat.checkSelfPermission(
            ctx,
            Manifest.permission.CAMERA
        ) == PackageManager.PERMISSION_GRANTED;
        status.put("camera", cameraGranted);

        boolean microphoneGranted = ContextCompat.checkSelfPermission(
            ctx,
            Manifest.permission.RECORD_AUDIO
        ) == PackageManager.PERMISSION_GRANTED;
        status.put("microphone", microphoneGranted);

        boolean ignoringBattery = true;
        PowerManager pm = (PowerManager) ctx.getSystemService(Context.POWER_SERVICE);
        if (pm != null) {
            ignoringBattery = pm.isIgnoringBatteryOptimizations(ctx.getPackageName());
        }
        status.put("ignoringBatteryOptimizations", ignoringBattery);

        call.resolve(status);
    }

    @PluginMethod
    public void requestNotificationPermission(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            JSObject result = new JSObject();
            result.put("granted", true);
            call.resolve(result);
            return;
        }
        if (getPermissionState("notifications") == PermissionState.GRANTED) {
            JSObject result = new JSObject();
            result.put("granted", true);
            call.resolve(result);
            return;
        }
        requestPermissionForAlias("notifications", call, "notificationsCallback");
    }

    @PermissionCallback
    private void notificationsCallback(PluginCall call) {
        JSObject result = new JSObject();
        result.put("granted", getPermissionState("notifications") == PermissionState.GRANTED);
        call.resolve(result);
    }

    @PluginMethod
    public void requestCameraPermission(PluginCall call) {
        if (getPermissionState("camera") == PermissionState.GRANTED) {
            JSObject result = new JSObject();
            result.put("granted", true);
            call.resolve(result);
            return;
        }
        requestPermissionForAlias("camera", call, "cameraCallback");
    }

    @PermissionCallback
    private void cameraCallback(PluginCall call) {
        JSObject result = new JSObject();
        result.put("granted", getPermissionState("camera") == PermissionState.GRANTED);
        call.resolve(result);
    }

    @PluginMethod
    public void requestMicrophonePermission(PluginCall call) {
        if (getPermissionState("microphone") == PermissionState.GRANTED) {
            JSObject result = new JSObject();
            result.put("granted", true);
            call.resolve(result);
            return;
        }
        requestPermissionForAlias("microphone", call, "microphoneCallback");
    }

    @PermissionCallback
    private void microphoneCallback(PluginCall call) {
        JSObject result = new JSObject();
        result.put("granted", getPermissionState("microphone") == PermissionState.GRANTED);
        call.resolve(result);
    }

    @PluginMethod
    public void openExactAlarmSettings(PluginCall call) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                Intent intent = new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM);
                intent.setData(Uri.parse("package:" + getContext().getPackageName()));
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(intent);
            } else {
                launchAppDetails();
            }
            call.resolve();
        } catch (Exception ex) {
            launchAppDetails();
            call.resolve();
        }
    }

    @PluginMethod
    public void openFullScreenIntentSettings(PluginCall call) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                Intent intent = new Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT);
                intent.setData(Uri.parse("package:" + getContext().getPackageName()));
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(intent);
            } else {
                launchAppDetails();
            }
            call.resolve();
        } catch (Exception ex) {
            launchAppDetails();
            call.resolve();
        }
    }

    @PluginMethod
    public void openBatteryOptimizationSettings(PluginCall call) {
        try {
            Intent intent = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
            intent.setData(Uri.parse("package:" + getContext().getPackageName()));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            call.resolve();
        } catch (Exception ex) {
            try {
                Intent fallback = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
                fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(fallback);
            } catch (Exception ignored) {
                launchAppDetails();
            }
            call.resolve();
        }
    }

    @PluginMethod
    public void openAppSettings(PluginCall call) {
        launchAppDetails();
        call.resolve();
    }

    private void launchAppDetails() {
        Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
        intent.setData(Uri.parse("package:" + getContext().getPackageName()));
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(intent);
    }
}
