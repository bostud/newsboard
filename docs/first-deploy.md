# Перше розгортання newsboard: план дій

Покроковий план першого релізу newsboard на спільному VPS ([ADR-0001](adr/0001-deploy-on-shared-vps.md)). Більшість інфраструктури вже працює для zapys: Traefik, Workload Identity Federation, секрети доступу до сервера, тег `bostud/deploys@v2`. Тут лише те, що додає newsboard. Регулярні релізи, відкат і бекапи описані в [deployment.md](deployment.md).

Позначення: `news.example.com` — домен порталу, `<IP>`(167.71.6.91) — адреса VPS. Числовий id репозиторію `bostud/newsboard` — `1492871429` (§1).

## Порядок дій

| # | Ресурс | Що зробити | Без цього не працює |
|---|---|---|---|
| 0 | Код newsboard | змерджити `feature/deploy-v2` у `develop`, потім `develop` у `main` | 7 |
| 1 | Локальна машина | `gcloud` на project `vps-deploy-do` | 4 |
| 2 | DNS | A-запис домену на VPS | 7 (сертифікат) |
| 3 | VPS | перевірити Traefik і порти, створити `/opt/apps/newsboard` | 7 |
| 4 | Google Cloud | секрет `newsboard-env` і доступ до нього | 7 |
| 5 | GitHub (newsboard) | environment `production`, захист `main` | 7 |
| 6 | `bostud/deploys` | нічого обов'язкового; оновити `rollout.md` §9 | |
| 7 | GitHub Actions | **deploy** → Run workflow | |
| 8 | Перевірка | health, лайв-стрім, воркер, бекап | |
| 9 | Пізніше | вхід через Google | |

Кроки 1–5 незалежні між собою, їх можна робити в будь-якому порядку. DNS варто зробити першим, бо запис поширюється не миттєво.

## 0. Код newsboard

Гілка `feature/deploy-v2` містить усе для розгортання на `deploys@v2`: `deploy/compose.yaml` (labels Traefik, зовнішній том, `migrate`, `mem_limit`), `deploy/pre-deploy.sh` (дамп перед міграціями), `.github/workflows/{ci,deploy}.yml` (`build-push.yml@v2` і `deploy.yml@v2` з `env-secret: newsboard-env`). Веб без `NEXT_PUBLIC_API_URL` ходить до API на тому самому домені, тож образ не залежить від домену.

- [ ] Pull request `feature/deploy-v2` → `develop`, зелений `ci`, злиття.
- [ ] `develop` → `main`: workflow **deploy** запускається лише з `main`.

Злиття нічого не розгортає: деплой запускається лише вручну (крок 7).

## 1. Локальна машина

```bash
gcloud auth login                      # якщо сесія застаріла
gcloud config set project vps-deploy-do
gcloud secrets list --format='table(name,labels)'
```

- [ ] У списку є `vps-ssh-host`, `vps-ssh-user`, `vps-ssh-key`, `vps-ssh-known-hosts`, `ghcr-read-token`. Їх створено для zapys, newsboard використовує ті самі.
- [ ] Репозиторій створено 11.12.2026, тобто після 15.07.2026, тому subject токена містить числові id: `repo:bostud@25035960/newsboard@1492871429:…`. Перевірити id: `curl -s https://api.github.com/repos/bostud/newsboard | grep -m1 '"id"'`.

## 2. DNS

- [ ] A-запис `news.example.com` → `<IP>`; AAAA, якщо в VPS є IPv6 і Traefik слухає на ньому.
- [ ] Перевірити: `dig +short news.example.com` повертає `<IP>`.

TLS налаштовувати не треба: Traefik отримає сертифікат Let's Encrypt під час першого запиту після розгортання. Якщо DNS ще не поширився, перша спроба HTTP-01 не вдасться, і Traefik повторить її пізніше.

## 3. VPS

