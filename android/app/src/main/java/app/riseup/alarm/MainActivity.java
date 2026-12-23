package app.riseup.alarm;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Bundle;
import android.view.WindowManager;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import androidx.core.content.ContextCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(RiseUpAlarmPlugin.class);
        super.onCreate(savedInstanceState);
        applyLockScreenFlagsIfAlarm(getIntent());
        configureWebViewPermissions();
        forwardAlarmTrigger(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        applyLockScreenFlagsIfAlarm(intent);
        forwardAlarmTrigger(intent);
    }

    private void applyLockScreenFlagsIfAlarm(Intent intent) {
        boolean isAlarm = intent != null && intent.getBooleanExtra(AlarmScheduler.EXTRA_IS_ALARM_LAUNCH, false);
        if (!isAlarm) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
            setShowWhenLocked(true);
            setTurnScreenOn(true);
        }
        getWindow().addFlags(
            WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
                | WindowManager.LayoutParams.FLAG_ALLOW_LOCK_WHILE_SCREEN_ON
        );
    }

    private void forwardAlarmTrigger(Intent intent) {
        if (intent == null) return;
        String raw = intent.getStringExtra(AlarmForegroundService.EXTRA_TRIGGER_JSON);
        if (raw == null || raw.isEmpty()) return;
        try {
            JSONObject trigger = new JSONObject(raw);
            AlarmStore.savePendingTrigger(this, trigger);
            RiseUpAlarmPlugin.notifyAlarmTriggered(trigger);
        } catch (Exception ignored) {}
    }

    /**
     * Grants WebView camera/microphone requests only when the corresponding Android
     * runtime permission has already been granted by the user.
     */
    private void configureWebViewPermissions() {
        if (getBridge() == null || getBridge().getWebView() == null) return;
        final WebChromeClient existingClient = new BridgeWebChromeClient(getBridge()) {
            @Override
            public void onPermissionRequest(final PermissionRequest request) {
                runOnUiThread(() -> {
                    List<String> granted = new ArrayList<>();
                    for (String res : request.getResources()) {
                        if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(res)
                            && ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.RECORD_AUDIO)
                                == PackageManager.PERMISSION_GRANTED) {
                            granted.add(res);
                        } else if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(res)
                            && ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.CAMERA)
                                == PackageManager.PERMISSION_GRANTED) {
                            granted.add(res);
                        }
                    }
                    if (!granted.isEmpty()) {
                        request.grant(granted.toArray(new String[0]));
                    } else {
                        super.onPermissionRequest(request);
                    }
                });
            }
        };
        getBridge().getWebView().setWebChromeClient(existingClient);
    }
}
