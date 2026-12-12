import type { Coordinaat } from "./afstand.js";
import { PostcodeFout } from "./fouten.js";

/** De afstand en reistijd van één route, zoals de routedienst ze teruggeeft. */
export interface RouteAfstand {
  /** De lengte van de route in meters. */
  readonly meters: number;
  /** De reistijd in seconden, of `null` als de dienst die niet geeft. */
  readonly seconden: number | null;
}

/**
 * Een dienst die de afstand via de weg bepaalt van één vertrekpunt naar een lijst bestemmingen.
 * Het resultaat heeft dezelfde volgorde en lengte als `naar`; `null` betekent dat de dienst geen
 * route vond (bijvoorbeeld een eiland zonder weg).
 */
export interface RouteBepaler {
  /** Korte naam voor meldingen, bijvoorbeeld "openrouteservice". */
  readonly naam: string;
  afstanden(van: Coordinaat, naar: readonly Coordinaat[], signaal?: AbortSignal): Promise<ReadonlyArray<RouteAfstand | null>>;
}

/**
 * Een dienst die de lijn van één route teruggeeft, om te tekenen. De lijst begint bij `van` en
 * eindigt bij `naar`. Los van {@link RouteBepaler}: een afstandsdienst hoeft geen lijnen te geven.
 */
export interface RouteLijnBepaler {
  readonly naam: string;
  lijn(van: Coordinaat, naar: Coordinaat, signaal?: AbortSignal): Promise<readonly Coordinaat[]>;
}

/** Het vervoermiddel van openrouteservice. */
export type OrsProfiel = "driving-car" | "cycling-regular" | "foot-walking";

export interface OpenrouteserviceRouterOpties {
  /**
   * Het adres van de matrixdienst zonder het pad `/v2/matrix/…`. In een browser is dit een route
   * in de eigen backend die de API-sleutel toevoegt (de sleutel komt nooit in de browser), zoals
   * `/api/route`. Op een server kan het `https://api.openrouteservice.org` zijn, met de sleutel
   * in `headers`.
   */
  readonly basisUrl: string;
  readonly profiel?: OrsProfiel;
  readonly fetch?: typeof fetch;
  readonly timeoutMs?: number;
  /**
   * Hoeveel bestemmingen per aanvraag. Openrouteservice begrenst de matrix per account; de
   * standaard van 50 is een behoudende keuze van deze bibliotheek, geen waarde van de dienst.
   */
  readonly bestemmingenPerAanvraag?: number;
  /** Extra kopregels, alleen voor gebruik op een server (bijvoorbeeld `Authorization`). */
  readonly headers?: Readonly<Record<string, string>>;
}

/**
 * Afstanden via de weg met de matrixdienst van openrouteservice (`POST /v2/matrix/{profiel}`).
 * Grote lijsten worden in delen gevraagd; één mislukt deel laat de hele vraag mislukken, zodat er
 * nooit stil een halve lijst terugkomt.
 */
export class OpenrouteserviceRouter implements RouteBepaler, RouteLijnBepaler {
  readonly naam = "openrouteservice";
  private readonly basisUrl: string;
  private readonly profiel: OrsProfiel;
  private readonly doe: typeof fetch;
  private readonly timeoutMs: number;
  private readonly perAanvraag: number;
  private readonly headers: Readonly<Record<string, string>>;

  constructor(opties: OpenrouteserviceRouterOpties) {
    if (typeof opties.basisUrl !== "string" || opties.basisUrl.trim() === "") {
      throw new PostcodeFout("ongeldige_filter", "Het adres van de routedienst ontbreekt.");
    }
    this.basisUrl = opties.basisUrl.replace(/\/+$/, "");
    this.profiel = opties.profiel ?? "driving-car";
    this.doe = opties.fetch ?? ((...a: Parameters<typeof fetch>) => globalThis.fetch(...a));
    this.timeoutMs = opties.timeoutMs ?? 20_000;
    const per = opties.bestemmingenPerAanvraag ?? 50;
    if (!Number.isInteger(per) || per < 1) {
      throw new PostcodeFout("ongeldige_filter", "Het aantal bestemmingen per aanvraag moet een positief geheel getal zijn.");
    }
    this.perAanvraag = per;
    this.headers = opties.headers ?? {};
  }

  async afstanden(van: Coordinaat, naar: readonly Coordinaat[], signaal?: AbortSignal): Promise<ReadonlyArray<RouteAfstand | null>> {
    const uit: Array<RouteAfstand | null> = [];
    for (let i = 0; i < naar.length; i += this.perAanvraag) {
      const deel = naar.slice(i, i + this.perAanvraag);
      uit.push(...(await this.vraagDeel(van, deel, signaal)));
    }
    return uit;
  }

