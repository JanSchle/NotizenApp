<#
Leser für den Notizbuch-Scan (Windows, PowerShell 5.1 oder 7).

Holt die neuen Seitenfotos DEINES Kontos ab und lässt sie von Claude Code auf diesem PC lesen,
mit deinem eigenen Claude-Abo. Claude darf dabei nur die vier Scan-Werkzeuge des Aufgaben-Servers
benutzen (kein Terminal, keine Dateien, kein Web) und legt nur Vorschläge ab. Übernehmen tust du in der App.

Aufruf:
  .\leser.ps1                     einmal laufen lassen (startet Claude nur, wenn neue Scans da sind)
  .\leser.ps1 -Einrichten         Token abfragen und verschlüsselt speichern, jede Minute prüfen
  .\leser.ps1 -Entfernen          geplante Aufgabe und gespeicherten Token entfernen
  -Adresse https://...            Adresse der App, z. B. https://aufgaben.example.org (Pflicht)

Der Token wird mit DPAPI gespeichert: nur dein Windows-Konto auf diesem PC kann ihn lesen.
#>
param(
  [switch]$Einrichten,
  [switch]$Entfernen,
  [string]$Adresse = ''
)
$ErrorActionPreference = 'Stop'
if (-not $Adresse -and -not $Entfernen) {
  Write-Error 'Bitte die Adresse der App angeben, z. B.: .\leser.ps1 -Adresse https://aufgaben.example.org'
  exit 2
}
$Adresse = $Adresse.TrimEnd('/')
$Ordner = Join-Path $env:APPDATA 'Aufgaben'
$TokenDatei = Join-Path $Ordner 'scan-token.dat'
$Log = Join-Path $Ordner 'leser.log'
$Aufgabe = 'Aufgaben-Leser'
$Werkzeuge = 'mcp__aufgaben__scans_abholen,mcp__aufgaben__scan_bild,mcp__aufgaben__vorschlaege_speichern,mcp__aufgaben__scan_fehler'
$Auftrag = 'Verarbeite die neuen Notizbuch-Scans: Rufe das Werkzeug scans_abholen auf und folge genau der Anleitung in seiner Antwort. Gib am Ende nur eine Zeile ohne Inhalte der Seiten aus.'

function Protokoll([string]$Text) {
  New-Item -ItemType Directory -Force -Path $Ordner | Out-Null
  "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') $Text" | Add-Content -Path $Log -Encoding UTF8
}

if ($Entfernen) {
  Unregister-ScheduledTask -TaskName $Aufgabe -Confirm:$false -ErrorAction SilentlyContinue
  Remove-Item -Force -ErrorAction SilentlyContinue $TokenDatei, (Join-Path $Ordner 'leser.ps1')
  Write-Host 'Leser entfernt.'
  exit 0
}

if ($Einrichten) {
  New-Item -ItemType Directory -Force -Path $Ordner | Out-Null
  $sicher = Read-Host -AsSecureString 'API-Token (Recht Notizbuch-Scan)'
  $sicher | ConvertFrom-SecureString | Set-Content -Path $TokenDatei -Encoding ASCII
  Copy-Item -Force $PSCommandPath (Join-Path $Ordner 'leser.ps1')
  $ps = (Get-Process -Id $PID).Path
  $aktion = New-ScheduledTaskAction -Execute $ps -Argument "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$(Join-Path $Ordner 'leser.ps1')`" -Adresse $Adresse"
  $ausloeser = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 1)
  $einstellungen = New-ScheduledTaskSettingsSet -StartWhenAvailable -DontStopIfGoingOnBatteries -AllowStartIfOnBatteries -MultipleInstances IgnoreNew
  Register-ScheduledTask -TaskName $Aufgabe -Action $aktion -Trigger $ausloeser -Settings $einstellungen -Description 'Notizbuch-Scans mit Claude Code lesen' -Force | Out-Null
  Write-Host "Leser eingerichtet: prüft jede Minute. Log: $Log"
  exit 0
}

if (-not (Test-Path $TokenDatei)) { Protokoll 'Kein Token: .\leser.ps1 -Einrichten'; exit 0 }
$sicher = Get-Content $TokenDatei | ConvertTo-SecureString
$Token = [System.Net.NetworkCredential]::new('', $sicher).Password

$claude = (Get-Command claude -ErrorAction SilentlyContinue).Source
if (-not $claude) { $claude = Join-Path $env:USERPROFILE '.local\bin\claude.exe' }
if (-not (Test-Path $claude)) { Protokoll 'Claude Code nicht gefunden (claude)'; exit 1 }

# Vorprüfung ohne Claude: gibt es neue Scans?
try {
  $anzahl = Invoke-RestMethod -Uri "$Adresse/api/scans/anzahl" -Headers @{ Authorization = "Bearer $Token" } -TimeoutSec 20
} catch {
  Protokoll "Server nicht erreichbar oder Token ungültig: $($_.Exception.Message)"
  exit 0
}
if (-not $anzahl.neu -or $anzahl.neu -lt 1) { exit 0 }

$konfig = Join-Path $Ordner "mcp-$PID.json"
try {
  @{ mcpServers = @{ aufgaben = @{ type = 'http'; url = "$Adresse/roboter"; headers = @{ Authorization = "Bearer $Token" } } } } |
    ConvertTo-Json -Depth 5 | Set-Content -Path $konfig -Encoding UTF8
  Protokoll "$($anzahl.neu) neue Scan(s), starte Claude Code"
  & $claude -p $Auftrag --mcp-config $konfig --strict-mcp-config --allowedTools $Werkzeuge `
    --disallowedTools 'Bash,Edit,Write,Read,Glob,Grep,WebFetch,WebSearch,NotebookEdit,Task' 2>&1 |
    ForEach-Object { Protokoll $_ }
} finally {
  Remove-Item -Force -ErrorAction SilentlyContinue $konfig
}
Protokoll 'fertig'
