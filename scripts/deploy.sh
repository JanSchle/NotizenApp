#!/usr/bin/env bash
# Überträgt den committeten Stand per SSH auf den eigenen Server und startet den Container neu
# (Docker Compose, siehe deploy/docker-compose.yml). Jede Version landet in $BASIS/releases/<stand>;
# $BASIS/app verweist auf die aktuelle. Zurückrollen: Verweis auf eine ältere Version setzen und
# "docker compose up -d --build".
#
# Ziel: Datei .deploy.env im Repo-Wurzelverzeichnis (nicht eingecheckt) oder Umgebungsvariablen
#   ZIEL=<ssh-host>          SSH-Ziel, z. B. ein Host aus ~/.ssh/config (Pflicht)
#   BASIS=/opt/aufgaben      Verzeichnis auf dem Server (Standard)
# Auf dem Server muss $BASIS/.env die öffentliche Adresse enthalten: OEFFENTLICHE_ADRESSE=https://…
#
# Aufruf: scripts/deploy.sh
set -euo pipefail
cd "$(dirname "$0")/.."

if [ -f .deploy.env ]; then
  # nur einfache Zuweisungen KEY=WERT übernehmen, Umgebungsvariablen haben Vorrang
  while IFS='=' read -r k v; do
    case "$k" in ZIEL | BASIS) [ -z "${!k:-}" ] && export "$k=$v" ;; esac
  done < <(grep -E '^(ZIEL|BASIS)=' .deploy.env)
fi
ZIEL="${ZIEL:-}"
BASIS="${BASIS:-/opt/aufgaben}"
if [ -z "$ZIEL" ]; then
  echo "Kein Ziel: ZIEL=<ssh-host> in .deploy.env oder als Umgebungsvariable setzen." >&2
  exit 1
fi

if ! git diff --quiet || ! git diff --cached --quiet; then
  echo "Es gibt nicht committete Änderungen. Bitte erst committen." >&2
  exit 1
fi
REV="$(git rev-parse --short HEAD)"
STAND="$(date +%Y%m%d-%H%M%S)-$REV"
echo "Übertrage Stand $REV nach $ZIEL:$BASIS/releases/$STAND …"

git archive --format=tar HEAD | ssh "$ZIEL" "set -e
  mkdir -p $BASIS/releases/$STAND $BASIS/data $BASIS/secrets
  tar -x -C $BASIS/releases/$STAND
  echo $REV > $BASIS/releases/$STAND/REVISION
  ln -sfn $BASIS/releases/$STAND $BASIS/app
  cp $BASIS/app/deploy/docker-compose.yml $BASIS/docker-compose.yml
  test -s $BASIS/secrets/master_key || { echo 'Hauptschlüssel fehlt: $BASIS/secrets/master_key' >&2; exit 1; }
  grep -q '^OEFFENTLICHE_ADRESSE=https://' $BASIS/.env 2>/dev/null || { echo 'Öffentliche Adresse fehlt: OEFFENTLICHE_ADRESSE=https://… in $BASIS/.env' >&2; exit 1; }
  chown -R 1000:1000 $BASIS/data
  cd $BASIS && docker compose build --pull && docker compose up -d
  for i in 1 2 3 4 5 6 7 8 9 10; do
    if curl -fsS http://127.0.0.1:4310/healthz >/dev/null; then echo 'Container läuft, Stand $REV'; exit 0; fi
    sleep 2
  done
  echo 'Container antwortet nicht:' >&2; docker compose logs --tail 40 >&2; exit 1"
