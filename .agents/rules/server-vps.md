---
trigger: model_decision
description: "Устройство сервера Starweave (game.denvalclass.ru), деплой server/, общий VPS Timeweb с платформой ДенВал.Класс, Caddy, Telegram Stars IPv6, /stats и бэкапы SQLite."
---

# Сервер Starweave и общий VPS (`game.denvalclass.ru`)

- **VPS:** Timeweb id `8731785` (2 CPU / 4 ГБ / 50 ГБ, Москва), доступ `ssh denval`. **ОБЩИЙ** с продом обучающей платформы Дениса «ДенВал.Класс» (`/opt/denval/repo`, compose-проект `repo`, Caddy `repo-caddy-1`). Бэкапы диска Timeweb ежедневно в 03:00 МСК (7 копий).
- **Сервер игры:** `/opt/starweave`, код в `server/`, выкладка `server/deploy/deploy.sh`, контейнер `starweave-api` (256 МБ / 0.5 CPU, read-only, образ node по digest). Сводка: `https://game.denvalclass.ru/stats` (логин `denis`, пароль в `/opt/starweave/.env`).
- **Критичные запреты (чтобы не сломать платформу):**
  - Tracked-файлы платформы в `/opt/denval/repo` **НЕ править** (её деплой делает `git checkout` тега и упадёт).
  - Сеть `starweave_proxy` (`--internal`, внешняя для Caddy платформы с 0.19.2) **НЕ удалять**: без неё `docker compose up` платформы упадёт.
- **Caddy:** Caddyfile платформы делает `import /data/sites/*.caddy`; `deploy.sh` кладёт `starweave.caddy` в том и делает validate → reload.
- **Telegram Stars:** вебхук `/tg/webhook`. С этого VPS `api.telegram.org` доступен **только по IPv6** — у контейнера своя сеть `starweave_egress` с IPv6 (`busybox wget` в контейнере не переключается на IPv6, это не поломка).
- **Выкладка и SSH:**
  - `deploy.sh` отказывается от грязного дерева и делает `docker compose restart api`; после выкладки проверять, что `StartedAt` контейнера обновился.
  - При обрывах подряд идущих SSH-сессий (`Connection closed` / `timed out`) используй SSH-мультиплексирование: обёртка `ssh` в PATH с `-o ControlMaster=auto -o ControlPath=/tmp/sw-mux-%r@%h:%p -o ControlPersist=15m`, открыть мастер `ssh denval echo`, прогнать `server/deploy/deploy.sh`, закрыть `ssh -O exit denval`.
- **SQLite, аналитика и бэкапы:**
  - Лимиты `/v1/events` (`limits.ts`): `/64`, 20 пачек/с, потолок базы 1 ГБ.
  - В таблице `events` есть колонка `id` — не используй псевдоним `id` в SQL-запросах сводки.
  - Флаг тестового трафика `t: 1` (колонка `test`, представление `counted`), `EXCLUDE_CLIENTS` в `.env`.
  - Эндпоинт `GET /v1/hall` (`server/src/hall.ts`) отдаёт доли «Зала славы».
  - Бэкапы: `/opt/starweave/data/backups` (покупки ежедневно, база по воскресеньям; забрать — `server/scripts/pull-backup.sh`).
  - Локальная проверка сводки: `node server/scripts/seed-demo.ts <db>` + запуск `main.ts` с `STATS_PASSWORD`/`DB_PATH`/`PORT`.
