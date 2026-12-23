package app.riseup.alarm;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.media.AudioAttributes;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;
import android.util.Log;
import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;
import org.json.JSONObject;

/**
 * Foreground service that loops loud alarm audio on the Alarm audio stream,
 * vibrates continuously, acquires a bounded WakeLock, and shows a high-priority
 * full-screen lockscreen notification until stopped by RiseUp.
 */
public class AlarmForegroundService extends Service {
    private static final String TAG = "RiseUpAlarmService";
    public static final String CHANNEL_ID = "riseup_alarm_channel_v1";
    public static final int NOTIFICATION_ID = 7001;

    public static final String ACTION_START_RINGING = "app.riseup.alarm.START_RINGING";
    public static final String ACTION_STOP_RINGING = "app.riseup.alarm.STOP_RINGING";
    public static final String ACTION_SET_VOLUME = "app.riseup.alarm.SET_VOLUME";
    public static final String EXTRA_TRIGGER_JSON = "riseup_trigger_json";
    public static final String EXTRA_VOLUME = "riseup_volume";

    private static final long MAX_WAKELOCK_MS = 15L * 60L * 1000L; // 15-minute safety cap

    private MediaPlayer mediaPlayer;
    private Vibrator vibrator;
    private PowerManager.WakeLock wakeLock;
    private int currentVolume = 100;

    @Override
    public void onCreate() {
        super.onCreate();
        createAlarmChannel();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null) {
            stopAlarmAndSelf();
            return START_NOT_STICKY;
        }

        String action = intent.getAction();
        if (ACTION_STOP_RINGING.equals(action)) {
            stopAlarmAndSelf();
            return START_NOT_STICKY;
        }

        if (ACTION_SET_VOLUME.equals(action)) {
            currentVolume = Math.max(10, Math.min(100, intent.getIntExtra(EXTRA_VOLUME, 100)));
            applyPlayerVolume(currentVolume);
            return START_STICKY;
        }

        String triggerJson = intent.getStringExtra(EXTRA_TRIGGER_JSON);
        JSONObject trigger = new JSONObject();
        if (triggerJson != null && !triggerJson.isEmpty()) {
            try {
                trigger = new JSONObject(triggerJson);
            } catch (Exception ignored) {}
        }

        String label = trigger.optString("label", "Time to wake up");
        currentVolume = Math.max(10, Math.min(100, trigger.optInt("volume", 100)));
        boolean vibrateEnabled = trigger.optBoolean("vibrateEnabled", true);

