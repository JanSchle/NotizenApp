// Serverseitige Abfrage der Funktionsschalter (Einstellung „funktionen_aus“ des Benutzers).

import { leseAusgeschaltet, type FunktionKey } from '../shared/funktionen.ts';
import { einstellung, type Kontext } from './repo.ts';

export function ausgeschaltet(k: Kontext): FunktionKey[] {
  return leseAusgeschaltet(einstellung(k, 'funktionen_aus'), einstellung(k, 'menue_aus'));
}

/** Ist die Funktion für diesen Benutzer eingeschaltet? (Standard: ja) */
export function funktionAn(k: Kontext, key: FunktionKey): boolean {
  return !ausgeschaltet(k).includes(key);
}
