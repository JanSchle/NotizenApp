#!/usr/bin/env bash
# Leser für den Notizbuch-Scan (macOS, Linux).
#
# Holt die neuen Seitenfotos DEINES Kontos ab und lässt sie von Claude Code auf diesem Rechner lesen,
# mit deinem eigenen Claude-Abo. Claude darf dabei nur die vier Scan-Werkzeuge des Aufgaben-Servers
# benutzen (kein Terminal, keine Dateien, kein Web) und legt nur Vorschläge ab. Übernehmen tust du in der App.
#
# Aufruf:
#   leser.sh               einmal laufen lassen (nur wenn neue Scans da sind, startet Claude)
#   leser.sh einrichten    jede Minute und bei der Anmeldung starten (macOS, launchd); Claude startet nur bei neuen Scans
#   leser.sh entfernen     automatischen Start wieder entfernen
#
# Einstellungen (Umgebungsvariablen):
#   AUFGABEN_ADRESSE   Adresse der App, z. B. https://aufgaben.example.org (Pflicht, außer mit AUFGABEN_SSH)
#   AUFGABEN_SSH       SSH-Host des Servers: Verbindung über SSH-Tunnel statt HTTPS (quantensicherer Schlüsselaustausch,
#                      nur mit SSH-Zugang zum Server). Braucht Node und das Repo (AUFGABEN_REPO).
#   AUFGABEN_REPO      Pfad zum Repo (nur für AUFGABEN_SSH)
#   AUFGABEN_SCAN_TOKEN  Token direkt (sonst aus dem macOS-Schlüsselbund, Eintrag "aufgaben-scan")
#
# Token im Schlüsselbund ablegen (fragt nach dem Token, er landet nicht in der Shell-Historie):
#   security add-generic-password -U -s aufgaben-scan -a "$USER" -w

set -euo pipefail

ADRESSE="${AUFGABEN_ADRESSE:-}"
ADRESSE="${ADRESSE%/}"
if [ -z "$ADRESSE" ] && [ -z "${AUFGABEN_SSH:-}" ] && [ "${1:-}" != "entfernen" ]; then
  echo "Bitte die Adresse der App angeben, z. B.: AUFGABEN_ADRESSE=https://aufgaben.example.org bash leser.sh" >&2
  exit 2
fi
LABEL="local.aufgaben.leser"
ZIEL_DIR="$HOME/Library/Application Support/Aufgaben"
LOG="$HOME/Library/Logs/aufgaben-leser.log"
WERKZEUGE="mcp__aufgaben__scans_abholen,mcp__aufgaben__scan_bild,mcp__aufgaben__vorschlaege_speichern,mcp__aufgaben__scan_fehler"
AUFTRAG="Verarbeite die neuen Notizbuch-Scans: Rufe das Werkzeug scans_abholen auf und folge genau der Anleitung in seiner Antwort. Gib am Ende nur eine Zeile ohne Inhalte der Seiten aus."

zeit() { date '+%Y-%m-%d %H:%M:%S'; }

token() {
  if [ -n "${AUFGABEN_SCAN_TOKEN:-}" ]; then
    printf '%s' "$AUFGABEN_SCAN_TOKEN"
  elif command -v security >/dev/null 2>&1; then
    security find-generic-password -s aufgaben-scan -w 2>/dev/null || true
  fi
}

case "${1:-}" in
  einrichten)
    [ "$(uname)" = "Darwin" ] || { echo "Automatischer Start nur unter macOS. Unter Linux z. B. per cron: */15 * * * * $0"; exit 1; }
    mkdir -p "$ZIEL_DIR" "$(dirname "$LOG")"
    # launchd startet die Kopie (Programme in ~/Documents brauchen sonst eine Freigabe von macOS)
    cp "$0" "$ZIEL_DIR/leser.sh"
    chmod 700 "$ZIEL_DIR/leser.sh"
    PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
    CLAUDE_DIR="$(dirname "$(command -v claude 2>/dev/null || echo "$HOME/.local/bin/claude")")"
    NODE_DIR="$(dirname "$(command -v node 2>/dev/null || echo /usr/local/bin/node)")"
    cat > "$PLIST" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key><array><string>/bin/bash</string><string>$ZIEL_DIR/leser.sh</string></array>
  <key>EnvironmentVariables</key><dict>
    <key>AUFGABEN_ADRESSE</key><string>$ADRESSE</string>
    <key>AUFGABEN_SSH</key><string>${AUFGABEN_SSH:-}</string>
    <key>AUFGABEN_REPO</key><string>${AUFGABEN_REPO:-}</string>
    <key>PATH</key><string>$CLAUDE_DIR:$NODE_DIR:/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin</string>
  </dict>
  <key>StartInterval</key><integer>60</integer>
  <key>RunAtLoad</key><true/>
  <key>StandardOutPath</key><string>$LOG</string>
  <key>StandardErrorPath</key><string>$LOG</string>
