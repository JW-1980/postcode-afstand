import { afstandKm, benaderdeWegKm, STANDAARD_OMWEGFACTOR, type Coordinaat } from "./afstand.js";
import { PostcodeFout } from "./fouten.js";
import type { RouteBepaler } from "./route.js";

/** Waar de afstand vandaan komt: de routedienst, of een schatting (hemelsbreed maal de omwegfactor). */
export type AfstandBron = "route" | "geschat";

export type MetRouteafstand<T> = T & {
  /** De afstand via de weg (bron `route`) of de geschatte wegafstand (bron `geschat`), in km. */
  readonly afstandKm: number;
  readonly hemelsbreedKm: number;
  /** De reistijd in seconden; alleen bij bron `route` en als de dienst haar geeft. */
  readonly reistijdSec: number | null;
};

export interface NabijUitkomst<T> {
  readonly punten: ReadonlyArray<MetRouteafstand<T>>;
  readonly bron: AfstandBron;
  /** Alleen bij bron `geschat`: de gebruikte omwegfactor. */
  readonly omwegfactor: number | null;
}

export interface BinnenRouteafstandOpties {
  /** Zonder router (of met `null`) wordt de afstand geschat en zegt de uitkomst dat. */
  readonly router?: RouteBepaler | null;
  readonly omwegfactor?: number;
  readonly signaal?: AbortSignal;
}

/**
 * De punten die via de weg binnen `maxKm` van `start` liggen, van dichtbij naar ver.
 *
 * 1. Voorselectie hemelsbreed: een route is nooit korter dan de hemelsbrede afstand, dus een punt
 *    dat hemelsbreed verder ligt dan `maxKm` valt nooit binnen de afstand en gaat niet naar de dienst.
 * 2. De routedienst bepaalt voor de overige punten de afstand via de weg; een punt zonder route valt
 *    weg. Faalt de dienst, dan faalt deze functie: er komt nooit stil een geschatte lijst terug.
 * 3. Zonder routedienst wordt de wegafstand geschat (hemelsbreed maal de omwegfactor) en is de bron
 *    `geschat`, zodat de interface dat kan zeggen.
 */
export async function binnenRouteafstand<T extends { readonly coordinaat: Coordinaat }>(
  start: Coordinaat,
  maxKm: number,
  punten: readonly T[],
  opties: BinnenRouteafstandOpties = {},
): Promise<NabijUitkomst<T>> {
  if (!Number.isFinite(maxKm) || maxKm <= 0) {
    throw new PostcodeFout("ongeldige_filter", "De maximale afstand moet groter dan nul zijn.");
  }
  const kandidaten = punten
    .map((punt) => ({ punt, hemelsbreedKm: afstandKm(start, punt.coordinaat) }))
    .filter((k) => k.hemelsbreedKm <= maxKm);

  const router = opties.router ?? null;
  if (router === null) {
    const factor = opties.omwegfactor ?? STANDAARD_OMWEGFACTOR;
    const uit = kandidaten
      .map((k) => ({ ...k.punt, hemelsbreedKm: k.hemelsbreedKm, afstandKm: benaderdeWegKm(k.hemelsbreedKm, factor), reistijdSec: null }))
      .filter((p) => p.afstandKm <= maxKm)
      .sort((a, b) => a.afstandKm - b.afstandKm);
    return { punten: uit, bron: "geschat", omwegfactor: factor };
  }

  if (kandidaten.length === 0) return { punten: [], bron: "route", omwegfactor: null };
  const routes = await router.afstanden(
    start,
    kandidaten.map((k) => k.punt.coordinaat),
    opties.signaal,
  );
  if (routes.length !== kandidaten.length) {
    throw new PostcodeFout("provider", "De routedienst gaf niet voor elk punt een antwoord.");
  }
  const uit: Array<MetRouteafstand<T>> = [];
  kandidaten.forEach((k, i) => {
    const route = routes[i];
    if (route === null || route === undefined) return;
    const km = route.meters / 1000;
    if (km <= maxKm) uit.push({ ...k.punt, hemelsbreedKm: k.hemelsbreedKm, afstandKm: km, reistijdSec: route.seconden });
  });
  uit.sort((a, b) => a.afstandKm - b.afstandKm);
  return { punten: uit, bron: "route", omwegfactor: null };
}
