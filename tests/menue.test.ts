import { test } from 'node:test';
import assert from 'node:assert/strict';
import { leseMenueReihenfolge, ordneMenue, verschiebeMenue } from '../shared/menue.ts';

const STD = ['/heute', '/kanban', '/kalender', '/dashboards', '/termine', '/team'];

test('Menü: ohne gespeicherte Reihenfolge gilt der Standard', () => {
  assert.deepEqual(ordneMenue(STD, null), STD);
  assert.equal(leseMenueReihenfolge(null, STD), null);
  assert.equal(leseMenueReihenfolge('kein json', STD), null);
  assert.equal(leseMenueReihenfolge('{"a":1}', STD), null);
});

test('Menü: gespeicherte Reihenfolge, Unbekanntes und Doppeltes fallen weg', () => {
  const g = leseMenueReihenfolge(JSON.stringify(['/team', '/heute', '/gibtsnicht', '/team', 3]), STD);
  assert.deepEqual(g, ['/team', '/heute']);
  // fehlende Punkte an ihrem Standardplatz hinter ihrem Vorgänger
  assert.deepEqual(ordneMenue(STD, g), ['/team', '/heute', '/kanban', '/kalender', '/dashboards', '/termine']);
});

test('Menü: neuer Menüpunkt erscheint hinter seinem Vorgänger, auch wenn umsortiert', () => {
  const alt = ['/kalender', '/heute', '/kanban', '/dashboards', '/termine'];
  assert.deepEqual(ordneMenue(STD, alt), ['/kalender', '/heute', '/kanban', '/dashboards', '/termine', '/team']);
  const ohneErsten = ['/kanban', '/kalender'];
  assert.deepEqual(ordneMenue(STD, ohneErsten), ['/heute', '/kanban', '/kalender', '/dashboards', '/termine', '/team']);
});

test('Menü: verschieben tauscht nur mit sichtbaren Nachbarn', () => {
  const sichtbar = ['/heute', '/kalender', '/dashboards', '/termine', '/team']; // Kanban ausgeblendet
  assert.deepEqual(verschiebeMenue(STD, sichtbar, '/kalender', -1), ['/kalender', '/kanban', '/heute', '/dashboards', '/termine', '/team']);
  assert.deepEqual(verschiebeMenue(STD, sichtbar, '/team', 1), STD, 'letzter bleibt letzter');
  assert.deepEqual(verschiebeMenue(STD, sichtbar, '/heute', -1), STD, 'erster bleibt erster');
  assert.deepEqual(verschiebeMenue(STD, sichtbar, '/dashboards', 1), ['/heute', '/kanban', '/kalender', '/termine', '/dashboards', '/team']);
});
