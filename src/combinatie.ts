import { maakAfstand, puntenBinnenStraal, type Afstand, type Coordinaat } from "./afstand.js";
import { PostcodeFout } from "./fouten.js";
import type { Plaats, PlaatsFilter, PlaatsenZoeker } from "./overpass.js";
import type { Geocoder } from "./pdok.js";
import { eisPostcode, postcodeSleutel, type Postcode } from "./postcode.js";

/** Een postcode met het gevonden punt en de bron. */
export interface PostcodeLocatie {
  readonly postcode: Postcode;
  readonly coordinaat: Coordinaat;
  readonly weergave: string;
  readonly bron: string;
  readonly nauwkeurigheidKm: number;
}

export interface AfstandMetPostcodes extends Afstand {
  readonly van: PostcodeLocatie;
  readonly naar: PostcodeLocatie;
}

export interface PostcodeAfstandOpties {
  readonly geocoder: Geocoder;
  /** Nodig voor {@link PostcodeAfstand.plaatsenInStraal}; zonder deze bron werkt alleen postcodes. */
  readonly plaatsenZoeker?: PlaatsenZoeker;
  /** Hemelsbreed maal deze factor; standaard 1,3. */
  readonly omwegfactor?: number;
}

/**
 * De gebruiksvriendelijke laag: postcodes of adressen omzetten naar een punt, onderling vergelijken
 * en binnen een straal zoeken. De klasse cachet per postcode, zodat een dagplanning niet voor elk
 * bezoek opnieuw dezelfde postcode opvraagt.
 */
export class PostcodeAfstand {
  private readonly geocoder: Geocoder;
  private readonly plaatsenZoeker: PlaatsenZoeker | null;
  private readonly omwegfactor: number;
  private readonly cache = new Map<string, Promise<PostcodeLocatie | null>>();

  constructor(opties: PostcodeAfstandOpties) {
    this.geocoder = opties.geocoder;
    this.plaatsenZoeker = opties.plaatsenZoeker ?? null;
    this.omwegfactor = opties.omwegfactor ?? 1.3;
    if (!Number.isFinite(this.omwegfactor) || this.omwegfactor < 1 || this.omwegfactor > 3) {
      throw new PostcodeFout("ongeldige_filter", "De omwegfactor moet tussen 1,0 en 3,0 liggen.");
    }
  }

  /** De locatie van een postcode, of `null` als de gekozen bron haar niet kent. */
  locatie(postcodeLike: string | Postcode): Promise<PostcodeLocatie | null> {
    const postcode = typeof postcodeLike === "string" ? eisPostcode(postcodeLike) : postcodeLike;
    const sleutel = postcodeSleutel(postcode);
    const bestaand = this.cache.get(sleutel);
    if (bestaand !== undefined) return bestaand;
    const belofte = this.geocoder
      .zoekPostcode(postcode)
      .then((uitkomst) => {
        if (uitkomst === null) return null;
        return {
          postcode,
          coordinaat: uitkomst.coordinaat,
          weergave: uitkomst.weergave,
          bron: uitkomst.bron,
          nauwkeurigheidKm: uitkomst.nauwkeurigheidKm,
        };
      })
      .catch((fout: unknown) => {
        this.cache.delete(sleutel);
        throw fout;
      });
    this.cache.set(sleutel, belofte);
    return belofte;
  }

  /** Als {@link locatie}, maar een onbekende postcode is een fout. */
  async eisLocatie(postcodeLike: string | Postcode): Promise<PostcodeLocatie> {
    const locatie = await this.locatie(postcodeLike);
    if (locatie === null) {
      const postcode = typeof postcodeLike === "string" ? postcodeLike : postcodeLike.pc6 ?? postcodeLike.pc4;
      throw new PostcodeFout("geen_locatie", `Voor postcode ${postcode} is geen locatie gevonden.`);
    }
    return locatie;
  }

  /** De benaderde afstand tussen twee postcodes. */
  async afstand(van: string | Postcode, naar: string | Postcode): Promise<AfstandMetPostcodes> {
    const [vanLocatie, naarLocatie] = await Promise.all([this.eisLocatie(van), this.eisLocatie(naar)]);
    return {
      ...maakAfstand(vanLocatie.coordinaat, naarLocatie.coordinaat, this.omwegfactor),
      van: vanLocatie,
      naar: naarLocatie,
    };
  }

  /** Meerdere afstanden vanaf één postcode; onbekende bestemmingen worden overgeslagen. */
  async afstanden(van: string | Postcode, naar: readonly string[]): Promise<AfstandMetPostcodes[]> {
    const vanLocatie = await this.eisLocatie(van);
    const uit: AfstandMetPostcodes[] = [];
    for (const bestemming of naar) {
      const naarLocatie = await this.locatie(bestemming);
      if (naarLocatie === null) continue;
      uit.push({
        ...maakAfstand(vanLocatie.coordinaat, naarLocatie.coordinaat, this.omwegfactor),
        van: vanLocatie,
        naar: naarLocatie,
      });
    }
    return uit.sort((a, b) => a.wegKm - b.wegKm);
  }

  /** De postcodes uit de lijst die binnen de straal liggen, dichtbij eerst. */
  async binnenStraal(
    van: string | Postcode,
    kandidaten: readonly string[],
    straalKm: number,
  ): Promise<Array<AfstandMetPostcodes & { readonly afstandKm: number }>> {
    const vanLocatie = await this.eisLocatie(van);
    const gevonden: Array<AfstandMetPostcodes & { readonly afstandKm: number }> = [];
    for (const kandidaat of kandidaten) {
      const locatie = await this.locatie(kandidaat);
      if (locatie === null) continue;
      const afstand = maakAfstand(vanLocatie.coordinaat, locatie.coordinaat, this.omwegfactor);
      if (afstand.hemelsbreedKm <= straalKm) {
        gevonden.push({ ...afstand, van: vanLocatie, naar: locatie, afstandKm: afstand.hemelsbreedKm });
      }
    }
    return gevonden.sort((a, b) => a.afstandKm - b.afstandKm);
  }

  /**
   * Voorzieningen (supermarkten, sportscholen, personal trainers, ...) binnen een straal van een
   * postcode. De zoeker levert de plaatsen; deze laag voegt de afstand toe en sorteert.
   */
  async plaatsenInStraal(
    van: string | Postcode,
    straalKm: number,
    filter: PlaatsFilter,
  ): Promise<Array<Plaats & { readonly afstandKm: number }>> {
    if (this.plaatsenZoeker === null) {
      throw new PostcodeFout("provider", "Er is geen plaatsenzoeker ingesteld (bijvoorbeeld Overpass).");
    }
    const vanLocatie = await this.eisLocatie(van);
    const plaatsen = await this.plaatsenZoeker.zoekInStraal(vanLocatie.coordinaat, straalKm, filter);
    return puntenBinnenStraal(vanLocatie.coordinaat, plaatsen, straalKm).map((plaats) => ({
      ...plaats,
      afstandKm: plaats.afstandKm,
    }));
  }

  wisCache(): void {
    this.cache.clear();
  }
}
