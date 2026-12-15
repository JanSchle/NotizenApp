import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fuellePrompt, pruefePrompts, STANDARD_PROMPTS, MAX_PROMPTS } from '../shared/prompts.ts';
import { STANDARD_ROLLEN } from '../shared/types.ts';
import { existsSync, readFileSync } from 'node:fs';

// Echte Namen stehen nur lokal in data/personen.json (nicht im Repo); fehlt die Datei, wird nur das Muster geprüft.
const echteNamen = (() => {
  const datei = new URL('../data/personen.json', import.meta.url);
  if (!existsSync(datei)) return [] as string[];
  const liste = JSON.parse(readFileSync(datei, 'utf8')) as { name?: string }[];
  return liste.flatMap((p) => (p.name ?? '').split(/\s+/)).filter((n) => n.length >= 4 && n !== 'Chef');
})();

const personen = [
  { id: 1, name: 'Martina Muster', kuerzel: 'mmu', bereich: 'SOC', beziehung: 'mitarbeiter' as const, aktiv: true },
  { id: 2, name: 'Bernd Boss', kuerzel: '', bereich: 'GL', beziehung: 'chef' as const, aktiv: true },
  { id: 3, name: 'Alt Ehemalig', kuerzel: '', bereich: '', beziehung: 'mitarbeiter' as const, aktiv: false },
];
const aufgaben = [
  { id: 41, titel: 'Budget 2027 Entwurf', status: 'offen' as const, vertraulich: false, wartet_auf_id: null, person_id: 2, faellig: '2026-12-18' },
  { id: 42, titel: 'Lagebild', status: 'wartet' as const, vertraulich: false, wartet_auf_id: 1, person_id: null, faellig: null },
  { id: 43, titel: 'Personalgespräch heikel', status: 'offen' as const, vertraulich: true, wartet_auf_id: null, person_id: 1, faellig: null },
  { id: 44, titel: 'Alt und fertig', status: 'erledigt' as const, vertraulich: false, wartet_auf_id: null, person_id: null, faellig: null },
];
// Aufgaben liegen bei, dürfen aber nie im Prompt landen
const daten = { name: 'Alex', datum: '2026-12-14', rollen: STANDARD_ROLLEN, personen, aufgaben } as Parameters<typeof fuellePrompt>[1];

test('Vorlagen: alle mit Importformat, gültig, ohne echte Namen', () => {
  assert.deepEqual(pruefePrompts(STANDARD_PROMPTS).length, STANDARD_PROMPTS.length);
  for (const p of STANDARD_PROMPTS) {
    assert.match(p.text, /\{\{IMPORTFORMAT\}\}/, p.id);
    for (const n of echteNamen) assert.ok(!p.text.includes(n), `${p.id}: keine echten Namen in Vorlagen`);
  }
  assert.ok(STANDARD_PROMPTS.some((p) => p.id === 'jourfixe'));
  assert.ok(STANDARD_PROMPTS.some((p) => p.id === 'morgen'));
});

test('Platzhalter werden aus Rollen, Personen und Aufgaben gefüllt', () => {
  const t = fuellePrompt(STANDARD_PROMPTS.find((p) => p.id === 'jourfixe')!.text, daten);
  assert.match(t, /Ich bin Alex\./);
  assert.match(t, /Mein Team: Martina Muster \(SOC\)/);
  assert.match(t, /Bernd Boss \(GL\) ist dabei/);
  assert.match(t, /AUFGABEN-IMPORT v1/);
  assert.match(t, /- P = Personalvorgesetzter \(Themen mit Martina Muster\)/);
  assert.doesNotMatch(t, /Alt Ehemalig/, 'inaktive Personen nicht');
  assert.doesNotMatch(t, /\{\{[A-Z_]+\}\}/, 'alle Platzhalter ersetzt');

  const m = fuellePrompt(STANDARD_PROMPTS.find((p) => p.id === 'morgen')!.text, daten);
  assert.match(m, /heute ist der 2026-12-14/);
  assert.match(m, /Abgleich mit meinen bestehenden Aufgaben macht ein anderes Werkzeug/);
  for (const p of STANDARD_PROMPTS) {
    const t = fuellePrompt(p.text, daten);
    assert.doesNotMatch(t, /Budget 2027|Lagebild|heikel|#4\d/, `${p.id}: keine Aufgaben im Prompt, den Abgleich macht Claude`);
  }

  assert.equal(fuellePrompt('{{UNBEKANNT}} {{NAME}}', daten), '{{UNBEKANNT}} Alex', 'Tippfehler bleiben sichtbar');
});

test('Prüfung: Grenzen und Fehler', () => {
  assert.throws(() => pruefePrompts('x'), /Liste/);
  assert.throws(() => pruefePrompts([{ id: 'a', titel: '', text: 'x' }]), /Titel/);
  assert.throws(() => pruefePrompts([{ id: 'A B', titel: 't', text: 'x' }]), /Kennung/);
  assert.throws(() => pruefePrompts([{ id: 'a', titel: 't', text: 'x' }, { id: 'a', titel: 't', text: 'x' }]), /doppelte/);
  assert.throws(() => pruefePrompts([{ id: 'a', titel: 't', text: '' }]), /Text/);
  assert.throws(() => pruefePrompts(Array.from({ length: MAX_PROMPTS + 1 }, (_, i) => ({ id: `p${i}`, titel: 't', text: 'x' }))), /Höchstens/);
  const [p] = pruefePrompts([{ id: 'eigen-1', titel: ' Mein Prompt ', text: 'Hallo', vorlage: 'gibtsnicht', fremd: 1 }]);
  assert.deepEqual(p, { id: 'eigen-1', titel: 'Mein Prompt', beschreibung: '', text: 'Hallo' });
});
