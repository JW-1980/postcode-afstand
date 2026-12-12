import type { Coordinaat } from "../afstand.js";

/** De bron van de kaarttegels. */
export interface TegelBron {
  /** Sjabloon met `{z}`, `{x}` en `{y}`, eventueel `{s}`. */
  readonly url: string;
  /** Verplichte bronvermelding als HTML (OSM eist een zichtbare vermelding). */
  readonly attributie: string;
  readonly maxZoom?: number;
}

/**
 * De standaardtegels van OpenStreetMap. Let op: `tile.openstreetmap.org` is bedoeld voor beperkt
 * gebruik (tile usage policy); zet voor productie met veel verkeer een tegelaanbieder of een eigen
 * tegelserver via de prop `tegels`.
 */
export const OSM_TEGELS: TegelBron = {
  url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
  attributie: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>-bijdragers',
  maxZoom: 19,
};

/** Of de gebruiker minder beweging wil (systeeminstelling); dan blijft alles stil en direct zichtbaar. */
export function minderBeweging(): boolean {
  return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
}

const KM = new Intl.NumberFormat("nl-NL", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const KM_HEEL = new Intl.NumberFormat("nl-NL", { maximumFractionDigits: 1 });

/** `1.25` → `"1,3"` (één decimaal, Nederlandse notatie). */
export function formatteerKm(km: number): string {
  return KM.format(km);
}

/** Een ingestelde maximale afstand: `4` → `"4"`, `2.5` → `"2,5"`. */
export function formatteerMaxKm(km: number): string {
  return KM_HEEL.format(km);
}

/** Reistijd in hele minuten, minstens 1: `95` → `"2 min"`. */
export function formatteerReistijd(seconden: number): string {
  return `${Math.max(1, Math.round(seconden / 60))} min`;
}

/** De grenzen (zuidwest, noordoost) die alle punten omvatten. */
export function grenzenVan(punten: readonly Coordinaat[]): [[number, number], [number, number]] | null {
  if (punten.length === 0) return null;
  let zuid = Infinity;
  let west = Infinity;
  let noord = -Infinity;
  let oost = -Infinity;
  for (const p of punten) {
    zuid = Math.min(zuid, p.lat);
    noord = Math.max(noord, p.lat);
    west = Math.min(west, p.lon);
    oost = Math.max(oost, p.lon);
  }
  return [
    [zuid, west],
    [noord, oost],
  ];
}
