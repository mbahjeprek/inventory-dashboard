#!/usr/bin/env bash
# Deploy master terbaru di VPS: pull, install, build, restart. Jalankan sebagai root:
#   bash /opt/agrobarokah/deploy/update.sh
set -euo pipefail
cd /opt/agrobarokah
sudo -u agro git pull --ff-only
sudo -u agro npm ci --no-audit --no-fund
sudo -u agro npm run build
systemctl restart agrobarokah
sleep 3
systemctl is-active agrobarokah
curl -fsS -o /dev/null -w "API OK %{http_code}\n" http://127.0.0.1:8120/api/me || true
