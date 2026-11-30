import type { Coordinaat } from "./afstand.js";
import { PostcodeFout } from "./fouten.js";
import { formatteerPostcode, postcodeSleutel, type Postcode } from "./postcode.js";

/** Eén gevonden locatie, met de bron en een bewuste onnauwkeurigheid. */
export interface GeocodeUitkomst {
  readonly coordinaat: Coordinaat;
  readonly weergave: string;
  readonly bron: string;
  /** Grove indicatie van de nauwkeurigheid in kilometers; geen gemeten waarde. */
  readonly nauwkeurigheidKm: number;
}

/** Een adreszoekopdracht; losse velden mogen ontbreken. */
export interface AdresZoekopdracht {
  readonly adres: string;
  readonly postcode?: string;
  readonly plaats?: string;
}

/** De bron die postcodes en adressen omzet naar een punt. */
export interface Geocoder {
  zoekPostcode(postcode: Postcode): Promise<GeocodeUitkomst | null>;
  zoekAdres?(opdracht: AdresZoekopdracht): Promise<GeocodeUitkomst | null>;
}

export interface PdokGeocoderOpties {
  /** Standaard de publieke Locatieserver van PDOK. */
  readonly basisUrl?: string;
  readonly fetch?: typeof fetch;
  readonly timeoutMs?: number;
  readonly rows?: number;
}

/**
 * PDOK Locatieserver (BAG/Kadaster). De dienst is van de Nederlandse overheid en levert onder meer
 * postcode- en adrescentroïden. De klasse doet geen aanname over de gebruiker: de aanroeper kiest
 * de dienst, de time-out en de cache.
 */
export class PdokGeocoder implements Geocoder {
  private readonly basisUrl: string;
  private readonly doe: typeof fetch;
  private readonly timeoutMs: number;
  private readonly rows: number;
  private readonly cache = new Map<string, Promise<GeocodeUitkomst | null>>();

  constructor(opties: PdokGeocoderOpties = {}) {
    this.basisUrl = (opties.basisUrl ?? "https://api.pdok.nl/bzk/locatieserver/search/v3_1/free").replace(/\/+$/, "");
    this.doe = opties.fetch ?? ((...a: Parameters<typeof fetch>) => globalThis.fetch(...a));
    this.timeoutMs = opties.timeoutMs ?? 15_000;
    this.rows = Math.max(1, Math.min(10, opties.rows ?? 1));
  }

  zoekPostcode(postcode: Postcode): Promise<GeocodeUitkomst | null> {
    const sleutel = postcodeSleutel(postcode);
    return this.uitCache(`pc:${sleutel}`, async () => {
      const eerste = await this.vraag(formatteerPostcode(postcode), "postcode", postcode.letters === null ? 2 : 0.25);
      if (eerste !== null || postcode.letters === null) return eerste;
      // Een PC6 die niet als postcodevlak bestaat: probeer de PC4. De uitkomst blijft bewust
      // benaderd en de aanroeper ziet aan de nauwkeurigheid dat het grover is.
      return this.vraag(postcode.pc4, "postcode", 2);
    });
  }

  zoekAdres(opdracht: AdresZoekopdracht): Promise<GeocodeUitkomst | null> {
    const query = [opdracht.adres, opdracht.postcode, opdracht.plaats, "Nederland"]
      .filter((deel): deel is string => typeof deel === "string" && deel.trim() !== "")
      .join(" ");
    if (query.trim() === "") return Promise.resolve(null);
    const sleutel = `adres:${query.toLowerCase().replace(/\s+/g, " ").trim()}`;
    return this.uitCache(sleutel, () => this.vraag(query, "adres", 0.1));
  }

  /** Alleen voor tests en lange processen: de volgende aanvraag gaat weer naar PDOK. */
  wisCache(): void {
    this.cache.clear();
  }

  private uitCache(sleutel: string, laden: () => Promise<GeocodeUitkomst | null>): Promise<GeocodeUitkomst | null> {
    const bestaand = this.cache.get(sleutel);
    if (bestaand !== undefined) return bestaand;
    const belofte = laden().catch((fout: unknown) => {
      this.cache.delete(sleutel);
      throw fout;
    });
    this.cache.set(sleutel, belofte);
    return belofte;
  }

  private async vraag(query: string, type: "postcode" | "adres", nauwkeurigheidKm: number): Promise<GeocodeUitkomst | null> {
    const params = new URLSearchParams({
      q: query,
      fq: `type:${type}`,
      rows: String(this.rows),
      wt: "json",
      fl: "centroide_ll,weergavenaam,score,type",
    });
    const afbreker = new AbortController();
    const timer = setTimeout(() => afbreker.abort(), this.timeoutMs);
    let antwoord: Response;
    try {
      antwoord = await this.doe(`${this.basisUrl}?${params.toString()}`, {
        headers: { Accept: "application/json" },
        signal: afbreker.signal,
      });
    } catch {
      throw new PostcodeFout("netwerk", "PDOK is niet bereikbaar. Controleer de internetverbinding.");
    } finally {
      clearTimeout(timer);
    }
    if (!antwoord.ok) {
      throw new PostcodeFout("provider", `PDOK gaf geen bruikbaar antwoord (${antwoord.status}).`);
    }
    let body: unknown;
    try {
      body = await antwoord.json();
    } catch {
      throw new PostcodeFout("provider", "PDOK gaf geen leesbaar antwoord.");
    }
    const eerste = leesEersteDocument(body);
    if (eerste === null) return null;
    const coordinaat = puntUitWkt(eerste.centroide_ll);
    if (coordinaat === null) return null;
    return {
      coordinaat,
      weergave: typeof eerste.weergavenaam === "string" ? eerste.weergavenaam : query,
      bron: "PDOK Locatieserver (BAG/Kadaster)",
      nauwkeurigheidKm,
    };
  }
}

function leesEersteDocument(body: unknown): { centroide_ll?: unknown; weergavenaam?: unknown } | null {
  if (typeof body !== "object" || body === null) return null;
  const response = (body as { response?: unknown }).response;
  if (typeof response !== "object" || response === null) return null;
  const docs = (response as { docs?: unknown }).docs;
  if (!Array.isArray(docs) || docs.length === 0) return null;
  const eerste: unknown = docs[0];
  if (typeof eerste !== "object" || eerste === null) return null;
  return eerste as { centroide_ll?: unknown; weergavenaam?: unknown };
}

/** `POINT(5.1214 52.0907)` → coördinaten. */
function puntUitWkt(wkt: unknown): Coordinaat | null {
  if (typeof wkt !== "string") return null;
  const m = /^POINT\s*\(\s*(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s*\)$/i.exec(wkt.trim());
  if (!m) return null;
  const lon = Number(m[1]);
  const lat = Number(m[2]);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
    return null;
  }
  return { lat, lon };
}
