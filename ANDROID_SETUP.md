# RiseUp Android Build & Phone Setup Guide

This guide covers every manual step you need to do (no coding or secret keys in the repo required) to build the RiseUp Android app, sign in with Google, and make alarms ring reliably on your phone.

---

## Part 1: Before You Build (One-Time Setup on the Web or Phone Browser)

1. **Publish the latest web version first**
   - In AI Studio, click **Publish** so your shared web address (`https://ais-pre-wptlasyp5bty7irpyuiy4n-782718205555.europe-west1.run.app`) includes the Android CORS headers and latest server fixes.
   - This is the address the Android app calls for AI habit steps and reading/habit photo checks (your `GEMINI_API_KEY` stays safely on the server).

2. **Push this project to GitHub**
   - Use the **GitHub** sync option in AI Studio to save this repository to your GitHub account.

3. **Run the first APK build on GitHub**
   - Open your GitHub repo → **Actions** tab → **Build Android Debug APK** → **Run workflow**.
   - Wait a few minutes until it turns green.
   - In the build log, open **Print debug keystore fingerprints** and copy the **SHA1** fingerprint (for example: `AA:BB:CC:...`).
   - Scroll down to **Artifacts** and download **riseup-debug-apk** (zip containing `app-debug.apk`).

---

## Part 2: Turn On Google Sign-In for Android (One-Time Setup)

1. Open [Firebase Console](https://console.firebase.google.com/) and choose your project (`sunny-metrics-kskhn`).
2. Tap the **gear icon** → **Project settings** → **Your apps** → **Add app** → **Android**.
3. Enter:
   - **Android package name:** `app.riseup.alarm`
   - **App nickname:** `RiseUp Android`
   - **Debug signing certificate SHA-1:** paste the `SHA1` you copied from the GitHub build log.
4. Click **Register app**, then **Download `google-services.json`**.
5. Make sure **Authentication → Sign-in method → Google** is still enabled in Firebase Console.
6. Base64-encode `google-services.json` (on any computer or free offline converter — never commit the file publicly):
   - macOS/Linux: `base64 -i google-services.json | tr -d '\n'`
   - Windows PowerShell: `[Convert]::ToBase64String([IO.File]::ReadAllBytes("google-services.json"))`
7. In your GitHub repo, go to **Settings → Secrets and variables → Actions → New repository secret**:
   - **Name:** `GOOGLE_SERVICES_JSON_BASE64`
   - **Value:** the base64 string from step 6
8. Go back to **Actions → Build Android Debug APK → Run workflow** to build a fresh APK with Google Sign-In enabled.

*(Important note: GitHub creates a fresh debug keystore on each new runner unless you reuse one. If Google Sign-In says `DEVELOPER_ERROR` / SHA-1 mismatch after a future rebuild, add the new SHA-1 from that build's log into Firebase Console → Android app → **Add fingerprint**.)*

---

## Part 3: Install & Set Up on Your Android Phone

1. Download **riseup-debug-apk** from GitHub Actions → Artifacts, unzip it, and tap **`app-debug.apk`**.
2. If Android asks, tap **Settings** → turn on **Allow from this source** for your browser/Files app, then tap **Install**.
   - If Play Protect warns that it's an unrecognized developer build, tap **More details → Install anyway** (normal for personal debug APKs).
3. Open **RiseUp** and tap **Continue with Google**.
4. Open the **Settings** tab inside RiseUp and check **Android Alarm Permissions** — tap every yellow item to turn it on:
   - **Notifications:** Allow (required for alarm sound & pop-up).
   - **Exact Alarms:** Turn on **Allow setting alarms and reminders** (Android 12+).
   - **Full-Screen Alarm:** Turn on **Allow full-screen notifications** (Android 14+ so the alarm opens over your lock screen).
   - **Unrestricted Battery:** Choose **Allow / Unrestricted** so Android does not pause alarms overnight.
   - **Camera:** Allow (only used when you verify a reading page or photo habit).
   - **Microphone:** Allow (only used live during singing/voice checks; never recorded or saved).
5. **Phone brand battery tips (very important for overnight alarms):**
   - **Samsung:** Settings → Battery → Background usage limits → Never sleeping apps → add **RiseUp**.
   - **Xiaomi / Redmi / POCO:** App Info → Battery saver → **No restrictions**, and enable **Autostart**.
   - **OnePlus / OPPO / Realme:** App Info → Battery usage → **Allow background activity** & **Allow auto-launch**.
   - **Pixel / Motorola:** App Info → App battery usage → **Unrestricted**.
6. **Quick test before sleeping:**
   - Make sure your phone's **Alarm volume** slider (not just Media volume) is turned up.
   - Create a test alarm 2 minutes from now, lock your screen, and confirm RiseUp wakes the screen and rings until you finish your habit check or hold Emergency Stop for 10 seconds.

---

## Security Notes
- No API keys, OAuth client secrets, or keystores are stored in the repository.
- Your `GEMINI_API_KEY` stays strictly on your published web server.
- Your Android `google-services.json` is injected at build time from your private GitHub secret `GOOGLE_SERVICES_JSON_BASE64`.
- All network calls use HTTPS only (`cleartextTrafficPermitted="false"`).
