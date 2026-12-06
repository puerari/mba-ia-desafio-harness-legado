#!/usr/bin/env bash
# Sobe o Balcão inteiro DESTA cópia (clone ou worktree) a partir de um clone limpo:
# Postgres próprio (container do Compose), dependências, migrations, seed, API, worker e front.
# Pode rodar de novo sem derrubar: reinicia API, worker e front e mantém portas, banco e anexos.
# Cada cópia tem as suas portas, o seu banco, a sua pasta de anexos e o seu worker.
#
#   ./scripts/up.sh          (ou npm run up)
#
# Derrubar: ./scripts/down.sh. Detalhes: docs/ambiente.md
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd -P)"
cd "$ROOT"
# shellcheck source=scripts/lib/copia.sh
source "$ROOT/scripts/lib/copia.sh"
HELPER="$ROOT/scripts/lib/ambiente.mjs"

say() { printf '==> %s\n' "$*"; }
die() { printf 'ERRO: %s\n' "$*" >&2; exit 1; }

for tool in docker node npm git; do
  command -v "$tool" >/dev/null 2>&1 || die "$tool não encontrado no PATH (precisa de Docker, Git e Node.js LTS)"
done
docker compose version >/dev/null 2>&1 || die "docker compose (v2) não disponível"
docker info >/dev/null 2>&1 || die "o Docker não está respondendo (o daemon está no ar?)"

mkdir -p "$PID_DIR" "$LOG_DIR" "$UPLOAD_DIR"
if [ -f "$STATE_FILE" ]; then
  # shellcheck disable=SC1090
  source "$STATE_FILE"
fi

say "Cópia $PROJECT em $ROOT"

# 1. Hook do Git (vale para o clone e para todas as worktrees dele).
if git -C "$ROOT" rev-parse --git-dir >/dev/null 2>&1; then
  git -C "$ROOT" config core.hooksPath .githooks
  say "Hook de pre-commit ativo (.githooks/pre-commit roda os gates)"
fi

# 2. Subida repetida: para o que esta cópia já tinha iniciado (outras cópias não são tocadas).
stop_all_procs

# 3. Dependências: npm ci respeita o lockfile; só reinstala se o lockfile mudou.
install_deps() {
  local dir=$1 lock="$1/package-lock.json" mark="$1/node_modules/.balcao-lock-sha" sum
  sum=$(node "$HELPER" hash "$lock")
  if [ -f "$mark" ] && [ "$(cat "$mark")" = "$sum" ]; then return 0; fi
  say "npm ci em ${dir#"$ROOT"/}"
  (cd "$dir" && npm ci --no-audit --no-fund --loglevel=error >"$LOG_DIR/npm-ci-$(basename "$dir").log" 2>&1) ||
    { tail -30 "$LOG_DIR/npm-ci-$(basename "$dir").log" >&2; die "npm ci falhou em $dir"; }
  echo "$sum" >"$mark"
}
install_deps "$ROOT"
install_deps "$ROOT/api"
install_deps "$ROOT/web"

# 4. Postgres da cópia: reaproveita a porta se o container já está no ar.
DB_PORT_RUNNING=$(compose port db 5432 2>/dev/null | sed -n 's/.*:\([0-9][0-9]*\)$/\1/p' | head -1 || true)
if [ -n "$DB_PORT_RUNNING" ]; then
  DB_PORT=$DB_PORT_RUNNING
else
  DB_PORT=$(node "$HELPER" porta-livre ${DB_PORT:-} $((55400 + OFFSET)))
fi
say "Postgres na porta $DB_PORT"
BALCAO_DB_PORT=$DB_PORT compose up -d --wait --wait-timeout 120 db >"$LOG_DIR/compose.log" 2>&1 ||
  { cat "$LOG_DIR/compose.log" >&2; compose logs --tail 40 db >&2 || true; die "o Postgres não subiu"; }

# 5. Portas da API e do front (as de antes, se continuarem livres).
API_PORT=$(node "$HELPER" porta-livre ${API_PORT:-} $((4100 + OFFSET)))
WEB_PORT=$(node "$HELPER" porta-livre ${WEB_PORT:-} $((5200 + OFFSET)))
[ "$API_PORT" != "$WEB_PORT" ] || WEB_PORT=$(node "$HELPER" porta-livre $((WEB_PORT + 1)))

