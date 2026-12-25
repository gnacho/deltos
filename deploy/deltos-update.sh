#!/bin/sh
# deltos-update.sh — aplica la última release ESTABLE de Deltos.
# Patrón app-auto-update, dos layouts (capistrano por symlink y plano):
#   /opt/deltos/current -> releases/v<ver>   (rollback por symlink)
#   /opt/deltos/{server,app/dist}            (plano, rollback por copia .bak-$TS)
# Soporta el tarball Go (deltos-go + dist/) y el Node antiguo (server/).
# NUNCA toca datos: el SQLite vive en $STATE_DIR (/var/lib/deltos), fuera de
# releases/. El marker /opt/deltos/.release-id es la fuente de verdad de la
# versión instalada (server/src/update.ts la lee para /api/update/status).
set -eu

APP=deltos
REPO=gnacho/deltos
ARCH="$(uname -m | sed 's/x86_64/amd64/;s/aarch64/arm64/')"
OPT_DIR=/opt/deltos
STATE_DIR=/var/lib/deltos
MARKER="$OPT_DIR/.release-id"
CONF_DIR=/etc/deltos
ENV_FILE="$CONF_DIR/env"
SERVICE_NAME=deltos
TS="$(date +%s)"
TMP_DIR="$(mktemp -d)"

# Progreso (#189): JSON {step,pct,ts} que el server expone en
# /api/update/progress mientras el apply corre. Se escribe en los data dirs
# posibles (plano/capistrano); el server lee el suyo. Stale a los 15 min.
PROG_FILES=""
[ -d /opt/deltos/data ] && PROG_FILES="/opt/deltos/data/update-progress.json"
[ -d /var/lib/deltos ] && PROG_FILES="$PROG_FILES /var/lib/deltos/update-progress.json"
prog() { # $1=step $2=pct
  for f in ${PROG_FILES:-}; do
    printf '{"step":"%s","pct":%s,"ts":%s}' "$1" "$2" "$(date +%s000)" > "$f" 2>/dev/null || true
    chmod 0644 "$f" 2>/dev/null || true
  done
}
PROG_OK=0
trap 'rm -rf "$TMP_DIR"' INT TERM
trap 'rm -rf "$TMP_DIR"; [ "$PROG_OK" = 1 ] || prog error 0' EXIT

log() { logger -t "$APP-update" "$@"; }

echo "STEP:detect"
prog detect 5
# Resolver la última release por el redirect de releases/latest: no consume
# la cuota de la API de GitHub (la IP del servidor es compartida/datacenter y
# GitHub la rate-limita con 403 al momento, visto en el swap a v2.8.0).
VER="$(curl -fsSLI -o /dev/null -w '%{url_effective}' "https://github.com/$REPO/releases/latest" \
  | sed -n 's|.*/tag/||p')"
if [ -z "$VER" ] && [ -n "${GITHUB_TOKEN:-}" ]; then
  VER="$(curl -fsSL -H "Authorization: Bearer $GITHUB_TOKEN" "https://api.github.com/repos/$REPO/releases/latest" \
    | sed -n 's/.*"tag_name": *"\(v\?[0-9][^"]*\)".*/\1/p' | head -n1)"
fi
[ -n "$VER" ] || { log "no se pudo resolver release latest"; exit 4; }
VER_NO_V="$(printf '%s' "$VER" | sed 's/^v//')"

# Limpiar el flag on-demand cuanto antes (lo escribe el apply in-app y systemd
# .path nos lanzó al detectarlo). Así una próxima petición puede re-disparar.
# Ambos layouts por si acaso.
rm -f /var/lib/deltos/.update-requested /opt/deltos/data/.update-requested 2>/dev/null || true

# Marker semver real (fuente de verdad para /api/update/status).
if [ -f "$MARKER" ] && [ "$(cat "$MARKER" 2>/dev/null || true)" = "$VER_NO_V" ]; then
  log "al día ($VER_NO_V)"; PROG_OK=1; exit 0
fi

# PORT del env actual (el deploy del service lo lee de EnvironmentFile).
PORT="$(sed -n 's/^PORT=//p' "$ENV_FILE" 2>/dev/null | head -1)"
PORT="${PORT:-8080}"

