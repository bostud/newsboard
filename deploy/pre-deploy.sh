#!/usr/bin/env bash
# deploy-app (bostud/deploys) запускає його перед міграціями кожного релізу:
# якщо дамп не вдався, реліз не починається. На сервері лишаються 3 останні
# дампи в /opt/apps/newsboard/backups (відновлення: docs/deployment.md).
set -euo pipefail
exec "${DEPLOY_BIN:-/opt/deploys/bin}/backup-postgres" db
