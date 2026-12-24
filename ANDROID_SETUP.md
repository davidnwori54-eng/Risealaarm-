# RiseUp Android Setup (Phone-Only Steps)

Everything is pre-wired to use **`https://risealaarm.ai.studio`**, a fixed **debug-only keystore** (`android/app/debug.keystore.base64.txt`, decoded automatically during the build), and direct **`android/app/google-services.json`** upload. No computer or manual base64 encoding is needed.

---

## Permanent Debug SHA-1 Fingerprint
Copy this into Firebase Console (it stays the same on every build):

```text
6B:C6:6A:D4:7F:0F:F8:23:5C:CA:4D:2F:3E:98:50:4D:73:1B:E3:01
```

*(Keep your GitHub repo **private**. This keystore is debug-only—never reuse it for a Play Store release.)*

---

## 1. Before Your First Build (5 Short Steps)
1. **Publish** the latest web app in AI Studio so `https://risealaarm.ai.studio` has the latest server code and CORS support.
2. **Push** this project to a **private** GitHub repository.
3. In [Firebase Console](https://console.firebase.google.com/) → project **`sunny-metrics-kskhn`** → **Project settings** → **Add app** → **Android**:
   - Package name: **`app.riseup.alarm`**
   - Debug SHA-1: paste the fingerprint above.
   - Tap **Register app**, then **Download `google-services.json`**.
   - Check **Authentication → Sign-in method → Google** is turned on.
4. In your private GitHub repo on your phone browser, open **`android/app/`** → tap **Add file → Upload files** → choose **`google-services.json`** → **Commit changes**. (No base64 needed!)
5. Open **Actions → Build Android Debug APK → Run workflow**, wait until green, and download **`riseup-debug-apk`**.

---

## 2. Install & Set Up on Your Android Phone
1. Unzip **`riseup-debug-apk`** and tap **`app-debug.apk`**. Allow installing from your browser/Files app if asked (tap **More details → Install anyway** if Play Protect warns about a personal debug app).
2. Open **RiseUp** and tap **Continue with Google**.
3. Open **Settings → Android Alarm Permissions** inside RiseUp and turn on every yellow item:
   - **Notifications** (alarm sound & alerts)
   - **Exact Alarms** (fires on the exact minute)
   - **Full-Screen Alarm** (opens over your lock screen)
   - **Unrestricted Battery** (keeps alarms alive overnight)
   - **Camera** & **Microphone** (for page/photo and live voice checks; never saved)
4. Turn up your phone's **Alarm volume** slider and test with an alarm 2 minutes from now while the screen is locked.

### Brand Battery Tips
- **Samsung:** Settings → Battery → Background usage limits → Never sleeping apps → add **RiseUp**.
- **Xiaomi / Redmi / POCO:** App Info → Battery saver → **No restrictions**, plus **Autostart**.
- **OnePlus / OPPO / Realme:** App Info → Battery usage → **Allow background activity** & **Allow auto-launch**.
- **Pixel / Motorola:** App Info → App battery usage → **Unrestricted**.
