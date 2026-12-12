import L from "leaflet";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Coordinaat } from "../afstand.js";
import { PostcodeFout } from "../fouten.js";
import type { AfstandBron } from "../nabij.js";
import type { RouteLijnBepaler } from "../route.js";
import { formatteerKm, formatteerMaxKm, formatteerReistijd, grenzenVan, minderBeweging, type TegelBron } from "./gedeeld.js";
import { nummerIcoon, startIcoon, useLeafletKaart } from "./useLeafletKaart.js";

/** Eén gevonden punt met de gegevens die de aanroeper wil tonen. */
export interface KaartPunt {
  readonly id: string;
  readonly coordinaat: Coordinaat;
  readonly titel: string;
  /** Het exacte adres of een andere tweede regel. */
  readonly adres?: string;
  /** De afstand in km (via de weg of geschat, zie `bron`). */
  readonly afstandKm: number;
  readonly reistijdSec?: number | null;
  /** Extra regels in het venster, als label en waarde (gewone tekst, geen HTML). */
  readonly info?: ReadonlyArray<readonly [string, string]>;
}

export interface NabijheidskaartProps {
  start: { readonly coordinaat: Coordinaat; readonly naam: string };
  maxKm: number;
  /** De gevonden punten, al gefilterd en gesorteerd (bijvoorbeeld met `binnenRouteafstand`). */
  punten: readonly KaartPunt[];
  /** `route`: afstanden via de weg; `geschat`: hemelsbreed maal de omwegfactor. */
  bron: AfstandBron;
  /** Alleen bij `geschat`: de gebruikte omwegfactor, voor de melding. */
  omwegfactor?: number | null;
  /** `laden`: er wordt gezocht; `fout`: het zoeken mislukte (zie `foutmelding`). */
  status?: "klaar" | "laden" | "fout";
  foutmelding?: string;
  /** Toont de knop *Opnieuw proberen* bij een fout. */
  onOpnieuw?: () => void;
  /** Enkelvoud en meervoud van wat er gezocht wordt, voor de titel: ["supermarkt", "supermarkten"]. */
  soort?: readonly [string, string];
  /** Eigen titel in plaats van de standaardtitel. */
  titel?: ReactNode;
  tegels?: TegelBron;
  /** Wordt aangeroepen als de gebruiker een punt kiest (op de kaart of in de lijst). */
  onKies?: (punt: KaartPunt) => void;
  /**
   * Alternatief: een dienst die de lijn van de route geeft (bijvoorbeeld `OpenrouteserviceRouter`).
   * Bij een gekozen punt tekent de kaart de route van het startpunt naar dat punt. Vraagt één extra
   * aanroep per gekozen punt. Een fout verschijnt als melding; de rest van de kaart blijft werken.
   */
  routelijn?: RouteLijnBepaler | null;
  /** Accent: een klik op een regel vliegt de kaart naar het punt in plaats van te schuiven. Standaard uit. */
  pannen?: boolean;
  /** Alternatief: bij een nieuwe volgorde glijden de regels naar hun nieuwe plek. Standaard uit. */
  schuiven?: boolean;
}

const FACTOR = new Intl.NumberFormat("nl-NL", { maximumFractionDigits: 2 });

/** Het venster bij een punt, opgebouwd uit tekstknopen: meegestuurde tekst wordt nooit HTML. */
function vensterInhoud(p: KaartPunt, bron: AfstandBron): HTMLElement {
  const doos = document.createElement("div");
  const h = document.createElement("h3");
  h.textContent = p.titel;
  doos.append(h);
  if (p.adres) {
    const a = document.createElement("div");
    a.textContent = p.adres;
    doos.append(a);
  }
  const dl = document.createElement("dl");
  const regel = (label: string, waarde: string) => {
    const dt = document.createElement("dt");
    dt.textContent = label;
    const dd = document.createElement("dd");
    dd.textContent = waarde;
    dl.append(dt, dd);
  };
  const reistijd = p.reistijdSec != null ? ` · ${formatteerReistijd(p.reistijdSec)}` : "";
  regel("Afstand", `${bron === "geschat" ? "± " : ""}${formatteerKm(p.afstandKm)} km${reistijd}`);
  for (const [label, waarde] of p.info ?? []) regel(label, waarde);
  doos.append(dl);
  return doos;
}

