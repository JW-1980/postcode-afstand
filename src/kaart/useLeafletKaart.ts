import L from "leaflet";
import { useEffect, useState, type RefObject } from "react";
import { OSM_TEGELS, type TegelBron } from "./gedeeld.js";

/**
 * Maakt één Leaflet-kaart in het element van `ref` en ruimt haar op bij het verwijderen.
 * Scrollen met het muiswiel zoomt niet (de pagina blijft scrollen); knoppen, toetsenbord en
 * knijpen werken wel. De tegelbron en de bronvermelding komen uit `tegels`.
 */
export function useLeafletKaart(ref: RefObject<HTMLDivElement | null>, tegels: TegelBron = OSM_TEGELS): L.Map | null {
  const [kaart, setKaart] = useState<L.Map | null>(null);
  const { url, attributie } = tegels;
  const maxZoom = tegels.maxZoom ?? 19;

  useEffect(() => {
    const el = ref.current;
    if (el === null) return;
    const k = L.map(el, { scrollWheelZoom: false, zoomControl: true, attributionControl: true });
    k.attributionControl.setPrefix(false);
    L.tileLayer(url, { attribution: attributie, maxZoom }).addTo(k);
    // Houd de kaart passend als het element van maat verandert (bijvoorbeeld van breed naar telefoon).
    const waarnemer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => k.invalidateSize());
    waarnemer?.observe(el);
    setKaart(k);
    return () => {
      waarnemer?.disconnect();
      k.remove();
      setKaart(null);
    };
  }, [ref, url, attributie, maxZoom]);

  return kaart;
}

/** Het rode startpunt (startadres of middelpunt). */
export function startIcoon(): L.DivIcon {
  return L.divIcon({ className: "", html: '<div class="pa-startpin"></div>', iconSize: [22, 22], iconAnchor: [11, 11], popupAnchor: [0, -12] });
}

/** Een genummerde speld; `actief` kleurt haar als de gekozen speld. */
export function nummerIcoon(nummer: number, actief: boolean): L.DivIcon {
  return L.divIcon({
    className: "",
    html: `<div class="pa-pin"${actief ? " data-actief" : ""}><span>${nummer}</span></div>`,
    iconSize: [28, 28],
    iconAnchor: [14, 28],
    popupAnchor: [0, -26],
  });
}
