# README_DEPLOY — деплой Kiosk Manager на RED OS 8

[Agent: DevOps] [Phase 7]

Полное руководство по установке, обновлению и обслуживанию Kiosk Manager
на целевой ОС **RED OS 8** (RedOS 8). Все команды выполняются **от root**.

---

## 1. Требования

| Компонент | Требование |
|---|---|
| ОС | RED OS 8 (RHEL-подобная, `dnf`, `systemd`, SELinux, firewalld) |
| Права | root / sudo для всех шагов установки |
| Сеть | доступ к репозиторию дистрибутива (`dnf`) и, при необходимости, к npm-реестру для сборки админки |
| Репозиторий проекта | полный код в `kiosk/` (backend/, admin/, deploy/, systemd/, nginx/) |

Системные пакеты ставятся автоматически установщиком:
`python3.11`, `python3.11-pip`, `postgresql-server`, `postgresql-contrib`,
`nginx`, `firewalld`, `policycoreutils-python-utils` (если отсутствует).

Для сборки админки на сервере дополнительно нужен Node.js/npm
(например `dnf install nodejs npm`). Если `admin/dist` уже собран на машине
оператора и лежит в репозитории — npm на сервере не нужен.

---

## 2. Установка

### 2.1. Скопируйте репозиторий на сервер

Любым способом: `git clone`, `scp -r`, rsync или архив. Например:

```bash
scp -r kiosk/ root@SERVER:/opt/kiosk-src/
ssh root@SERVER
cd /opt/kiosk-src
```

Убедитесь, что структура каталога совпадает с деревом проекта
(`deploy/`, `systemd/`, `nginx/`, `backend/`, `admin/` рядом друг с другом).

### 2.2. Запустите установщик

```bash
sudo bash deploy/install_redos8.sh
```

Скрипт **идемпотентен**: повторный запуск безопасен, все шаги идут через
проверки существования (rpm -q, id, тесты файлов и БД). Прерванный запуск
можно просто запустить заново.

---

## 3. Что делает install_redos8.sh

1. Проверяет, что запущен от root, и что рядом лежит `backend/requirements.txt`.
2. Ставит пакеты через `dnf` (только отсутствующие).
3. Создаёт системного пользователя `kiosk` (nologin), если его нет.
4. Создаёт каталоги:
   - `/opt/kiosk-manager/backend` — код бэкенда (копируется из репозитория);
   - `/opt/kiosk-manager/admin/dist` — статика админки;
   - `/var/lib/kiosk-manager/media` — медиафайлы (владелец `kiosk`);
   - `/etc/kiosk-manager` — конфигурация и пароли (chmod 700).
5. Инициализирует кластер PostgreSQL (`postgresql-setup --initdb`, только
   если он ещё не инициализирован) и включает службу.
6. Генерирует пароль роли БД `kiosk` (`openssl rand -base64 18`, символы
   `+ / =` убираются, чтобы пароль был корректен в URL), создаёт роль и БД
   `kiosk_manager` — **только если их ещё нет**. Пароль сохраняется в
   `/etc/kiosk-manager/db_password` (chmod 600).
7. Создаёт virtualenv `python3.11` в `/opt/kiosk-manager/backend/.venv`,
   ставит зависимости из `requirements.txt`, запускает миграции
   `alembic upgrade head` от пользователя `kiosk`.
8. Копирует `admin/dist` в `/opt/kiosk-manager/admin/dist`, если он есть
   в репозитории.
9. Пишет `/etc/kiosk-manager/backend.env`:
   `DATABASE_URL`, `JWT_SECRET` (`openssl rand -base64 48`), `MEDIA_ROOT`,
   `CORS_ORIGINS=http://localhost` и TTL токенов. Файл **не перезаписывается**
   при повторных запусках.
10. Устанавливает systemd-юниты в `/etc/systemd/system/`, включает
    `kiosk-manager-backend.service` и таймер `kiosk-manager-backup.timer`.
11. Копирует `nginx/kiosk-manager.conf` в `/etc/nginx/conf.d/`, проверяет
    `nginx -t`, включает и перезапускает nginx.
12. Открывает порты http/https в firewalld и перезагружает правила.
13. Применяет SELinux-контексты (`semanage fcontext` + `restorecon`) и
    `setsebool -P httpd_can_network_connect 1`.
14. Запускает seed: `.venv/bin/python scripts/seed.py` (админ и демо-данные).
15. Печатает итоговый URL, путь к паролю БД и подсказки по логам.

---

## 4. Где что лежит после установки

| Что | Путь |
|---|---|
| Код бэкенда | `/opt/kiosk-manager/backend/` |
| Статика админки | `/opt/kiosk-manager/admin/dist/` |
| Медиафайлы | `/var/lib/kiosk-manager/media/` |
| Конфиг окружения бэкенда | `/etc/kiosk-manager/backend.env` (chmod 600) |
| Пароль роли БД | `/etc/kiosk-manager/db_password` (chmod 600) |
| systemd-юниты | `/etc/systemd/system/kiosk-manager-*.{service,timer}` |
| Конфиг nginx | `/etc/nginx/conf.d/kiosk-manager.conf` |
| Бэкапы | `/var/backups/kiosk-manager/` |
| Логи бэкенда | `journalctl -u kiosk-manager-backend` |
| Логи nginx | `/var/log/nginx/` |