```bash
ssh <ваш-користувач>@<IP>
docker ps --format '{{.Names}}' | grep traefik          # Traefik працює
docker network inspect proxy --format '{{.Name}}'       # мережа proxy є
sudo ss -tlnp '( sport = :80 or sport = :443 )'        # хто тримає 80/443
free -h && df -h /                                       # запас пам'яті й диска
sudo install -d -o deploy -g deploy /opt/apps/newsboard
```

- [ ] Якщо 80/443 тримає `docker-proxy` (Traefik), переходьте до кроку 4.
- [ ] Якщо 80/443 досі тримає **nginx**, а Traefik слухає на тимчасових 8000/8443, потрібен міст (§3.1).
- [ ] Пам'ять: newsboard додає Postgres, api, воркер і Next.js, разом приблизно 0,6–1 ГБ. Якщо вільної пам'яті менше, спершу збільште droplet або swap.

### 3.1 Міст nginx → Traefik (лише якщо 80/443 тримає nginx)

Такий самий міст, як у zapys (`zapys/docs/first-deploy.md` §6). nginx приймає `news.example.com` на 80/443 і передає запити Traefik на `127.0.0.1:8000`/`8443`. Traefik отримує власний сертифікат через пересланий HTTP-01 challenge, тож коли він перейде на 80/443, міст просто видаляється.

Порти Traefik — `HTTP_PORT`/`HTTPS_PORT` із секрету `traefik-env`. Перевірити, що він справді там слухає:
```bash
sudo ss -tlnp '( sport = :8000 or sport = :8443 )'     # docker-proxy на обох
```

**1. Сертифікат для nginx.** DNS (крок 2) уже має вказувати на VPS, бо certbot перевіряє домен через HTTP-01:
```bash
sudo certbot certonly --nginx -d news.example.com
```

**2. Server-блок** `/etc/nginx/sites-available/newsboard.conf`:
```nginx
# Temporary: until Traefik owns 80/443 (bostud/deploys docs/rollout.md §6).
server {
    listen 80;
    listen [::]:80;
    server_name news.example.com;

    # Traefik's own Let's Encrypt challenge.
    location /.well-known/acme-challenge/ {
        proxy_pass http://127.0.0.1:8000;
        proxy_set_header Host $host;
    }
    location / {
        return 301 https://$host$request_uri;
    }
}

server {
    listen 443 ssl;
    listen [::]:443 ssl;
    http2 on;
    server_name news.example.com;

    ssl_certificate     /etc/letsencrypt/live/news.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/news.example.com/privkey.pem;

    # API приймає лише JSON дашбордів.
    client_max_body_size 1m;

    # TLS до Traefik з SNI домену, щоб він віддав власний сертифікат.
    # proxy_ssl_* успадковуються в location незалежно від proxy_set_header.
    proxy_ssl_server_name on;
    proxy_ssl_name $host;
    proxy_http_version 1.1;

    # proxy_set_header — у КОЖНОМУ location: nginx успадковує їх із server лише
    # тоді, коли location не задає жодного власного. Без Host Traefik отримує
    # Host: 127.0.0.1:8443, не знаходить маршруту newsboard і відповідає
    # "404 page not found".

    # Лайв-стрім (SSE): одне довге з'єднання на вкладку.
    location /api/stream {
        proxy_pass https://127.0.0.1:8443;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto https;
        # Keep-alive до Traefik замість Connection: close.
        proxy_set_header Connection '';
        # API і так шле X-Accel-Buffering: no; тут явно, якщо заголовок загубиться.
        proxy_buffering off;
        proxy_cache off;
        # API шле ping кожні SSE_PING_SECONDS (типово 25 с), тож 75 с вистачає.
        # Якщо збільшите SSE_PING_SECONDS, тримайте таймаут більшим за нього.
        proxy_read_timeout 75s;
    }

    location / {
        proxy_pass https://127.0.0.1:8443;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto https;
        proxy_read_timeout 60s;
    }
}
```

