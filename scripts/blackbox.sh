#!/usr/bin/env bash
# Roda a suíte caixa-preta (blackbox/) contra a API DESTA cópia, com o API_URL que o
# ./scripts/up.sh gravou em .balcao/copia.env. Não deixa a suíte cair no padrão
# http://localhost:4000 dela, que é a API de outra cópia ou de ninguém (docs/incidentes.md,
# incidente 3).
#
#   ./scripts/blackbox.sh                 (argumentos extras vão para o vitest)
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd -P)"
cd "$ROOT"
STATE_FILE="$ROOT/.balcao/copia.env"
HELPER="$ROOT/scripts/lib/ambiente.mjs"

die() { printf 'ERRO: %s\n' "$*" >&2; exit 1; }

[ -f "$STATE_FILE" ] || die "esta cópia ainda não subiu (.balcao/copia.env não existe): rode ./scripts/up.sh"
API_URL=$(
  # shellcheck disable=SC1090
  source "$STATE_FILE"
  printf '%s' "${API_URL:-}"
)
[ -n "$API_URL" ] || die "API_URL vazio em .balcao/copia.env: rode ./scripts/up.sh"
node "$HELPER" espera-http "$API_URL/api/health" 5 ||
  die "a API desta cópia não responde em $API_URL/api/health: rode ./scripts/up.sh (logs em .balcao/logs/)"

# Dependências da suíte pelo lockfile, só quando ele muda (mesmo esquema do up.sh).
lock="$ROOT/blackbox/package-lock.json" mark="$ROOT/blackbox/node_modules/.balcao-lock-sha"
sum=$(node "$HELPER" hash "$lock")
if [ ! -f "$mark" ] || [ "$(cat "$mark")" != "$sum" ]; then
  echo "==> npm ci em blackbox"
  (cd blackbox && npm ci --no-audit --no-fund --loglevel=error)
  echo "$sum" >"$mark"
fi

echo "==> Caixa-preta contra $API_URL"
cd blackbox
API_URL="$API_URL" exec npm test -- "$@"
