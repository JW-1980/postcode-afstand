import { afstandKm, type Coordinaat } from "./afstand.js";
import { PostcodeFout } from "./fouten.js";

/** Een gevonden voorziening of plaats uit OSM. */
export interface Plaats {
  /** Stabiele OSM-id, bijvoorbeeld `node/123` of `way/456`. */
  readonly id: string;
  readonly naam: string;
  readonly coordinaat: Coordinaat;
  /** Het eerste herkenbare OSM-soort (`shop`, `leisure`, `amenity`, `sport`, ...). */
  readonly soort: string;
  readonly tags: Readonly<Record<string, string>>;
  readonly bron: "OpenStreetMap";
}

export interface PlaatsFilter {
  /**
   * OSM-tags waaraan moet worden voldaan. Een array betekent: één van deze waarden.
   * Zonder tags doet de zoeker niets: een query over de hele wereld is geen nuttige vraag.
   */
  readonly tags: Readonly<Record<string, string | readonly string[]>>;
  /** Extra filter op de naam, hoofdletterongevoelig. */
  readonly naam?: string | RegExp;
  readonly max?: number;
}

/** De bron die plaatsen binnen een straal vindt. */
export interface PlaatsenZoeker {
  zoekInStraal(middelpunt: Coordinaat, straalKm: number, filter: PlaatsFilter): Promise<Plaats[]>;
}

export interface OverpassOpties {
  /** Standaard de publieke Overpass-endpoint; kies voor productie je eigen of een toegestane mirror. */
  readonly eindpunt?: string;
  readonly fetch?: typeof fetch;
  readonly timeoutMs?: number;
  readonly max?: number;
}

/**
 * OSM/Overpass: voorzieningen zoeken binnen een straal. De zoeker bouwt zelf de query uit een
 * kleine, gevalideerde tag-selectie; vrije tekst komt niet in de query. De uitkomst wordt lokaal
 * nog eens op afstand en naam gefilterd, zodat een ruimere Overpass-marge nooit meer teruggeeft
 * dan gevraagd.
 */
export class OverpassPlaatsenZoeker implements PlaatsenZoeker {
  private readonly eindpunt: string;
  private readonly doe: typeof fetch;
  private readonly timeoutMs: number;
  private readonly max: number;
  private readonly cache = new Map<string, Promise<Plaats[]>>();

  constructor(opties: OverpassOpties = {}) {
    this.eindpunt = opties.eindpunt ?? "https://overpass-api.de/api/interpreter";
    this.doe = opties.fetch ?? ((...a: Parameters<typeof fetch>) => globalThis.fetch(...a));
    this.timeoutMs = opties.timeoutMs ?? 30_000;
    this.max = Math.max(1, Math.min(500, opties.max ?? 100));
  }

  zoekInStraal(middelpunt: Coordinaat, straalKm: number, filter: PlaatsFilter): Promise<Plaats[]> {
    if (!Number.isFinite(straalKm) || straalKm <= 0 || straalKm > 50) {
      throw new PostcodeFout("ongeldige_filter", "De straal moet groter dan 0 en hoogstens 50 kilometer zijn.");
    }
    const query = bouwQuery(middelpunt, straalKm, filter);
    const sleutel = query;
    const bestaand = this.cache.get(sleutel);
    if (bestaand !== undefined) return bestaand;
    const belofte = this.vraag(query)
      .then((plaatsen) => filterPlaatsen(plaatsen, middelpunt, straalKm, filter))
      .catch((fout: unknown) => {
        this.cache.delete(sleutel);
        throw fout;
      });
    this.cache.set(sleutel, belofte);
    return belofte;
  }

  /** Alleen voor tests en lange processen. */
  wisCache(): void {
    this.cache.clear();
  }

  private async vraag(query: string): Promise<Plaats[]> {
    const afbreker = new AbortController();
    const timer = setTimeout(() => afbreker.abort(), this.timeoutMs);
    let antwoord: Response;
    try {
      antwoord = await this.doe(this.eindpunt, {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
        },
        body: new URLSearchParams({ data: query }).toString(),
        signal: afbreker.signal,
      });
    } catch {
      throw new PostcodeFout("netwerk", "OpenStreetMap/Overpass is niet bereikbaar.");
    } finally {
      clearTimeout(timer);
    }
    if (!antwoord.ok) {
      throw new PostcodeFout("provider", `Overpass gaf geen bruikbaar antwoord (${antwoord.status}).`);
    }
    let body: unknown;
    try {
      body = await antwoord.json();
    } catch {
      throw new PostcodeFout("provider", "Overpass gaf geen leesbaar antwoord.");
    }
    return leesPlaatsen(body);
  }
}

