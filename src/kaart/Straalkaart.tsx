import L from "leaflet";
import { useEffect, useRef, type ReactNode } from "react";
import type { Coordinaat } from "../afstand.js";
import { formatteerMaxKm, minderBeweging, type TegelBron } from "./gedeeld.js";
import { startIcoon, useLeafletKaart } from "./useLeafletKaart.js";

export interface StraalkaartProps {
  /** Het middelpunt; `null` zolang het adres nog niet bekend is (dan toont de kaart Nederland). */
  middelpunt: Coordinaat | null;
  straalKm: number;
  /** De naam van het middelpunt voor de titel en de speld, bijvoorbeeld het adres. */
  middelpuntNaam?: string;
  /** Eigen titel; standaard "Binnen {straal} km van {naam}". */
  titel?: ReactNode;
  /** Toon een laadlaag over de kaart, bijvoorbeeld zolang het adres wordt opgezocht. */
  laden?: boolean;
  laadtekst?: string;
  tegels?: TegelBron;
  /** Toegankelijke beschrijving van de kaart. */
  kaartLabel?: string;
  /**
   * Accent: bij een nieuw middelpunt vliegt de kaart naar het nieuwe gebied in plaats van te
   * springen. Standaard uit; hoogstens één accent per scherm.
   */
  vlieg?: boolean;
  /** Alternatief: het middelpunt pulseert twee keer bij het verschijnen. Standaard uit. */
  middelpuntPuls?: boolean;
}

const NEDERLAND: L.LatLngBoundsExpression = [
  [50.75, 3.36],
  [53.55, 7.23],
];

/**
 * Een middelpunt met een halfdoorzichtige cirkel van `straalKm` (hemelsbreed). De kaart zoomt zo
 * dat de hele cirkel net past.
 */
export function Straalkaart({
  middelpunt,
  straalKm,
  middelpuntNaam,
  titel,
  laden = false,
  laadtekst = "Adres opzoeken…",
  tegels,
  kaartLabel,
  vlieg = false,
  middelpuntPuls = false,
}: StraalkaartProps) {
  const ref = useRef<HTMLDivElement>(null);
  const kaart = useLeafletKaart(ref, tegels);
  const eerste = useRef(true);
  const geldig = Number.isFinite(straalKm) && straalKm > 0;
  const lat = middelpunt?.lat ?? null;
  const lon = middelpunt?.lon ?? null;

  useEffect(() => {
    if (kaart === null) return;
    if (lat === null || lon === null || !geldig) {
      kaart.fitBounds(NEDERLAND);
      return;
    }
    const stijl = getComputedStyle(kaart.getContainer());
    const kleur = (naam: string, terug: string) => stijl.getPropertyValue(naam).trim() || terug;
    const eersteKeer = eerste.current;
    eerste.current = false;
    if (eersteKeer) kaart.setView([lat, lon], 13);
    const cirkel = L.circle([lat, lon], {
      radius: straalKm * 1000,
      color: kleur("--pa-straal-rand", "rgba(31, 95, 191, 0.75)"),
      weight: 2,
      fillColor: kleur("--pa-straal-vulling", "rgba(31, 95, 191, 0.14)"),
      fillOpacity: 1,
      interactive: false,
    }).addTo(kaart);
    const speld = L.marker([lat, lon], { icon: startIcoon(), title: middelpuntNaam ?? "Middelpunt", keyboard: false }).addTo(kaart);
    // Standaard: de cirkel groeit eenmaal vanuit het middelpunt (CSS; staat stil bij minder beweging).
    cirkel.getElement()?.classList.add("pa-groeit");
    if (middelpuntPuls) speld.getElement()?.classList.add("pa-puls");
    if (vlieg && !eersteKeer && !minderBeweging()) kaart.flyToBounds(cirkel.getBounds(), { padding: [12, 12], duration: 1.4 });
    else kaart.fitBounds(cirkel.getBounds(), { padding: [12, 12] });
    return () => {
      cirkel.remove();
      speld.remove();
    };
  }, [kaart, lat, lon, straalKm, geldig, middelpuntNaam, vlieg, middelpuntPuls]);

  const kop =
    titel ??
    (middelpunt !== null && geldig
      ? `Binnen ${formatteerMaxKm(straalKm)} km${middelpuntNaam ? ` van ${middelpuntNaam}` : ""}`
      : "Gebied tonen");
  const label =
    kaartLabel ??
    (middelpunt !== null && geldig
      ? `Kaart met een cirkel van ${formatteerMaxKm(straalKm)} km hemelsbreed${middelpuntNaam ? ` rond ${middelpuntNaam}` : ""}`
      : "Kaart van Nederland");

  return (
    <div className="pa pa-kaartblok">
      <div className="pa-kaartkop">
        <p className="pa-titel">{kop}</p>
        {middelpunt !== null && geldig ? <span className="pa-chip">hemelsbreed</span> : null}
      </div>
      <div className="pa-kaart" role="region" aria-label={label} aria-busy={laden || undefined}>
        <div className="pa-kaartvlak" ref={ref} />
        {laden ? (
          <div className="pa-overlay">
            <div className="pa-doos" role="status">
              <span className="pa-spinner" aria-hidden="true" />
              {laadtekst}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
