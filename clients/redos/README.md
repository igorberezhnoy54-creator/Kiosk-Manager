# Kiosk Manager — клиент-киоск для RED OS 8

Клиент для терминала-киоска на **RED OS 8** (и другом Linux с systemd).
Запускает браузер (Chromium) в режиме киоск — полный экран, без панели
адреса/вкладок — на **веб-киоск** сервера Kiosk Manager (`/display`).
Автоперезапуск браузера при выходе/падении и автозапуск при загрузке через
systemd.

**Почему браузерный, а не Electron/APK:** RED OS — RPM-_linux_; браузерный
киоск самый переносимый и **не требует компиляции** (в отличие от Windows-
инсталлятора или Android-APK, которым нужны отдельные toolchain). Он рендерит
тот же веб-киоск, что и роль `display` в админке.

## Требования
- RED OS 8 (или другой Linux с systemd + Chromium/Chrome).
- Сетевая доступность сервера Kiosk Manager.
- root для установки.
- Пользователь с ролью **display** на сервере (для первого входа).

## Установка
```bash
sudo bash install.sh
```
Что ставится:
- `/opt/kiosk-client/kiosk.sh` — launch-скрипт (цикл запуска браузера + ввод адреса);
- `/usr/local/bin/kiosk-configure` — команда смены адреса сервера;
- `/etc/kiosk-client/config` — конфиг (профиль, флаги; адрес обычно не задаётся);
- `/etc/systemd/system/kiosk-client.service` — systemd-сервис (автозапуск);
- пакеты `chromium` и `zenity` (браузер + диалог ввода адреса), если не установлены.

Повторный запуск безопасен (существующий конфиг не перезаписывается).

## Первый запуск и вход
1. Войди в **графическую сессию** под пользователем-киоском.
2. Запусти клиент:
   ```bash
   sudo systemctl start kiosk-client.service
   ```
   (или вручную из сессии: `sudo KIOSK_CLIENT_CONFIG=/etc/kiosk-client/config \
    bash /opt/kiosk-client/kiosk.sh`).
3. **Введите адрес сервера** в появившемся диалоге (например
   `http://192.168.1.10:8000`) — он сохраняется в
   `/var/lib/kiosk-client/server_url` и больше не спрашивается.
4. В открывшемся браузере **один раз войди** пользователем с ролью `display`.
5. Сессия (JWT) сохранится в профиле (`PROFILE_DIR`) — следующие запуски
   откроют экран киоска сразу, без входа. Токен обновляется автоматически.

## Смена адреса сервера
```bash
sudo kiosk-configure
```
Введите новый адрес — он сохранится в `/var/lib/kiosk-client/server_url` и
сервис перезапустится. (То же самое: `sudo /opt/kiosk-client/kiosk.sh configure`.)

## Конфиг (`/etc/kiosk-client/config`, формат bash)
| Переменная | Назначение | По умолчанию |
|---|---|---|
| `SERVER_URL` | жёсткий адрес сервера (переопределение; обычно пусто — адрес вводится при первом запуске) | *(пусто)* |
| `PROFILE_DIR` | профиль браузера (хранит сессию входа) | `/var/lib/kiosk-client/profile` |
| `RESTART_DELAY` | пауза перед перезапуском браузера, c | `3` |
| `KIOSK_BROWSER` | браузер (пусто — автопоиск) | — |
| `KIOSK_FLAGS` | доп. флаги браузера | — |

Адрес сервера обычно **не задаётся в конфиге** — его вводят вручную при первом
запуске (диалог) или командой `sudo kiosk-configure`. Заполненный `SERVER_URL`
в конфиге имеет приоритет (для жёстко зафиксированного адреса).

## systemd
```bash
systemctl status kiosk-client.service        # статус
journalctl -u kiosk-client.service -f        # лог
sudo systemctl disable --now kiosk-client.service   # выключить автозапуск
```
Автозапуск при загрузке включён (`WantedBy=graphical.target`).

## Траблшутинг
- **«Chromium/Chrome не найден»** → `sudo dnf install -y chromium`.
- **Чёрный экран / браузер не стартует под systemd** → скорее всего не совпали
  `DISPLAY`/`XAUTHORITY`/`User` в сервисе с твоей X-сессией. Самый надёжный
  путь — ручной запуск из сессии (`kiosk.sh`); для systemd поправь
  `User`, `DISPLAY`, `XAUTHORITY` в `/etc/systemd/system/kiosk-client.service`
  (и при Wayland — флаги запуска).
- **Киоск каждый раз просит вход** → `PROFILE_DIR` не постоянный или недоступен
  на запись; проверь, что профиль на постоянном диске и принадлежит пользователю
  сервиса.
- **Сервер недоступен** → проверь введённый адрес (`sudo kiosk-configure`),
  пинг и порт сервера.

## Удаление
```bash
sudo systemctl disable --now kiosk-client.service
sudo rm -f /etc/systemd/system/kiosk-client.service
sudo rm -rf /opt/kiosk-client /etc/kiosk-client /var/lib/kiosk-client
sudo systemctl daemon-reload
```
