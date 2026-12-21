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
- [ ] Якщо 80/443 досі тримає **nginx** (міст із zapys `first-deploy.md` §6), додайте такий самий міст для `news.example.com`: `sudo certbot certonly --nginx -d news.example.com` і server-блок за зразком zapys. У блоці 443 обов'язково додайте `proxy_buffering off;` і `proxy_read_timeout 1h;`, інакше nginx буферизує лайв-стрім `/api/stream`. Міст прибирається разом із мостом zapys, коли Traefik перейде на 80/443.
- [ ] Пам'ять: newsboard додає Postgres, api, воркер і Next.js, разом приблизно 0,6–1 ГБ. Якщо вільної пам'яті менше, спершу збільште droplet або swap.

## 4. Google Cloud (project `vps-deploy-do`)

### 4.1 Секрет `newsboard-env`

Вміст `/opt/apps/newsboard/.env`, один `KEY='value'` на рядок, без `export` і без `'` у значеннях.

```bash
umask 077; f=$(mktemp)
cat > "$f" <<EOF
APP_DOMAIN='news.example.com'
POSTGRES_USER='news'
POSTGRES_DB='news'
POSTGRES_PASSWORD='$(openssl rand -hex 32)'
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
