package app.riseup.alarm;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import androidx.core.content.ContextCompat;
import org.json.JSONObject;

/**
 * Receives exact alarm broadcasts from AlarmManager, saves the pending trigger payload,
 * schedules the next occurrence for repeating alarms, and launches AlarmForegroundService.
 */
public class AlarmReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        String alarmId = intent != null ? intent.getStringExtra(AlarmScheduler.EXTRA_ALARM_ID) : null;
        if (alarmId == null || alarmId.isEmpty()) return;

        JSONObject stored = AlarmStore.findAlarmById(context, alarmId);
        JSONObject trigger = new JSONObject();
        long triggeredAt = System.currentTimeMillis();

        try {
            if (stored != null) {
                trigger.put("alarmId", stored.optString("id", alarmId));
                trigger.put("time", stored.optString("time", "07:00"));
                trigger.put("habit", stored.optString("habit", "read"));
                trigger.put("customHabitId", stored.optString("customHabitId", ""));
                trigger.put("customHabitName", stored.optString("customHabitName", ""));
                trigger.put("label", stored.optString("label", "Wake up"));
                trigger.put("tone", stored.optString("tone", "baby_cry"));
                trigger.put("volume", stored.optInt("volume", 100));
                trigger.put("vibrateEnabled", stored.optBoolean("vibrateEnabled", true));
            } else {
                trigger.put("alarmId", alarmId);
                trigger.put("time", "07:00");
                trigger.put("habit", "read");
                trigger.put("label", "Wake up");
                trigger.put("tone", "baby_cry");
                trigger.put("volume", 100);
                trigger.put("vibrateEnabled", true);
            }
            trigger.put("triggeredAt", triggeredAt);
            trigger.put("isTest", false);
        } catch (Exception ignored) {}

        AlarmStore.savePendingTrigger(context, trigger);
        AlarmScheduler.rescheduleSingle(context, alarmId);

        Intent serviceIntent = new Intent(context, AlarmForegroundService.class);
        serviceIntent.setAction(AlarmForegroundService.ACTION_START_RINGING);
        serviceIntent.putExtra(AlarmForegroundService.EXTRA_TRIGGER_JSON, trigger.toString());
        ContextCompat.startForegroundService(context, serviceIntent);
    }
}