На nginx до 1.25 рядок `http2 on;` не підтримується. Тоді приберіть його й пишіть `listen 443 ssl http2;` (`nginx -v` покаже версію).

**3. Увімкнути:**
```bash
sudo ln -s /etc/nginx/sites-available/newsboard.conf /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
```

**4. Перевірити до розгортання:**
```bash
curl -sI https://news.example.com | head -1            # HTTP/2 404: це Traefik, маршруту newsboard ще немає
curl -sI http://news.example.com | grep -i location    # редирект на https
```
Сертифікат на цьому етапі від certbot. Після розгортання (крок 8) `curl -N 'https://news.example.com/api/stream?providers=<id>'` має показувати рядки `: ping` кожні ~25 с, а не пачкою й не обриватися. Якщо `/api/health` дає `200`, а `/api/stream` — `404 page not found` (текст, не JSON), до Traefik не доходить `Host` у `location /api/stream`.

**5. Прибрати**, коли Traefik перейде на 80/443 (`bostud/deploys` docs/rollout.md §6), разом із мостом zapys:
```bash
sudo rm /etc/nginx/sites-enabled/newsboard.conf /etc/nginx/sites-available/newsboard.conf
sudo certbot delete --cert-name news.example.com
sudo nginx -t && sudo systemctl reload nginx
```

## 4. Google Cloud (project `vps-deploy-do`)

### 4.1 Секрет `newsboard-env`

Вміст `/opt/apps/newsboard/.env`, один `KEY='value'` на рядок, без `export` і без `'` у значеннях.

```bash
umask 077; f=$(mktemp)
cat > "$f" <<EOF
APP_DOMAIN='news.podiya.space'
POSTGRES_USER='news'
POSTGRES_DB='news'
POSTGRES_PASSWORD='1c69d0aede1c4e6c426fddc0fb559628525838371340a2bec4ba0238c27df0db'
DATA_VOLUMES='newsboard-pgdata'
DB_SERVICES='db'
LOG_LEVEL='info'
EOF
"${EDITOR:-vi}" "$f"          # вписати домен, за потреби додати налаштування API
gcloud secrets create newsboard-env --data-file="$f" --labels=app=newsboard && shred -u "$f"
```

| Ключ | Значення |
|---|---|
| `APP_DOMAIN` | домен без схеми; з нього Traefik бере правило маршруту, а workflow — health URL |
| `POSTGRES_USER`, `POSTGRES_DB` | `news` |
| `POSTGRES_PASSWORD` | `openssl rand -hex 32`: пароль стає частиною `DATABASE_URL` |
| `DATA_VOLUMES`, `DB_SERVICES` | для `deploy-app`: том, який він створює, і сервіс, що стартує перед дампом |
| `LOG_LEVEL` | `info` |

Необов'язкові: `BACKUP_KEEP` (типово 3) і налаштування API з кореневого [.env.example](../.env.example) (`PROVIDERS`, `POLL_MINUTES`, `RETENTION_HOURS`…), лише ті, що відрізняються від типових.

**Не** задавати: `DATABASE_URL`, `PORT`, `CORS_ORIGIN` (їх збирає `deploy/compose.yaml`), `NEXT_PUBLIC_*` (веб їх із `.env` не читає), `PROXY_NETWORK`.

### 4.2 Доступ

Лише job-и newsboard в environment `production`:

```bash
gcloud secrets add-iam-policy-binding newsboard-env \
  --role=roles/secretmanager.secretAccessor \
  --member="principal://iam.googleapis.com/projects/960861838363/locations/global/workloadIdentityPools/github/subject/repo:bostud@25035960/newsboard@1492871429:environment:production"
```

Секрети доступу до сервера вже видано всьому пулу (`principalSet://…/github/*`), тож для них нічого робити не треба.

### 4.3 Перевірка