/**
 * Het startpunt en de gevonden punten op een kaart, met dezelfde nummers in een lijst ernaast
 * (onder de kaart op een telefoon). Geen cirkel: de kaart zoomt zo dat het startpunt en alle
 * punten net in beeld vallen. Een klik op een punt of een regel opent het venster met de info.
 */
export function Nabijheidskaart({
  start,
  maxKm,
  punten,
  bron,
  omwegfactor = null,
  status = "klaar",
  foutmelding = "De routedienst gaf geen antwoord. Er is niets gefilterd op afstand via de weg.",
  onOpnieuw,
  soort = ["punt", "punten"],
  titel,
  tegels,
  onKies,
  routelijn = null,
  pannen = false,
  schuiven = false,
}: NabijheidskaartProps) {
  const ref = useRef<HTMLDivElement>(null);
  const kaart = useLeafletKaart(ref, tegels);
  const [actief, setActief] = useState<string | null>(null);
  /** De regel of speld waar de aanwijzer of focus op staat; kleurt speld en regel samen. */
  const [licht, setLicht] = useState<string | null>(null);
  /** De uitkomst van de laatste routeaanvraag per gekozen punt; "laden" volgt uit het ontbreken ervan. */
  const [routeUitkomst, setRouteUitkomst] = useState<{ voor: string; fout: string | null } | null>(null);
  const lijstRef = useRef<HTMLOListElement>(null);
  const vorigeTops = useRef(new Map<string, number>());
  const markeer = licht ?? actief;
  /** De laatst getoonde markering; zo vervangt alleen een wijziging het icoon (een nieuw icoon speelt de val niet opnieuw). */
  const getoondeMarkering = useRef<string | null>(null);
  const markers = useRef(new Map<string, L.Marker>());
  const getoond = useMemo(() => (status === "klaar" ? punten : []), [status, punten]);
  const sleutel = useMemo(() => getoond.map((p) => `${p.id}@${p.coordinaat.lat},${p.coordinaat.lon}`).join("|"), [getoond]);

  // Startpunt, spelden en het passend inzoomen.
  useEffect(() => {
    if (kaart === null) return;
    const lagen: L.Layer[] = [];
    const spelden = markers.current;
    // Eerst inzoomen: een speld krijgt pas een element als de kaart een beeld heeft.
    const grenzen = grenzenVan([start.coordinaat, ...getoond.map((p) => p.coordinaat)]);
    if (getoond.length > 0 && grenzen !== null) {
      kaart.fitBounds(grenzen, { padding: [36, 36], maxZoom: 16 });
    } else {
      kaart.setView([start.coordinaat.lat, start.coordinaat.lon], 15);
    }
    const s = L.marker([start.coordinaat.lat, start.coordinaat.lon], { icon: startIcoon(), title: `Startpunt: ${start.naam}`, keyboard: false })
      .bindPopup(() => {
        const d = document.createElement("div");
        const h = document.createElement("h3");
        h.textContent = "Startpunt";
        const a = document.createElement("div");
        a.textContent = start.naam;
        d.append(h, a);
        return d;
      })
      .addTo(kaart);
    lagen.push(s);
    spelden.clear();
    getoond.forEach((p, i) => {
      const m = L.marker([p.coordinaat.lat, p.coordinaat.lon], { icon: nummerIcoon(i + 1, p.id === getoondeMarkering.current), title: p.titel, keyboard: false })
        .bindPopup(() => vensterInhoud(p, bron))
        .on("click", () => {
          setActief(p.id);
          onKies?.(p);
        })
        .on("mouseover", () => setLicht(p.id))
        .on("mouseout", () => setLicht((l) => (l === p.id ? null : l)))
        .on("popupclose", () => setActief((a) => (a === p.id ? null : a)))
        .addTo(kaart);
      // Standaard: de spelden vallen gespreid in, samen hoogstens 600 ms (CSS; stil bij minder beweging).
      const el = m.getElement();
      if (el) {
        el.classList.add("pa-valpin");
        el.style.setProperty("--pa-vertraging", `${Math.min(i * 70, 200)}ms`);
      }
      spelden.set(p.id, m);
      lagen.push(m);
    });
    return () => {
      for (const l of lagen) l.remove();
      spelden.clear();
    };
    // `sleutel` vat de punten samen; de functie-props wijzigen de kaart niet.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kaart, sleutel, start.coordinaat.lat, start.coordinaat.lon, start.naam, bron]);

  // De gekozen speld kleuren.
  useEffect(() => {
    const vorige = getoondeMarkering.current;
    if (vorige === markeer) return;
    getoondeMarkering.current = markeer;
    getoond.forEach((p, i) => {
      if (p.id === vorige || p.id === markeer) markers.current.get(p.id)?.setIcon(nummerIcoon(i + 1, p.id === markeer));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [markeer]);

  // De routelijn van het startpunt naar het gekozen punt (alternatief).
  useEffect(() => {
    if (kaart === null || routelijn === null || actief === null) return;
    const punt = getoond.find((p) => p.id === actief);
    if (punt === undefined) return;
    const afbreker = new AbortController();
    let lijn: L.Polyline | null = null;
    routelijn
      .lijn(start.coordinaat, punt.coordinaat, afbreker.signal)
      .then((punten) => {
        if (afbreker.signal.aborted) return;
        lijn = L.polyline(
          punten.map((c): [number, number] => [c.lat, c.lon]),
          { className: "pa-routelijn", interactive: false },
        ).addTo(kaart);
        // De hele route in beeld, ook het startpunt; zonder animatie bij minder beweging.
        const stil = minderBeweging();
        kaart.fitBounds(lijn.getBounds(), { padding: [48, 48], maxZoom: 16, animate: !stil });
        const pad = lijn.getElement();
        if (!stil && pad instanceof SVGPathElement && typeof pad.getTotalLength === "function") {
          // De lijn tekent zich eenmaal en blijft daarna een gewone, ononderbroken lijn: de streeplengte
          // klopt niet meer als de kaart daarna in- of uitzoomt.
          pad.style.setProperty("--pa-lengte", String(pad.getTotalLength()));
          pad.classList.add("pa-teken");
          pad.addEventListener("animationend", () => pad.classList.remove("pa-teken"), { once: true });
        }
        setRouteUitkomst({ voor: actief, fout: null });
      })
      .catch((fout: unknown) => {
        if (afbreker.signal.aborted) return;
        setRouteUitkomst({ voor: actief, fout: fout instanceof PostcodeFout ? fout.message : "De route kon niet worden opgehaald." });
      });
    return () => {
      afbreker.abort();
      lijn?.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kaart, routelijn, actief, sleutel, start.coordinaat.lat, start.coordinaat.lon]);

  // Alternatief: de regels glijden naar hun nieuwe plek (FLIP).
  useLayoutEffect(() => {
    const ol = lijstRef.current;
    if (ol === null) {
      vorigeTops.current = new Map();
      return;
    }
    const bovenkant = ol.getBoundingClientRect().top;
    const items = Array.from(ol.querySelectorAll<HTMLElement>("li[data-id]"));
    if (schuiven && !minderBeweging()) {
      for (const li of items) {
        const id = li.dataset.id;
        if (id === undefined || typeof li.animate !== "function") continue;
        const voor = vorigeTops.current.get(id);
        const verschil = voor === undefined ? 0 : voor - (li.getBoundingClientRect().top - bovenkant);
        if (Math.abs(verschil) > 1) li.animate([{ transform: `translateY(${verschil}px)` }, { transform: "none" }], { duration: 350, easing: "cubic-bezier(.2,.8,.2,1)" });
      }
    }
    vorigeTops.current = new Map(items.flatMap((li) => (li.dataset.id === undefined ? [] : [[li.dataset.id, li.getBoundingClientRect().top - bovenkant] as const])));
  }, [sleutel, schuiven]);

  function kiesUitLijst(p: KaartPunt) {
    setActief(p.id);
    onKies?.(p);
    const m = markers.current.get(p.id);
    if (m !== undefined && kaart !== null) {
      if (pannen && !minderBeweging()) kaart.flyTo(m.getLatLng(), Math.max(kaart.getZoom(), 15), { duration: 0.8 });
      else kaart.panInside(m.getLatLng(), { padding: [48, 48] });
      m.openPopup();
    }
  }

  const [een, meer] = soort;
  const km = formatteerMaxKm(maxKm);
  const via = bron === "route" ? `${km} km via de weg` : `ongeveer ${km} km`;
  const kop =
    titel ??
    (status === "fout"
      ? "Afstanden konden niet worden berekend"
      : status === "laden"
        ? `Zoeken binnen ${via}…`
        : getoond.length === 0
          ? `Geen ${meer} binnen ${via}`
          : `${getoond.length} ${getoond.length === 1 ? een : meer} binnen ${via}`);

  return (
    <div className="pa pa-kaartblok">
      {status === "fout" ? (
        <p className="pa-melding" data-soort="fout" role="alert">
          <span aria-hidden="true">✕</span>
          <span>{foutmelding}</span>
        </p>
      ) : bron === "geschat" && status === "klaar" ? (
        <p className="pa-melding" data-soort="let-op" role="status">
          <span aria-hidden="true">⚠</span>
          <span>
            De routedienst is niet ingesteld. Afstanden zijn geschat
            {omwegfactor !== null ? `: hemelsbreed maal ${FACTOR.format(omwegfactor)}` : ""}.
          </span>
        </p>
      ) : null}
      <div className="pa-kaartkop">
        <p className="pa-titel" aria-live="polite">
          {kop}
        </p>
        {status === "fout" && onOpnieuw ? (
          <button type="button" className="pa-knop" onClick={onOpnieuw}>
            Opnieuw proberen
          </button>
        ) : status === "klaar" ? (
          <span className="pa-chip" data-let-op={bron === "geschat" ? "" : undefined}>
            {bron === "route" ? "via de weg" : "geschat"}
          </span>
        ) : null}
      </div>
      <div className={getoond.length > 0 || status === "laden" ? "pa-indeling" : undefined}>
        <div className="pa-kaart" role="region" aria-label={`Kaart met het startpunt ${start.naam} en ${getoond.length} ${getoond.length === 1 ? een : meer}`} aria-busy={status === "laden" || undefined}>
          <div className="pa-kaartvlak" ref={ref} />
          {status === "laden" ? (
            <div className="pa-overlay">
              <div className="pa-doos" role="status">
                <span className="pa-spinner" aria-hidden="true" />
                Afstanden berekenen…
              </div>
            </div>
          ) : null}
        </div>
        {status === "laden" ? (
          <div className="pa-resultaten" aria-hidden="true">
            <div className="pa-skelregel" />
            <div className="pa-skelregel" />
            <div className="pa-skelregel" />
          </div>
        ) : null}
        {getoond.length > 0 ? (
          <ol className="pa-resultaten" aria-label="Resultaten" ref={lijstRef}>
            {getoond.map((p, i) => (
              <li key={p.id} data-id={p.id} data-licht={p.id === markeer ? "" : undefined}>
                <button
                  type="button"
                  aria-current={p.id === actief || undefined}
                  onMouseEnter={() => setLicht(p.id)}
                  onMouseLeave={() => setLicht((l) => (l === p.id ? null : l))}
                  onFocus={() => setLicht(p.id)}
                  onBlur={() => setLicht((l) => (l === p.id ? null : l))}
                  aria-label={`${i + 1}. ${p.titel}${p.adres ? `, ${p.adres}` : ""}, ${bron === "geschat" ? "ongeveer " : ""}${formatteerKm(p.afstandKm)} kilometer`}
                  onClick={() => kiesUitLijst(p)}
                >
                  <span className="pa-nummer" aria-hidden="true">
                    {i + 1}
                  </span>
                  <span>
                    <span className="pa-naam">{p.titel}</span>
                    {p.adres ? <span className="pa-adres">{p.adres}</span> : null}
                  </span>
                  <span className="pa-afstand">
                    {bron === "geschat" ? "± " : ""}
                    {formatteerKm(p.afstandKm)} km
                  </span>
                </button>
              </li>
            ))}
          </ol>
        ) : null}
      </div>
      {routelijn !== null && actief !== null && routeUitkomst?.voor !== actief ? (
        <p className="pa-hulpregel" role="status">
          Route ophalen…
        </p>
      ) : routelijn !== null && actief !== null && routeUitkomst?.fout ? (
        <p className="pa-hulpregel" data-fout="" role="alert">
          De route kon niet worden getekend: {routeUitkomst.fout}
        </p>
      ) : null}
      {status === "klaar" && getoond.length === 0 ? (
        <p className="pa-leeg">Niets gevonden binnen {formatteerMaxKm(maxKm)} km. Vergroot de afstand of kies een ander adres.</p>
      ) : null}
    </div>
  );
}
