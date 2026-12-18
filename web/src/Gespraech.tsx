// Gesprächsmodus für 1:1, Jour fixe und Runden wie das Weekly mit den Führungskräften.
// Die Seite #/gespraech/<id> führt durch die Agenda: Themen besprechen, vertagen oder zur Aufgabe
// machen, Stand delegierter Aufgaben abfragen, neue Zusagen erfassen, frei notieren. Änderungen an
// Aufgaben gehen sofort an den Server; der Entwurf (Notizen, was schon dran war) liegt bis zum
// Ende in localStorage, damit ein Neuladen nichts verliert. „Gespräch beenden“ speichert das
// Protokoll verschlüsselt auf dem Server und zeigt es als kopierfertigen Text.

import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import type { Aufgabe, Person, Rolle } from "../../shared/types.ts";
import { istRunde } from "../../shared/types.ts";
import { datumText, heute, isoTag, plusWerktage } from "../../shared/dates.ts";
import { nachhakDatum } from "../../shared/nachhakfrist.ts";
import { parseErfassung } from "../../shared/parse.ts";
import {
  mappeGruppen,
  protokollText,
  type Gespraech,
  type Protokoll,
  type ProtokollPunkt,
} from "../../shared/nachhaken.ts";
import {
  aendere,
  api,
  erfasse,
  melde,
  neuerEintrag,
  useZustand,
} from "./store.ts";
import {
  betrifftPerson,
  istAktiv,
  seitTagen,
  sortiere,
  sortiereNachhaken,
} from "./logik.ts";
import { useFunktion } from "./funktionen.tsx";
import { VorschauChips } from "./Erfassung.tsx";
import { Abschnitt, frage, Icon, Leer, rolleKurz } from "./ui.tsx";
import { navigiere } from "./navigation.ts";
import { kopiere } from "./Nachhaken.tsx";
import "./gespraech.css";
import { WennFunktion } from "./funktionen.tsx";
import { GespraechVorhaben } from "./Vorhaben.tsx";
import { GespraechTeam } from "./Team.tsx";
import { ladeEntscheidungen } from "./Entscheidungen.tsx";
import { ZusagenJeTeilnehmer } from "./Zusagen.tsx";

// ---------- Namen ----------

const kurz = (p: Person) => p.kuerzel || p.name.trim().split(/\s+/)[0];

/** „Weekly Führungskräfte“, „Jour fixe Chef“, „1:1 Martina“ */
export function gespraechsName(p: Person): string {
  if (istRunde(p)) return p.name;
  if (p.beziehung === "chef") return `Jour fixe ${p.name}`;
  if (p.beziehung === "mitarbeiter") return `1:1 ${p.name}`;
  return `Gespräch ${p.name}`;
}

function startText(p: Person): string {
  if (istRunde(p))
    return /weekly/i.test(p.name) ? "Weekly starten" : "Runde starten";
  if (p.beziehung === "chef") return "Jour fixe starten";
  if (p.beziehung === "mitarbeiter") return "1:1 starten";
  return "Gespräch starten";
}

// ---------- Entwurf in localStorage ----------

type ThemaAktion = "besprochen" | "vertagt" | "aufgabe";
type StandAktion = "erledigt" | "weiter";

interface ThemaStand {
  aktion: ThemaAktion;
  titel: string;
  notiz: string;
  wer?: string;
}
interface DelegStand {
  aktion: StandAktion;
  titel: string;
  notiz: string;
  wer?: string;
  nachhaken?: string;
  /** Nachhak-Datum vorher (für Rückgängig) */
  alt?: string | null;
}

interface Entwurf {
  v: 1;
  personId: number;
  beginn: string;
  /** Notizfeld je Punkt (Themen und Delegiertes) */
  notizen: Record<number, string>;
  themen: Record<number, ThemaStand>;
  delegiert: Record<number, DelegStand>;
  neu: ProtokollPunkt[];
  /** Entscheidungen (Knopf „Entscheidung“); beim Beenden kommen sie ins Entscheidungslog */
  entscheidungen?: ProtokollPunkt[];
  freieNotizen: string;
  /** Runde: Themen der Mitglieder einbeziehen */
  mitglieder: boolean;
}

const schluessel = (nutzer: string, id: number) =>
  `aufgaben-gespraech:${nutzer}:${id}`;

function leseEntwurf(nutzer: string, id: number): Entwurf | null {
  try {
    const e = JSON.parse(
      localStorage.getItem(schluessel(nutzer, id)) ?? "null",
    ) as Entwurf | null;
    return e && e.v === 1 && e.personId === id ? e : null;
  } catch {
    return null;
  }
}

function schreibeEntwurf(nutzer: string, e: Entwurf): void {
  try {
    localStorage.setItem(schluessel(nutzer, e.personId), JSON.stringify(e));
  } catch {
    /* Speicher voll oder gesperrt: dann eben ohne Entwurf */
  }
}

const loescheEntwurf = (nutzer: string, id: number) =>
  localStorage.removeItem(schluessel(nutzer, id));

const neuerEntwurf = (id: number): Entwurf => ({
  v: 1,
  personId: id,
  beginn: new Date().toISOString(),
  notizen: {},
  themen: {},
  delegiert: {},
  neu: [],
  freieNotizen: "",
  mitglieder: true,
});

