// Serverseitige Abfrage der Funktionsschalter (Einstellung „funktionen_aus“ des Benutzers).

import { leseAusgeschaltet, type FunktionKey } from '../shared/funktionen.ts';
import { einstellung, type Kontext } from './repo.ts';

export function ausgeschaltet(k: Kontext): FunktionKey[] {
  return leseAusgeschaltet(einstellung(k, 'funktionen_aus'), einstellung(k, 'menue_aus'), einstellung(k, 'funktionen_an'));
}

/** Ist die Funktion für diesen Benutzer eingeschaltet? (Standard: ja, bei Opt-in-Funktionen: nein) */
export function funktionAn(k: Kontext, key: FunktionKey): boolean {
  return !ausgeschaltet(k).includes(key);
}
