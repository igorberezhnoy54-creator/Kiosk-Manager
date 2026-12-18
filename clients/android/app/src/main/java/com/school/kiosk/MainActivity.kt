package com.school.kiosk

import android.annotation.SuppressLint
import android.content.Intent
import android.content.pm.ActivityInfo
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.SystemClock
import android.util.Log
import android.webkit.JavascriptInterface
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.OnBackPressedCallback
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import com.google.gson.JsonParser
import com.google.gson.JsonObject
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import org.json.JSONObject
import retrofit2.HttpException

/**
 * Kiosk shell for Android tablets (Phase 6). [Agent: Client-Android] [Phase 6]
 *
 * Responsibilities:
 *  - WebView hosting activation.html / renderer.html (file:///android_asset);
 *  - JS bridge `window.Android` (nested KioskWebAppInterface) for activation;
 *  - Lock Task mode via startLockTask() (needs device owner, see
 *    README_ANDROID.md), immersive sticky system bars, keep-screen-on;
 *  - orientation from preset.orientation via PresetRenderer callback;
 *  - preset polling every 60 s + heartbeat every 30 s (coroutines),
 *    offline cache fallback with badge (parity with the Windows client).
 */
class MainActivity : AppCompatActivity() {

    companion object {
        private const val TAG = "MainActivity"
        // v1.1.0: опрос 60с → 20с — пресеты отрабатывают быстрее.
        private const val PRESET_POLL_INTERVAL_MS = 20_000L
        private const val HEARTBEAT_INTERVAL_MS = 30_000L
        private const val ASSET_SETUP = "file:///android_asset/setup.html"
        private const val ASSET_ACTIVATION = "file:///android_asset/activation.html"
        private const val ASSET_RENDERER = "file:///android_asset/renderer.html"
    }

    private lateinit var webView: WebView
    private lateinit var renderer: PresetRenderer

