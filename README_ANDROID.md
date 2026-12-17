# Kiosk Manager — Android-клиент

Kotlin-приложение для школьных планшетов: WebView-рендер пресета,
Lock Task, оффлайн-кэш. Package: `com.school.kiosk`, minSdk 26.

## Сборка

Требования: JDK 17, Android SDK (compileSdk 34), Gradle 8+.

Gradle wrapper в репозиторий не включён. Соберите системным
Gradle или сгенерируйте wrapper один раз:

```bash
cd kiosk/clients/android
gradle wrapper --gradle-version 8.5   # один раз, создаст gradlew
./gradlew assembleRelease
# APK: app/build/outputs/apk/release/app-release.apk
# либо без wrapper: gradle assembleRelease
```

Установка:

```bash
adb install -r app-release.apk
```

## Активация устройства (Device Admin)

Lock Task работает только если приложение — device owner (или у
разрешения есть pin). На СВЕЖЕМ устройстве без аккаунтов:

```bash
adb shell dpm set-device-owner com.school.kiosk/.KioskAdminReceiver
```

Если устройство уже настроено (есть аккаунты Google), сначала:

1. Настройки → Аккаунты → удалить все аккаунты с устройства.
2. Настройки → Безопасность → Otros métodos de bloqueo /
   Отключить поиск устройства и блокировку (если требует OEM).
3. Повторить `dpm set-device-owner`.
4. При необходимости: Настройки → Система →
   Резервное копирование → отключить, потом сброс до заводских
   настроек и сразу выполнить `dpm set-device-owner` до
   первичной настройки.

Проверка:

```bash
adb shell dpm list-owners
# → Package [com.school.kiosk] ...
```

Снятие device owner (для отладки):

```bash
adb shell dpm remove-active-admin com.school.kiosk/.KioskAdminReceiver
```

## Первый запуск

1. Приложение открывается экраном активации (`activation.html`):
   ввести `kiosk_id` (UUID киоска из админки) и `serial`.
2. Клиент вызывает `POST /api/client/activate`, получает
   `api_token` (хранится в EncryptedSharedPreferences) и пресет.
3. Дальше: polling пресета раз в 60 с, heartbeat раз в 30 с,
   рендер в WebView (`renderer.html`), ориентация экрана —
   по `preset.orientation`.
4. При потере сети показывается последний закэшированный пресет
   (SharedPreferences) и бейдж «оффлайн».

## Адрес сервера

По умолчанию — `http://10.0.2.2:8000` (эмулятор) / значение в
`Config.kt`. Для реальных планшетов поменяй константу `API_BASE`
в `Config.kt` (или parameter в `build.gradle`) и пересобери APK.

## Замечания

- Экран лочится через `startLockTask()`; выход — только
  администратором (device owner).
- `RECEIVE_BOOT_COMPLETED`: после перезагрузки клиент
  переподключается автоматически.
- Политика lock task описана в `res/xml/device_admin.xml`
  (минимально: `force-lock`).
- Иконка приложения не задана (в дереве ресурсов mipmap нет) —
  лаунчер показывает дефолтную; сборка не ломается.
- `RECEIVE_BOOT_COMPLETED` объявлен в манифесте, но boot-receiver
  не зарегистрирован (ограничение дерева файлов) — автозапуск
  после перезагрузки отложен; см. DECISIONS.md.