```bash
gcloud secrets get-iam-policy newsboard-env --format='value(bindings.members)'
gcloud secrets versions access latest --secret=newsboard-env | cut -d= -f1   # лише ключі
```

## 5. GitHub, репозиторій `bostud/newsboard`

- [ ] **Settings → Environments → New environment** `production`. *Deployment branches and tags* → *Selected branches*: `main`. Назва входить у subject токена: перейменувати її без зміни IAM-прив'язки з §4.2 не можна.
- [ ] **Settings → Rules** для `main`: зміни лише через pull request, обов'язкова перевірка `typecheck, tests, compose`.
- [ ] Secrets і variables **не потрібні**.
- [ ] Репозиторій публічний, тому `bostud/deploys` теж має бути публічним (уже так, zapys цього вимагає).

## 6. `bostud/deploys`

Обов'язкового нічого: тег `v2`, provider WIF і `deploy-app` на сервері вже є.

- [ ] Оновити `docs/rollout.md` §9: newsboard іде на `v2` і секрет `newsboard-env`, а не на Infisical `newsboard:prod`.

## 7. Перше розгортання

**Actions → deploy → Run workflow**, *Use workflow from*: `main`.

1. `guard` перевіряє гілку, `ci` проганяє typecheck, тести і перевірку compose.
2. `build` публікує `ghcr.io/bostud/newsboard-api:<sha>` і `newsboard-web:<sha>`. Пакети GHCR створюються приватними, сервер завантажує їх через `ghcr-read-token`.
3. `deploy` читає секрети, копіює файли в `/opt/apps/newsboard` і запускає `deploy-app`: том → pull → `db` → дамп (на першому розгортанні база порожня) → `migrate` → `up --wait`.
4. Протягом 60 с `https://news.example.com/api/health` має повернути `200`.

Якщо впало, крок у логах називає причину:

| Симптом | Причина |
|---|---|
| `PERMISSION_DENIED` на `newsboard-env` | немає прив'язки з §4.2, помилка в id репозиторію або job не в environment `production` |
| `/opt/apps/newsboard does not exist` | крок 3 |
| health не `200` за 60 с | DNS ще не поширився або сертифікат ще не виданий; `docker compose -f /opt/traefik/compose.yaml logs traefik` на сервері |
| `api` unhealthy | `dc logs api`: найчастіше `DATABASE_URL` або міграція |

## 8. Перевірка після релізу

```bash
curl -fsS https://news.example.com/api/health
curl -N 'https://news.example.com/api/stream?providers=<id>'   # події й ping приходять одразу, а не пачкою
```

На сервері:

```bash
cd /opt/apps/newsboard
dc() { docker compose --env-file .env --env-file .deploy.env "$@"; }
dc ps                         # усі сервіси healthy або running
dc logs --tail=100 worker     # джерела опитуються
ls -lh backups/               # перший дамп
docker stats --no-stream      # пам'ять newsboard і сусідів
```

- [ ] У браузері: сторінка «Провайдери» показує стан кожної стрічки; адреси, що не відповідають, виправити окремим релізом.
- [ ] Лайв-стрім на дашборді оновлюється без перезавантаження (перевірка `compress@file` і SSE з ADR).
- [ ] Наступні релізи: той самий **deploy**; відкат — повторний запуск старого коміту ([deployment.md](deployment.md)).

## 9. Пізніше: вхід через Google

Коли в newsboard з'явиться вхід. Google Cloud Console → project `vps-deploy-do` → **Google Auth Platform**:

1. **Branding:** App name зараз `zapys`, а екран згоди один на project. Перейменувати на спільну назву і додати домен newsboard в **Authorized domains**. Це змінює й екран входу zapys.
2. **Clients → Create client:** *Web application*, назва `newsboard-prod`, *Authorized redirect URIs* — callback newsboard на `https://news.example.com` (шлях визначить реалізація входу).
3. Client ID і secret — новою версією `newsboard-env`, далі розгортання. Секрет Google показує лише під час створення.