echo "STEP:download"
prog download 25
TARBALL="deltos_${VER_NO_V}_linux_${ARCH}.tar.gz"
BASE="https://github.com/$REPO/releases/download/$VER"
curl -fL "$BASE/$TARBALL" -o "$TMP_DIR/app.tar.gz"
# cache-buster en checksums.txt: la URL es estable entre versiones y la CDN
# cachea el fichero viejo justo tras publicar una release, lo que haría
# fallar la verificación (bug real, issue #38).
curl -fL "$BASE/checksums.txt?nc=$TS" -o "$TMP_DIR/checksums.txt"

echo "STEP:verify"
prog verify 45
expected="$(awk -v f="$TARBALL" '$0 ~ f {print $1; exit}' "$TMP_DIR/checksums.txt")"
[ -n "$expected" ] || { log "checksums.txt sin entrada para $TARBALL"; exit 5; }
got="$(sha256sum "$TMP_DIR/app.tar.gz" | awk '{print $1}')"
[ "$expected" = "$got" ] || { log "SHA256 NO coincide ($TARBALL)"; exit 5; }

echo "STEP:extract"
prog extract 60
mkdir -p "$TMP_DIR/pkg"
tar -xzf "$TMP_DIR/app.tar.gz" -C "$TMP_DIR/pkg"

echo "STEP:deploy"
prog deploy 80
# Dos layouts posibles:
#  - Capistrano (install.sh): /opt/deltos/current → releases/vX, datos en /var/lib/deltos.
#  - Plano (deploy manual CT 226): /opt/deltos/{server,app/dist}, datos en /opt/deltos/data.
# Y dos formatos de tarball:
#  - Go (v2.8.0+): deltos-go + dist/ (+ deploy/, install.sh).
#  - Node (anterior): server/ con dist, node_modules y package.json.
GO_PKG=0
[ -f "$TMP_DIR/pkg/deltos-go" ] && GO_PKG=1
if [ -L "$OPT_DIR/current" ]; then
  # Capistrano: nueva release + flip de symlink (la anterior queda intacta = rollback).
  RELEASE_DIR="$OPT_DIR/releases/v$VER_NO_V"
  mkdir -p "$RELEASE_DIR"
  cp -a "$TMP_DIR/pkg/dist" "$RELEASE_DIR/dist"
  if [ "$GO_PKG" = 1 ]; then
    install -m 0755 "$TMP_DIR/pkg/deltos-go" "$RELEASE_DIR/deltos-go"
  else
    cp -a "$TMP_DIR/pkg/server" "$RELEASE_DIR/server"
  fi
  cp -a "$TMP_DIR/pkg/install.sh" "$RELEASE_DIR/install.sh" 2>/dev/null || true
  cp -a "$TMP_DIR/pkg/deploy" "$RELEASE_DIR/deploy" 2>/dev/null || true
  chown -R "$APP:$APP" "$RELEASE_DIR"
  ln -sfn "$RELEASE_DIR" "$OPT_DIR/current"
  # Poda de releases antiguas: conserva las 2 anteriores además de la actual.
  ls -1dt "$OPT_DIR"/releases/v* 2>/dev/null | tail -n +4 | while read -r old; do
    rm -rf "$old"
  done
