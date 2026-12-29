---
status: accepted
---

# Розгортання на спільному VPS через `bostud/deploys@v2`, вхід через Google того самого project

newsboard розгортається на тому самому DigitalOcean VPS, що й zapys, як compose-проєкт `newsboard` у `/opt/apps/newsboard`, і повністю спирається на спільну інфраструктуру [`bostud/deploys`](https://github.com/bostud/deploys). Traefik, що вже працює на сервері, маршрутизує за Docker labels і сам отримує сертифікати Let's Encrypt. Reusable workflows `build-push.yml@v2` і `deploy.yml@v2` публікують образи `newsboard-api` і `newsboard-web` з тегом SHA коміту в GHCR і запускають на сервері `deploy-app`: дамп бази → `migrate` → `up --wait`. Доступ до сервера і `.env` порталу (секрет `newsboard-env`) читаються з Google Secret Manager project `vps-deploy-do` через Workload Identity Federation, так само як у zapys (його ADR 0005). Вхід користувачів, коли він з'явиться, працюватиме через Google OpenID Connect з OAuth client у тому самому project.

Так у newsboard немає власного сервера, проксі, сертифікатів, сховища секретів чи провайдера входу: усе це вже налаштовано й перевірено на zapys. Новий застосунок додає лише compose-файл, секрет і DNS-запис.

## Рішення в деталях

- **Один домен, маршрут за шляхом.** `Host(APP_DOMAIN) && PathPrefix(/api/)` веде на `api:4000`, решта запитів на цей `Host` іде на `web:3000`. Імена router, service і middleware починаються з `newsboard-`, бо простір імен Traefik спільний для всіх застосунків.
- **Мережі.** До мережі `proxy` підключені лише `api` і `web`. `db` і `worker` лишаються в мережі проєкту, на хост не публікується жоден порт.
- **Дані.** Том `newsboard-pgdata` оголошено як `external` з фіксованим ім'ям і перелічено в `DATA_VOLUMES`, тож ні `down -v`, ні перейменування проєкту його не видаляють. БД працює на `pgvector/pgvector:pg16`, major закріплено.
- **Міграції** застосовує one-shot сервіс `migrate` (`src/migrate.ts`, profile `migrate`) після дампу і до старту релізу. Якщо міграція впала, далі працює попередня версія. `migrate()` під час старту api і воркера лишається, але на той момент нових міграцій уже немає. Схема змінюється за правилом expand/contract: відкат означає повторне розгортання старого SHA без down-міграцій.
- **Воркер** працює рівно в одній копії, бо індекс спорідненості живе в його пам'яті. Labels Traefik у нього немає.
- **Розгортання запускається лише вручну** (`workflow_dispatch`) з `main`, через GitHub environment `production`. Злиття pull request нічого не розгортає. Середовище одне, stage немає.
- **Секрети** лежать лише в `newsboard-env`. Роль `roles/secretmanager.secretAccessor` на нього видається тільки subject-у job-ів newsboard в environment `production`. У репозиторії немає ні секретів, ні змінних.

## Considered Options

- **Infisical (`deploys@v1`).** Гілка `feature/traefik-deploy` спершу пішла цим шляхом. Відхилено: `v1` заморожено, zapys уже перейшов на Secret Manager, а окремий сервіс секретів поруч із Google Cloud, який однаково потрібен для входу, означає ще одну організацію, ще одну identity і ще один набір доступів.
- **Окремі піддомени для web і API** (`api.<домен>`). Відхилено: потрібні CORS для кожного запиту, другий сертифікат, а для майбутнього входу ще й cookie сесії між різними origin. На одному домені браузер бачить один origin.
- **Окремий Google Cloud project для newsboard.** Відхилено: це другий пул WIF, другий набір IAM і копії секретів `vps-ssh-*`, а для двох застосунків одного власника на одному сервері розділення нічого не дає.
- **PaaS (Vercel для web, керований Postgres).** Відхилено: лайв-стрім SSE і довгоживучий воркер погано лягають на serverless, pgvector на керованих БД коштує дорожче, і це ще одна платформа поряд із VPS, який уже оплачено.

## Consequences

- **Веб-образ не знає домену.** На одному origin веб звертається до API відносними URL `/api/...`: у продакшн-збірці `NEXT_PUBLIC_API_URL` порожній. Вшивати `APP_DOMAIN` під час `next build` не вийшло б: job збирання в `build-push.yml` працює поза environment `production`, тож його subject (`…:ref:refs/heads/main`) не має доступу до `newsboard-env`. Розширювати доступ до секрету заради домену, який і так не секретний, немає сенсу. Тому один образ працює на будь-якому домені, а зміна домену потребує лише нової версії секрету й повторного розгортання.
- **SSE через Traefik.** На router `newsboard-api` не можна вішати middleware `buffering` (у zapys він обмежує розмір тіла запиту): він буферизує й відповідь, і `/api/stream` перестане бути живим. Під час першого розгортання треба перевірити, що події доходять без затримки і крізь спільний `compress@file`.
- **Спільні ресурси.** newsboard ділить CPU і пам'ять сервера з zapys та іншими застосунками. `db`, `worker` (індекс ~3 КБ на пост у вікні) і `api` мають отримати `mem_limit`, щоб портал не витіснив сусідів.
- **Вхід через Google.** Для newsboard створюється окремий OAuth client (*Web application*) у тому самому project: redirect URI на домені newsboard, власний client secret у `newsboard-env`. Спільний з zapys client відхилено: ротація секрету чи зміна redirect URIs одного застосунку зачіпала б інший. Branding (назва на екрані згоди Google, Authorized domains) один на весь project і зараз називається `zapys`. Тому перед появою входу в newsboard його треба перейменувати на спільну назву й додати домен newsboard до Authorized domains. Спільний провайдер не дає спільної сесії: домени різні, і кожен застосунок входить окремо.
- **Анонімні дашборди лишаються**, доки входу немає: їх і далі прив'язано до токена пристрою (`x-owner-token`). Як переносити їх в акаунт, вирішує окреме рішення разом із входом.
