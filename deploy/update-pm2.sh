#!/usr/bin/env bash
# Deploys the latest master on the office VPS (PM2, port 8120). Run as root:
#   bash /opt/agrobarokah/deploy/update-pm2.sh
set -euo pipefail
cd /opt/agrobarokah
git pull --ff-only
npm ci --no-audit --no-fund
npm run build
pm2 startOrReload deploy/ecosystem.config.cjs --update-env
pm2 save >/dev/null
sleep 3
curl -fsS -o /dev/null -w "OK %{http_code}\n" http://127.0.0.1:8120/
