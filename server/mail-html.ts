// Gemeinsamer HTML-Rahmen für alle Mails der App (Erinnerung, Einladung, Passwort, Zuweisung).
// Mailprogramme kennen keine CSS-Variablen und oft keine <style>-Blöcke: alles inline, Tabellen-Layout,
// keine externen Bilder oder Schriften (nichts wird nachgeladen).

/** HTML-Sonderzeichen maskieren: Titel und Namen stammen vom Benutzer. */
export function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

/** Schwarz oder Weiß, je nachdem, was auf der Hintergrundfarbe besser lesbar ist. */
export function schriftAuf(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return '#ffffff';
  const n = parseInt(m[1], 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  return 0.299 * r + 0.587 * g + 0.114 * b > 160 ? '#0b2233' : '#ffffff';
}

/** Farben der Oberfläche (wie web/src/styles.css). */
export const F = {
  navy: '#003460',
  petrol: '#447c92',
  hell: '#d6e9e2',
  text: '#1f2a33',
  grau: '#5f6b73',
  linie: '#dde5e9',
  flaeche: '#f4f7f8',
  rot: '#b3261e',
  gelb: '#ffb81c',
  gelbText: '#8a6100',
};

/** Rollen-Abzeichen (Buchstabe auf Rollenfarbe). */
export function abzeichen(code: string, farbe: string): string {
  return `<span style="display:inline-block;min-width:18px;padding:1px 5px;border-radius:9px;background:${farbe};color:${schriftAuf(farbe)};font-size:11px;font-weight:bold;text-align:center;line-height:16px">${esc(code)}</span>`;
}

/** Hauptknopf. `href` wird maskiert. */
export function knopf(text: string, href: string): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:6px auto 18px auto"><tr><td bgcolor="${F.petrol}" style="border-radius:6px"><a href="${esc(href)}" style="display:inline-block;background:${F.petrol};color:#ffffff;text-decoration:none;font-weight:bold;font-size:15px;padding:12px 24px;border-radius:6px">${esc(text)}</a></td></tr></table>`;
}

/** Weiße Karte mit farbigem Rand links und optionaler Überschrift. `inhalt` ist fertiges HTML. */
export function karte(inhalt: string, opt: { ueberschrift?: string; anzahl?: number; farbe?: string } = {}): string {
  const farbe = opt.farbe ?? F.petrol;
  const kopf = opt.ueberschrift
    ? `<tr><td style="padding:14px 18px 6px 18px;font-size:12px;font-weight:bold;letter-spacing:1px;text-transform:uppercase;color:${farbe === F.gelb ? F.gelbText : farbe}">${esc(opt.ueberschrift)}${
        opt.anzahl != null ? ` <span style="color:${F.grau};font-weight:normal">(${opt.anzahl})</span>` : ''
      }</td></tr>`
    : '';
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#ffffff;border:1px solid ${F.linie};border-left:4px solid ${farbe};border-radius:6px;margin:0 0 14px 0">
${kopf}<tr><td style="padding:${opt.ueberschrift ? '0' : '14px'} 18px 12px 18px;font-size:15px;line-height:22px;color:${F.text}">${inhalt}</td></tr></table>`;
}

/** Absatz in Fließtextfarbe. `html` ist fertiges HTML. */
export function absatz(html: string, klein = false): string {
  return `<p style="margin:0 0 12px 0;font-size:${klein ? 13 : 15}px;line-height:${klein ? 19 : 22}px;color:${klein ? F.grau : F.text}">${html}</p>`;
}

/**
 * Ganze Mail. `unterzeile` steht im Kopf unter „Aufgaben“ (z. B. Datum oder „Einladung“),
 * `inhalt` ist fertiges HTML (Karten, Absätze, Knopf), `fuss` ist reiner Text.
 */
export function mailRahmen(opt: { titel: string; unterzeile: string; anrede: string; einleitung?: string; inhalt: string; fuss: string }): string {
  return `<!DOCTYPE html>
<html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(opt.titel)}</title></head>
<body style="margin:0;padding:0;background:${F.flaeche};font-family:Aptos,'Segoe UI',Helvetica,Arial,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${F.flaeche}"><tr><td align="center" style="padding:20px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px">
<tr><td bgcolor="${F.navy}" style="background:${F.navy};background-image:linear-gradient(100deg,${F.navy} 0%,#67a1b8 42%,${F.hell} 100%);border-radius:8px 8px 0 0;padding:20px 22px">
<span style="display:inline-block;width:10px;height:10px;border-radius:5px;background:${F.gelb}"></span>
<span style="font-size:18px;font-weight:bold;color:#ffffff;padding-left:6px">Aufgaben</span><br>
<span style="font-size:13px;color:#ffffff">${esc(opt.unterzeile)}</span></td></tr>
<tr><td style="padding:18px 0 12px 0;font-size:16px;color:${F.text}">${esc(opt.anrede)}${
    opt.einleitung ? `<br><span style="font-size:14px;color:${F.grau}">${esc(opt.einleitung)}</span>` : ''
  }</td></tr>
<tr><td style="padding:0">${opt.inhalt}</td></tr>
<tr><td style="padding:8px 4px 0 4px;font-size:12px;line-height:18px;color:${F.grau}">${esc(opt.fuss)}</td></tr>
</table></td></tr></table></body></html>`;
}
