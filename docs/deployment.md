# Розгортання

Портал працює на спільному DigitalOcean VPS як compose-проєкт `newsboard` поруч з іншими застосунками. Інфраструктура сервера описана в репозиторії `bostud/deploys`:
- **Traefik** на 80/443 сам отримує сертифікат Let's Encrypt і маршрутизує за labels з `deploy/compose.yaml`: `/api/` → `api`, решта → `web`;
- **Infisical** зберігає доступ до сервера і `.env` порталу (проєкт `newsboard`, середовище `prod`);
- **reusable workflows** `build-push.yml@v1` і `deploy.yml@v1`;
- **`deploy-app`** на сервері: дамп бази, міграції, запуск.

```mermaid
flowchart LR
    OP[Оператор] -->|Run workflow: main| GH[deploy.yml]
    GH -->|OIDC| INF[(Infisical)]
    GH -->|newsboard-api, newsboard-web :sha| GHCR[(ghcr.io)]
    GH -->|ssh: deploy-app| VPS
    subgraph VPS
      T[traefik :443] -->|Host && /api/| A[api :4000]
      T -->|Host| W[web :3000]
      A --> D[(db, pgvector<br>newsboard-pgdata)]
      K[worker] --> D
    end
    U[Користувач] -->|HTTPS| T
```

| Шлях на сервері | Що містить | Хто змінює |
|---|---|---|
| `/opt/apps/newsboard/compose.yaml` | копія `deploy/compose.yaml` | CI при кожному розгортанні |
| `/opt/apps/newsboard/pre-deploy.sh` | копія `deploy/pre-deploy.sh` (дамп бази) | CI при кожному розгортанні |
| `/opt/apps/newsboard/.env` | налаштування з Infisical `newsboard:prod` | CI при кожному розгортанні (попередній → `.env.prev`) |
| `/opt/apps/newsboard/.deploy.env` | `IMAGE_REGISTRY`, `IMAGE_TAG` версії, що працює | `deploy-app` після успіху |
| `/opt/apps/newsboard/backups/` | дампи `newsboard-<UTC>-<sha12>.dump`, 3 останні | `deploy-app` |

Том `newsboard-pgdata` зовнішній (`external`), тож `docker compose down -v` його не видаляє. Контейнери не публікують портів на хост, а `db` не входить у мережу `proxy`.

## Одноразове налаштування

1. Сервер підготовлено за `bostud/deploys` (`docs/server-setup.md`): Docker, користувач `deploy`, мережа `proxy`, Traefik.
2. DNS: A-запис домену порталу → IP VPS.
3. Infisical, проєкт `newsboard` (slug `newsboard`), середовище `prod`. Ключі перелічено в [deploy/.env.example](../deploy/.env.example):
   - `APP_DOMAIN`;
   - `POSTGRES_USER`, `POSTGRES_PASSWORD` (`openssl rand -hex 32`), `POSTGRES_DB`;
   - `DATA_VOLUMES=newsboard-pgdata`, `DB_SERVICES=db`;
   - за потреби налаштування API з кореневого `.env.example`: `PROVIDERS`, `POLL_MINUTES`, `RETENTION_HOURS`…;
   - Access Control → machine identity `github-actions` з роллю Viewer.
4. Каталог на сервері:
   ```bash
   sudo install -d -o deploy -g deploy /opt/apps/newsboard
   ```

У GitHub секрети й змінні не потрібні. newsboard публічний, а публічний репозиторій не може викликати workflows приватного. Тому `bostud/deploys` має бути публічним (або newsboard приватним, і тоді в `bostud/deploys` увімкнено Settings → Actions → Access). Див. `bostud/deploys` docs/rollout.md, крок 0 і §1.2.1.

## Розгортання

**Actions → deploy → Run workflow** з гілки `main`.

1. `guard`: запуск з іншої гілки завершується помилкою.
2. `ci`: typecheck, тести (з PostgreSQL), перевірка `deploy/compose.yaml`.
3. `build`: збирає й публікує `newsboard-api:<sha>` і `newsboard-web:<sha>`. Повторний запуск того самого коміту збирання пропускає.
   - `NEXT_PUBLIC_*` вшиваються під час збирання. `NEXT_PUBLIC_API_URL=https://<APP_DOMAIN>` береться з Infisical, тож веб і API працюють на одному домені.
   - Після зміни `APP_DOMAIN` потрібен новий коміт, бо образ з тим самим SHA не перезбирається.
4. `deploy`: рендерить `.env` з Infisical, копіює файли в `/opt/apps/newsboard` і запускає `deploy-app`:
   1. створює том `newsboard-pgdata`, якщо його немає;
   2. завантажує образи (помилка реєстру нічого не змінює);
   3. піднімає `db`;
   4. `pre-deploy.sh` робить дамп бази. Якщо дамп не вдався, розгортання зупиняється, і працює попередня версія;
   5. сервіс `migrate` застосовує нові міграції. Якщо міграція впала, розгортання зупиняється, і працює попередня версія;
   6. запускає `api`, `worker`, `web` і чекає на healthcheck;
   7. записує версію в `.deploy.env`, лишає по 3 найновіші образи.
5. Перевіряє `https://<APP_DOMAIN>/api/health`: протягом 60 с має бути `200`.

Міграції пишуться так, щоб попередня версія працювала на новій схемі (expand/contract): відкат не виконує down-міграцій.

## Відкат

Запустити **deploy** на попередньому коміті `main` (через *Re-run* старого запуску). Образ із тим самим SHA вже є, тому збирання пропускається. Дані відкат не змінює.

## Резервні копії

Дамп робиться лише на початку кожного розгортання (`pg_dump --format=custom`, перевірка `pg_restore --list`). На сервері зберігаються **3** найновіші, старіші видаляються лише після успішного нового.

```bash
cd /opt/apps/newsboard
dc() { docker compose --env-file .env --env-file .deploy.env "$@"; }
ls -1 backups/
dc stop api worker web
dc exec -T db sh -c 'pg_restore --clean --if-exists -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < backups/<файл>.dump
dc start api worker web
```

## Діагностика

```bash
cd /opt/apps/newsboard
dc ps                         # стан і healthcheck сервісів
dc logs --tail=200 worker     # збір RSS
cat .deploy.env               # яка версія працює
docker compose -f /opt/traefik/compose.yaml logs --tail=100 traefik   # маршрути, сертифікати
```