elif [ "$GO_PKG" = 1 ]; then
  # Plano + Go: backup y reemplazo quirúrgico. El binario en marcha no se puede
  # sobrescribir ("Text file busy"): se instala al lado y se renombra.
  [ -d "$OPT_DIR/app/dist" ] && cp -a "$OPT_DIR/app/dist" "$OPT_DIR/app.dist.bak-$TS"
  [ -d "$OPT_DIR/server" ] && cp -a "$OPT_DIR/server" "$OPT_DIR/server.bak-$TS"
  rm -rf "$OPT_DIR/app/dist"
  mkdir -p "$OPT_DIR/app/dist"
  cp -a "$TMP_DIR/pkg/dist/." "$OPT_DIR/app/dist/"
  mkdir -p "$OPT_DIR/server"
  install -o "$APP" -g "$APP" -m 0755 "$TMP_DIR/pkg/deltos-go" "$OPT_DIR/server/deltos-go.new"
  mv -f "$OPT_DIR/server/deltos-go.new" "$OPT_DIR/server/deltos-go"
  chown -R "$APP:$APP" "$OPT_DIR/app/dist" 2>/dev/null || true
  # Los scripts de deploy/ también se renuevan. La rama capistrano de arriba ya
  # lo hacía (cada release trae su propio deploy/), pero aquí no, y el timer de
  # backup ejecuta justo uno de ellos: el CT se quedó meses con un script que
  # llamaba a un CLI de Node borrado en el port (#380) porque el arreglo no
  # tenía forma de llegar. No se toca $OPT_DIR/deltos-update.sh, que es este
  # mismo fichero en ejecución y vive un nivel más arriba.
  if [ -d "$TMP_DIR/pkg/deploy" ]; then
    [ -d "$OPT_DIR/deploy" ] && cp -a "$OPT_DIR/deploy" "$OPT_DIR/deploy.bak-$TS"
    mkdir -p "$OPT_DIR/deploy"
    cp -a "$TMP_DIR/pkg/deploy/." "$OPT_DIR/deploy/"
    chown -R "$APP:$APP" "$OPT_DIR/deploy" 2>/dev/null || true
  fi
else
  # Plano + Node (legacy): backup + reemplazo quirúrgico (preserva la config
  # local). NUNCA volar server/ entero: la config vive ahí y el tarball NO la
  # trae (bug #40: rm -rf server dejaba el servicio en crash-loop).
  [ -d "$OPT_DIR/app/dist" ] && cp -a "$OPT_DIR/app/dist" "$OPT_DIR/app.dist.bak-$TS"
  [ -d "$OPT_DIR/server" ] && cp -a "$OPT_DIR/server" "$OPT_DIR/server.bak-$TS"
  # dist: reemplazo completo (no hay config local ahí).
  rm -rf "$OPT_DIR/app/dist"
  mkdir -p "$OPT_DIR/app/dist"
  cp -a "$TMP_DIR/pkg/dist/." "$OPT_DIR/app/dist/"
  # server: reemplazar el código compilado (dist), node_modules y
  # package.json; dejar la config local intacta.
  rm -rf "$OPT_DIR/server/dist"
  cp -a "$TMP_DIR/pkg/server/dist" "$OPT_DIR/server/dist"
  if [ -d "$TMP_DIR/pkg/server/node_modules" ]; then
    rm -rf "$OPT_DIR/server/node_modules"
    cp -a "$TMP_DIR/pkg/server/node_modules" "$OPT_DIR/server/node_modules"
  fi
  cp "$TMP_DIR/pkg/server/package.json" "$OPT_DIR/server/package.json"
  chown -R "$APP:$APP" "$OPT_DIR/app/dist" "$OPT_DIR/server/dist" \
    "$OPT_DIR/server/node_modules" "$OPT_DIR/server/package.json" 2>/dev/null || true
fi
# Datos NUNCA se tocan: SQLite y uploads viven en $STATE_DIR (fuera de server/).

echo "STEP:restart"
prog restart 95
printf '%s' "$VER_NO_V" > "$MARKER"
chmod 0644 "$MARKER"
if [ "${SKIP_RESTART:-0}" != "1" ]; then
  systemctl restart "$SERVICE_NAME"
fi
prog done 100
PROG_OK=1
log "actualizado a $VER_NO_V (port $PORT)"

# Rollback manual (layout plano):
#   rm -rf /opt/deltos/app/dist && mv /opt/deltos/app.dist.bak-$TS /opt/deltos/app/dist \
#   && mv /opt/deltos/server/deltos-go /opt/deltos/server/deltos-go.new \
#   && cp -a /opt/deltos/server.bak-$TS/deltos-go /opt/deltos/server/deltos-go \
#   && systemctl restart deltos
# Rollback manual (capistrano):
#   ln -sfn /opt/deltos/releases/v<prev> /opt/deltos/current && systemctl restart deltos
