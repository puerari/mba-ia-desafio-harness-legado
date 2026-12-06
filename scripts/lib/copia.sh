# shellcheck shell=bash
# Identidade e controle de processos de UMA cópia do Balcão (clone ou worktree).
# Usado pelo up.sh e pelo down.sh: source "$ROOT/scripts/lib/copia.sh" com ROOT definido.
#
# A cópia é identificada pelo caminho absoluto da pasta. Dele saem:
#   PROJECT  nome do projeto Compose (container e volume do Postgres da cópia)
#   OFFSET   deslocamento das portas preferidas, para duas cópias não disputarem a mesma
# O estado (portas escolhidas, pids, logs, anexos) fica em $ROOT/.balcao/, ignorado pelo Git.

STATE_DIR="$ROOT/.balcao"
STATE_FILE="$STATE_DIR/copia.env"
PID_DIR="$STATE_DIR/pids"
LOG_DIR="$STATE_DIR/logs"
UPLOAD_DIR="$STATE_DIR/uploads"

_slug=$(basename "$ROOT" | tr '[:upper:]' '[:lower:]' | tr -c 'a-z0-9\n' '-' | sed -e 's/--*/-/g' -e 's/^-//' -e 's/-$//' | cut -c1-24)
_sum=$(printf '%s' "$ROOT" | cksum | awk '{print $1}')
PROJECT="balcao-${_slug:-copia}-$(printf '%06d' $((_sum % 1000000)))"
OFFSET=$((_sum % 100))

compose() {
  docker compose -p "$PROJECT" -f "$ROOT/docker-compose.yml" "$@"
}

# Processos (pgid) do grupo que pertencem a esta cópia: o caminho da cópia aparece na linha de
# comando (os binários são chamados por caminho absoluto). Evita matar processo de outra cópia
# ou um pid reaproveitado pelo sistema depois de um reboot.
_group_is_ours() {
  ps -A -o pgid= -o args= 2>/dev/null | awk -v g="$1" '$1 == g' | grep -qF "$ROOT/"
}

stop_proc() {
  local name=$1 file="$PID_DIR/$1.pid" pgid i
  [ -f "$file" ] || return 0
  pgid=$(cat "$file")
  if [ -n "$pgid" ] && _group_is_ours "$pgid"; then
    kill -TERM -- "-$pgid" 2>/dev/null || true
    for i in $(seq 1 50); do
      _group_is_ours "$pgid" || break
      sleep 0.2
    done
    if _group_is_ours "$pgid"; then
      kill -KILL -- "-$pgid" 2>/dev/null || true
    fi
    echo "  parado: $name (grupo $pgid)"
  fi
  rm -f "$file"
}

stop_all_procs() {
  local name
  for name in web worker api; do stop_proc "$name"; done
}
