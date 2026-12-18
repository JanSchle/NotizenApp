// Aufgabenzeile, Liste und Detailansicht (mit Personen, Unteraufgaben und Abhängigkeiten).

import { WennFunktion } from './funktionen.tsx';
import { WiederholungFeld, WiederholungZeichen, nachSerienErledigung } from './WiederholungFeld.tsx';
import { MappeFeld } from './ChefMappe.tsx';
import { InsVorhabenKnopf } from './Vorhaben.tsx';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Aufgabe, Eintrag, Person, Rolle, Status } from '../../shared/types.ts';
import { MAX_ABHAENGIGKEITEN, MAX_PERSONEN_JE_AUFGABE, MAX_TIEFE } from '../../shared/types.ts';
import { datumText, heute, plusWerktage } from '../../shared/dates.ts';
import { parseErfassung } from '../../shared/parse.ts';
import { nachhakDatum, nachhakKnopfText } from '../../shared/nachhakfrist.ts';
import { abgeschlossen, elternKette, pruefeAbhaengigkeiten, pruefeParent } from '../../shared/struktur.ts';
import {
  abhaengigkeitEntfernen,
  abhaengigkeitHinzufuegen,
  aendere,
  erfasseUnteraufgabe,
  erstellePerson,
  loesche,
  loescheEintrag,
  melde,
  neuerEintrag,
  schliesseAb,
  setzeParent,
  setzePersonen,
  useZustand,
  verlauf,
  zustand,
} from './store.ts';
import { blockierer, fortschritt, index, istAktiv, nachkommen, personenVon, seitTagen, sortiere, type Index } from './logik.ts';
import { VorschauChips } from './Erfassung.tsx';
import { Icon, RollenBadge, Sheet, SuchAuswahl, frage, normal, rolleKurz, rollenCodes, rolleStil, type Treffer } from './ui.tsx';
import { ZuweisenVormerken, ZuweisungChips, ZuweisungFeld, ZuweisungVon } from './Zuweisung.tsx';
import { frageNachweis } from './Zielnachweis.tsx';
import { AuswahlHaken, auswahlUmschalten, langDruck, useAuswahl, useAuswahlListe } from './Auswahl.tsx';
import { AbnahmeBox, AbnahmeChip, abnehmen, istGemeldet } from './Abnahme.tsx';
import { useFunktion } from './funktionen.tsx';

// ---------- Geöffnete Aufgabe ----------

// Eine Detailansicht für die ganze App. Sprünge zu verknüpften Aufgaben (Eltern, Unteraufgabe,
// Voraussetzung) legen einen Rückweg an; Öffnen aus einer Liste beginnt neu.
let setzeStapel: (f: (s: number[]) => number[]) => void = () => {};
export const oeffneAufgabe = (id: number) => setzeStapel(() => [id]);
const springeZu = (id: number) => setzeStapel((s) => (s[s.length - 1] === id ? s : [...s.filter((x) => x !== id), id]));
const zurueck = () => setzeStapel((s) => s.slice(0, -1));

/** Titel, im verdeckten Modus bei vertraulichen Aufgaben ersetzt. */
function anzeigeTitel(a: Aufgabe, zeigen: boolean): string {
  return a.vertraulich && !zeigen ? 'Vertrauliche Aufgabe' : a.titel;
}

export function AufgabenDetailHost() {
  const [stapel, setStapel] = useState<number[]>([]);
  setzeStapel = setStapel;
  const { aufgaben, vertraulichZeigen } = useZustand();
  const id = stapel[stapel.length - 1] ?? null;
  const a = aufgaben.find((x) => x.id === id);
  const vorige = stapel.length > 1 ? aufgaben.find((x) => x.id === stapel[stapel.length - 2]) : undefined;
  const zu = () => setStapel([]);
  return (
    <Sheet offen={!!a} onZu={zu} titel={a?.art === 'thema' ? 'Gesprächsthema' : a?.parent_id != null ? 'Unteraufgabe' : 'Aufgabe'} breit>
      {a && (
        <>
          {vorige && (
            <button className="knopf text links detail-zurueck" onClick={zurueck}>
              <Icon name="zurueck" gross={16} /> Zurück zu „{anzeigeTitel(vorige, vertraulichZeigen)}“
            </button>
          )}
          <AufgabenDetail key={a.id} a={a} onZu={zu} onFertig={vorige ? zurueck : zu} />
        </>
      )}
    </Sheet>
  );
}

// ---------- Erledigen mit Rückfrage bei offenen Unteraufgaben ----------