</dict>
</plist>
PLIST
    launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
    launchctl bootstrap "gui/$(id -u)" "$PLIST"
    echo "Leser eingerichtet: prüft jede Minute, Log in $LOG"
    exit 0
    ;;
  entfernen)
    launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
    rm -f "$HOME/Library/LaunchAgents/$LABEL.plist" "$ZIEL_DIR/leser.sh"
    echo "Leser entfernt"
    exit 0
    ;;
  "") ;;
  *)
    echo "Aufruf: $0 [einrichten|entfernen]" >&2
    exit 2
    ;;
esac

TOKEN="$(token)"
if [ -z "$TOKEN" ]; then
  echo "$(zeit) Kein Token: security add-generic-password -U -s aufgaben-scan -a \"\$USER\" -w"
  exit 0
fi
CLAUDE="$(command -v claude 2>/dev/null || echo "$HOME/.local/bin/claude")"
[ -x "$CLAUDE" ] || { echo "$(zeit) Claude Code nicht gefunden (claude)"; exit 1; }

# Vorprüfung ohne Claude: gibt es neue Scans? Der Token geht per stdin an curl, nicht über die Kommandozeile.
if [ -n "${AUFGABEN_SSH:-}" ]; then
  ANTWORT="$(printf 'Authorization: Bearer %s\n' "$TOKEN" | ssh -o BatchMode=yes "$AUFGABEN_SSH" 'curl -fsS --max-time 20 -H @- http://127.0.0.1:4310/api/scans/anzahl' 2>/dev/null)" || {
    echo "$(zeit) Server über SSH nicht erreichbar"
    exit 0
  }
else
  ANTWORT="$(printf 'Authorization: Bearer %s\n' "$TOKEN" | curl -fsS --max-time 20 -H @- "$ADRESSE/api/scans/anzahl" 2>/dev/null)" || {
    echo "$(zeit) Server nicht erreichbar oder Token ungültig"
    exit 0
  }
fi
NEU="$(printf '%s' "$ANTWORT" | sed -n 's/.*"neu":\([0-9]*\).*/\1/p')"
[ "${NEU:-0}" -gt 0 ] || exit 0

# nie zwei Leser gleichzeitig
SPERRE="${TMPDIR:-/tmp}/aufgaben-leser.sperre"
mkdir "$SPERRE" 2>/dev/null || { echo "$(zeit) Leser läuft bereits"; exit 0; }
KONFIG="$(mktemp)"
chmod 600 "$KONFIG"
trap 'rm -f "$KONFIG"; rmdir "$SPERRE" 2>/dev/null' EXIT

if [ -n "${AUFGABEN_SSH:-}" ]; then
  [ -n "${AUFGABEN_REPO:-}" ] || { echo "$(zeit) AUFGABEN_REPO fehlt (für AUFGABEN_SSH)"; exit 1; }
  printf '{"mcpServers":{"aufgaben":{"type":"stdio","command":"node","args":["%s/mcp/stdio.ts"],"env":{"AUFGABEN_SSH":"%s","AUFGABEN_SCHLUESSELBUND":"aufgaben-scan"}}}}' \
    "$AUFGABEN_REPO" "$AUFGABEN_SSH" > "$KONFIG"
else
  printf '{"mcpServers":{"aufgaben":{"type":"http","url":"%s/roboter","headers":{"Authorization":"Bearer %s"}}}}' "$ADRESSE" "$TOKEN" > "$KONFIG"
fi

echo "$(zeit) $NEU neue Scan(s), starte Claude Code"
"$CLAUDE" -p "$AUFTRAG" \
  --mcp-config "$KONFIG" \
  --strict-mcp-config \
  --allowedTools "$WERKZEUGE" \
  --disallowedTools "Bash,Edit,Write,Read,Glob,Grep,WebFetch,WebSearch,NotebookEdit,Task" \
  || echo "$(zeit) Claude Code mit Fehler beendet"
echo "$(zeit) fertig"
