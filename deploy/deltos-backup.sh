#!/usr/bin/env bash
# Backup diario de Deltos. Delega en `deltos-go backup`, que usa la API online
# de SQLite para un snapshot consistente aunque la BD esté en WAL y el servidor
# esté escribiendo. Antes hacía `cp` del fichero, que con WAL puede dejar una
# copia inconsistente (se pierde el -wal).
#
# Llama al MISMO binario que corre el servicio. Hasta #380 llamaba a un CLI de
# Node (server/dist/backup-cli.js) que dejó de existir con el port a Go, así que
# el timer llevaba meses fallando con MODULE_NOT_FOUND sin que nadie lo viera.
set -euo pipefail

DATA_DIR="${1:-/opt/deltos/data}"
DB_PATH="$DATA_DIR/app.db"

if [ ! -f "$DB_PATH" ]; then
  echo "Error: $DB_PATH no existe" >&2
  exit 1
fi

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"

# El binario está en un sitio distinto según el layout, y este script corre en
# los dos: capistrano (install.sh, current/ -> releases/vX, script en
# current/deploy/) y plano (instalaciones viejas, binario en server/). Se busca
# en vez de asumir, y DELTOS_BIN permite forzarlo.
find_bin() {
  if [ -n "${DELTOS_BIN:-}" ]; then
    printf '%s\n' "$DELTOS_BIN"
    return 0
  fi
  local c
  for c in \
    "$SCRIPT_DIR/../deltos-go" \
    "$SCRIPT_DIR/../server/deltos-go" \
    /opt/deltos/current/deltos-go \
    /opt/deltos/server/deltos-go
  do
    [ -x "$c" ] && { printf '%s\n' "$c"; return 0; }
  done
  return 1
}

if ! BIN="$(find_bin)"; then
  echo "Error: no encuentro el binario deltos-go (prueba DELTOS_BIN=/ruta/al/deltos-go)" >&2
  exit 1
fi

exec "$BIN" backup "$DATA_DIR"
