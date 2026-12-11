# newsboard — новинні дашборди (MVP)

PWA-портал, де користувач збирає дашборд із новинних порталів, дивиться їхній спільний лайв-стрім
і для будь-якої новини бачить, хто ще її опублікував: повторив, переказав, можливо викривив, спростував чи прокоментував.

Специфікація й архітектура: окремий документ у проєкті.

## Що є в MVP

- **Портал:** готові дашборди, мої дашборди, публічні дашборди спільноти, копіювання чужого дашборда.
- **Провайдери:** 12 новинних порталів з RSS (`packages/core/src/providers.ts`). Новий портал = один рядок або власний JSON через `PROVIDERS_FILE`.
- **Рушій збору:** RSS 2.0, Atom і RDF; опитування кожні 3 хв, зберігання 72 год (обидва налаштовуються); дедуплікація.
- **Дашборд:** лайв-стрім (SSE), групування за датою, мовою, джерелом, режим «Порівняння» колонками, карта згаданих місць.
- **Спорідненість:** TF-IDF-схожість між джерелами у вікні 48 год, бонус за спільну локацію, правила для типу реакції.
- **PWA:** встановлюється на телефон і комп’ютер, офлайн показує останні завантажені дані.
- **Без акаунтів:** дашборди прив’язані до анонімного токена пристрою. Вхід через OAuth — наступний крок.

## Структура

```
packages/core   спільний TypeScript: типи, провайдери, RSS-парсер, спорідненість, локації
apps/api        Fastify API + PostgreSQL (pgvector), збір RSS, SSE-стрім
apps/web        Next.js PWA
services/nlp    місце для Python NLP-сервісу (етап 2)
```

## Запуск

Потрібні Node.js 20.12+ і PostgreSQL 16 з розширенням pgvector (або Docker).
Жодна змінна оточення не обов'язкова: без них усе стартує з типовими значеннями.

```bash
# усе разом у Docker
docker compose up --build
# веб: http://localhost:3000, API: http://localhost:4000

# або локально
npm install
cp .env.example .env            # необов'язково: щоб змінити типові значення
npm run dev:api                 # міграції застосовуються автоматично
npm run dev:web
```

Демо без доступу до RSS: `DEMO=1 npm run dev:api` наповнює базу прикладовими постами і додає новий кожні `DEMO_INTERVAL_SECONDS` (типово 20 с).

## Налаштування

Усі константи винесено в змінні оточення з типовими значеннями. Повний перелік з поясненнями є в [.env.example](.env.example).

- **API** читає справжнє оточення, потім `apps/api/.env`, потім кореневий `.env`. Перше знайдене значення перемагає. Некоректне значення (наприклад, `POLL_MINUTES=abc`) замінюється типовим із попередженням у лозі.
- **Веб** читає `NEXT_PUBLIC_*` під час `next build`, тож після їх зміни потрібна повторна збірка. Порт задається змінною `PORT` під час запуску.
- **Docker Compose** бере значення з `.env` поруч із `docker-compose.yml`. Порти можна змінити через `DB_PORT`, `API_PORT` і `WEB_PORT`.

| Група | Змінні |
| --- | --- |
| Сервер | `PORT`, `HOST`, `DATABASE_URL`, `CORS_ORIGIN`, `LOG_LEVEL` |
| Провайдери | `PROVIDERS` (лише ці id), `PROVIDERS_FILE` (власний JSON-перелік) |
| Збір RSS | `POLL_MINUTES`, `FETCH_TIMEOUT_SECONDS`, `USER_AGENT`, `SUMMARY_MAX_CHARS`, `RETENTION_HOURS` |
| Спорідненість | `RELATED_WINDOW_HOURS`, `RELATED_MIN_SCORE`, `RELATED_LOCATION_BONUS`, `RELATED_LIMIT`, `REACTION_REPEAT_SCORE`, `REACTION_RETELL_SCORE`, `REACTION_DISTORTION_SCORE` |
| Стрічка | `POSTS_DEFAULT_LIMIT`, `POSTS_MAX_LIMIT`, `SSE_PING_SECONDS`, `SSE_RETRY_SECONDS` |
| Дашборди | `DASHBOARD_NAME_MAX`, `DASHBOARD_MAX_PROVIDERS`, `DASHBOARDS_LIST_LIMIT` |
| Демо | `DEMO`, `DEMO_INTERVAL_SECONDS` |
| Веб | `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_POSTS_LIMIT`, `NEXT_PUBLIC_COLUMN_POSTS_LIMIT`, `NEXT_PUBLIC_RELATED_REFRESH_SECONDS`, `NEXT_PUBLIC_MAP_TILES_URL`, `NEXT_PUBLIC_MAP_ATTRIBUTION`, `NEXT_PUBLIC_MAP_CENTER`, `NEXT_PUBLIC_MAP_ZOOM` |

## Тести

```bash
npm test                                                  # ядро + API (пам'ять)
TEST_DATABASE_URL=postgres://... npm test -w @news/api    # плюс перевірка на справжньому PostgreSQL
```

## API

| Метод | Шлях | Що робить |
| --- | --- | --- |
| GET | `/api/providers` | Провайдери з іконками і станом збору |
| GET | `/api/meta` | Назви типів реакцій і довідник місць |
| GET | `/api/posts?providers=a,b&limit=&before=` | Стрічка, найновіші першими |
| GET | `/api/posts/:id/related` | Споріднені пости інших джерел з типом реакції |
| GET | `/api/stream?providers=a,b` | Лайв-стрім нових постів (Server-Sent Events) |
| GET/POST | `/api/dashboards` | Список (готові, мої, спільноти) / створення |
| GET/PUT/DELETE | `/api/dashboards/:id` | Перегляд / зміна / видалення (лише власник) |

Запити на зміну вимагають заголовок `x-owner-token`.

## Обмеження MVP

- Адреси RSS-стрічок треба перевірити після першого запуску: сторінка «Провайдери» показує стан кожної.
- Спорідненість одномовна: українські й англійські версії однієї новини поки не зв’язуються. Це вирішать ембединги на етапі 2.
- Тип реакції визначають прості правила, тому це оцінка, а не вердикт.
- Повний текст статей не зберігається: лише заголовок, короткий опис і посилання на оригінал.
