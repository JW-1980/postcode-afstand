import { PostcodeFout } from "./fouten.js";

/** Een punt op aarde in WGS84. */
export interface Coordinaat {
  readonly lat: number;
  readonly lon: number;
}

/** Een benaderde afstand tussen twee punten. */
export interface Afstand {
  readonly hemelsbreedKm: number;
  /**
   * De hemelsbrede afstand maal de omwegfactor. Dit is een schatting voor sorteren en zoeken.
   * Gebruik voor een echte route en reistijd een router (OSRM, GraphHopper, others); dit is geen
   * routeplanner en geen belofte over de werkelijke weg.
   */
  readonly wegKm: number;
  readonly omwegfactor: number;
  /** Altijd `true`: de waarde is bewust een benadering. */
  readonly benaderd: true;
}

/** De standaardomwegfactor; dezelfde orde als de werkbonplanning gebruikt. */
export const STANDAARD_OMWEGFACTOR = 1.3;

/** De straal van de aarde in kilometers (WGS84-gemiddelde). */
const AARDE_KM = 6371.0088;

function geldigeCoordinaat(punt: Coordinaat): boolean {
  return (
    Number.isFinite(punt.lat) &&
    Number.isFinite(punt.lon) &&
    punt.lat >= -90 &&
    punt.lat <= 90 &&
    punt.lon >= -180 &&
    punt.lon <= 180
  );
}

/** De hemelsbrede afstand in kilometers (haversine). */
export function afstandKm(a: Coordinaat, b: Coordinaat): number {
  if (!geldigeCoordinaat(a) || !geldigeCoordinaat(b)) {
    throw new PostcodeFout("ongeldige_coordinaat", "De coördinaten liggen buiten de geldige grenzen.");
  }
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const lat1 = a.lat * rad;
  const lat2 = b.lat * rad;
  const h =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return 2 * AARDE_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** De benaderde wegafstand: hemelsbreed maal de omwegfactor. */
export function benaderdeWegKm(hemelsbreedKm: number, omwegfactor = STANDAARD_OMWEGFACTOR): number {
  if (!Number.isFinite(hemelsbreedKm) || hemelsbreedKm < 0) {
    throw new PostcodeFout("ongeldige_coordinaat", "De hemelsbrede afstand moet nul of groter zijn.");
  }
  if (!Number.isFinite(omwegfactor) || omwegfactor < 1 || omwegfactor > 3) {
    throw new PostcodeFout("ongeldige_filter", "De omwegfactor moet tussen 1,0 en 3,0 liggen.");
  }
  return hemelsbreedKm * omwegfactor;
}

/** Maakt een afstandsobject met dezelfde factor voor alle regels. */
export function maakAfstand(
  a: Coordinaat,
  b: Coordinaat,
  omwegfactor = STANDAARD_OMWEGFACTOR,
): Afstand {
  const hemelsbreedKm = afstandKm(a, b);
  return {
    hemelsbreedKm,
    wegKm: benaderdeWegKm(hemelsbreedKm, omwegfactor),
    omwegfactor,
    benaderd: true,
  };
}

/** Of een punt binnen de straal van een middelpunt ligt (inclusief de rand). */
export function ligtBinnenStraal(middelpunt: Coordinaat, punt: Coordinaat, straalKm: number): boolean {
  if (!Number.isFinite(straalKm) || straalKm < 0) {
    throw new PostcodeFout("ongeldige_filter", "De straal moet nul of groter zijn.");
  }
  return afstandKm(middelpunt, punt) <= straalKm;
}

/** De punten binnen de straal, met hun afstand, gesorteerd van dichtbij naar ver. */
export function puntenBinnenStraal<T extends { readonly coordinaat: Coordinaat }>(
  middelpunt: Coordinaat,
  punten: readonly T[],
  straalKm: number,
): Array<T & { readonly afstandKm: number }> {
  if (!Number.isFinite(straalKm) || straalKm < 0) {
    throw new PostcodeFout("ongeldige_filter", "De straal moet nul of groter zijn.");
  }
  return punten
    .map((punt) => ({ ...punt, afstandKm: afstandKm(middelpunt, punt.coordinaat) }))
    .filter((punt) => punt.afstandKm <= straalKm)
    .sort((a, b) => a.afstandKm - b.afstandKm);
}