Пароль демонстрационного админа **не печатается** в скриптах: он создаётся
только в `backend/scripts/seed.py`. Логин и способ входа смотрите в `README.md`.

---

## 5. Обновление

Из каталога репозитория на сервере:

```bash
sudo bash deploy/update.sh
```

Скрипт выполнит (с логованием каждого шага):

1. `git pull --ff-only` (если это git-репозиторий; иначе — пропускает шаг);
2. обновляет скрипты деплоя в `/opt/kiosk-manager/deploy/`;
3. `pip install -r requirements.txt` в venv (от пользователя `kiosk`);
4. `alembic upgrade head`;
5. сборку админки: `npm ci && npm run build` в `admin/` и копирование
   `dist` в `/opt/kiosk-manager/admin/dist` (требует npm на сервере);
6. `systemctl restart kiosk-manager-backend` и проверку статуса.

---

## 6. Резервное копирование

Ручной запуск:

```bash
sudo bash /opt/kiosk-manager/deploy/backup.sh
```

Автоматически — таймер systemd `kiosk-manager-backup.timer`, ежедневно в
**03:00**, `Persistent=true` (пропущенный запуск выполнится при ближайшей
загрузке). Результат в `/var/backups/kiosk-manager/`:

- `pg_<ГГГГ-ММ-ДД>.sql.gz` — дамп БД `pg_dump | gzip` (chmod 600);
- `media/` — актуальное состояние каталога медиа (rsync).

Ротация: дампы старше **7 дней** удаляются автоматически (`find -mtime +7 -delete`).

Проверка таймера:

```bash
systemctl list-timers kiosk-manager-backup.timer
systemctl status kiosk-manager-backup.service
```

Восстановление БД из дампа (пример):

```bash
gunzip -c /var/backups/kiosk-manager/pg_2026-12-15.sql.gz | su - postgres -c "psql kiosk_manager"
```

---

## 7. Заметки по SELinux и firewalld

- SELinux включён на RED OS 8 по умолчанию. Установщик применяет контексты:
  - `httpd_sys_content_t` на `/opt/kiosk-manager/admin/dist` (чтение статикой);
  - `httpd_sys_rw_content_t` на `/var/lib/kiosk-manager/media` (чтение/запись медиа);
  - booleans: `httpd_can_network_connect=on` — nginx может проксировать на
    `127.0.0.1:8000`.
- При добавлении новых каталогов под раздачу через nginx применяйте
  `semanage fcontext -a -t <тип> "<путь>(/)?"` и `restorecon -Rv <путь>`.
- **firewalld:** открыты службы `http` и `https`. Для произвольных портов:
  `firewall-cmd --permanent --add-port=<порт>/tcp && firewall-cmd --reload`.
- Если SELinux когда-либо выключат (`setenforce 0`), ошибки «Permission denied»
  в логах nginx исчезнут, но включать обратно рекомендуется:
  `setenforce 1` и проверка `ausearch -m avc -ts recent`.

---

## 8. Устранение неполадок

**Бэкенд не отвечает / упал:**

```bash
systemctl status kiosk-manager-backend
journalctl -u kiosk-manager-backend -f          # логи в реальном времени
journalctl -u kiosk-manager-backend --since "10 min ago"
```

Частые причины: неверный `DATABASE_URL` в `/etc/kiosk-manager/backend.env`,
PostgreSQL не запущен (`systemctl status postgresql`), не применены миграции
(`cd /opt/kiosk-manager/backend && sudo -u kiosk env $(cat /etc/kiosk-manager/backend.env | xargs) .venv/bin/alembic upgrade head`).

**Нginx отдаёт 502 на /api/:**

```bash
nginx -t                          # синтаксис конфига
curl -i http://127.0.0.1:8000/api/health   # жив ли бэкенд напрямую
ss -tlnp | grep 8000              # слушает ли uvicorn
getenforce                        # включён ли SELinux
ausearch -m avc -ts recent        # не заблокировал ли SELinux проксирование
```

**Страница 403 вместо статикой:** проверьте контексты SELinux:

```bash
ls -Z /opt/kiosk-manager/admin/dist | head
semanage fcontext -l | grep kiosk-manager
```

**Логи nginx:** `/var/log/nginx/access.log`, `/var/log/nginx/error.log`.

**Забыт пароль БД:** он всегда в `/etc/kiosk-manager/db_password`. Сменить
можно так: `sudo -u postgres psql -c "ALTER ROLE kiosk PASSWORD 'новый';"`
и затем обновить `DATABASE_URL` в `/etc/kiosk-manager/backend.env` и
выполнить `systemctl restart kiosk-manager-backend`.

**Сбросить всё начисто (destructive):**

```bash
sudo systemctl disable --now kiosk-manager-backend kiosk-manager-backup.timer
sudo rm -rf /opt/kiosk-manager /etc/kiosk-manager /var/lib/kiosk-manager/media
# затем заново: sudo bash deploy/install_redos8.sh
```

---

## 9. Dev-запуск (без установки)

Для разработки — `bash scripts/dev_start.sh` (SQLite по умолчанию, backend +
admin одновременно, остановка по Ctrl+C). Подробности — в `README.md`.