DB_URL="postgresql://balcao:balcao@127.0.0.1:${DB_PORT}/balcao"
DB_URL_TEST="postgresql://balcao:balcao@127.0.0.1:${DB_PORT}/balcao_test"
API_URL="http://localhost:${API_PORT}"
WEB_URL="http://localhost:${WEB_PORT}"

cat >"$STATE_FILE" <<EOF
# Gerado por scripts/up.sh: estado desta cópia. Não edite; rode ./scripts/up.sh de novo.
PROJECT=$PROJECT
API_PORT=$API_PORT
WEB_PORT=$WEB_PORT
DB_PORT=$DB_PORT
API_URL=$API_URL
WEB_URL=$WEB_URL
DATABASE_URL=$DB_URL
UPLOAD_DIR=$UPLOAD_DIR
EOF

# 6. Configuração da cópia: só as chaves da cópia mudam; o resto do api/.env fica como está.
[ -f api/.env ] || cp api/.env.example api/.env
node "$HELPER" env-set api/.env \
  "DATABASE_URL=$DB_URL" "DATABASE_URL_TEST=$DB_URL_TEST" "PORT=$API_PORT" \
  "UPLOAD_DIR=$UPLOAD_DIR" "WEB_ORIGIN=$WEB_URL"
node "$HELPER" env-set web/.env.local "VITE_API_URL=$API_URL" "WEB_PORT=$WEB_PORT"

# 7. Banco: client do Prisma, migrations (banco da cópia e o de testes de integração) e seed.
run_api() {
  local log="$LOG_DIR/$1.log"
  shift
  (cd api && "$@" >"$log" 2>&1) || { tail -30 "$log" >&2; die "falhou: $* (log em ${log#"$ROOT"/})"; }
}
say "Migrations e seed"
run_api prisma-generate ./node_modules/.bin/prisma generate
run_api migrate npm run migrate
if ! compose exec -T db psql -U balcao -d balcao -tAc "SELECT 1 FROM pg_database WHERE datname = 'balcao_test'" | grep -q 1; then
  compose exec -T db createdb -U balcao balcao_test
fi
run_api migrate-test env DATABASE_URL="$DB_URL_TEST" npm run migrate
run_api seed npm run seed

# 8. API, worker e front, cada um no seu grupo de processos (o down.sh mata o grupo inteiro).
set -m
start_proc() {
  local name=$1 dir=$2
  shift 2
  (cd "$dir" && exec nohup "$@") >"$LOG_DIR/$name.log" 2>&1 </dev/null &
  echo $! >"$PID_DIR/$name.pid"
}
say "Subindo API, worker e front"
start_proc api "$ROOT/api" "$ROOT/api/node_modules/.bin/tsx" --env-file=.env src/main.ts
start_proc worker "$ROOT/api" "$ROOT/api/node_modules/.bin/tsx" --env-file=.env src/jobs/triage-worker.ts
start_proc web "$ROOT/web" "$ROOT/web/node_modules/.bin/vite" --port "$WEB_PORT" --strictPort
set +m

fail_with_log() {
  echo "--- últimas linhas de .balcao/logs/$1.log" >&2
  tail -30 "$LOG_DIR/$1.log" >&2 || true
  die "$2"
}
node "$HELPER" espera-http "$API_URL/api/health" 90 || fail_with_log api "a API não respondeu em $API_URL/api/health"
node "$HELPER" espera-http "$WEB_URL/" 90 || fail_with_log web "o front não respondeu em $WEB_URL"
for _ in $(seq 1 40); do
  grep -q 'worker de triagem rodando' "$LOG_DIR/worker.log" 2>/dev/null && break
  sleep 0.25
done
_group_is_ours "$(cat "$PID_DIR/worker.pid")" && grep -q 'worker de triagem rodando' "$LOG_DIR/worker.log" ||
  fail_with_log worker "o worker não ficou no ar"

cat <<EOF

Balcão no ar (cópia $PROJECT)
  API:     $API_URL   (saúde: $API_URL/api/health)
  Front:   $WEB_URL
  Banco:   $DB_URL   (container do projeto $PROJECT)
  Anexos:  $UPLOAD_DIR
  Worker:  rodando (log em .balcao/logs/worker.log)
  Logs:    .balcao/logs/   Estado: .balcao/copia.env
  Contas:  cliente@balcao.dev / Cliente@123, agente@balcao.dev / Agente@123, admin@balcao.dev / Admin@123
  Derrubar esta cópia: ./scripts/down.sh
EOF