function laufzeit(beginn: string, jetzt: number): string {
  const min = Math.max(0, Math.floor((jetzt - Date.parse(beginn)) / 60000));
  return min < 60
    ? `${min} min`
    : `${Math.floor(min / 60)}:${String(min % 60).padStart(2, "0")} h`;
}

const deDatum = (iso: string) => iso.split("-").reverse().join(".");

// ---------- Seite ----------

/** Seite #/gespraech/<personId>: Gespräch mit Person oder Runde führen. */
export function GespraechSeite({ id }: { id: number }) {
  return <GespraechLauf key={id} id={id} />;
}

interface Gruppe {
  key: string;
  titel: string;
  /** Mitglied, um dessen Themen es geht (Runde) */
  wer?: Person;
  themen: Aufgabe[];
}

function GespraechLauf({ id }: { id: number }) {
  const { personen, aufgaben, benutzer, vertraulichZeigen } = useZustand();
  const chefmappeAn = useFunktion("chefmappe");
  const entscheidungenAn = useFunktion("entscheidungen");
  const nutzer = benutzer?.name ?? "";
  const absender = benutzer?.anzeigename || benutzer?.name || "";
  const [entwurf, setEntwurf] = useState<Entwurf | null>(() =>
    leseEntwurf(nutzer, id),
  );
  const [fertig, setFertig] = useState<string | null>(null);
  const [gespeichert, setGespeichert] = useState<Gespraech | null>(null);
  const [zusage, setZusage] = useState<string | null>(null);
  const [jetzt, setJetzt] = useState(() => Date.now());
  const [beschaeftigt, setBeschaeftigt] = useState(false);
  const zusageFeld = useRef<HTMLInputElement>(null);
  const p = personen.find((x) => x.id === id);

  useEffect(() => {
    if (!entwurf && p && fertig === null)
      setEntwurf(leseEntwurf(nutzer, id) ?? neuerEntwurf(id));
  }, [entwurf, p, fertig, id, nutzer]);
  useEffect(() => {
    if (entwurf) schreibeEntwurf(nutzer, entwurf);
  }, [entwurf, nutzer]);
  useEffect(() => {
    const t = setInterval(() => setJetzt(Date.now()), 15000);
    return () => clearInterval(t);
  }, []);

  const runde = p ? istRunde(p) : false;
  const mitglieder = useMemo(
    () =>
      (p?.mitglieder ?? [])
        .map((m) => personen.find((x) => x.id === m))
        .filter((x): x is Person => !!x),
    [p, personen],
  );

  if (fertig !== null) return <ProtokollFertig text={fertig} p={p} g={gespeichert} />;
  if (!p)
    return (
      <div className="ansicht">
        <Leer>Person nicht gefunden.</Leer>
      </div>
    );
  if (!entwurf) return <div className="ansicht" />;

  const titel = gespraechsName(p);
  const aendereEntwurf = (f: (e: Entwurf) => Entwurf) =>
    setEntwurf((e) => (e ? f(e) : e));
  const setzeNotiz = (aid: number, text: string) =>
    aendereEntwurf((e) => ({ ...e, notizen: { ...e.notizen, [aid]: text } }));
  const zeigeTitel = (a: Aufgabe) =>
    a.vertraulich && !vertraulichZeigen ? "Vertraulicher Punkt" : a.titel;

  // ---------- Agenda ----------
  const sichtbar = (a: Aufgabe) =>
    a.art === "thema" && (istAktiv(a) || a.id in entwurf.themen);
  const eigene = sortiere(
    aufgaben.filter((a) => sichtbar(a) && betrifftPerson(a, id)),
  );
  const gruppen: Gruppe[] = [];
  if (runde) {
    gruppen.push({ key: "runde", titel: "Themen der Runde", themen: eigene });
    if (entwurf.mitglieder) {
      const gesehen = new Set(eigene.map((a) => a.id));
      for (const m of mitglieder) {
        const t = sortiere(
          aufgaben.filter(
            (a) => sichtbar(a) && betrifftPerson(a, m.id) && !gesehen.has(a.id),
          ),
        );
        for (const a of t) gesehen.add(a.id);
        if (t.length)
          gruppen.push({ key: `m${m.id}`, titel: m.name, wer: m, themen: t });
      }
    }
  } else if (
    p.beziehung === "chef" &&
    chefmappeAn &&
    eigene.some((a) => a.mappe)
  ) {
    for (const g of mappeGruppen(eigene))
      gruppen.push({ key: g.mappe, titel: g.titel, themen: g.themen });
    const rest = eigene.filter((a) => !a.mappe);
    if (rest.length)
      gruppen.push({ key: "weitere", titel: "Weitere Themen", themen: rest });
  } else {
    gruppen.push({ key: "themen", titel: "Themen", themen: eigene });
  }
  const anzahlThemen = gruppen.reduce((n, g) => n + g.themen.length, 0);
  const erledigtThemen = gruppen.reduce(
    (n, g) => n + g.themen.filter((a) => a.id in entwurf.themen).length,
    0,
  );

  const delegiert = [p, ...mitglieder]
    .map((x) => ({
      person: x,
      aufgaben: sortiereNachhaken(
        aufgaben.filter(
          (a) =>
            a.wartet_auf_id === x.id &&
            (a.status === "wartet" || a.id in entwurf.delegiert),
        ),
      ),
    }))
    .filter((g) => g.aufgaben.length);

  // ---------- Aktionen ----------
  const themaAktion = async (a: Aufgabe, aktion: ThemaAktion, wer?: Person) => {
    const notiz = (entwurf.notizen[a.id] ?? "").trim();
    if (aktion !== "vertagt" && a.status !== "erledigt") {
      if (!(await aendere(a.id, { status: "erledigt" }))) return;
    }
    const eintrag =
      aktion === "besprochen"
        ? notiz && `Besprochen im ${titel}: ${notiz}`
        : aktion === "vertagt"
          ? notiz && `Vertagt im ${titel}: ${notiz}`
          : `Im ${titel} zur Aufgabe gemacht${notiz ? `: ${notiz}` : ""}`;
    if (eintrag)
      neuerEintrag(a.id, eintrag).catch(() =>
        melde("Notiz nicht im Verlauf gespeichert", "fehler"),
      );
    aendereEntwurf((e) => ({
      ...e,
      themen: {
        ...e.themen,
        [a.id]: {
          aktion,
          titel: a.titel,
          notiz,
          ...(wer ? { wer: wer.name } : {}),
        },
      },
    }));
    if (aktion === "aufgabe") {
      const an = runde ? wer : p;
      setZusage(`${an ? `>${kurz(an)} ` : ""}${a.titel} `);
      setTimeout(() => {
        zusageFeld.current?.scrollIntoView({
          behavior: "smooth",
          block: "center",
        });
        zusageFeld.current?.focus();
      }, 50);
    }
  };

  const themaZurueck = async (a: Aufgabe) => {
    const s = entwurf.themen[a.id];
    if (s && s.aktion !== "vertagt" && a.status === "erledigt") {
      if (!(await aendere(a.id, { status: "offen" }))) return;
    }
    aendereEntwurf((e) => {
      const { [a.id]: _, ...rest } = e.themen;
      return { ...e, themen: rest };
    });
  };

  const standAktion = async (
    a: Aufgabe,
    aktion: StandAktion,
    datum: string,
    wer: Person,
  ) => {
    const notiz = (entwurf.notizen[a.id] ?? "").trim();
    const alt = a.nachhaken;
    if (
      !(await aendere(
        a.id,
        aktion === "erledigt" ? { status: "erledigt" } : { nachhaken: datum },
      ))
    )
      return;
    const eintrag =
      aktion === "erledigt"
        ? notiz && `Erledigt laut ${titel}: ${notiz}`
        : `Stand im ${titel} abgefragt${notiz ? `: ${notiz}` : ""}`;
    if (eintrag)
      neuerEintrag(a.id, eintrag).catch(() =>
        melde("Notiz nicht im Verlauf gespeichert", "fehler"),
      );
    aendereEntwurf((e) => ({
      ...e,
      delegiert: {
        ...e.delegiert,
        [a.id]: {
          aktion,
          titel: a.titel,
          notiz,
          wer: wer.name,
          ...(aktion === "weiter" ? { nachhaken: datum, alt } : {}),
        },
      },
    }));
  };

  const standZurueck = async (a: Aufgabe) => {
    const s = entwurf.delegiert[a.id];
    if (s?.aktion === "erledigt" && a.status === "erledigt") {
      if (!(await aendere(a.id, { status: "offen" }))) return;
    } else if (s?.aktion === "weiter" && s.alt !== undefined) {
      if (!(await aendere(a.id, { nachhaken: s.alt ?? null }))) return;
    }
    aendereEntwurf((e) => {
      const { [a.id]: _, ...rest } = e.delegiert;
      return { ...e, delegiert: rest };
    });
  };

  // ---------- Ende ----------
  const protokoll = (): Protokoll => {
    const besprochen: ProtokollPunkt[] = [];
    const vertagt: ProtokollPunkt[] = [];
    for (const g of gruppen)
      for (const a of g.themen) {
        const s = entwurf.themen[a.id];
        const wer = g.wer?.name;
        if (!s) {
          if (istAktiv(a))
            vertagt.push({
              id: a.id,
              titel: a.titel,
              ...(wer ? { wer } : {}),
              ...(entwurf.notizen[a.id]?.trim()
                ? { notiz: entwurf.notizen[a.id].trim() }
                : {}),
            });
        } else if (s.aktion === "vertagt")
          vertagt.push({
            id: a.id,
            titel: s.titel,
            ...(s.wer ? { wer: s.wer } : {}),
            ...(s.notiz ? { notiz: s.notiz } : {}),
          });
        else
          besprochen.push({
            id: a.id,
            titel: s.titel,
            ...(s.wer ? { wer: s.wer } : {}),
            ...(s.aktion === "aufgabe" || s.notiz
              ? {
                  notiz: [s.aktion === "aufgabe" ? "wird Aufgabe" : "", s.notiz]
                    .filter(Boolean)
                    .join(", "),
                }
              : {}),
          });
      }
    const stand: ProtokollPunkt[] = Object.entries(entwurf.delegiert).map(
      ([aid, s]) => ({
        id: Number(aid),
        titel: s.titel,
        ...(s.wer ? { wer: s.wer } : {}),
        notiz: [
          s.aktion === "erledigt"
            ? "erledigt"
            : `läuft, nachhaken ${s.nachhaken ? deDatum(s.nachhaken).slice(0, 6) : ""}`.trim(),
          s.notiz,
        ]
          .filter(Boolean)
          .join(", "),
      }),
    );
    return {
      titel,
      teilnehmer: [
        ...(runde ? mitglieder.map((m) => m.name) : [p.name]),
        ...(absender ? [absender] : []),
      ],
      besprochen,
      vertagt,
      stand,
      neu: entwurf.neu,
      ...(entwurf.entscheidungen?.length
        ? { entscheidungen: entwurf.entscheidungen }
        : {}),
      notizen: entwurf.freieNotizen,
    };
  };

  const beenden = async () => {
    if (beschaeftigt) return;
    setBeschaeftigt(true);
    const ende = new Date().toISOString();
    const inhalt = protokoll();
    try {
      const g = await api<Gespraech>("POST", "/api/gespraeche", {
        person_id: id,
        beginn: entwurf.beginn,
        ende,
        protokoll: inhalt,
      });
      loescheEntwurf(nutzer, id);
      if (inhalt.entscheidungen?.length) void ladeEntscheidungen();
      setFertig(protokollText(g.protokoll ?? inhalt, g.beginn, g.ende));
      setGespeichert({ ...g, protokoll: g.protokoll ?? inhalt });
      setEntwurf(null);
      window.scrollTo(0, 0);
    } catch (err) {
      melde(
        `Protokoll nicht gespeichert: ${(err as Error).message}. Der Entwurf bleibt erhalten.`,
        "fehler",
      );
    } finally {
      setBeschaeftigt(false);
    }
  };

  const verwerfen = async () => {
    const w = await frage(
      "Gespräch verwerfen?",
      "Notizen und Entwurf dieses Gesprächs werden gelöscht. Was du an Aufgaben schon geändert hast, bleibt.",
      [
        { wert: "ja", label: "Verwerfen", primaer: true },
        { wert: "nein", label: "Weiter im Gespräch" },
      ],
    );
    if (w !== "ja") return;
    loescheEntwurf(nutzer, id);
    navigiere(`/personen/${id}`);
  };

  const vorbelegung = runde ? "" : `>${kurz(p)} `;

  return (
    <div className="ansicht gespraech">
      <header className="gespraech-kopf">
        <button
          className="icon-knopf"
          onClick={() => navigiere(`/personen/${id}`)}
          aria-label="Zur Person"
        >
          <Icon name="zurueck" />
        </button>
        <div className="gespraech-kopf-text">
          <h1>{titel}</h1>
          <p className="leise">
            <Icon name="uhr" gross={14} /> seit{" "}
            {laufzeit(entwurf.beginn, jetzt)} · {erledigtThemen}/{anzahlThemen}{" "}
            Themen
          </p>
        </div>
        <button
          className="knopf primaer"
          onClick={beenden}
          disabled={beschaeftigt}
        >
          Beenden
        </button>
      </header>

      {runde && (
        <div className="gespraech-teilnehmer">
          {mitglieder.map((m) => (
            <span key={m.id} className="chip">
              <Icon name="person" gross={12} /> {m.name}
            </span>
          ))}
          {mitglieder.length > 0 && (
            <label className="schalter gespraech-schalter">
              <input
                type="checkbox"
                checked={entwurf.mitglieder}
                onChange={(e) =>
                  aendereEntwurf((x) => ({
                    ...x,
                    mitglieder: e.target.checked,
                  }))
                }
              />
              <span>Themen der Mitglieder einbeziehen</span>
            </label>
          )}
        </div>
      )}

      <div className="gespraech-raster">
        <div className="gespraech-haupt">
          <WennFunktion f="team">
            <GespraechTeam personId={id} />
          </WennFunktion>
          <WennFunktion f="vorhaben">
            <GespraechVorhaben personId={id} />
          </WennFunktion>
          {gruppen.map((g) => (
            <Abschnitt
              key={g.key}
              titel={g.titel}
              anzahl={g.themen.length}
              akzent={g.key === "runde" || g.key === "themen"}
            >
              {g.themen.length ? (
                <ul className="gespraech-liste">
                  {g.themen.map((a) => (
                    <ThemaKarte
                      key={a.id}
                      a={a}
                      titel={zeigeTitel(a)}
                      stand={entwurf.themen[a.id]}
                      notiz={entwurf.notizen[a.id] ?? ""}
                      onNotiz={(t) => setzeNotiz(a.id, t)}
                      onAktion={(x) => void themaAktion(a, x, g.wer)}
                      onZurueck={() => void themaZurueck(a)}
                    />
                  ))}
                </ul>
              ) : (
                <Leer>Keine offenen Themen.</Leer>
              )}
            </Abschnitt>
          ))}

          {delegiert.length > 0 &&
            delegiert.map((g) => (
              <Abschnitt
                key={`d${g.person.id}`}
                titel={`Delegiert an ${g.person.name}`}
                anzahl={g.aufgaben.length}
              >
                <ul className="gespraech-liste">
                  {g.aufgaben.map((a) => (
                    <StandKarte
                      key={a.id}
                      a={a}
                      titel={zeigeTitel(a)}
                      stand={entwurf.delegiert[a.id]}
                      notiz={entwurf.notizen[a.id] ?? ""}
                      onNotiz={(t) => setzeNotiz(a.id, t)}
                      onAktion={(x, datum) =>
                        void standAktion(a, x, datum, g.person)
                      }
                      onZurueck={() => void standZurueck(a)}
                    />
                  ))}
                </ul>
              </Abschnitt>
            ))}
        </div>

        {/* rechte Spalte (breite Fenster): Erfassung bleibt neben der Agenda stehen, kein Scrollen nach unten */}
        <aside className="gespraech-seite">
          <Abschnitt
            titel="Neue Aufgaben und Zusagen"
            anzahl={entwurf.neu.length}
          >
            <ZusageFeld
              text={zusage ?? vorbelegung}
              setText={setZusage}
              feldRef={zusageFeld}
              vorbelegung={vorbelegung}
              person={p}
              teilnehmer={runde ? mitglieder : [p]}
              absender={absender}
              onGespeichert={(x) =>
                aendereEntwurf((e) => ({ ...e, neu: [...e.neu, x] }))
              }
              entscheider={
                runde || p.beziehung === "chef" ? p.name : absender
              }
              onEntscheidung={
                entscheidungenAn
                  ? (x) =>
                      aendereEntwurf((e) => ({
                        ...e,
                        entscheidungen: [...(e.entscheidungen ?? []), x],
                      }))
                  : undefined
              }
            />
            {entwurf.neu.length > 0 && (
              <ul className="gespraech-neu">
                {entwurf.neu.map((x, i) => (
                  <li key={i}>
                    <Icon name="check" gross={14} /> {x.titel}
                    {x.wer && <span className="leise"> · {x.wer}</span>}
                  </li>
                ))}
              </ul>
            )}
            {(entwurf.entscheidungen?.length ?? 0) > 0 && (
              <ul className="gespraech-neu gespraech-entscheidungen">
                {entwurf.entscheidungen!.map((x, i) => (
                  <li key={i}>
                    <Icon name="entscheidung" gross={14} /> {x.titel}
                    {x.wer && <span className="leise"> · {x.wer}</span>}
                    {x.notiz && <span className="leise"> · {x.notiz}</span>}
                    <button
                      className="icon-knopf"
                      aria-label="Entscheidung entfernen"
                      onClick={() =>
                        aendereEntwurf((e) => ({
                          ...e,
                          entscheidungen: (e.entscheidungen ?? []).filter(
                            (_, j) => j !== i,
                          ),
                        }))
                      }
                    >
                      <Icon name="x" gross={12} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Abschnitt>

          <Abschnitt titel="Freie Notizen">
            <textarea
              className="gespraech-notizen"
              rows={5}
              value={entwurf.freieNotizen}
              placeholder="Was sonst noch wichtig war …"
              onChange={(e) =>
                aendereEntwurf((x) => ({ ...x, freieNotizen: e.target.value }))
              }
              aria-label="Freie Notizen"
            />
          </Abschnitt>
        </aside>
      </div>

      <div className="gespraech-ende">
        <button
          className="knopf primaer breit"
          onClick={beenden}
          disabled={beschaeftigt}
        >
          <Icon name="check" gross={16} /> Gespräch beenden und Protokoll
          speichern
        </button>
        <button className="knopf text" onClick={verwerfen}>
          Gespräch verwerfen
        </button>
        <p className="leise klein-text">
          Der Entwurf liegt bis zum Ende nur auf diesem Gerät. Das Protokoll
          wird verschlüsselt gespeichert.
        </p>
      </div>
    </div>
  );
}

// ---------- Karten ----------

const THEMA_TEXT: Record<ThemaAktion, string> = {
  besprochen: "Besprochen",
  vertagt: "Vertagt",
  aufgabe: "Wird Aufgabe",
};

function ThemaKarte({
  a,
  titel,
  stand,
  notiz,
  onNotiz,
  onAktion,
  onZurueck,
}: {
  a: Aufgabe;
  titel: string;
  stand?: ThemaStand;
  notiz: string;
  onNotiz: (t: string) => void;
  onAktion: (x: ThemaAktion) => void;
  onZurueck: () => void;
}) {
  return (
    <li className={`gespraech-karte ${stand ? `fertig ${stand.aktion}` : ""}`}>
      <div className="gespraech-karte-kopf">
        <span className="gespraech-karte-titel">
          {a.vertraulich && (
            <Icon name="schloss" gross={14} titel="Vertraulich" />
          )}{" "}
          {titel}
        </span>
        {a.prio > 0 && (
          <span className="chip chip-prio">
            {a.prio === 2 ? "sehr hoch" : "hoch"}
          </span>
        )}
        {a.faellig && <span className="chip">bis {datumText(a.faellig)}</span>}
      </div>
      {stand ? (
        <div className="gespraech-stand">
          <span className="chip chip-akzent">{THEMA_TEXT[stand.aktion]}</span>
          {stand.notiz && (
            <span className="gespraech-stand-notiz">{stand.notiz}</span>
          )}
          <button className="knopf text klein" onClick={onZurueck}>
            Rückgängig
          </button>
        </div>
      ) : (
        <>
          <textarea
            rows={2}
            value={notiz}
            placeholder="Notiz oder Ergebnis"
            onChange={(e) => onNotiz(e.target.value)}
            aria-label={`Notiz zu ${titel}`}
          />
          <div className="gespraech-knoepfe">
            <button
              className="knopf primaer"
              onClick={() => onAktion("besprochen")}
            >
              <Icon name="check" gross={16} /> Besprochen
            </button>
            <button className="knopf" onClick={() => onAktion("vertagt")}>
              Vertagen
            </button>
            <button className="knopf" onClick={() => onAktion("aufgabe")}>
              <Icon name="plus" gross={16} /> Wird Aufgabe
            </button>
          </div>
        </>
      )}
    </li>
  );
}

function StandKarte({
  a,
  titel,
  stand,
  notiz,
  onNotiz,
  onAktion,
  onZurueck,
}: {
  a: Aufgabe;
  titel: string;
  stand?: DelegStand;
  notiz: string;
  onNotiz: (t: string) => void;
  onAktion: (x: StandAktion, datum: string) => void;
  onZurueck: () => void;
}) {
  const t = heute();
  // übliche Nachhakfrist der Person, auf die gewartet wird (Standard 3 Werktage)
  const an = useZustand().personen.find((p) => p.id === a.wartet_auf_id);
  const [datum, setDatum] = useState(() => nachhakDatum(an, t));
  const seit = seitTagen(a.delegiert_at);
  const faellig = a.nachhaken && a.nachhaken <= t;
  return (
    <li className={`gespraech-karte ${stand ? `fertig ${stand.aktion}` : ""}`}>
      <div className="gespraech-karte-kopf">
        <span className="gespraech-karte-titel">
          {a.vertraulich && (
            <Icon name="schloss" gross={14} titel="Vertraulich" />
          )}{" "}
          {titel}
        </span>
        {a.faellig && <span className="chip">bis {datumText(a.faellig)}</span>}
      </div>
      <p className="leise klein-text">
        {seit !== null &&
          `seit ${seit} ${seit === 1 ? "Tag" : "Tagen"} delegiert`}
        {a.nachhaken && (
          <span className={faellig ? "gespraech-faellig" : ""}>
            {" "}
            · nachhaken {datumText(a.nachhaken)}
          </span>
        )}
        {a.nachgehakt_n > 0 && ` · ${a.nachgehakt_n}× nachgehakt`}
      </p>
      {stand ? (
        <div className="gespraech-stand">
          <span className="chip chip-akzent">
            {stand.aktion === "erledigt"
              ? "Erledigt"
              : `Läuft, nachhaken ${stand.nachhaken ? datumText(stand.nachhaken) : ""}`}
          </span>
          {stand.notiz && (
            <span className="gespraech-stand-notiz">{stand.notiz}</span>
          )}
          <button className="knopf text klein" onClick={onZurueck}>
            Rückgängig
          </button>
        </div>
      ) : (
        <>
          <textarea
            rows={2}
            value={notiz}
            placeholder="Stand"
            onChange={(e) => onNotiz(e.target.value)}
            aria-label={`Stand zu ${titel}`}
          />
          <div className="gespraech-knoepfe">
            <button
              className="knopf primaer"
              onClick={() => onAktion("erledigt", datum)}
            >
              <Icon name="check" gross={16} /> Erledigt
            </button>
            <span className="gespraech-weiter">
              <input
                type="date"
                value={datum}
                onChange={(e) => setDatum(e.target.value || nachhakDatum(an, t))}
                aria-label="Neues Nachhak-Datum"
              />
              <button
                className="knopf"
                onClick={() => onAktion("weiter", datum)}
              >
                Läuft weiter
              </button>
            </span>
          </div>
        </>
      )}
    </li>
  );
}

// ---------- Neue Aufgaben und Zusagen ----------

const LETZTE_ROLLE = "aufgaben-letzte-rolle";
const PRAEFIX = /^\s*[>+]\S+\s+/;

function ZusageFeld({
  text,
  setText,
  feldRef,
  vorbelegung,
  person,
  teilnehmer,
  absender,
  onGespeichert,
  entscheider,
  onEntscheidung,
}: {
  text: string;
  setText: (t: string) => void;
  feldRef: RefObject<HTMLInputElement | null>;
  vorbelegung: string;
  person: Person;
  teilnehmer: Person[];
  absender: string;
  onGespeichert: (p: ProtokollPunkt) => void;
  /** wer entschieden hat (Vorschlag): Chef bzw. Runde, sonst ich */
  entscheider: string;
  /** vierter Knopf „Entscheidung“ (nur mit eingeschaltetem Entscheidungslog) */
  onEntscheidung?: (p: ProtokollPunkt) => void;
}) {
  const { personen, rollen, termine } = useZustand();
  const [entscheidung, setEntscheidung] = useState(false);
  const [gewaehlt, setGewaehlt] = useState<Rolle | null>(null);
  const [beschaeftigt, setBeschaeftigt] = useState(false);
  const p = useMemo(
    () => parseErfassung(text, personen, heute(), rollen, { termine }),
    [text, personen, rollen, termine],
  );
  const standard =
    rollen.find((r) => r.beziehung.includes(person.beziehung))?.code ??
    (localStorage.getItem(LETZTE_ROLLE) as Rolle | null) ??
    rollen[0]?.code ??
    null;
  const rolle =
    (p.rolle && !p.rolleGeschaetzt ? p.rolle : null) ??
    gewaehlt ??
    p.rolle ??
    standard;
  const name = (id: number | null, roh: string) =>
    id != null ? (personen.find((x) => x.id === id)?.name ?? roh) : roh;

  const praefix = (neu: string) => {
    setEntscheidung(false);
    setText(`${neu}${text.replace(PRAEFIX, "")}`);
  };

  const speichern = async () => {
    if (!p.titel || !rolle || beschaeftigt) return;
    setBeschaeftigt(true);
    try {
      const r = await erfasse(text, rolle);
      const wer = p.wartetAuf
        ? name(p.wartetAuf.id, p.wartetAuf.roh)
        : p.thema
          ? `Thema für ${name(p.thema.id, p.thema.roh)}`
          : absender || undefined;
      onGespeichert({ titel: p.titel, ...(wer ? { wer } : {}) });
      setText(vorbelegung);
      setGewaehlt(null);
      melde(
        r === "vorgemerkt"
          ? "Offline vorgemerkt, wird übertragen, sobald der Server erreichbar ist."
          : "Gespeichert",
      );
    } catch (err) {
      melde((err as Error).message, "fehler");
    } finally {
      setBeschaeftigt(false);
      feldRef.current?.focus();
    }
  };

  return (
    <div className="gespraech-zusage">
      <div className="gespraech-wer" role="group" aria-label="Für wen">
        {teilnehmer.map((t) => (
          <button
            key={t.id}
            className="knopf klein"
            onClick={() => praefix(`>${kurz(t)} `)}
            title={`An ${t.name} delegieren`}
          >
            &gt;{kurz(t)}
          </button>
        ))}
        <button
          className="knopf klein"
          onClick={() => praefix("")}
          title="Aufgabe für mich"
        >
          Ich
        </button>
        <button
          className="knopf klein"
          onClick={() => praefix(`+${kurz(person)} `)}
          title="Thema fürs nächste Mal"
        >
          +{kurz(person)}
        </button>
        {onEntscheidung && (
          <button
            className={`knopf klein ${entscheidung ? "primaer" : ""}`}
            aria-pressed={entscheidung}
            onClick={() => setEntscheidung((x) => !x)}
            title="Entscheidung festhalten (kommt ins Protokoll und ins Entscheidungslog)"
          >
            Entscheidung
          </button>
        )}
      </div>
      {entscheidung && onEntscheidung ? (
        <EntscheidungFeld
          entscheider={entscheider}
          onFertig={(x) => {
            onEntscheidung(x);
            setEntscheidung(false);
            melde("Entscheidung vorgemerkt, sie wird beim Beenden gespeichert");
          }}
        />
      ) : (
      <>
      <div className="erfassung-zeile">
        <Icon name="plus" />
        <input
          ref={feldRef}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && void speichern()}
          placeholder=">Name Aufgabe bis fr … oder +Name Thema"
          aria-label="Neue Aufgabe oder Zusage"
          enterKeyHint="done"
          autoComplete="off"
        />
        <select
          value={rolle ?? ""}
          onChange={(e) => setGewaehlt(e.target.value)}
          aria-label="Rolle"
          className="gespraech-rolle"
        >
          {rollen.map((r) => (
            <option key={r.code} value={r.code}>
              {r.code} {rolleKurz(r.code)}
            </option>
          ))}
        </select>
        <button
          className="knopf primaer"
          onClick={() => void speichern()}
          disabled={!p.titel || !rolle || beschaeftigt}
        >
          Speichern
        </button>
      </div>
      {text.trim() && text.trim() !== vorbelegung.trim() && (
        <div className="vorschau" aria-live="polite">
          <VorschauChips p={p} />
        </div>
      )}
      </>
      )}
    </div>
  );
}

/** Eingabe einer Entscheidung im Gespräch: Text, wer entschieden hat, Begründung (optional). */
function EntscheidungFeld({
  entscheider,
  onFertig,
}: {
  entscheider: string;
  onFertig: (p: ProtokollPunkt) => void;
}) {
  const [text, setText] = useState("");
  const [wer, setWer] = useState(entscheider);
  const [grund, setGrund] = useState("");
  const fertig = () => {
    if (!text.trim()) return;
    onFertig({
      titel: text.trim(),
      ...(wer.trim() ? { wer: wer.trim() } : {}),
      ...(grund.trim() ? { notiz: grund.trim() } : {}),
    });
  };
  const enter = (e: { key: string }) => e.key === "Enter" && fertig();
  return (
    <div className="gespraech-entscheidung">
      <input
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={enter}
        placeholder="Was wurde entschieden?"
        aria-label="Entscheidung"
        maxLength={500}
        autoFocus
        enterKeyHint="done"
        autoComplete="off"
      />
      <div className="erfassung-zeile">
        <input
          value={wer}
          onChange={(e) => setWer(e.target.value)}
          onKeyDown={enter}
          placeholder="entschieden von"
          aria-label="Entschieden von"
          maxLength={100}
          className="gespraech-entscheider"
        />
        <input
          value={grund}
          onChange={(e) => setGrund(e.target.value)}
          onKeyDown={enter}
          placeholder="Begründung (optional)"
          aria-label="Begründung"
          maxLength={5000}
        />
        <button
          className="knopf primaer"
          onClick={fertig}
          disabled={!text.trim()}
        >
          Festhalten
        </button>
      </div>
    </div>
  );
}

// ---------- Nach dem Gespräch ----------

function ProtokollFertig({ text, p, g }: { text: string; p?: Person; g?: Gespraech | null }) {
  return (
    <div className="ansicht gespraech">
      <header className="ansicht-kopf">
        <div>
          <h1>Protokoll gespeichert</h1>
          <p className="leise">
            Kopieren und z. B. in Teams, Outlook oder OneNote einfügen.
          </p>
        </div>
      </header>
      <textarea
        className="gespraech-protokoll"
        readOnly
        value={text}
        rows={Math.min(30, text.split("\n").length + 1)}
        aria-label="Protokoll"
      />
      <div className="knopf-gruppe">
        <button
          className="knopf primaer"
          onClick={() => void kopiere(text, "Protokoll kopiert")}
        >
          <Icon name="kopie" gross={16} /> Protokoll kopieren
        </button>
        {p && (
          <button
            className="knopf"
            onClick={() => navigiere(`/personen/${p.id}`)}
          >
            Zu {p.name}
          </button>
        )}
      </div>
      {p && g && <ZusagenJeTeilnehmer g={g} p={p} />}
    </div>
  );
}

// ---------- Personen-Detail ----------

/** Knopf „Gespräch starten“ bzw. „Weekly starten“ im Personen-Detail. */
export function GespraechStarten({ p }: { p: Person }) {
  const { benutzer } = useZustand();
  const laeuft = !!leseEntwurf(benutzer?.name ?? "", p.id);
  if (!p.aktiv) return null;
  return (
    <button
      className={`knopf ${laeuft ? "akzent" : "primaer"}`}
      onClick={() => navigiere(`/gespraech/${p.id}`)}
    >
      <Icon name="personen" gross={16} />{" "}
      {laeuft ? "Gespräch fortsetzen" : startText(p)}
    </button>
  );
}

/** Runde: Mitglieder und letzte Protokolle; bei einzelnen Personen Runden, in denen sie sind, und Protokolle. */
export function RundeAbschnitt({ p }: { p: Person }) {
  const { personen } = useZustand();
  const [liste, setListe] = useState<Gespraech[] | null>(null);
  const [anzahl, setAnzahl] = useState(0);
  const [offen, setOffen] = useState<number | null>(null);
  const [neu, setNeu] = useState(0);

  useEffect(() => {
    let aktiv = true;
    api<{ anzahl: number; gespraeche: Gespraech[] }>(
      "GET",
      `/api/gespraeche?person=${p.id}&limit=5`,
    )
      .then((r) => {
        if (!aktiv) return;
        setListe(r.gespraeche);
        setAnzahl(r.anzahl);
      })
      .catch(() => aktiv && setListe([]));
    return () => {
      aktiv = false;
    };
  }, [p.id, neu]);

  const runde = istRunde(p);
  const mitglieder = (p.mitglieder ?? [])
    .map((m) => personen.find((x) => x.id === m))
    .filter((x): x is Person => !!x);
  const inRunden = runde
    ? []
    : personen.filter((r) => r.aktiv && r.mitglieder?.includes(p.id));
  const protokolle = liste ?? [];
  if (!runde && !inRunden.length && !protokolle.length) return null;

  const loeschen = async (g: Gespraech) => {
    const w = await frage(
      "Protokoll löschen?",
      "Das Protokoll wird endgültig gelöscht. Aufgaben bleiben unverändert.",
      [
        { wert: "ja", label: "Löschen", primaer: true },
        { wert: "nein", label: "Abbrechen" },
      ],
    );
    if (w !== "ja") return;
    try {
      await api("DELETE", `/api/gespraeche/${g.id}`);
      setNeu((n) => n + 1);
    } catch (err) {
      melde((err as Error).message, "fehler");
    }
  };

  return (
    <>
      {runde && (
        <Abschnitt titel="Mitglieder der Runde" anzahl={mitglieder.length}>
          <div className="personen-chips runde-mitglieder">
            {mitglieder.map((m) => (
              <button
                key={m.id}
                className="chip runde-chip"
                onClick={() => navigiere(`/personen/${m.id}`)}
              >
                <Icon name="person" gross={12} /> {m.name}
              </button>
            ))}
          </div>
        </Abschnitt>
      )}
      {inRunden.length > 0 && (
        <p className="leise runde-in">
          Mitglied in:{" "}
          {inRunden.map((r, i) => (
            <span key={r.id}>
              {i > 0 && ", "}
              <button
                className="link-knopf"
                onClick={() => navigiere(`/personen/${r.id}`)}
              >
                {r.name}
              </button>
            </span>
          ))}
        </p>
      )}
      {protokolle.length > 0 && (
        <Abschnitt titel="Letzte Protokolle" anzahl={anzahl}>
          <ul className="protokoll-liste">
            {protokolle.map((g) => {
              const text = g.protokoll
                ? protokollText(g.protokoll, g.beginn, g.ende)
                : "";
              return (
                <li key={g.id}>
                  <button
                    className="protokoll-zeile"
                    onClick={() => setOffen(offen === g.id ? null : g.id)}
                    aria-expanded={offen === g.id}
                  >
                    <span>{datumText(isoTag(new Date(g.beginn)))}</span>
                    <span className="leise">
                      {g.protokoll
                        ? `${g.protokoll.besprochen.length} besprochen, ${g.protokoll.neu.length} neu`
                        : ""}
                    </span>
                  </button>
                  {offen === g.id && g.protokoll && (
                    <div className="protokoll-inhalt">
                      <pre>{text}</pre>
                      <div className="knopf-gruppe">
                        <button
                          className="knopf klein"
                          onClick={() =>
                            void kopiere(text, "Protokoll kopiert")
                          }
                        >
                          <Icon name="kopie" gross={14} /> Kopieren
                        </button>
                        <button
                          className="knopf klein gefahr-leise"
                          onClick={() => void loeschen(g)}
                        >
                          <Icon name="papierkorb" gross={14} /> Löschen
                        </button>
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </Abschnitt>
      )}
    </>
  );
}
