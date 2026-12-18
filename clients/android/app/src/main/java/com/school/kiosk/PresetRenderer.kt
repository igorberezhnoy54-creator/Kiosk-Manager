package com.school.kiosk

import android.util.Log
import android.webkit.WebView
import org.json.JSONArray
import org.json.JSONObject

/**
 * Pushes preset payloads into the renderer WebView and maintains the
 * offline cache (Phase 6). [Agent: Client-Android] [Phase 6]
 *
 * Data flow (no IPC, unlike the Windows client):
 *   payload -> Gson toJson -> JSONObject -> resolve relative media URLs
 *   against Config.API_BASE -> persist resolved JSON in Config
 *   (preset_cache) -> webView.evaluateJavascript("applyPreset(<json>)").
 *
 * String safety: the evaluated argument is produced by JSONObject.toString()
 * (valid JSON literal, strings escaped); error messages passed back to the
 * activation page go through JSONObject.quote().
 *
 * Interactive screens (FEATURE-interactive-screens.md §1): goto_preset
 * navigation keeps a stack of previously shown payloads; every emit also
 * pushes the back-button visibility state (window.setBackVisible) into the
 * renderer. The offline cache (Config.presetCache) always stores the
 * kiosk-assigned preset — navigated screens are never cached.
 */
class PresetRenderer(
    private val webView: WebView,
    private val onOrientationResolved: (String) -> Unit
) {

    companion object {
        private const val TAG = "PresetRenderer"
    }

    // goto_preset navigation stack: each entry is a previously shown
    // payload. Non-empty while the visitor is on a navigated screen.
    private val screenStack = ArrayDeque<JSONObject>()
    private var lastEmitted: JSONObject? = null

    /** True while the visitor is on a goto_preset screen (stack non-empty). */
    val isNavigating: Boolean get() = screenStack.isNotEmpty()

    /**
     * Render a freshly fetched or activation payload: resolve media URLs,
     * update the offline cache, report orientation and push to the WebView.
     * Accepts any object serialisable by Gson (ApiClient DTOs or maps).
     * A root render: clears the navigation stack (polling/activation paths).
     */
    fun render(payload: Any) {
        val resolved = resolveToJson(payload) ?: return
        val json = resolved.toString()
        // v1.1.0: payload не изменился и навигации нет — не эмитим заново:
        // плееры (видео/аудио) не перезапускаются на одинаковых опросах.
        if (screenStack.isEmpty() && lastEmitted != null && lastEmitted.toString() == json) {
            Config.presetCache = json
            return
        }
        screenStack.clear()
        Config.presetCache = json
        emit(resolved)
    }

    /**
     * Cache-only path (activation; polling while a goto_preset navigation
     * is active): the payload is stored for the offline renderer but not
     * evaluated, so the current screen stays untouched. Activation also
     * relies on renderer.html not being loaded yet (MainActivity renders
     * the cache on onPageFinished instead).
     */
    fun cacheOnly(payload: Any) {
        val resolved = resolveToJson(payload) ?: return
        Config.presetCache = resolved.toString()
    }

    /**
     * goto_preset (FEATURE-interactive-screens.md §1): push the current
     * screen onto the navigation stack and show the target payload. The
     * offline cache is NOT touched — it must stay the assigned preset.
     */
    fun navigateTo(payload: Any) {
        val resolved = resolveToJson(payload) ?: return
        lastEmitted?.let { screenStack.addLast(it) }
        emit(resolved)
    }

    /** Back button: return to the previous screen (stack pop). */
    fun goBack() {
        if (screenStack.isEmpty()) return
        emit(screenStack.removeLast())
    }

    /**
     * Re-render the cached payload (boot after page load, or network
     * failure fallback — mirrors the Windows client's cache behaviour).
     * No-op when no cache exists.
     */
    fun renderCached() {
        val raw = Config.presetCache ?: return
        val obj = try {
            JSONObject(raw)
        } catch (err: Exception) {
            Log.w(TAG, "Preset cache unreadable, dropping it", err)
            Config.presetCache = null
            return
        }
        emit(obj)
    }

    /** Toggle the offline badge (window.setOffline in renderer.html). */
    fun setOffline(offline: Boolean) {
        val script = "setOffline(" + offline + ")"
        webView.post {
            runCatching { webView.evaluateJavascript(script, null) }
                .onFailure { err -> Log.w(TAG, "setOffline bridge failed", err) }
        }
    }

    /** Push the API base URL into renderer.html (window.setApiBase):
     *  form submissions POST to <api_base>/api/forms/{form_id}/submit. */
    fun setApiBase(base: String) {
        val script = "setApiBase(" + JSONObject.quote(base) + ")"
        webView.post {
            runCatching { webView.evaluateJavascript(script, null) }
                .onFailure { err -> Log.w(TAG, "setApiBase bridge failed", err) }
        }
    }

    // ---------- Internals ----------

    private fun emit(obj: JSONObject) {
        lastEmitted = obj
        onOrientationResolved(extractOrientation(obj))
        val script = "applyPreset(" + obj.toString() + ")"
        val backVisible = screenStack.isNotEmpty()
        webView.post {
            runCatching { webView.evaluateJavascript(script, null) }
                .onFailure { err -> Log.w(TAG, "applyPreset bridge failed", err) }
            runCatching { webView.evaluateJavascript("setBackVisible(" + backVisible + ")", null) }
                .onFailure { err -> Log.w(TAG, "setBackVisible bridge failed", err) }
        }
    }

    /** Serialize via Gson, re-parse with org.json, resolve media URLs. */
    private fun resolveToJson(payload: Any): JSONObject? {
        val json = runCatching { ApiClient.gson.toJson(payload) }
            .onFailure { err -> Log.w(TAG, "Payload serialization failed", err) }
            .getOrNull()
            ?: return null
        val obj = try {
            JSONObject(json)
        } catch (err: Exception) {
            Log.w(TAG, "Payload is not a JSON object", err)
            return null
        }
        resolveMediaUrls(obj)
        return obj
    }

    /**
     * Resolve every slot content URL to an absolute one, mirroring
     * windows/renderer/app.js: content.url wins; otherwise look the slot's
     * media_id up in the media list; relative paths get API_BASE prefixed.
     */
    private fun resolveMediaUrls(root: JSONObject) {
        val preset = root.optJSONObject("preset") ?: root
        val mediaArray: JSONArray? = root.optJSONArray("media")
            ?: preset.optJSONArray("media")

        val mediaMap = HashMap<String, String>()
        if (mediaArray != null) {
            for (i in 0 until mediaArray.length()) {
                val item = mediaArray.optJSONObject(i) ?: continue
                val id = item.optString("id", "")
                val url = item.optString("url", "")
                if (id.isNotEmpty()) {
                    // v1.1.0: media[].url — абсолютный (слайд-шоу резолвит
                    // media_ids на стороне JS; относительный /media/... был
                    // бит в file:///android_asset/).
                    val abs = absolutize(url)
                    item.put("url", abs)
                    mediaMap[id] = abs
                }
            }
        }

        // Верхние слоты (первая страница / обратная совместимость) + все
        // страницы payload (FEATURE-pages.md, v1.2.0).
        resolveSlotUrls(root.optJSONArray("slots") ?: JSONArray(), mediaMap)
        val pages = root.optJSONArray("pages")
        if (pages != null) {
            for (i in 0 until pages.length()) {
                val page = pages.optJSONObject(i) ?: continue
                resolveSlotUrls(
                    page.optJSONArray("slots") ?: JSONArray(),
                    mediaMap
                )
            }
        }
    }

    /** Абсолютизирует url/media_id в content слотов (button/form пропускаются). */
    private fun resolveSlotUrls(slots: JSONArray, mediaMap: Map<String, String>) {
        for (i in 0 until slots.length()) {
            val slot = slots.optJSONObject(i) ?: continue
            val slotType = slot.optString("type", "")
            // button/form content must survive untouched: an open_url
            // button keeps its absolute external URL as-is (it is not a
            // media reference), and form content has no url at all.
            if (slotType == "button" || slotType == "form") continue
            val content = slot.optJSONObject("content") ?: continue
            var url = content.optString("url", "")
            if (url.isEmpty()) {
                val mediaId = content.optString("media_id", "")
                url = mediaMap[mediaId] ?: ""
            }
            content.put("url", absolutize(url))
        }
    }

    /** Same rule as windows resolveMediaUrl: absolute passes through. */
    private fun absolutize(rawUrl: String): String {
        if (rawUrl.isEmpty()) return ""
        if (rawUrl.startsWith("http://") || rawUrl.startsWith("https://")) {
            return rawUrl
        }
        return Config.apiRoot() + rawUrl
    }

    /** Orientation from preset.orientation; defaults to landscape. */
    private fun extractOrientation(root: JSONObject): String {
        val preset = root.optJSONObject("preset") ?: root
        return if (preset.optString("orientation", "landscape") == "portrait") {
            "portrait"
        } else {
            "landscape"
        }
    }
}
