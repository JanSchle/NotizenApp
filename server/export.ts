// Export für Excel (CSV), Markdown (Teams/OneNote/Outlook) und JSON (vollständige Sicherung).

import { listeAufgaben, listeEintraege, listePersonen, rollen, type Kontext } from './repo.ts';
import { rollenDef } from '../shared/types.ts';
import type { Aufgabe, Person } from '../shared/types.ts';
import { blockiertDurch } from '../shared/struktur.ts';
import { mappeGruppen } from '../shared/nachhaken.ts';

const STATUS_TEXT: Record<string, string> = { offen: 'offen', wartet: 'wartet auf', erledigt: 'erledigt', verworfen: 'verworfen' };
const PRIO_TEXT = ['', 'hoch', 'sehr hoch'];

function deDatum(iso: string | null): string {
  if (!iso) return '';
  const [y, m, d] = iso.slice(0, 10).split('-');
  return `${d}.${m}.${y}`;
}

function csvFeld(v: string): string {
  // Formel-Injection in Excel verhindern
  const sicher = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
  return /[";\n\r]/.test(sicher) ? `"${sicher.replace(/"/g, '""')}"` : sicher;
}

/** Alle Aufgaben (auch erledigte) zum Nachschlagen von Eltern und Voraussetzungen; Titel sind bei Bedarf schon verdeckt. */
const nachId = (db: Kontext) => new Map(listeAufgaben(db, { status: 'alle' }).map((a) => [a.id, a]));
const verweis = (id: number, aufgaben: Map<number, Aufgabe>) => `#${id} ${aufgaben.get(id)?.titel ?? ''}`.trim();

export function exportCsv(db: Kontext, alle: boolean): string {
  const personen = new Map(listePersonen(db).map((p) => [p.id, p.name]));
  const kopf = [
    'ID', 'Titel', 'Rolle', 'Art', 'Status', 'Priorität', 'Fällig', 'Personen', 'Wartet auf', 'Nachhaken', 'Termin', 'Tags', 'Notiz', 'Erstellt', 'Erledigt',
    'Unteraufgabe von', 'Hängt ab von',
  ];
  const rl = rollen(db);
  const aufgaben = nachId(db);
  const zeilen = [...aufgaben.values()].filter((a) => alle || a.status === 'offen' || a.status === 'wartet').map((a) =>
    [
      String(a.id),
      a.titel,
      rollenDef(rl, a.rolle).kurz,
      a.art === 'thema' ? 'Thema' : 'Aufgabe',
      STATUS_TEXT[a.status],
      PRIO_TEXT[a.prio],
      deDatum(a.faellig),
      a.personen.map((p) => personen.get(p) ?? '').filter(Boolean).join(', '),
      a.wartet_auf_id ? (personen.get(a.wartet_auf_id) ?? '') : '',
      deDatum(a.nachhaken),
      a.termin,
      a.tags.join(', '),
      a.notiz,
      deDatum(a.created_at),
      deDatum(a.erledigt_at),
      a.parent_id ? verweis(a.parent_id, aufgaben) : '',
      a.haengt_von.map((v) => verweis(v, aufgaben)).join(', '),
    ]
      .map(csvFeld)
      .join(';'),
  );
  return '﻿' + [kopf.join(';'), ...zeilen].join('\r\n') + '\r\n';
}

interface Bezuege {
  personen: Map<number, Person>;
  aufgaben: Map<number, Aufgabe>;
}

/** Eine Markdown-Zeile; `teilVon`: Eltern-Aufgabe nennen (wenn die Zeile nicht darunter eingerückt steht). */
function mdZeile(a: Aufgabe, b: Bezuege, einzug = '', teilVon = true): string {
  const titel = (id: number) => `„${b.aufgaben.get(id)?.titel ?? `#${id}`}“`;
  const teile = [`${einzug}- [${a.status === 'erledigt' ? 'x' : ' '}] ${a.titel}`];
  if (a.prio) teile.push(a.prio === 2 ? '‼' : '❗');
  if (a.wartet_auf_id) teile.push(`→ ${b.personen.get(a.wartet_auf_id)?.name ?? '?'}`);
  for (const p of a.personen) teile.push(`@${b.personen.get(p)?.name ?? '?'}`);
  if (a.faellig) teile.push(`(bis ${deDatum(a.faellig)})`);
  if (teilVon && a.parent_id) teile.push(`(Teil von ${titel(a.parent_id)})`);
  if (a.haengt_von.length) {
    const blockiert = blockiertDurch(a, b.aufgaben);
    teile.push(`(nach ${a.haengt_von.map(titel).join(', ')}${blockiert.length ? ', blockiert' : ''})`);
  }
  return teile.join(' ');
}

/** Zeilen mit Unteraufgaben eingerückt unter ihrer Eltern-Aufgabe (soweit diese in derselben Liste steht). */
function mdBaum(liste: Aufgabe[], b: Bezuege): string[] {
  const ids = new Set(liste.map((a) => a.id));
  const out: string[] = [];
  const gesehen = new Set<number>();
  const zeile = (a: Aufgabe, ebene: number) => {
    if (gesehen.has(a.id)) return;
    gesehen.add(a.id);
    out.push(mdZeile(a, b, '  '.repeat(ebene), ebene === 0));
    for (const u of liste) if (u.parent_id === a.id) zeile(u, ebene + 1);
  };
  for (const a of liste) if (a.parent_id == null || !ids.has(a.parent_id)) zeile(a, 0);
  for (const a of liste) zeile(a, 0); // Sicherheitsnetz, falls ein Zyklus in den Daten steckt
  return out;
}

export function exportMarkdown(db: Kontext): string {
  const b: Bezuege = { personen: new Map(listePersonen(db).map((p) => [p.id, p])), aufgaben: nachId(db) };
  const aufgaben = [...b.aufgaben.values()].filter((a) => a.status === 'offen' || a.status === 'wartet');
  const out: string[] = [`# Offene Aufgaben, Stand ${deDatum(new Date().toISOString())}`, ''];
  const rl = rollen(db);
  const codes = [...rl.map((r) => r.code), ...new Set(aufgaben.map((a) => a.rolle).filter((c) => !rl.some((r) => r.code === c)))];
  for (const r of codes) {
    const liste = aufgaben.filter((a) => a.rolle === r);
    if (!liste.length) continue;
    out.push(`## ${rollenDef(rl, r).kurz}`, '');
    out.push(...mdBaum(liste, b));
    out.push('');
  }
  return out.join('\n');
}

/** Agenda für ein 1:1 oder den Jour fixe. Themen stehen auf der Agenda jeder ihrer Personen. */
export function agendaMarkdown(db: Kontext, personId: number): string {
  const b: Bezuege = { personen: new Map(listePersonen(db).map((p) => [p.id, p])), aufgaben: nachId(db) };
  const p = b.personen.get(personId);
  const aktiv = [...b.aufgaben.values()].filter((a) => a.status === 'offen' || a.status === 'wartet');
  const themen = aktiv.filter((a) => a.art === 'thema' && a.personen.includes(personId));
  const delegiert = aktiv.filter((a) => a.art === 'aufgabe' && a.wartet_auf_id === personId);
  const bezug = aktiv.filter((a) => a.art === 'aufgabe' && a.personen.includes(personId) && a.wartet_auf_id !== personId);
  const out = [`# Agenda ${p?.name ?? ''}, ${deDatum(new Date().toISOString())}`, ''];
  // Chef-Mappe: Themen mit Kategorie zuerst, nach Entscheiden lassen, Eskalieren, Informieren gruppiert
  for (const g of mappeGruppen(themen)) out.push(`## ${g.titel}`, '', ...g.themen.map((a) => mdZeile(a, b)), '');
  const ohneMappe = themen.filter((a) => !a.mappe);
  if (ohneMappe.length) out.push(ohneMappe.length < themen.length ? '## Weitere Themen' : '## Themen', '', ...ohneMappe.map((a) => mdZeile(a, b)), '');
  if (delegiert.length) out.push('## Offene Punkte bei dir', '', ...delegiert.map((a) => mdZeile(a, b)), '');
  if (bezug.length) out.push('## Weitere Punkte', '', ...bezug.map((a) => mdZeile(a, b)), '');
  return out.join('\n');
}

export function exportJson(db: Kontext): string {
  const aufgaben = listeAufgaben(db, { status: 'alle' }).map((a) => ({ ...a, verlauf: a.verdeckt ? [] : listeEintraege(db, a.id) }));
  return JSON.stringify({ version: 1, exportiert: new Date().toISOString(), rollen: rollen(db), personen: listePersonen(db), aufgaben }, null, 2);
}
