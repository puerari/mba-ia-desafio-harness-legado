#!/usr/bin/env bash
# Gates do Balcão: roda todas as regras (G1 a G13) sem parar na primeira falha e
# termina com uma linha por violação ("<ID> <arquivo> ..."). Sai com 1 se alguma falhar.
#
#   ./scripts/gates.sh            todas as regras
#   ./scripts/gates.sh G1 G2      só as regras pedidas
#
# Detalhes de cada regra e da ferramenta usada: docs/gates.md
set -u
cd "$(dirname "$0")/.." || exit 2
exec node scripts/gates/index.mjs "$@"