function bouwQuery(middelpunt: Coordinaat, straalKm: number, filter: PlaatsFilter): string {
  if (
    !Number.isFinite(middelpunt.lat) ||
    !Number.isFinite(middelpunt.lon) ||
    middelpunt.lat < -90 ||
    middelpunt.lat > 90 ||
    middelpunt.lon < -180 ||
    middelpunt.lon > 180
  ) {
    throw new PostcodeFout("ongeldige_coordinaat", "Het middelpunt ligt buiten de geldige grenzen.");
  }
  const marge = Math.round(straalKm * 1000);
  const regels: string[] = [];
  for (const [sleutel, waarde] of Object.entries(filter.tags)) {
    if (!/^[A-Za-z0-9_:]+$/.test(sleutel)) {
      throw new PostcodeFout("ongeldige_filter", `De OSM-tagsleutel "${sleutel}" is ongeldig.`);
    }
    const waarden = Array.isArray(waarde) ? waarde : [waarde];
    if (waarden.length === 0) continue;
    for (const waardeEen of waarden) {
      if (typeof waardeEen !== "string" || waardeEen === "" || waardeEen.length > 100) {
        throw new PostcodeFout("ongeldige_filter", `De waarde voor OSM-tag "${sleutel}" is ongeldig.`);
      }
      regels.push(`nwr["${sleutel}"="${escapeer(waardeEen)}"](around:${marge},${middelpunt.lat},${middelpunt.lon});`);
    }
  }
  if (regels.length === 0) {
    throw new PostcodeFout("ongeldige_filter", "Geef minstens één OSM-tag om binnen een straal te zoeken.");
  }
  return `[out:json][timeout:25];\n(\n${regels.join("\n")}\n);\nout center tags 500;`;
}

function escapeer(waarde: string): string {
  return waarde.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

function filterPlaatsen(
  plaatsen: readonly Plaats[],
  middelpunt: Coordinaat,
  straalKm: number,
  filter: PlaatsFilter,
): Plaats[] {
  const max = Math.max(1, Math.min(500, filter.max ?? 100));
  const naam = filter.naam;
  return plaatsen
    .map((plaats) => ({ plaats, afstand: afstandKm(middelpunt, plaats.coordinaat) }))
    .filter(({ plaats, afstand }) => afstand <= straalKm && voldoetAanNaam(plaats, naam))
    .sort((a, b) => a.afstand - b.afstand)
    .slice(0, max)
    .map(({ plaats }) => plaats);
}

function voldoetAanNaam(plaats: Plaats, naam: string | RegExp | undefined): boolean {
  if (naam === undefined) return true;
  if (typeof naam === "string") return plaats.naam.toLowerCase().includes(naam.toLowerCase());
  return naam.test(plaats.naam);
}

function leesPlaatsen(body: unknown): Plaats[] {
  if (typeof body !== "object" || body === null) return [];
  const elementen = (body as { elements?: unknown }).elements;
  if (!Array.isArray(elementen)) return [];
  const uit: Plaats[] = [];
  for (const element of elementen) {
    if (typeof element !== "object" || element === null) continue;
    const e = element as { type?: unknown; id?: unknown; lat?: unknown; lon?: unknown; center?: unknown; tags?: unknown };
    const type = typeof e.type === "string" ? e.type : "node";
    const idNummer = typeof e.id === "number" || typeof e.id === "string" ? String(e.id) : null;
    const tags = leesTags(e.tags);
    const coordinaat = leesPunt(e);
    if (idNummer === null || tags === null || coordinaat === null) continue;
    const naam = tags.name ?? tags["name:nl"] ?? "";
    if (naam.trim() === "") continue;
    uit.push({
      id: `${type}/${idNummer}`,
      naam,
      coordinaat,
      soort: tags.shop ?? tags.leisure ?? tags.amenity ?? tags.sport ?? type,
      tags,
      bron: "OpenStreetMap",
    });
  }
  return uit;
}

function leesPunt(element: { lat?: unknown; lon?: unknown; center?: unknown }): Coordinaat | null {
  if (typeof element.lat === "number" && typeof element.lon === "number") {
    return geldigPunt(element.lat, element.lon);
  }
  if (typeof element.center === "object" && element.center !== null) {
    const c = element.center as { lat?: unknown; lon?: unknown };
    if (typeof c.lat === "number" && typeof c.lon === "number") return geldigPunt(c.lat, c.lon);
  }
  return null;
}

function geldigPunt(lat: number, lon: number): Coordinaat | null {
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
    return null;
  }
  return { lat, lon };
}

function leesTags(tags: unknown): Record<string, string> | null {
  if (typeof tags !== "object" || tags === null) return null;
  const uit: Record<string, string> = {};
  for (const [sleutel, waarde] of Object.entries(tags)) {
    if (typeof waarde === "string") uit[sleutel] = waarde;
  }
  return uit;
}