    /** Main-thread scope for polling loops and bridge-triggered calls. */
    private val mainScope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)

    private var loopsStarted = false
    private var sessionStartMs = 0L

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        Config.init(applicationContext)
        Config.saveAppVersion()
        sessionStartMs = SystemClock.uptimeMillis()

        buildWebView()
        renderer = PresetRenderer(webView) { orientation -> applyOrientation(orientation) }
        configureKioskWindow()
        setContentView(webView)
        suppressBackButton()

        // Адрес сервера вводится на экране настройки при первом запуске; после
        // этого активированный киоск сразу идёт в renderer, иначе — активация.
        when {
            !Config.hasServerUrl -> webView.loadUrl(ASSET_SETUP)
            Config.hasToken -> webView.loadUrl(ASSET_RENDERER)
            else -> webView.loadUrl(ASSET_ACTIVATION)
        }
    }

    // ---------- WebView setup ----------

    @SuppressLint("SetJavaScriptEnabled")
    private fun buildWebView() {
        webView = WebView(this)
        webView.setBackgroundColor(Color.BLACK)
        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = true
            mediaPlaybackRequiresUserGesture = false
            // v1.1.1: страница рендерера — file:///android_asset/ (secure
            // context); WebView по умолчанию резал http:// iframe (url-слоты)
            // как mixed content → белый экран. Разрешаем явно.
            mixedContentMode = android.webkit.WebSettings.MIXED_CONTENT_ALWAYS_ALLOW
        }
        // The kiosk page is loaded from assets; it must never be able to
        // read other file:// resources (hardening on API < 30 devices,
        // where these flags defaulted to true).
        @Suppress("DEPRECATION")
        webView.settings.apply {
            allowFileAccessFromFileURLs = false
            allowUniversalAccessFromFileURLs = false
        }
        if (BuildConfig.DEBUG) {
            WebView.setWebContentsDebuggingEnabled(true)
        }
        webView.webViewClient = object : WebViewClient() {
            // Sub-frame navigations (url slots) are allowed. Top-level
            // navigations must stay on the kiosk assets: a malicious url
            // slot page must not be able to navigate the WebView away
            // (kiosk integrity).
            override fun shouldOverrideUrlLoading(
                view: WebView,
                request: WebResourceRequest
            ): Boolean {
                if (request.isForMainFrame &&
                    !request.url.toString().startsWith("file:///android_asset/")
                ) {
                    Log.w(TAG, "Blocked top-level navigation: ${request.url}")
                    return true
                }
                return false
            }

            override fun onPageFinished(view: WebView, url: String?) {
                if (url == ASSET_RENDERER) {
                    // The renderer needs the API base for form submissions
                    // (public POST /api/forms/{form_id}/submit from JS).
                    renderer.setApiBase(Config.apiRoot())
                    // Show the cached preset immediately (offline-friendly),
                    // then start network loops; the first poll refreshes it.
                    renderer.renderCached()
                    startLoops()
                }
            }
        }
        webView.addJavascriptInterface(KioskWebAppInterface(), "Android")
    }

    // ---------- Kiosk window behaviour ----------

    private fun configureKioskWindow() {
        // Keep the screen lit over the keyguard (API 27+).
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            setShowWhenLocked(true)
            setTurnScreenOn(true)
        }
        window.addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)

        // Immersive sticky: hide system bars, transient reveal on swipe.
        WindowCompat.setDecorFitsSystemWindows(window, false)
        val insetsController = WindowInsetsControllerCompat(window, window.decorView)
        insetsController.hide(WindowInsetsCompat.Type.systemBars())
        insetsController.systemBarsBehavior =
            WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE

        // Lock Task requires device owner status; without it the call throws
        // SecurityException and the app simply keeps running unlocked.
        try {
            startLockTask()
        } catch (err: SecurityException) {
            Log.w(TAG, "startLockTask() denied (not device owner?): ${err.message}")
        } catch (err: IllegalStateException) {
            Log.w(TAG, "startLockTask() skipped: ${err.message}")
        }
    }

    private fun suppressBackButton() {
        onBackPressedDispatcher.addCallback(
            this,
            object : OnBackPressedCallback(true) {
                override fun handleOnBackPressed() {
                    // Kiosk mode: the back button must do nothing.
                    Log.d(TAG, "Back press ignored (kiosk mode)")
                }
            }
        )
    }

    /** Apply preset.orientation: portrait or sensor-landscape. */
    private fun applyOrientation(orientation: String) {
        val requested = if (orientation == "portrait") {
            ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
        } else {
            ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
        }
        if (requestedOrientation != requested) {
            requestedOrientation = requested
        }
    }

    // ---------- Polling & heartbeat (mirrors windows/renderer/app.js) ----------

    private fun startLoops() {
        if (loopsStarted) return
        loopsStarted = true

        mainScope.launch {
            while (isActive) {
                pollPreset()
                delay(PRESET_POLL_INTERVAL_MS)
            }
        }
        mainScope.launch {
            while (isActive) {
                sendHeartbeat()
                delay(HEARTBEAT_INTERVAL_MS)
            }
        }
    }

    private suspend fun pollPreset() {
        val token = Config.apiToken
        if (token.isNullOrEmpty()) return

        val result = runCatching { ApiClient.api.preset(token) }
        result.onSuccess { payload ->
            if (renderer.isNavigating) {
                // The visitor is on a goto_preset screen: refresh the cache
                // only, do not override the current screen (parity with the
                // Windows client's app.js poll guard).
                renderer.cacheOnly(payload)
            } else {
                renderer.render(payload)
            }
            renderer.setOffline(false)
        }.onFailure { err ->
            // Network/server failure: show badge, fall back to cache.
            Log.w(TAG, "Preset poll failed: ${err.message}")
            renderer.setOffline(true)
            if (!renderer.isNavigating) {
                renderer.renderCached()
            }
        }
    }

    private suspend fun sendHeartbeat() {
        val token = Config.apiToken
        if (token.isNullOrEmpty()) return

        val uptimeSec = (SystemClock.uptimeMillis() - sessionStartMs) / 1000
        val result = runCatching {
            ApiClient.api.heartbeat(token, HeartbeatRequest(Config.APP_VERSION, uptimeSec))
        }
        // Silent by design (parity with the Windows client): failures are
        // logged only; server-side is_online decays after 90 s of silence.
        result.onFailure { err -> Log.w(TAG, "Heartbeat failed: ${err.message}") }
    }

    // ---------- JS bridge (activation.html) ----------

    /**
     * Exposed to JavaScript as window.Android. Runs on a private
     * JavaBridge thread, so all work is dispatched onto [mainScope].
     */
    inner class KioskWebAppInterface {

        @JavascriptInterface
        fun activate(kioskId: String, serial: String) {
            mainScope.launch {
                val response = runCatching {
                    ApiClient.api.activate(
                        ActivateRequest(kioskId.ifBlank { null }, serial, Config.APP_VERSION, "android")
                    )
                }
                response.onSuccess { data ->
                    val token = data.api_token
                    if (token.isNullOrEmpty()) {
                        showActivationError("Сервер не вернул api_token.")
                        return@onSuccess
                    }
                    Config.apiToken = token
                    Config.kioskId = kioskId
                    Config.kioskSerial = serial

                    // Cache what activation carried (may be just the preset
                    // shell; the first poll fills the rest) and move to the
                    // renderer page, which re-renders the cache on load.
                    renderer.cacheOnly(data)
                    sendActivationEvent(token, kioskId)
                    runOnUiThread {
                        webView.loadUrl(ASSET_RENDERER)
                    }
                }.onFailure { err ->
                    Log.w(TAG, "Activation failed: ${err.message}")
                    val httpCode = (err as? HttpException)?.code()
                    val detail = when {
                        httpCode == 409 -> "Kiosk ID или серийный номер не совпадают с записью."
                        httpCode != null -> "Сервер отклонил активацию (HTTP $httpCode)."
                        else -> "Не удалось активировать: ${err.message}"
                    }
                    showActivationError(detail)
                }
            }
        }

        /** setup.html: оператор ввёл адрес сервера. Валидируем, сохраняем и
         *  переходим к активации. */
        @JavascriptInterface
        fun saveServerUrl(url: String) {
            val trimmed = url.trim().trimEnd('/')
            if (!trimmed.startsWith("http://") && !trimmed.startsWith("https://")) {
                showSetupError("Адрес должен начинаться с http:// или https://")
                return
            }
            Config.serverUrl = trimmed
            runOnUiThread { webView.loadUrl(ASSET_ACTIVATION) }
        }

        /** setup.html: текущий адрес (предзаполнение при смене адреса). */
        @JavascriptInterface
        fun getServerUrl(): String = Config.serverUrl

        /** kiosk-menu.js: блюда для слота `menu`. Токен киоска лежит в
         *  Config (в JS не отдаётся) — запрос через Retrofit; результат
         *  уходит JSON-массивом в window[callbackName]; image_url
         *  абсолютизируется (Config.apiRoot). */
        @JavascriptInterface
        fun fetchMenuItems(category: String, callbackName: String) {
            if (!callbackName.matches(Regex("[A-Za-z_][A-Za-z0-9_]*"))) return
            mainScope.launch {
                val token = Config.apiToken
                var payload = "[]"
                if (!token.isNullOrEmpty()) {
                    runCatching {
                        val items = ApiClient.api.menuItems(
                            token, category.ifBlank { null }
                        )
                        for (item in items) {
                            val img = item.image_url
                            if (!img.isNullOrBlank() && !img.startsWith("http")) {
                                item.image_url = Config.apiRoot() + img
                            }
                        }
                        payload = ApiClient.gson.toJson(items)
                    }.onFailure { err ->
                        Log.w(TAG, "fetchMenuItems failed: ${err.message}")
                    }
                }
                val script = callbackName + "(" + JSONObject.quote(payload) + ")"
                runOnUiThread {
                    runCatching { webView.evaluateJavascript(script, null) }
                        .onFailure { err ->
                            Log.w(TAG, "fetchMenuItems callback failed", err)
                        }
                }
            }
        }

        private fun showSetupError(message: String) {
            runOnUiThread {
                val script = "showSetupError(" + JSONObject.quote(message) + ")"
                runCatching { webView.evaluateJavascript(script, null) }
                    .onFailure { err -> Log.w(TAG, "Error bridge failed", err) }
            }
        }

        private fun showActivationError(message: String) {
            runOnUiThread {
                val script = "showActivationError(" + JSONObject.quote(message) + ")"
                runCatching { webView.evaluateJavascript(script, null) }
                    .onFailure { err -> Log.w(TAG, "Error bridge failed", err) }
            }
        }

        // ---------- Interactive screens (renderer.html) ----------

        /** goto_preset: load an arbitrary preset by id and switch to it
         *  (GET /api/client/preset/{preset_id}, kiosk token). */
        @JavascriptInterface
        fun gotoPreset(presetId: String) {
            mainScope.launch {
                val token = Config.apiToken
                if (token.isNullOrEmpty() || presetId.isBlank()) return@launch
                val result = runCatching { ApiClient.api.getPreset(token, presetId) }
                result.onSuccess { payload ->
                    renderer.navigateTo(payload)
                }.onFailure { err ->
                    Log.w(TAG, "gotoPreset failed: ${err.message}")
                }
            }
        }

        /** Back button: return to the previous screen (navigation stack). */
        @JavascriptInterface
        fun goBackScreen() {
            mainScope.launch { renderer.goBack() }
        }

        /** open_url: open the OS external browser — never inside the
         *  WebView (kiosk integrity; parity with Electron shell.openExternal).
         *  Only http/https schemes are accepted. */
        @JavascriptInterface
        fun openUrl(url: String) {
            if (!url.startsWith("http://") && !url.startsWith("https://")) {
                Log.w(TAG, "openUrl: non-http(s) URL rejected")
                return
            }
            runOnUiThread {
                val intent = Intent(Intent.ACTION_VIEW, Uri.parse(url))
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                runCatching { startActivity(intent) }
                    .onFailure { err -> Log.w(TAG, "openUrl failed: ${err.message}") }
            }
        }

        /**
         * Fallback form submission, used by renderer.html only when its
         * fetch() to the API fails (blocked origin/CSP). Primary path is
         * the JS fetch; this Retrofit call keeps the kiosk working either
         * way. The result is delivered to window[callbackName] with a
         * {"ok": true|false} JSON string.
         */
        @JavascriptInterface
        fun submitForm(formId: String, dataJson: String, callbackName: String) {
            // Never evaluateJavascript an arbitrary identifier from JS.
            if (!callbackName.matches(Regex("[A-Za-z_][A-Za-z0-9_]*"))) return
            val data = try {
                JsonParser.parseString(dataJson).asJsonObject
            } catch (err: Exception) {
                Log.w(TAG, "submitForm: unreadable data JSON", err)
                return
            }
            mainScope.launch {
                val ok = runCatching {
                    ApiClient.api.submitForm(formId, FormSubmitRequest(data)).ok
                }.getOrDefault(false)
                val payload = if (ok) """{"ok":true}""" else """{"ok":false}"""
                val script = callbackName + "(" + JSONObject.quote(payload) + ")"
                runOnUiThread {
                    runCatching { webView.evaluateJavascript(script, null) }
                        .onFailure { err -> Log.w(TAG, "submitForm callback failed", err) }
                }
            }
        }
    }

    /** Fire-and-forget event reporting after successful activation. */
    private fun sendActivationEvent(token: String, kioskId: String) {
        mainScope.launch {
            val payload = JsonObject().apply {
                addProperty("kiosk_id", kioskId)
            }
            runCatching {
                ApiClient.api.events(token, EventRequest("client_activated", payload))
            }.onFailure { err -> Log.w(TAG, "Event send failed: ${err.message}") }
        }
    }

    // ---------- Lifecycle ----------

    override fun onDestroy() {
        mainScope.cancel()
        webView.destroy()
        super.onDestroy()
    }
}