  async lijn(van: Coordinaat, naar: Coordinaat, signaal?: AbortSignal): Promise<readonly Coordinaat[]> {
    const json = await this.post(
      `/v2/directions/${this.profiel}/geojson`,
      { coordinates: [[van.lon, van.lat], [naar.lon, naar.lat]] },
      signaal,
    );
    return leesLijn(json);
  }

  private async vraagDeel(van: Coordinaat, naar: readonly Coordinaat[], signaal?: AbortSignal): Promise<Array<RouteAfstand | null>> {
    const json = await this.post(
      `/v2/matrix/${this.profiel}`,
      {
        locations: [van, ...naar].map((p) => [p.lon, p.lat]),
        sources: [0],
        destinations: naar.map((_, i) => i + 1),
        metrics: ["distance", "duration"],
        units: "m",
      },
      signaal,
    );
    return leesMatrix(json, naar.length);
  }

  private async post(pad: string, body: unknown, signaal?: AbortSignal): Promise<unknown> {
    const afbreker = new AbortController();
    const timer = setTimeout(() => afbreker.abort(), this.timeoutMs);
    const afbreken = () => afbreker.abort();
    signaal?.addEventListener("abort", afbreken, { once: true });
    let antwoord: Response;
    try {
      antwoord = await this.doe(`${this.basisUrl}${pad}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json", ...this.headers },
        body: JSON.stringify(body),
        signal: afbreker.signal,
      });
    } catch {
      if (signaal?.aborted) throw new PostcodeFout("netwerk", "Het berekenen van de route is afgebroken.");
      throw new PostcodeFout("netwerk", "De routedienst is niet bereikbaar. Controleer de internetverbinding.");
    } finally {
      clearTimeout(timer);
      signaal?.removeEventListener("abort", afbreken);
    }
    if (!antwoord.ok) {
      throw new PostcodeFout("provider", `De routedienst gaf geen bruikbaar antwoord (${antwoord.status}).`);
    }
    try {
      return await antwoord.json();
    } catch {
      throw new PostcodeFout("provider", "De routedienst gaf geen leesbaar antwoord.");
    }
  }
}

function leesRij(json: unknown, sleutel: "distances" | "durations"): unknown[] | null {
  if (typeof json !== "object" || json === null) return null;
  const tabel = (json as Record<string, unknown>)[sleutel];
  if (!Array.isArray(tabel)) return null;
  const rij: unknown = tabel[0];
  return Array.isArray(rij) ? rij : null;
}

function getalOfNull(w: unknown): number | null {
  return typeof w === "number" && Number.isFinite(w) && w >= 0 ? w : null;
}

/** Leest de eerste rij van de matrix; een antwoord met de verkeerde vorm is een fout, geen lege lijst. */
export function leesMatrix(json: unknown, aantal: number): Array<RouteAfstand | null> {
  const afstanden = leesRij(json, "distances");
  if (afstanden === null || afstanden.length !== aantal) {
    throw new PostcodeFout("provider", "De routedienst gaf een antwoord met een onverwachte vorm.");
  }
  const duren = leesRij(json, "durations");
  return afstanden.map((w, i) => {
    const meters = getalOfNull(w);
    if (meters === null) return null;
    return { meters, seconden: duren === null ? null : getalOfNull(duren[i]) };
  });
}

/** Leest de lijn uit een GeoJSON-antwoord van `/v2/directions/{profiel}/geojson`. */
export function leesLijn(json: unknown): Coordinaat[] {
  const fout = () => new PostcodeFout("provider", "De routedienst gaf een antwoord met een onverwachte vorm.");
  if (typeof json !== "object" || json === null) throw fout();
  const features = (json as { features?: unknown }).features;
  const eerste: unknown = Array.isArray(features) ? features[0] : undefined;
  if (typeof eerste !== "object" || eerste === null) throw fout();
  const geometrie = (eerste as { geometry?: unknown }).geometry;
  const punten = typeof geometrie === "object" && geometrie !== null ? (geometrie as { coordinates?: unknown }).coordinates : undefined;
  if (!Array.isArray(punten) || punten.length < 2) throw fout();
  return punten.map((punt: unknown) => {
    if (!Array.isArray(punt) || typeof punt[0] !== "number" || typeof punt[1] !== "number" || !Number.isFinite(punt[0]) || !Number.isFinite(punt[1])) throw fout();
    return { lat: punt[1], lon: punt[0] };
  });
}