/** Erledigt eine Aufgabe; hat sie offene Unteraufgaben, wird nachgefragt, ob diese mit erledigt werden. */
export async function erledigen(a: Aufgabe): Promise<boolean> {
  const z = zustand();
  const offen = nachkommen(a.id, index(z.aufgaben)).filter((x) => !abgeschlossen(x.status));
  let mitUnteraufgaben = false;
  if (offen.length) {
    const n = offen.length;
    const name = a.vertraulich && !z.vertraulichZeigen ? 'Diese vertrauliche Aufgabe' : `„${a.titel}“`;
    const w = await frage(
      a.art === 'thema' ? 'Als besprochen markieren' : 'Aufgabe erledigen',
      <p>
        {name} hat noch {n} offene Unteraufgabe{n === 1 ? '' : 'n'}.
      </p>,
      [
        { wert: 'alle', label: `Mit ${n === 1 ? 'Unteraufgabe' : `allen ${n} Unteraufgaben`} erledigen`, primaer: true },
        { wert: 'nur', label: 'Nur diese erledigen' },
      ],
    );
    if (!w) return false;
    mitUnteraufgaben = w === 'alle';
  }
  const ok = await schliesseAb(a, 'erledigt', { mitUnteraufgaben });
  // Wiederkehrend: der Server hat die nächste angelegt; neu laden und „Nächste fällig am …“ melden
  if (ok && (a.wiederholung || (mitUnteraufgaben && offen.some((x) => x.wiederholung)))) void nachSerienErledigung(a);
  // Nachweis beim Abhaken: passt die Aufgabe zu einer vereinbarten Zielkarte, fragt die App nach dem Ziel
  if (ok) void frageNachweis(a.id);
  return ok;
}

// ---------- Zeile und Liste ----------

/** Namen für einen Chip: erste Person, weitere als Anzahl; alle im Tooltip. */
function personenKurz(ids: number[], personen: Person[]): { text: string; alle: string } {
  const namen = ids.map((id) => personen.find((p) => p.id === id)?.name ?? '?');
  return { text: namen.length > 1 ? `${namen[0]} +${namen.length - 1}` : (namen[0] ?? ''), alle: namen.join(', ') };
}

