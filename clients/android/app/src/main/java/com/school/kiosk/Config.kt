package com.school.kiosk

import android.content.Context
import android.content.SharedPreferences
import android.util.Log
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKeys

/**
 * Persistent client configuration for the Kiosk Manager Android client
 * (Phase 6). [Agent: Client-Android] [Phase 6]
 *
 * Storage choice: EncryptedSharedPreferences (MasterKey AES256-GCM) holds
 * the API token, kiosk identity, preset cache and app version. If the
 * encrypted store cannot be created (corrupt keystore, restricted device),
 * we fall back to plain SharedPreferences so the kiosk keeps working.
 *
 * Usage: call [init] once from MainActivity.onCreate before any access.
 */
object Config {

    /** Version reported to /api/client/activate and heartbeats. */
    const val APP_VERSION: String = "1.2.0"

    private const val TAG = "Config"
    private const val ENCRYPTED_FILE = "kiosk_encrypted_prefs"
    private const val PLAIN_FALLBACK_FILE = "kiosk_prefs_plain"

    private const val KEY_SERVER_URL = "server_url"
    private const val KEY_API_TOKEN = "api_token"
    private const val KEY_KIOSK_ID = "kiosk_id"
    private const val KEY_KIOSK_SERIAL = "kiosk_serial"
    private const val KEY_PRESET_CACHE = "preset_cache"
    private const val KEY_APP_VERSION = "app_version"

    @Volatile
    private var prefs: SharedPreferences? = null

    /** Creates the preference store. Idempotent; safe to call repeatedly. */
    @Synchronized
    fun init(context: Context) {
        if (prefs != null) return
        val appContext = context.applicationContext
        prefs = try {
            // security-crypto 1.0.0: MasterKeys.getOrCreate возвращает алиас
            // ключа (String), а EncryptedSharedPreferences.create первым
            // аргументом принимает этот алиас (а не объект MasterKey).
            val masterKeyAlias = MasterKeys.getOrCreate(MasterKeys.AES256_GCM_SPEC)
            EncryptedSharedPreferences.create(
                masterKeyAlias,
                ENCRYPTED_FILE,
                appContext,
                EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
                EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
            )
        } catch (err: Exception) {
            Log.w(TAG, "EncryptedSharedPreferences unavailable; using plain storage", err)
            appContext.getSharedPreferences(PLAIN_FALLBACK_FILE, Context.MODE_PRIVATE)
        }
    }

    private fun store(): SharedPreferences =
        prefs ?: throw IllegalStateException("Config.init(context) was not called")

    /** Base URL formatted for Retrofit (must end with a slash). Пуст, пока
     *  адрес не задан — вызывающий код обязан проверить [hasServerUrl]. */
    fun apiBaseUrl(): String {
        val u = serverUrl
        if (u.isBlank()) return ""
        return if (u.endsWith("/")) u else "$u/"
    }

    /** Base URL without a trailing slash, for joining relative media paths. */
    fun apiRoot(): String = serverUrl.trimEnd('/')

    // ---------- Stored values ----------

    /**
     * Адрес сервера Kiosk Manager (например "http://192.168.1.10:8000").
     * Вводится оператором на экране настройки при первом запуске — НЕ зашит
     * в APK. Пуст до настройки; пока пуст, киоск показывает экран настройки.
     */
    var serverUrl: String
        get() = store().getString(KEY_SERVER_URL, "") ?: ""
        set(value) {
            store().edit().putString(KEY_SERVER_URL, value.trim()).apply()
        }

    /** True when a server address has been configured. */
    val hasServerUrl: Boolean
        get() = serverUrl.isNotBlank()

    var apiToken: String?
        get() = store().getString(KEY_API_TOKEN, null)
        set(value) {
            store().edit().putString(KEY_API_TOKEN, value).apply()
        }

    var kioskId: String?
        get() = store().getString(KEY_KIOSK_ID, null)
        set(value) {
            store().edit().putString(KEY_KIOSK_ID, value).apply()
        }

    var kioskSerial: String?
        get() = store().getString(KEY_KIOSK_SERIAL, null)
        set(value) {
            store().edit().putString(KEY_KIOSK_SERIAL, value).apply()
        }

    /** Last successfully received preset payload as a JSON string. */
    var presetCache: String?
        get() = store().getString(KEY_PRESET_CACHE, null)
        set(value) {
            store().edit().putString(KEY_PRESET_CACHE, value).apply()
        }

    /** True when an API token exists, i.e. the kiosk is activated. */
    val hasToken: Boolean
        get() = !apiToken.isNullOrEmpty()

    /** Records the running app version for diagnostics. */
    fun saveAppVersion() {
        store().edit().putString(KEY_APP_VERSION, APP_VERSION).apply()
    }

    fun appVersion(): String? = store().getString(KEY_APP_VERSION, null)
}