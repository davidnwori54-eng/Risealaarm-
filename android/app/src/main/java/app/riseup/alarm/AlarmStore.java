package app.riseup.alarm;

import android.content.Context;
import android.content.SharedPreferences;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Stores enabled alarms and the active pending alarm trigger in device-protected
 * SharedPreferences so alarms can reschedule even on locked reboot (direct boot).
 */
public final class AlarmStore {
    private static final String PREFS_NAME = "riseup_alarms_prefs";
    private static final String KEY_ALARMS_JSON = "alarms_json";
    private static final String KEY_PENDING_TRIGGER_JSON = "pending_trigger_json";
    private static final String KEY_SCHEDULED_IDS_JSON = "scheduled_ids_json";

    private AlarmStore() {}

    private static SharedPreferences getPrefs(Context context) {
        Context storageContext = context.createDeviceProtectedStorageContext();
        return storageContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    }

    public static void saveAlarms(Context context, JSONArray alarms) {
        getPrefs(context).edit().putString(KEY_ALARMS_JSON, alarms.toString()).apply();
    }

    public static JSONArray loadAlarms(Context context) {
        String raw = getPrefs(context).getString(KEY_ALARMS_JSON, "[]");
        try {
            return new JSONArray(raw);
        } catch (Exception ignored) {
            return new JSONArray();
        }
    }

    public static void saveScheduledIds(Context context, JSONArray ids) {
        getPrefs(context).edit().putString(KEY_SCHEDULED_IDS_JSON, ids.toString()).apply();
    }

    public static JSONArray loadScheduledIds(Context context) {
        String raw = getPrefs(context).getString(KEY_SCHEDULED_IDS_JSON, "[]");
        try {
            return new JSONArray(raw);
        } catch (Exception ignored) {
            return new JSONArray();
        }
    }

    public static void savePendingTrigger(Context context, JSONObject trigger) {
        getPrefs(context).edit().putString(KEY_PENDING_TRIGGER_JSON, trigger.toString()).apply();
    }

    public static JSONObject loadPendingTrigger(Context context) {
        String raw = getPrefs(context).getString(KEY_PENDING_TRIGGER_JSON, null);
        if (raw == null || raw.isEmpty()) {
            return null;
        }
        try {
            return new JSONObject(raw);
        } catch (Exception ignored) {
            return null;
        }
    }

    public static void clearPendingTrigger(Context context) {
        getPrefs(context).edit().remove(KEY_PENDING_TRIGGER_JSON).apply();
    }

    public static JSONObject findAlarmById(Context context, String alarmId) {
        if (alarmId == null || alarmId.isEmpty()) return null;
        JSONArray alarms = loadAlarms(context);
        for (int i = 0; i < alarms.length(); i++) {
            JSONObject obj = alarms.optJSONObject(i);
            if (obj != null && alarmId.equals(obj.optString("id"))) {
                return obj;
            }
        }
        return null;
    }
}