export function Zeile({
  a,
  aktionen,
  zeigeRolle = true,
  imDetail = false,
  ohneEltern = false,
}: {
  a: Aufgabe;
  aktionen?: ReactNode;
  zeigeRolle?: boolean;
  /** In der Detailansicht: Antippen springt mit Rückweg, kein Stern */
  imDetail?: boolean;
  /** Eltern-Hinweis weglassen (z. B. in der Unteraufgaben-Liste der Eltern-Aufgabe) */
  ohneEltern?: boolean;
}) {
  const { personen, aufgaben, vertraulichZeigen } = useZustand();
  const idx = index(aufgaben);
  const name = (id: number | null) => personen.find((p) => p.id === id)?.name ?? '?';
  const t = heute();
  const erledigt = a.status === 'erledigt' || a.status === 'verworfen';
  const verdeckt = a.vertraulich && !vertraulichZeigen;
  const ueberfaellig = !erledigt && a.status === 'offen' && a.faellig && a.faellig < t;
  const nhFaellig = a.status === 'wartet' && a.nachhaken && a.nachhaken <= t;
  const seit = a.status === 'wartet' ? seitTagen(a.delegiert_at) : null;
  const pids = personenVon(a);
  const pk = personenKurz(pids, personen);
  const block = blockierer(a, idx);
  const fs = fortschritt(a.id, idx);
  const eltern = a.parent_id != null && !ohneEltern ? idx.nachId.get(a.parent_id) : undefined;

  // Abnahme: von einem Mitarbeiter als erledigt gemeldet; der Haken nimmt ab
  const gemeldet = useFunktion('abnahme') && istGemeldet(a);
  const umschalten = async () => {
    if (erledigt) await aendere(a.id, { status: 'offen' as Status });
    else if (gemeldet) await abnehmen(a);
    else await erledigen(a);
  };
  const blockText = block.length ? `Blockiert: wartet auf ${block.map((x) => `„${anzeigeTitel(x, vertraulichZeigen)}“`).join(', ')}` : '';
  // Mehrfachauswahl (Auswahl.tsx): nicht in der Detailansicht; Antippen wählt statt zu öffnen
  const auswahl = useAuswahl();
  const waehlbar = auswahl.an && !imDetail;
  const gewaehlt = waehlbar && auswahl.ids.has(a.id);

  return (
    <li className={`zeile ${erledigt ? 'zeile-erledigt' : ''} ${a.art === 'thema' ? 'zeile-thema' : ''} ${block.length ? 'zeile-blockiert' : ''} ${gewaehlt ? 'zeile-gewaehlt' : ''} ${gemeldet ? 'zeile-gemeldet' : ''}`}>
      {waehlbar ? (
        <AuswahlHaken a={a} gewaehlt={gewaehlt} />
      ) : (
      <button className={`haken ${erledigt ? 'an' : ''}`} onClick={umschalten} aria-label={erledigt ? 'Wieder öffnen' : gemeldet ? 'Abnehmen' : 'Erledigt'}>
        <Icon name="check" gross={16} />
      </button>
      )}
      <button
        className="zeile-text"
        {...(imDetail ? {} : langDruck(a.id))}
        onClick={() => (waehlbar ? auswahlUmschalten(a.id) : imDetail ? springeZu(a.id) : oeffneAufgabe(a.id))}
        {...(waehlbar ? { 'aria-pressed': gewaehlt } : {})}
      >
        <span className="zeile-titel">
          {verdeckt ? (
            <>
              <Icon name="schloss" gross={14} /> Vertraulich{a.person_id ? ` · ${name(a.person_id)}` : ''}
            </>
          ) : (
            a.titel
          )}
        </span>
        <span className="zeile-meta">
          {zeigeRolle && <RollenBadge rolle={a.rolle} />}
          <AbnahmeChip a={a} />
          {block.length > 0 && (
            <span className="chip chip-blockiert" title={blockText} aria-label={blockText}>
              <Icon name="schloss" gross={12} /> blockiert
            </span>
          )}
          {fs && (
            <span className={`chip chip-fortschritt ${fs.erledigt === fs.gesamt ? 'fertig' : ''}`} title={`${fs.erledigt} von ${fs.gesamt} Unteraufgaben erledigt`}>
              <Icon name="unter" gross={12} /> {fs.erledigt}/{fs.gesamt}
            </span>
          )}
          {a.art === 'thema' && <span className="chip" title={pids.length > 1 ? `Agenda mit ${pk.alle}` : undefined}>Thema{pids.length ? ` · ${pk.text}` : ''}</span>}
          {a.prio > 0 && <span className="chip chip-prio">{a.prio === 2 ? '!!' : '!'}</span>}
          {a.faellig && !erledigt && (
            <span className={`chip ${ueberfaellig ? 'chip-warn' : ''}`}>
              <Icon name="kalender" gross={12} /> {datumText(a.faellig, t)}
            </span>
          )}
          {a.status === 'wartet' && a.wartet_auf_id && (
            <span className={`chip chip-wartet ${nhFaellig ? 'chip-warn' : ''}`}>
              <Icon name="pfeil" gross={12} /> {name(a.wartet_auf_id)}
              {a.nachhaken ? ` · nachhaken ${datumText(a.nachhaken, t)}` : ''}
              {seit !== null && seit > 0 ? ` · seit ${seit} T` : ''}
            </span>
          )}
          {a.status === 'wartet' && a.nachgehakt_n > 0 && (
            <span
              className="chip chip-nachgehakt"
              title={a.nachgehakt_at ? `Zuletzt nachgehakt am ${new Date(a.nachgehakt_at).toLocaleDateString('de-DE')}` : undefined}
            >
              nachgehakt {a.nachgehakt_n}×
            </span>
          )}
          <WiederholungZeichen a={a} />
          <ZuweisungChips a={a} />
          {a.art === 'aufgabe' && pids.length > 0 && !verdeckt && (
            <span className="chip" title={pids.length > 1 ? pk.alle : undefined}>
              <Icon name="person" gross={12} /> {pk.text}
            </span>
          )}
          {a.termin && !verdeckt && <span className="chip chip-leise">{a.termin}</span>}
          {!verdeckt && a.tags.map((tag) => <span key={tag} className="chip chip-leise">#{tag}</span>)}
          {eltern && (
            <span className="chip chip-leise chip-eltern" title={`Unteraufgabe von „${anzeigeTitel(eltern, vertraulichZeigen)}“`}>
              ↳ {anzeigeTitel(eltern, vertraulichZeigen)}
            </span>
          )}
          {a.parent_id != null && !ohneEltern && !eltern && <span className="chip chip-leise chip-eltern">↳ Unteraufgabe</span>}
        </span>
      </button>
      {waehlbar ? null : (aktionen ?? (imDetail ? null : <FokusStern a={a} />))}
    </li>
  );
}

export function FokusStern({ a, tag = heute(), max = 3 }: { a: Aufgabe; tag?: string; max?: number }) {
  const { aufgaben } = useZustand();
  const an = a.fokus === tag;
  if (a.status === 'erledigt' || a.status === 'verworfen') return null;
  const klick = () => {
    if (!an && aufgaben.filter((x) => x.fokus === tag && (x.status === 'offen' || x.status === 'wartet')).length >= max) {
      melde(`Höchstens ${max} Top-Aufgaben, sonst ist es keine Priorität mehr.`, 'fehler');
      return;
    }
    aendere(a.id, { fokus: an ? null : tag });
  };
  return (
    <button className={`stern ${an ? 'an' : ''}`} onClick={klick} aria-label={an ? 'Aus Top 3 entfernen' : 'Als Top 3 markieren'} title="Top 3">
      <Icon name="stern" gross={18} />
    </button>
  );
}

export function Liste({
  aufgaben,
  zeigeRolle,
  aktionen,
  imDetail,
  ohneEltern,
}: {
  aufgaben: Aufgabe[];
  zeigeRolle?: boolean;
  aktionen?: (a: Aufgabe) => ReactNode;
  imDetail?: boolean;
  ohneEltern?: boolean;
}) {
  useAuswahlListe(aufgaben, imDetail); // für „Alle“ in der Mehrfachauswahl
  return (
    <ul className="liste">
      {aufgaben.map((a) => (
        <Zeile key={a.id} a={a} zeigeRolle={zeigeRolle} aktionen={aktionen?.(a)} imDetail={imDetail} ohneEltern={ohneEltern} />
      ))}
    </ul>
  );
}

// ---------- Detail ----------

function AufgabenDetail({ a, onZu, onFertig }: { a: Aufgabe; onZu: () => void; onFertig: () => void }) {
  const { personen, aufgaben, vertraulichZeigen } = useZustand();
  const idx = index(aufgaben);
  const [titel, setTitel] = useState(a.titel);
  const [notiz, setNotiz] = useState(a.notiz);
  const [termin, setTermin] = useState(a.termin);
  const [tags, setTags] = useState(a.tags.join(', '));
  const [eintraege, setEintraege] = useState<Eintrag[] | null>(null);
  const [neu, setNeu] = useState('');
  // Delegation an eine Person, die mit einem App-Benutzer verknüpft ist: erst die Option „in der App zuweisen“ zeigen
  const [vormerken, setVormerken] = useState<number | null>(null);

  useEffect(() => {
    verlauf(a.id).then(setEintraege).catch(() => setEintraege([]));
    // Zuweisungen bringen Einträge vom Kollegen mit: beim Aktualisieren der Aufgabe den Verlauf neu laden
  }, [a.id, a.updated_at]);

  const aktive = personen.filter((p) => p.aktiv || personenVon(a).includes(p.id) || p.id === a.wartet_auf_id);
  const speichere = (feld: Parameters<typeof aendere>[1]) => aendere(a.id, feld);
  const delegieren = (v: number | null, zuweisen = false) =>
    speichere({
      wartet_auf_id: v,
      ...(v && !a.nachhaken ? { nachhaken: nachhakDatum(personen.find((p) => p.id === v), heute()) } : {}),
      ...(zuweisen ? { zuweisen: true } : {}),
    });
  const vorgemerkt = vormerken != null ? personen.find((p) => p.id === vormerken) : undefined;

  const eintragen = async () => {
    if (!neu.trim()) return;
    try {
      const e = await neuerEintrag(a.id, neu);
      setEintraege((alt) => [e, ...(alt ?? [])]);
      setNeu('');
    } catch (err) {
      melde((err as Error).message, 'fehler');
    }
  };

  const nachgehakt = async () => {
    await speichere({ nachhaken: nachhakDatum(personen.find((p) => p.id === a.wartet_auf_id), heute()) });
    try {
      const e = await neuerEintrag(a.id, 'Nachgehakt');
      setEintraege((alt) => [e, ...(alt ?? [])]);
    } catch {
      /* Verlauf optional */
    }
  };

  const erledigt = a.status === 'erledigt' || a.status === 'verworfen';
  const block = blockierer(a, idx);
  const kette = elternKette(a.id, idx.nachId)
    .map((id) => idx.nachId.get(id))
    .filter((x): x is Aufgabe => !!x)
    .reverse();
  const kinderAnzahl = (idx.kinder.get(a.id) ?? []).length;

  return (
    <div className="detail">
      {kette.length > 0 && (
        <nav className="eltern-pfad" aria-label="Übergeordnete Aufgaben">
          <Icon name="unter" gross={14} />
          {kette.map((x, i) => (
            <span key={x.id}>
              {i > 0 && <span className="leise"> › </span>}
              <button className="link-knopf" onClick={() => springeZu(x.id)}>
                {anzeigeTitel(x, vertraulichZeigen)}
              </button>
            </span>
          ))}
        </nav>
      )}
      {block.length > 0 && (
        <div className="blockiert-hinweis" role="note">
          <Icon name="schloss" gross={18} />
          <div>
            <b>Blockiert.</b> Wartet auf {block.length === 1 ? 'diese Voraussetzung' : `${block.length} Voraussetzungen`}:{' '}
            {block.map((x, i) => (
              <span key={x.id}>
                {i > 0 && ', '}
                <button className="link-knopf" onClick={() => springeZu(x.id)}>
                  {anzeigeTitel(x, vertraulichZeigen)}
                </button>
              </span>
            ))}
          </div>
        </div>
      )}
      <ZuweisungVon a={a} />
      <AbnahmeBox a={a} />
      {erledigt && (
        <p className="status-hinweis">
          {a.status === 'erledigt' ? 'Erledigt' : 'Verworfen'}
          {a.erledigt_at ? ` am ${new Date(a.erledigt_at).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' })}` : ''}
        </p>
      )}
      <textarea
        className="detail-titel"
        value={titel}
        rows={2}
        onChange={(e) => setTitel(e.target.value)}
        onBlur={() => titel.trim() && titel !== a.titel && speichere({ titel })}
        aria-label="Titel"
      />

      <div className="feld">
        <label>Rolle</label>
        <div className="segmente">
          {(rollenCodes().includes(a.rolle) ? rollenCodes() : [...rollenCodes(), a.rolle]).map((r: Rolle) => (
            <button key={r} className={`segment ${a.rolle === r ? 'an' : ''}`} onClick={() => speichere({ rolle: r })}>
              <b style={rolleStil(r)}>{r}</b> {rolleKurz(r)}
            </button>
          ))}
        </div>
      </div>

      <div className="feld-reihe">
        <div className="feld">
          <label>Art</label>
          <div className="segmente">
            <button className={`segment ${a.art === 'aufgabe' ? 'an' : ''}`} onClick={() => speichere({ art: 'aufgabe' })}>
              Aufgabe
            </button>
            <button className={`segment ${a.art === 'thema' ? 'an' : ''}`} onClick={() => speichere({ art: 'thema' })}>
              Gesprächsthema
            </button>
          </div>
        </div>
        <div className="feld">
          <label>Priorität</label>
          <div className="segmente">
            {(['normal', 'hoch', 'sehr hoch'] as const).map((t, i) => (
              <button key={t} className={`segment ${a.prio === i ? 'an' : ''}`} onClick={() => speichere({ prio: i as 0 | 1 | 2 })}>
                {t}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="feld-reihe">
        <div className="feld">
          <label htmlFor="d-faellig">Fällig</label>
          <input id="d-faellig" type="date" value={a.faellig ?? ''} onChange={(e) => speichere({ faellig: e.target.value || null })} />
        </div>
        <div className="feld">
          <label htmlFor="d-termin">Aus Termin</label>
          <input id="d-termin" value={termin} placeholder="z. B. Jour fixe, Kunden-Call" onChange={(e) => setTermin(e.target.value)} onBlur={() => termin !== a.termin && speichere({ termin })} />
        </div>
      </div>

      <PersonenFeld a={a} />

      <div className="feld-reihe">
        <div className="feld">
          <label htmlFor="d-wartet">Delegiert an / wartet auf</label>
          <select
            id="d-wartet"
            value={vormerken ?? a.wartet_auf_id ?? ''}
            onChange={(e) => {
              const v = e.target.value ? Number(e.target.value) : null;
              const p = personen.find((x) => x.id === v);
              if (v != null && v !== a.wartet_auf_id && p?.benutzer_id != null && p.zuweisbar && !abgeschlossen(a.status)) setVormerken(v);
              else {
                setVormerken(null);
                void delegieren(v);
              }
            }}
          >
            <option value="">– (bei mir)</option>
            {aktive.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
                {p.benutzer_id != null && p.zuweisbar ? ' · App' : ''}
              </option>
            ))}
          </select>
        </div>
        <div className="feld">
          <label htmlFor="d-nh">Nachhaken am</label>
          <div className="mit-knopf">
            <input id="d-nh" type="date" value={a.nachhaken ?? ''} disabled={!a.wartet_auf_id} onChange={(e) => speichere({ nachhaken: e.target.value || null })} />
            {a.status === 'wartet' && (
              <button
                className="knopf klein"
                onClick={nachgehakt}
                title={`Nachhaken auf ${nachhakKnopfText(personen.find((p) => p.id === a.wartet_auf_id))} setzen und im Verlauf vermerken`}
              >
                Nachgehakt
              </button>
            )}
          </div>
        </div>
      </div>
      {vorgemerkt ? (
        <ZuweisenVormerken
          key={vorgemerkt.id}
          person={vorgemerkt}
          onAbbrechen={() => setVormerken(null)}
          onDelegieren={(inApp) => {
            setVormerken(null);
            void delegieren(vorgemerkt.id, inApp);
          }}
        />
      ) : (
        <ZuweisungFeld a={a} />
      )}

      <div className="feld">
        <label htmlFor="d-tags">Tags</label>
        <input
          id="d-tags"
          value={tags}
          placeholder="audit, budget"
          onChange={(e) => setTags(e.target.value)}
          onBlur={() => {
            const liste = tags.split(',').map((t) => t.trim().replace(/^#/, '')).filter(Boolean);
            if (liste.join(',') !== a.tags.join(',')) speichere({ tags: liste });
          }}
        />
      </div>

      <label className="schalter">
        <input type="checkbox" checked={a.vertraulich} onChange={(e) => speichere({ vertraulich: e.target.checked })} />
        <span>
          <Icon name="schloss" gross={14} /> Vertraulich (in Listen verdeckt, z. B. beim Bildschirmteilen)
        </span>
      </label>

      <UnteraufgabenFeld a={a} idx={idx} />
      <AbhaengigkeitenFeld a={a} idx={idx} />
      <ElternFeld a={a} idx={idx} />

      <WennFunktion f="wiederholung">
        <WiederholungFeld a={a} />
      </WennFunktion>
      <WennFunktion f="chefmappe">
        <MappeFeld a={a} />
      </WennFunktion>

      <div className="feld">
        <label htmlFor="d-notiz">Notiz</label>
        <textarea id="d-notiz" rows={4} value={notiz} onChange={(e) => setNotiz(e.target.value)} onBlur={() => notiz !== a.notiz && speichere({ notiz })} />
      </div>

      <div className="feld">
        <label htmlFor="d-verlauf">Verlauf</label>
        <div className="mit-knopf">
          <input
            id="d-verlauf"
            value={neu}
            placeholder="Stand, Ergebnis, Rückmeldung …"
            onChange={(e) => setNeu(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && eintragen()}
          />
          <button className="knopf klein" onClick={eintragen} disabled={!neu.trim()}>
            Eintragen
          </button>
        </div>
        <ul className="verlauf">
          {eintraege === null && <li className="leise">lädt …</li>}
          {eintraege?.map((e) => (
            <li key={e.id}>
              <time>{new Date(e.created_at).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' })}</time>
              <span>{e.text}</span>
              <button
                className="icon-knopf leise"
                aria-label="Eintrag löschen"
                onClick={async () => {
                  await loescheEintrag(e.id);
                  setEintraege((alt) => (alt ?? []).filter((x) => x.id !== e.id));
                }}
              >
                <Icon name="x" gross={14} />
              </button>
            </li>
          ))}
          <li className="leise">
            <time>{new Date(a.created_at).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' })}</time>
            <span>Angelegt{a.quelle !== 'manuell' ? ` (${a.quelle})` : ''}</span>
          </li>
        </ul>
      </div>

      <p className="leise klein-text">Änderungen werden automatisch gespeichert.</p>
      <div className="detail-fuss">
        <button
          className="knopf gefahr-leise"
          onClick={async () => {
            const zusatz = kinderAnzahl ? `\n\nIhre ${kinderAnzahl === 1 ? 'Unteraufgabe bleibt' : `${kinderAnzahl} Unteraufgaben bleiben`} als eigenständige Aufgabe${kinderAnzahl === 1 ? '' : 'n'} erhalten.` : '';
            if (confirm(`Aufgabe endgültig löschen? Das lässt sich nicht rückgängig machen. Tipp: „Verwerfen“ behält sie im Rückblick.${zusatz}`)) {
              await loesche(a.id);
              onZu();
            }
          }}
        >
          <Icon name="papierkorb" gross={16} /> Löschen
        </button>
        <WennFunktion f="vorhaben">
          <InsVorhabenKnopf a={a} onFertig={onZu} />
        </WennFunktion>
        {!erledigt && (
          <button className="knopf" onClick={() => schliesseAb(a, 'verworfen').then((ok) => ok && onFertig())}>
            Verwerfen
          </button>
        )}
        {erledigt ? (
          <button className="knopf" onClick={() => speichere({ status: 'offen' })}>
            Wieder öffnen
          </button>
        ) : (
          <button className="knopf" onClick={() => erledigen(a).then((ok) => ok && onFertig())}>
            <Icon name="check" gross={16} /> {a.art === 'thema' ? 'Als besprochen markieren' : 'Als erledigt markieren'}
          </button>
        )}
        <button className="knopf primaer" onClick={onZu} title="Änderungen werden automatisch gespeichert">
          Fertig
        </button>
      </div>
    </div>
  );
}

// ---------- Personen ----------

function PersonenFeld({ a }: { a: Aufgabe }) {
  const { personen } = useZustand();
  const [suche, setSuche] = useState(false);
  const ids = personenVon(a);
  const setze = (liste: number[]) => setzePersonen(a.id, liste);
  const voll = ids.length >= MAX_PERSONEN_JE_AUFGABE;

  const finde = (q: string): Treffer[] => {
    const woerter = normal(q).split(/\s+/).filter(Boolean);
    const passt = personen
      .filter((p) => !ids.includes(p.id) && (p.aktiv || woerter.length > 0))
      .filter((p) => woerter.every((w) => normal(`${p.name} ${p.kuerzel} ${p.bereich}`).includes(w)));
    const nq = normal(q);
    // Kürzel exakt, dann Name beginnt mit, dann alphabetisch
    const rang = (p: Person) => (nq && normal(p.kuerzel) === nq ? 0 : nq && normal(p.name).startsWith(nq) ? 1 : 2);
    passt.sort((x, y) => rang(x) - rang(y) || x.name.localeCompare(y.name, 'de'));
    const treffer: Treffer[] = passt.map((p) => ({
      key: p.id,
      wahl: () => void setze([...ids, p.id]),
      inhalt: (
        <>
          <Icon name="person" gross={16} />
          <span className="such-titel">{p.name}</span>
          <span className="leise">{[p.kuerzel, p.bereich].filter(Boolean).join(' · ')}</span>
          {!p.aktiv && <span className="chip chip-leise">inaktiv</span>}
        </>
      ),
    }));
    const name = q.trim();
    if (name && !personen.some((p) => normal(p.name) === normal(name))) {
      treffer.push({
        key: 'neu',
        wahl: async () => {
          try {
            const p = await erstellePerson({ name: name.charAt(0).toUpperCase() + name.slice(1) });
            await setze([...personenVon(zustand().aufgaben.find((x) => x.id === a.id) ?? a), p.id]);
          } catch (err) {
            melde((err as Error).message, 'fehler');
          }
        },
        inhalt: (
          <>
            <Icon name="plus" gross={16} />
            <span className="such-titel">„{name}“ als neue Person anlegen</span>
          </>
        ),
      });
    }
    return treffer;
  };

  return (
    <div className="feld">
      <label id="d-personen">{a.art === 'thema' ? 'Agenda mit' : 'Betrifft Personen'}</label>
      {ids.length > 0 ? (
        <ul className="personen-chips" aria-labelledby="d-personen">
          {ids.map((pid, i) => {
            const p = personen.find((x) => x.id === pid);
            const n = p?.name ?? 'Unbekannt';
            return (
              <li key={pid} className={`personen-chip ${i === 0 ? 'haupt' : ''}`}>
                <span className="personen-chip-name">
                  {n}
                  {p?.kuerzel ? <span className="leise"> · {p.kuerzel}</span> : null}
                </span>
                {i === 0 ? (
                  ids.length > 1 && <span className="haupt-marke">Haupt</span>
                ) : (
                  <button className="mini-knopf" onClick={() => setze([pid, ...ids.filter((x) => x !== pid)])} aria-label={`${n} zur Hauptperson machen`} title="Zur Hauptperson machen (nach vorn)">
                    <Icon name="hoch" gross={14} />
                  </button>
                )}
                <button className="mini-knopf" onClick={() => setze(ids.filter((x) => x !== pid))} aria-label={`${n} entfernen`} title="Entfernen">
                  <Icon name="x" gross={14} />
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="leer">Noch keine Person.</p>
      )}
      {a.art === 'thema' && ids.length > 1 && <p className="hinweis">Steht auf der Agenda jeder dieser Personen.</p>}
      {suche ? (
        <SuchAuswahl label="Person suchen" platzhalter="Name oder Kürzel …" finde={finde} onZu={() => setSuche(false)} leerText="Keine weitere Person gefunden." />
      ) : (
        <button className="knopf klein links-knopf" onClick={() => setSuche(true)} disabled={voll} title={voll ? `Höchstens ${MAX_PERSONEN_JE_AUFGABE} Personen` : undefined}>
          <Icon name="plus" gross={14} /> Person hinzufügen
        </button>
      )}
    </div>
  );
}

// ---------- Suche in den eigenen Aufgaben ----------

function aufgabenTreffer(kandidaten: Aufgabe[], q: string, personen: Person[], zeigen: boolean, wahl: (x: Aufgabe) => void): Treffer[] {
  const woerter = normal(q).split(/\s+/).filter(Boolean);
  const name = (id: number) => personen.find((p) => p.id === id)?.name ?? '';
  return kandidaten
    .filter((x) => {
      if (!woerter.length) return true;
      // Vertrauliches im verdeckten Modus nur über Personen finden
      const inhalt = x.vertraulich && !zeigen ? '' : `${x.titel} ${x.tags.join(' ')} ${x.termin}`;
      const heu = normal(`${inhalt} ${personenVon(x).map(name).join(' ')} ${x.wartet_auf_id ? name(x.wartet_auf_id) : ''}`);
      return woerter.every((w) => heu.includes(w));
    })
    .sort((x, y) => (y.updated_at ?? '').localeCompare(x.updated_at ?? ''))
    .map((x) => ({
      key: x.id,
      wahl: () => wahl(x),
      inhalt: (
        <>
          <RollenBadge rolle={x.rolle} />
          <span className="such-titel">{anzeigeTitel(x, zeigen)}</span>
          {x.status === 'wartet' && <span className="chip chip-wartet">wartet</span>}
          {x.parent_id != null && <span className="leise">↳ Unteraufgabe</span>}
        </>
      ),
    }));
}

// ---------- Unteraufgaben ----------

function UnteraufgabenFeld({ a, idx }: { a: Aufgabe; idx: Index }) {
  const { aufgaben, personen, rollen, termine } = useZustand();
  const [text, setText] = useState('');
  const [laeuft, setLaeuft] = useState(false);
  const kinder = idx.kinder.get(a.id) ?? [];
  const offen = sortiere(kinder.filter(istAktiv));
  const fertig = kinder.filter((x) => !istAktiv(x));
  const fs = fortschritt(a.id, idx);
  const tiefeFehler = pruefeParent(null, a.id, aufgaben);
  const p = useMemo(() => parseErfassung(text, personen, heute(), rollen, { termine }), [text, personen, rollen, termine]);

  const anlegen = async () => {
    if (!text.trim() || laeuft) return;
    if (!p.titel) {
      melde('Bitte noch beschreiben, worum es geht.', 'fehler');
      return;
    }
    setLaeuft(true);
    try {
      const r = await erfasseUnteraufgabe(a, text);
      setText('');
      melde(r === 'vorgemerkt' ? 'Offline vorgemerkt, wird übertragen, sobald der Server erreichbar ist.' : 'Unteraufgabe angelegt');
    } catch (err) {
      melde((err as Error).message, 'fehler');
    } finally {
      setLaeuft(false);
    }
  };

  return (
    <div className="feld">
      <label htmlFor="d-unter">
        Unteraufgaben
        {fs && (
          <span className={`fortschritt-text ${fs.erledigt === fs.gesamt ? 'fertig' : ''}`}>
            {' '}
            · {fs.erledigt}/{fs.gesamt} erledigt
          </span>
        )}
      </label>
      {fs && (
        <div className="fortschritt-balken" role="progressbar" aria-valuemin={0} aria-valuemax={fs.gesamt} aria-valuenow={fs.erledigt} aria-label="Fortschritt der Unteraufgaben">
          <span style={{ width: `${Math.round((fs.erledigt / fs.gesamt) * 100)}%` }} />
        </div>
      )}
      {kinder.length > 0 && <Liste aufgaben={[...offen, ...fertig]} imDetail ohneEltern zeigeRolle={kinder.some((x) => x.rolle !== a.rolle)} />}
      {tiefeFehler ? (
        <p className="hinweis">Höchstens {MAX_TIEFE} Ebenen: hier sind keine weiteren Unteraufgaben möglich.</p>
      ) : (
        <>
          <div className="mit-knopf unter-eingabe">
            <input
              id="d-unter"
              value={text}
              placeholder="Unteraufgabe hinzufügen … (Kurzschrift geht)"
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && anlegen()}
              enterKeyHint="done"
              autoComplete="off"
            />
            <button className="knopf klein" onClick={anlegen} disabled={!p.titel || laeuft}>
              Hinzufügen
            </button>
          </div>
          {text.trim() && (
            <div className="vorschau" aria-live="polite">
              <VorschauChips p={p} />
              {!(p.rolle && !p.rolleGeschaetzt) && <span className="chip chip-leise">Rolle wie oben ({a.rolle})</span>}
            </div>
          )}
        </>
      )}
    </div>
  );
}

// ---------- Übergeordnete Aufgabe ----------

function ElternFeld({ a, idx }: { a: Aufgabe; idx: Index }) {
  const { aufgaben, personen, vertraulichZeigen } = useZustand();
  const [suche, setSuche] = useState(false);
  const eltern = a.parent_id != null ? idx.nachId.get(a.parent_id) : undefined;
  const entfernen = (
    <button className="icon-knopf leise" onClick={() => setzeParent(a.id, null)} aria-label="Zuordnung zur übergeordneten Aufgabe lösen" title="Zuordnung lösen">
      <Icon name="x" gross={16} />
    </button>
  );

  const finde = (q: string) => {
    const kandidaten = aufgaben.filter((x) => istAktiv(x) && x.id !== a.id && x.id !== a.parent_id && !pruefeParent(a.id, x.id, aufgaben));
    return aufgabenTreffer(kandidaten, q, personen, vertraulichZeigen, (x) => {
      setSuche(false);
      void setzeParent(a.id, x.id);
    });
  };

  return (
    <div className="feld">
      <label>Übergeordnete Aufgabe</label>
      {eltern ? (
        <Liste aufgaben={[eltern]} imDetail aktionen={() => entfernen} />
      ) : a.parent_id != null ? (
        <div className="mit-knopf">
          <p className="leer">Aufgabe #{a.parent_id} (nicht geladen, vermutlich länger abgeschlossen)</p>
          {entfernen}
        </div>
      ) : null}
      {suche ? (
        <SuchAuswahl label="Übergeordnete Aufgabe suchen" platzhalter="In meinen Aufgaben suchen …" finde={finde} onZu={() => setSuche(false)} leerText="Keine passende Aufgabe (Zyklen und mehr als drei Ebenen sind ausgeschlossen)." />
      ) : (
        <button className="knopf klein links-knopf" onClick={() => setSuche(true)}>
          <Icon name="unter" gross={14} /> {a.parent_id != null ? 'Andere übergeordnete Aufgabe wählen' : 'Einer Aufgabe unterordnen'}
        </button>
      )}
    </div>
  );
}

// ---------- Abhängigkeiten ----------

function AbhaengigkeitenFeld({ a, idx }: { a: Aufgabe; idx: Index }) {
  const { aufgaben, personen, vertraulichZeigen } = useZustand();
  const [suche, setSuche] = useState(false);
  const bekannt = a.haengt_von.map((id) => idx.nachId.get(id)).filter((x): x is Aufgabe => !!x);
  const unbekannt = a.haengt_von.filter((id) => !idx.nachId.has(id));
  const gebraucht = idx.gebrauchtVon.get(a.id) ?? [];
  const voll = a.haengt_von.length >= MAX_ABHAENGIGKEITEN;

  const finde = (q: string) => {
    const kandidaten = aufgaben.filter((x) => istAktiv(x) && x.id !== a.id && !a.haengt_von.includes(x.id) && !pruefeAbhaengigkeiten(a.id, [x.id], aufgaben));
    return aufgabenTreffer(kandidaten, q, personen, vertraulichZeigen, (x) => {
      setSuche(false);
      void abhaengigkeitHinzufuegen(a, x.id);
    });
  };
  const entfernen = (id: number) => (
    <button className="icon-knopf leise" onClick={() => abhaengigkeitEntfernen(a, id)} aria-label="Voraussetzung entfernen" title="Voraussetzung entfernen">
      <Icon name="x" gross={16} />
    </button>
  );

  return (
    <>
      <div className="feld">
        <label>Hängt ab von</label>
        {bekannt.length > 0 && <Liste aufgaben={bekannt} imDetail aktionen={(x) => entfernen(x.id)} />}
        {unbekannt.map((id) => (
          <div key={id} className="mit-knopf">
            <p className="leer">Aufgabe #{id} (nicht geladen, vermutlich länger abgeschlossen)</p>
            {entfernen(id)}
          </div>
        ))}
        {suche ? (
          <SuchAuswahl label="Voraussetzung suchen" platzhalter="In meinen Aufgaben suchen …" finde={finde} onZu={() => setSuche(false)} leerText="Keine passende Aufgabe (Zyklen sind ausgeschlossen)." />
        ) : (
          <button className="knopf klein links-knopf" onClick={() => setSuche(true)} disabled={voll} title={voll ? `Höchstens ${MAX_ABHAENGIGKEITEN} Voraussetzungen` : undefined}>
            <Icon name="kette" gross={14} /> Voraussetzung hinzufügen
          </button>
        )}
      </div>
      {gebraucht.length > 0 && (
        <div className="feld">
          <label>Wird gebraucht von</label>
          <Liste aufgaben={gebraucht} imDetail />
        </div>
      )}
    </>
  );
}
