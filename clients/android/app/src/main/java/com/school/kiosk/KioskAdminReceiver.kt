package com.school.kiosk

import android.app.admin.DeviceAdminReceiver
import android.content.Context
import android.content.Intent
import android.util.Log

/**
 * Device admin receiver for the kiosk client (Phase 6).
 * [Agent: Client-Android] [Phase 6]
 *
 * Declared in AndroidManifest.xml with BIND_DEVICE_ADMIN and backed by
 * res/xml/device_admin.xml (force-lock policy). Enabling it as device owner
 * unlocks Lock Task mode, which MainActivity then enters via startLockTask():
 *
 *     adb shell dpm set-device-owner com.school.kiosk/.KioskAdminReceiver
 *
 * (full instructions: README_ANDROID.md). The receiver itself only logs
 * state changes; all kiosk behaviour lives in MainActivity.
 */
class KioskAdminReceiver : DeviceAdminReceiver() {

    // DeviceAdminReceiver.onEnabled/onDisabled принимают (Context, Intent).
    override fun onEnabled(context: Context, intent: Intent) {
        super.onEnabled(context, intent)
        Log.i(TAG, "Device admin enabled")
    }

    override fun onDisabled(context: Context, intent: Intent) {
        super.onDisabled(context, intent)
        Log.i(TAG, "Device admin disabled")
    }

    private companion object {
        private const val TAG = "KioskAdminReceiver"
    }
}