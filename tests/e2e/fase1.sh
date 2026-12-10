#!/usr/bin/env bash
# Roteiro da fase 1 em homologação local (PGlite + S3 local no lugar do R2). Dados fictícios.
# Uso: tests/e2e/fase1.sh <pasta do build ANTERIOR, com dist/server.js>
# Precisa de: npm run build nesta branch e o comando s3rver no PATH (npm i -g s3rver).
set -euo pipefail
OLD="${1:?informe a pasta do build anterior}"
NEW="$(cd "$(dirname "$0")/../.." && pwd)"
W="$(mktemp -d)"; mkdir -p "$W/up" "$W/s3"
COMMON=(PORT=3999 PGLITE_PATH="$W/pg" UPLOAD_DIR="$W/up" MASTER_EMAIL=master@hml.local MASTER_PASSWORD=hml-master-123456)
cleanup() { [[ -n "${SRV:-}" ]] && kill "$SRV" 2>/dev/null || true; [[ -n "${S3:-}" ]] && kill "$S3" 2>/dev/null || true; }
trap cleanup EXIT
wait_up() { for _ in $(seq 1 40); do curl -sf localhost:3999/api/health >/dev/null && return; sleep 0.5; done; echo "servidor não subiu"; exit 1; }

echo "== Etapa A: código anterior"
(cd "$OLD" && exec env "${COMMON[@]}" SEED_DEMO=1 node dist/server.js >"$W/old.log" 2>&1) & SRV=$!; wait_up
node "$NEW/tests/e2e/f1_antes.mjs"; kill "$SRV"; wait "$SRV" 2>/dev/null || true; SRV=

echo "== Etapa B: esta branch sobre a mesma base"
printf '%%PDF-1.4\nlegado\n%%%%EOF' > "$W/up/legado-teste.pdf"
s3rver -d "$W/s3" --configure-bucket hub -p 4568 --silent >"$W/s3.log" 2>&1 & S3=$!; sleep 2
(cd "$NEW" && exec env "${COMMON[@]}" MAIL_LOG_FILE="$W/mail.log" R2_ACCOUNT_ID=hml R2_ACCESS_KEY_ID=S3RVER R2_SECRET_ACCESS_KEY=S3RVER R2_BUCKET=hub R2_ENDPOINT=http://localhost:4568 node dist/server.js >"$W/new.log" 2>&1) & SRV=$!; wait_up
MAIL_LOG_FILE="$W/mail.log" UPLOAD_DIR="$W/up" node "$NEW/tests/e2e/f1_depois.mjs"
