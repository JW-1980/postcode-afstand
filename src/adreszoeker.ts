import type { Coordinaat } from "./afstand.js";
import { PostcodeFout } from "./fouten.js";

/** Het soort gevonden locatie. `postcode` is een postcodevlak (PC6), geen adres. */
export type AdresSoort = "adres" | "postcode";

/** Eén suggestie tijdens het typen; nog zonder coördinaten. */
export interface AdresSuggestie {
  readonly id: string;
  readonly weergave: string;
  readonly soort: AdresSoort;
}

/** Een gekozen adres of postcode met het punt. */
export interface GekozenAdres {
  readonly id: string;
  readonly weergave: string;
  readonly soort: AdresSoort;
  readonly coordinaat: Coordinaat;
  readonly bron: string;
  /** Grove indicatie van de nauwkeurigheid in km; geen gemeten waarde. */
  readonly nauwkeurigheidKm: number;
}

/** De bron achter het adres-zoekveld. PDOK is de standaard; een eigen bron kan dezelfde vorm hebben. */
export interface AdresZoeker {
  suggesties(tekst: string, signaal?: AbortSignal): Promise<readonly AdresSuggestie[]>;
  details(id: string, signaal?: AbortSignal): Promise<GekozenAdres | null>;
}

export interface PdokAdresZoekerOpties {
  /** Standaard de publieke Locatieserver van PDOK (zonder `/suggest` of `/lookup`). */
  readonly basisUrl?: string;
  readonly fetch?: typeof fetch;
  readonly timeoutMs?: number;
  /** Hoeveel suggesties; 1 tot 10, standaard 6. */
  readonly aantal?: number;
}

const NAUWKEURIGHEID: Record<AdresSoort, number> = { adres: 0.1, postcode: 0.25 };

/** Suggesties en details via de PDOK Locatieserver (BAG/Kadaster): `/suggest` en `/lookup`. */
export class PdokAdresZoeker implements AdresZoeker {
  private readonly basisUrl: string;
  private readonly doe: typeof fetch;
  private readonly timeoutMs: number;
  private readonly aantal: number;

  constructor(opties: PdokAdresZoekerOpties = {}) {
    this.basisUrl = (opties.basisUrl ?? "https://api.pdok.nl/bzk/locatieserver/search/v3_1").replace(/\/+$/, "");
    this.doe = opties.fetch ?? ((...a: Parameters<typeof fetch>) => globalThis.fetch(...a));
    this.timeoutMs = opties.timeoutMs ?? 10_000;
    this.aantal = Math.max(1, Math.min(10, opties.aantal ?? 6));
  }

  async suggesties(tekst: string, signaal?: AbortSignal): Promise<readonly AdresSuggestie[]> {
    const q = tekst.trim();
    if (q.length < 2) return [];
    const json = await this.vraag(
      "suggest",
      new URLSearchParams({ q, fq: "type:(adres OR postcode)", rows: String(this.aantal), fl: "id,weergavenaam,type" }),
      signaal,
    );
    return leesDocs(json).flatMap((doc) => {
      const soort = leesSoort(doc.type);
      if (soort === null || typeof doc.id !== "string" || typeof doc.weergavenaam !== "string") return [];
      return [{ id: doc.id, weergave: doc.weergavenaam, soort }];
    });
  }

  async details(id: string, signaal?: AbortSignal): Promise<GekozenAdres | null> {
    if (id.trim() === "") return null;
    const json = await this.vraag("lookup", new URLSearchParams({ id, fl: "id,weergavenaam,type,centroide_ll" }), signaal);
    const doc = leesDocs(json)[0];
    if (doc === undefined) return null;
    const soort = leesSoort(doc.type);
    const coordinaat = puntUitWkt(doc.centroide_ll);
    if (soort === null || coordinaat === null || typeof doc.weergavenaam !== "string") return null;
    return {
      id,
      weergave: doc.weergavenaam,
      soort,
      coordinaat,
      bron: "PDOK Locatieserver (BAG/Kadaster)",
      nauwkeurigheidKm: NAUWKEURIGHEID[soort],
    };
  }

  private async vraag(pad: "suggest" | "lookup", params: URLSearchParams, signaal?: AbortSignal): Promise<unknown> {
    params.set("wt", "json");
    const afbreker = new AbortController();
    const timer = setTimeout(() => afbreker.abort(), this.timeoutMs);
    const afbreken = () => afbreker.abort();
    signaal?.addEventListener("abort", afbreken, { once: true });
    let antwoord: Response;
    try {
      antwoord = await this.doe(`${this.basisUrl}/${pad}?${params.toString()}`, {
        headers: { Accept: "application/json" },
        signal: afbreker.signal,
      });
    } catch {
      if (signaal?.aborted) throw new PostcodeFout("netwerk", "Het zoeken is afgebroken.");
      throw new PostcodeFout("netwerk", "PDOK is niet bereikbaar. Controleer de internetverbinding.");
    } finally {
      clearTimeout(timer);
      signaal?.removeEventListener("abort", afbreken);
    }
    if (!antwoord.ok) throw new PostcodeFout("provider", `PDOK gaf geen bruikbaar antwoord (${antwoord.status}).`);
    try {
      return await antwoord.json();
    } catch {
      throw new PostcodeFout("provider", "PDOK gaf geen leesbaar antwoord.");
    }
  }
}

interface PdokDoc {
  id?: unknown;
  weergavenaam?: unknown;
  type?: unknown;
  centroide_ll?: unknown;
}

function leesDocs(body: unknown): PdokDoc[] {
  if (typeof body !== "object" || body === null) return [];
  const response = (body as { response?: unknown }).response;
  if (typeof response !== "object" || response === null) return [];
  const docs = (response as { docs?: unknown }).docs;
  if (!Array.isArray(docs)) return [];
  return docs.filter((d): d is PdokDoc => typeof d === "object" && d !== null);
}

function leesSoort(type: unknown): AdresSoort | null {
  return type === "adres" || type === "postcode" ? type : null;
}

function puntUitWkt(wkt: unknown): Coordinaat | null {
  if (typeof wkt !== "string") return null;
  const m = /^POINT\s*\(\s*(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s*\)$/i.exec(wkt.trim());
  if (!m) return null;
  const lon = Number(m[1]);
  const lat = Number(m[2]);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;
  return { lat, lon };
}
