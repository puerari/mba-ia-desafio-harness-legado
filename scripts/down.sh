#!/usr/bin/env bash
# Derruba tudo o que o ./scripts/up.sh DESTA cópia iniciou: front, worker, API e o container
# do Postgres. Outras cópias (worktrees) não são afetadas.
#
#   ./scripts/down.sh            mantém o volume do banco e os anexos (a próxima subida reaproveita)
#   ./scripts/down.sh --purge    apaga também o volume do banco, os anexos e o estado da cópia
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd -P)"
cd "$ROOT"
# shellcheck source=scripts/lib/copia.sh
source "$ROOT/scripts/lib/copia.sh"

PURGE=0
case "${1:-}" in
  "") ;;
  --purge) PURGE=1 ;;
  *) echo "uso: ./scripts/down.sh [--purge]" >&2; exit 2 ;;
esac

echo "==> Derrubando a cópia $PROJECT ($ROOT)"
stop_all_procs

if command -v docker >/dev/null 2>&1 && docker info >/dev/null 2>&1; then
  if [ "$PURGE" -eq 1 ]; then
    compose down --volumes --remove-orphans >/dev/null 2>&1 || true
    echo "  removidos: container e volume do Postgres ($PROJECT)"
  else
    compose down --remove-orphans >/dev/null 2>&1 || true
    echo "  removido: container do Postgres ($PROJECT); o volume com os dados fica"
  fi
else
  echo "  aviso: Docker indisponível; o container do Postgres não foi conferido" >&2
fi

if [ "$PURGE" -eq 1 ]; then
  rm -rf "$UPLOAD_DIR" "$STATE_FILE" "$PID_DIR"
  echo "  apagados: anexos e estado da cópia (.balcao/)"
fi
echo "Cópia $PROJECT derrubada."