        Notification notification = buildAlarmNotification(label, trigger.toString());
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(
                NOTIFICATION_ID,
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
            );
        } else {
            startForeground(NOTIFICATION_ID, notification);
        }

        acquireWakeLock();
        startLoopingSound(currentVolume);
        if (vibrateEnabled) {
            startLoopingVibration();
        } else {
            stopVibration();
        }

        // Notify in-process listener if the WebView is already running.
        RiseUpAlarmPlugin.notifyAlarmTriggered(trigger);

        // Bring MainActivity forward over the lock screen.
        Intent activityIntent = buildOpenAppIntent(trigger.toString());
        try {
            startActivity(activityIntent);
        } catch (Exception ex) {
            Log.w(TAG, "Background activity launch blocked; full-screen notification will surface: " + ex.getMessage());
        }

        return START_STICKY;
    }

    private void createAlarmChannel() {
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;

        NotificationChannel channel = new NotificationChannel(
            CHANNEL_ID,
            "Wake-up Alarms",
            NotificationManager.IMPORTANCE_HIGH
        );
        channel.setDescription("Full-screen wake-up alarms that ring until you complete your habit.");
        channel.enableVibration(false); // Service manages continuous vibration pattern
        channel.setSound(null, null);   // Service plays audio on USAGE_ALARM
        channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        channel.setBypassDnd(true);
        nm.createNotificationChannel(channel);
    }

    private Intent buildOpenAppIntent(String triggerJson) {
        Intent intent = new Intent(this, MainActivity.class);
        intent.setAction("app.riseup.alarm.OPEN_RINGING");
        intent.putExtra(AlarmScheduler.EXTRA_IS_ALARM_LAUNCH, true);
        intent.putExtra(EXTRA_TRIGGER_JSON, triggerJson);
        intent.setFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK
                | Intent.FLAG_ACTIVITY_SINGLE_TOP
                | Intent.FLAG_ACTIVITY_CLEAR_TOP
        );
        return intent;
    }

    private Notification buildAlarmNotification(String label, String triggerJson) {
        Intent openIntent = buildOpenAppIntent(triggerJson);
        PendingIntent fullScreenPi = PendingIntent.getActivity(
            this,
            NOTIFICATION_ID,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        String title = (label != null && !label.trim().isEmpty()) ? label.trim() : "RiseUp Alarm";

        return new NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
            .setContentTitle(title)
            .setContentText("Tap to prove your morning habit and stop the alarm.")
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setOngoing(true)
            .setAutoCancel(false)
            .setContentIntent(fullScreenPi)
            .setFullScreenIntent(fullScreenPi, true)
            .build();
    }

    private void acquireWakeLock() {
        releaseWakeLock();
        try {
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            if (pm != null) {
                wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "RiseUp:AlarmWakeLock");
                wakeLock.acquire(MAX_WAKELOCK_MS);
            }
        } catch (Exception ex) {
            Log.w(TAG, "WakeLock acquisition failed: " + ex.getMessage());
        }
    }

    private void releaseWakeLock() {
        try {
            if (wakeLock != null && wakeLock.isHeld()) {
                wakeLock.release();
            }
        } catch (Exception ignored) {}
        wakeLock = null;
    }

    private void startLoopingSound(int volumePct) {
        stopSound();
        try {
            // Boost device alarm stream slightly only if muted? Never override user hardware silently;
            // respect system Alarm volume stream and apply app percentage (10..100%).
            Uri alarmUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM);
            if (alarmUri == null) {
                alarmUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE);
            }
            if (alarmUri == null) {
                alarmUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
            }

            AudioAttributes attrs = new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_ALARM)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build();

            mediaPlayer = new MediaPlayer();
            mediaPlayer.setAudioAttributes(attrs);
            mediaPlayer.setDataSource(getApplicationContext(), alarmUri);
            mediaPlayer.setLooping(true);
            mediaPlayer.prepare();
            applyPlayerVolume(volumePct);
            mediaPlayer.start();
        } catch (Exception ex) {
            Log.e(TAG, "Failed to start native alarm audio: " + ex.getMessage());
            stopSound();
        }
    }

    private void applyPlayerVolume(int volumePct) {
        if (mediaPlayer == null) return;
        float v = Math.max(0.1f, Math.min(1.0f, volumePct / 100f));
        try {
            mediaPlayer.setVolume(v, v);
        } catch (Exception ignored) {}
    }

    private void stopSound() {
        if (mediaPlayer != null) {
            try {
                if (mediaPlayer.isPlaying()) mediaPlayer.stop();
            } catch (Exception ignored) {}
            try {
                mediaPlayer.release();
            } catch (Exception ignored) {}
            mediaPlayer = null;
        }
    }

    private void startLoopingVibration() {
        stopVibration();
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                VibratorManager vm = (VibratorManager) getSystemService(Context.VIBRATOR_MANAGER_SERVICE);
                vibrator = vm != null ? vm.getDefaultVibrator() : null;
            } else {
                vibrator = (Vibrator) getSystemService(Context.VIBRATOR_SERVICE);
            }
            if (vibrator != null && vibrator.hasVibrator()) {
                long[] pattern = new long[] {0, 600, 300, 600, 300};
                vibrator.vibrate(VibrationEffect.createWaveform(pattern, 0));
            }
        } catch (Exception ex) {
            Log.w(TAG, "Vibration unavailable: " + ex.getMessage());
        }
    }

    private void stopVibration() {
        try {
            if (vibrator != null) {
                vibrator.cancel();
            }
        } catch (Exception ignored) {}
    }

    private void stopAlarmAndSelf() {
        stopSound();
        stopVibration();
        releaseWakeLock();
        stopForeground(STOP_FOREGROUND_REMOVE);
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) {
            nm.cancel(NOTIFICATION_ID);
        }
        stopSelf();
    }

    @Override
    public void onDestroy() {
        stopSound();
        stopVibration();
        releaseWakeLock();
        super.onDestroy();
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
