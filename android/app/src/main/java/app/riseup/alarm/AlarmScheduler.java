package app.riseup.alarm;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.util.Log;
import java.util.Calendar;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Schedules exact wake-up alarms using AlarmManager.setAlarmClock() so they wake
 * the phone out of Doze mode, show the system alarm indicator, and fire reliably.
 */
public final class AlarmScheduler {
    private static final String TAG = "RiseUpAlarmScheduler";
    public static final String EXTRA_ALARM_ID = "riseup_alarm_id";
    public static final String EXTRA_TRIGGER_AT = "riseup_trigger_at";
    public static final String EXTRA_IS_ALARM_LAUNCH = "riseup_is_alarm_launch";

    private AlarmScheduler() {}

    public static int requestCodeFor(String alarmId) {
        return Math.abs((alarmId != null ? alarmId : "riseup").hashCode() & 0x7FFFFFFF);
    }

    public static void syncAndSchedule(Context context, JSONArray alarms) {
        AlarmManager alarmManager = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (alarmManager == null) return;

        // Cancel previously scheduled alarms before re-registering updated ones.
        cancelPreviouslyScheduled(context, alarmManager);

        AlarmStore.saveAlarms(context, alarms);
        JSONArray nextScheduledIds = new JSONArray();
        long nowMs = System.currentTimeMillis();

        for (int i = 0; i < alarms.length(); i++) {
            JSONObject alarm = alarms.optJSONObject(i);
            if (alarm == null || !alarm.optBoolean("enabled", false)) continue;
            String alarmId = alarm.optString("id", "");
            if (alarmId.isEmpty()) continue;

            long nextMs = computeNextTriggerMillis(alarm, nowMs);
            if (nextMs <= nowMs) continue;

            if (scheduleExact(context, alarmManager, alarm, nextMs)) {
                nextScheduledIds.put(alarmId);
            }
        }

        AlarmStore.saveScheduledIds(context, nextScheduledIds);
    }

    public static void rescheduleAll(Context context) {
        JSONArray alarms = AlarmStore.loadAlarms(context);
        syncAndSchedule(context, alarms);
    }

    public static void rescheduleSingle(Context context, String alarmId) {
        AlarmManager alarmManager = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (alarmManager == null || alarmId == null || alarmId.isEmpty()) return;

        JSONObject alarm = AlarmStore.findAlarmById(context, alarmId);
        if (alarm == null || !alarm.optBoolean("enabled", false)) return;

        JSONArray days = alarm.optJSONArray("days");
        if (days == null || days.length() == 0) {
            // One-time alarm: mark disabled locally after firing.
            try {
                alarm.put("enabled", false);
                JSONArray all = AlarmStore.loadAlarms(context);
                for (int i = 0; i < all.length(); i++) {
                    JSONObject item = all.optJSONObject(i);
                    if (item != null && alarmId.equals(item.optString("id"))) {
                        item.put("enabled", false);
                        break;
                    }
                }
                AlarmStore.saveAlarms(context, all);
            } catch (Exception ignored) {}
            return;
        }

        // Move base slightly forward so we schedule the next repeating day, not the current minute.
        long nextMs = computeNextTriggerMillis(alarm, System.currentTimeMillis() + 61_000L);
        if (nextMs > System.currentTimeMillis()) {
            scheduleExact(context, alarmManager, alarm, nextMs);
        }
    }

    private static void cancelPreviouslyScheduled(Context context, AlarmManager alarmManager) {
        JSONArray prevIds = AlarmStore.loadScheduledIds(context);
        for (int i = 0; i < prevIds.length(); i++) {
            String alarmId = prevIds.optString(i, "");
            if (alarmId.isEmpty()) continue;
            PendingIntent pi = buildReceiverIntent(context, alarmId, 0L, PendingIntent.FLAG_NO_CREATE);
            if (pi != null) {
                alarmManager.cancel(pi);
                pi.cancel();
            }
        }
    }

    private static boolean scheduleExact(
        Context context,
        AlarmManager alarmManager,
        JSONObject alarm,
        long triggerAtMs
    ) {
        String alarmId = alarm.optString("id", "");
        PendingIntent fireIntent = buildReceiverIntent(
            context,
            alarmId,
            triggerAtMs,
            PendingIntent.FLAG_UPDATE_CURRENT
        );
        if (fireIntent == null) return false;

        try {
            Intent showIntent = new Intent(context, MainActivity.class);
            showIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            PendingIntent showPi = PendingIntent.getActivity(
                context,
                requestCodeFor(alarmId),
                showIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
            );
            AlarmManager.AlarmClockInfo info = new AlarmManager.AlarmClockInfo(triggerAtMs, showPi);
            alarmManager.setAlarmClock(info, fireIntent);
            return true;
        } catch (SecurityException secEx) {
            Log.w(TAG, "Exact alarm permission missing; trying fallback: " + secEx.getMessage());
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && !alarmManager.canScheduleExactAlarms()) {
                    alarmManager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMs, fireIntent);
                } else {
                    alarmManager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMs, fireIntent);
                }
                return true;
            } catch (Exception fallbackEx) {
                Log.e(TAG, "Failed to schedule alarm fallback: " + fallbackEx.getMessage());
                return false;
            }
        }
    }

    private static PendingIntent buildReceiverIntent(
        Context context,
        String alarmId,
        long triggerAtMs,
        int baseFlags
    ) {
        Intent intent = new Intent(context, AlarmReceiver.class);
        intent.setAction("app.riseup.alarm.ACTION_FIRE_" + alarmId);
        intent.putExtra(EXTRA_ALARM_ID, alarmId);
        intent.putExtra(EXTRA_TRIGGER_AT, triggerAtMs);
        int flags = baseFlags | PendingIntent.FLAG_IMMUTABLE;
        return PendingIntent.getBroadcast(context, requestCodeFor(alarmId), intent, flags);
    }

    /**
     * Computes next occurrence matching JS day indices (0=Sunday .. 6=Saturday).
     */
    public static long computeNextTriggerMillis(JSONObject alarm, long fromMs) {
        String time = alarm.optString("time", "07:00");
        String[] parts = time.split(":");
        int hour = 7;
        int minute = 0;
        try {
            if (parts.length >= 2) {
                hour = Math.max(0, Math.min(23, Integer.parseInt(parts[0].trim())));
                minute = Math.max(0, Math.min(59, Integer.parseInt(parts[1].trim())));
            }
        } catch (NumberFormatException ignored) {}

        JSONArray days = alarm.optJSONArray("days");
        for (int offset = 0; offset <= 7; offset++) {
            Calendar cal = Calendar.getInstance();
            cal.setTimeInMillis(fromMs);
            cal.set(Calendar.SECOND, 0);
            cal.set(Calendar.MILLISECOND, 0);
            cal.set(Calendar.HOUR_OF_DAY, hour);
            cal.set(Calendar.MINUTE, minute);
            cal.add(Calendar.DAY_OF_YEAR, offset);

            if (cal.getTimeInMillis() <= fromMs) continue;

            if (days == null || days.length() == 0) {
                return cal.getTimeInMillis();
            }

            int jsDay = cal.get(Calendar.DAY_OF_WEEK) - Calendar.SUNDAY; // 0..6
            for (int d = 0; d < days.length(); d++) {
                if (days.optInt(d, -1) == jsDay) {
                    return cal.getTimeInMillis();
                }
            }
        }
        return -1L;
    }
}
