package com.school.kiosk

import com.google.gson.Gson
import com.google.gson.JsonObject
import okhttp3.OkHttpClient
import okhttp3.logging.HttpLoggingInterceptor
import retrofit2.Retrofit
import retrofit2.converter.gson.GsonConverterFactory
import retrofit2.http.Body
import retrofit2.http.GET
import retrofit2.http.Header
import retrofit2.http.Path
import retrofit2.http.POST
import retrofit2.http.Query
import java.util.concurrent.TimeUnit

/**
 * Networking layer for the Kiosk Manager Android client (Phase 6).
 * [Agent: Client-Android] [Phase 6]
 *
 * Contract: SPEC/03-API.md, client endpoints authenticated with the
 * X-Kiosk-Token header (ADR 5).
 *
 * Concurrency decision (documented per task): all endpoint functions are
 * suspend functions driven by kotlinx-coroutines from MainActivity —
 * structured concurrency, automatic cancellation with the activity scope
 * and no enqueue-callback pyramids. Gson converts payloads both ways;
 * free-form slot content stays as JsonObject so unknown backend fields
 * survive the round trip to the renderer.
 */

// ---------- Request / response models (SPEC/03-API.md) ----------

/** POST /api/client/activate body. */
data class ActivateRequest(
    val kiosk_id: String?,
    val serial: String,
    val app_version: String,
    val platform: String = "android"
)

/**
 * POST /api/client/activate response. `preset` is kept as a raw JsonObject
 * because its nested shape (slots/media inclusion) may vary; everything
 * inside is forwarded to the renderer untouched.
 */
data class ActivateResponse(
    val api_token: String = "",
    val preset: JsonObject? = null
)

/** GET /api/client/preset response. */
data class PresetResponse(
    val preset: PresetInfo = PresetInfo(),
    val slots: List<SlotDto> = emptyList(),
    val media: List<MediaDto> = emptyList()
)

data class PresetInfo(
    val id: String = "",
    val name: String = "",
    val orientation: String = "landscape",
    val grid: GridDto = GridDto(),
    val updated_at: String = ""
)

data class GridDto(
    val cols: Int = 1,
    val rows: Int = 1
)

/**
 * Slot of a client preset payload. Free-form geometry (FEATURE-freeform-
 * editor.md §2) must survive the Gson round trip: x/y/width/height (percent
 * of the canvas) and z_index are null for legacy grid slots, row/col are
 * null for free-form ones. Gson omits null fields on serialization, so the
 * renderer receives either geometry or row/col — never both.
 */
data class SlotDto(
    val row: Int? = null,
    val col: Int? = null,
    val x: Double? = null,
    val y: Double? = null,
    val width: Double? = null,
    val height: Double? = null,
    val z_index: Int? = null,
    val type: String = "",
    val content: JsonObject = JsonObject()
)

data class MediaDto(
    val id: String = "",
    val url: String = "",
    val mime: String = ""
)

/** POST /api/client/heartbeat body. */
data class HeartbeatRequest(
    val app_version: String,
    val uptime_sec: Long
)

/** POST /api/client/events body. */
data class EventRequest(
    val event_type: String,
    val payload: JsonObject = JsonObject()
)

/** POST /api/forms/{form_id}/submit body (FEATURE-interactive-screens.md
 *  §3): {"data": {field_id: value}} — публичный эндпоинт, без токена. */
data class FormSubmitRequest(
    val data: JsonObject
)

/** Generic acknowledgement returned by heartbeat/events. */
data class OkResponse(
    val ok: Boolean = false
)

/** GET /api/client/menu-items — блюдо для виджета `menu` (v1.1.0).
 *  image_url — var: мост абсолютизирует путь перед сериализацией в JS. */
data class MenuItemDto(
    val id: String,
    val category: String,
    val name: String,
    val description: String? = null,
    val price: Double = 0.0,
    val is_available: Boolean = true,
    val show_price: Boolean = true,
    val position: Int = 0,
    var image_url: String? = null
)

/** Retrofit service description of the client API. */
interface KioskApi {

    @POST("api/client/activate")
    suspend fun activate(@Body request: ActivateRequest): ActivateResponse

    @GET("api/client/preset")
    suspend fun preset(@Header("X-Kiosk-Token") token: String): PresetResponse

    /** GET /api/client/preset/{preset_id} — произвольный пресет под
     *  kiosk-token для goto_preset-навигации (FEATURE-interactive-screens.
     *  md §1); payload идентичен GET /api/client/preset. */
    @GET("api/client/preset/{preset_id}")
    suspend fun getPreset(
        @Header("X-Kiosk-Token") token: String,
        @Path("preset_id") presetId: String
    ): PresetResponse

    @POST("api/client/heartbeat")
    suspend fun heartbeat(
        @Header("X-Kiosk-Token") token: String,
        @Body request: HeartbeatRequest
    ): OkResponse

    /** POST /api/forms/{form_id}/submit — публичная отправка ответов формы
     *  (FEATURE-interactive-screens.md §3), БЕЗ X-Kiosk-Token. */
    @POST("api/forms/{form_id}/submit")
    suspend fun submitForm(
        @Path("form_id") formId: String,
        @Body request: FormSubmitRequest
    ): OkResponse

    /** GET /api/client/menu-items — блюда для виджета `menu` (v1.1.0)
     *  под X-Kiosk-Token (у нативных клиентов нет сессии админки). */
    @GET("api/client/menu-items")
    suspend fun menuItems(
        @Header("X-Kiosk-Token") token: String,
        @Query("category") category: String?
    ): List<MenuItemDto>

    @POST("api/client/events")
    suspend fun events(
        @Header("X-Kiosk-Token") token: String,
        @Body request: EventRequest
    ): OkResponse
}

/** Lazy singleton holder for the HTTP stack. */
object ApiClient {

    /** Single Gson instance shared by the converter and callers. */
    val gson: Gson = Gson()

    private val httpClient: OkHttpClient by lazy {
        val logging = HttpLoggingInterceptor().apply {
            level = if (BuildConfig.DEBUG) {
                HttpLoggingInterceptor.Level.BODY
            } else {
                HttpLoggingInterceptor.Level.NONE
            }
            // Never leak the kiosk API token into logcat.
            redactHeader("X-Kiosk-Token")
        }
        OkHttpClient.Builder()
            .connectTimeout(15, TimeUnit.SECONDS)
            .readTimeout(20, TimeUnit.SECONDS)
            .writeTimeout(20, TimeUnit.SECONDS)
            .addInterceptor(logging)
            .build()
    }

    @Volatile private var baseUrlUsed: String = ""
    @Volatile private var apiInstance: KioskApi? = null

    /** API-сервис, привязанный к текущему адресу сервера. Пересоздаётся
     *  автоматически при изменении [Config.serverUrl] (смена адреса после
     *  установки), поэтому новый адрес начинает работать без перезапуска. */
    val api: KioskApi
        get() {
            val base = Config.apiBaseUrl()
            val current = apiInstance
            if (current != null && baseUrlUsed == base) return current
            synchronized(this) {
                if (apiInstance == null || baseUrlUsed != base) {
                    val retrofit = Retrofit.Builder()
                        .baseUrl(base)
                        .client(httpClient)
                        .addConverterFactory(GsonConverterFactory.create(gson))
                        .build()
                    apiInstance = retrofit.create(KioskApi::class.java)
                    baseUrlUsed = base
                }
            }
            return apiInstance!!
        }
}
