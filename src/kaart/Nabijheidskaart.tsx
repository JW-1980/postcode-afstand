import L from "leaflet";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Coordinaat } from "../afstand.js";
import type { AfstandBron } from "../nabij.js";
import { formatteerKm, formatteerMaxKm, formatteerReistijd, grenzenVan, type TegelBron } from "./gedeeld.js";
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
}: NabijheidskaartProps) {
  const ref = useRef<HTMLDivElement>(null);
  const kaart = useLeafletKaart(ref, tegels);
  const [actief, setActief] = useState<string | null>(null);
  const markers = useRef(new Map<string, L.Marker>());
  const getoond = useMemo(() => (status === "klaar" ? punten : []), [status, punten]);
  const sleutel = useMemo(() => getoond.map((p) => `${p.id}@${p.coordinaat.lat},${p.coordinaat.lon}`).join("|"), [getoond]);

  // Startpunt, spelden en het passend inzoomen.
  useEffect(() => {
    if (kaart === null) return;
    const lagen: L.Layer[] = [];
    const spelden = markers.current;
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
      const m = L.marker([p.coordinaat.lat, p.coordinaat.lon], { icon: nummerIcoon(i + 1, false), title: p.titel, keyboard: false })
        .bindPopup(() => vensterInhoud(p, bron))
        .on("click", () => {
          setActief(p.id);
          onKies?.(p);
        })
        .on("popupclose", () => setActief((a) => (a === p.id ? null : a)))
        .addTo(kaart);
      spelden.set(p.id, m);
      lagen.push(m);
    });
    const grenzen = grenzenVan([start.coordinaat, ...getoond.map((p) => p.coordinaat)]);
    if (getoond.length > 0 && grenzen !== null) {
      kaart.fitBounds(grenzen, { padding: [36, 36], maxZoom: 16 });
    } else {
      kaart.setView([start.coordinaat.lat, start.coordinaat.lon], 15);
    }
    return () => {
      for (const l of lagen) l.remove();
      spelden.clear();
    };
    // `sleutel` vat de punten samen; de functie-props wijzigen de kaart niet.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kaart, sleutel, start.coordinaat.lat, start.coordinaat.lon, start.naam, bron]);

  // De gekozen speld kleuren.
  useEffect(() => {
    getoond.forEach((p, i) => markers.current.get(p.id)?.setIcon(nummerIcoon(i + 1, p.id === actief)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actief, sleutel, kaart]);

  function kiesUitLijst(p: KaartPunt) {
    setActief(p.id);
    onKies?.(p);
    const m = markers.current.get(p.id);
    if (m !== undefined && kaart !== null) {
      kaart.panInside(m.getLatLng(), { padding: [48, 48] });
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
      <div className={getoond.length > 0 ? "pa-indeling" : undefined}>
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
        {getoond.length > 0 ? (
          <ol className="pa-resultaten" aria-label="Resultaten">
            {getoond.map((p, i) => (
              <li key={p.id}>
                <button
                  type="button"
                  aria-current={p.id === actief || undefined}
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
      {status === "klaar" && getoond.length === 0 ? (
        <p className="pa-leeg">Niets gevonden binnen {formatteerMaxKm(maxKm)} km. Vergroot de afstand of kies een ander adres.</p>
      ) : null}
    </div>
  );
}
