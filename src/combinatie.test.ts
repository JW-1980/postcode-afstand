import { describe, expect, it } from "vitest";
import type { Coordinaat } from "./afstand.js";
import { PostcodeAfstand } from "./combinatie.js";
import { PostcodeFout } from "./fouten.js";
import type { Geocoder } from "./pdok.js";
import type { Plaats, PlaatsenZoeker } from "./overpass.js";
import type { Postcode } from "./postcode.js";

const punten: Record<string, Coordinaat> = {
  "3512AB": { lat: 52.0907, lon: 5.1214 },
  "3512CD": { lat: 52.09, lon: 5.13 },
  "1012JS": { lat: 52.3676, lon: 4.9041 },
};

const geocoder: Geocoder = {
  async zoekPostcode(postcode: Postcode) {
    const coordinaat = punten[postcode.pc6 ?? postcode.pc4];
    if (!coordinaat) return null;
    return {
      coordinaat,
      weergave: postcode.pc6 ?? postcode.pc4,
      bron: "test",
      nauwkeurigheidKm: 0.25,
    };
  },
};

const plaatsenZoeker: PlaatsenZoeker = {
  async zoekInStraal(): Promise<Plaats[]> {
    return [
      {
        id: "node/1",
        naam: "Super Dichtbij",
        coordinaat: { lat: 52.091, lon: 5.122 },
        soort: "supermarket",
        tags: { shop: "supermarket", name: "Super Dichtbij" },
        bron: "OpenStreetMap",
      },
      {
        id: "node/2",
        naam: "Super Ver",
        coordinaat: { lat: 52.4, lon: 5.4 },
        soort: "supermarket",
        tags: { shop: "supermarket", name: "Super Ver" },
        bron: "OpenStreetMap",
      },
    ];
  },
};

describe("PostcodeAfstand", () => {
  it("berekent de afstand tussen postcodes", async () => {
    const geo = new PostcodeAfstand({ geocoder });
    const afstand = await geo.afstand("3512 AB", "1012 JS");
    expect(afstand.hemelsbreedKm).toBeGreaterThan(30);
    expect(afstand.wegKm).toBeGreaterThan(afstand.hemelsbreedKm);
    expect(afstand.van.postcode.pc6).toBe("3512AB");
    expect(afstand.naar.postcode.pc6).toBe("1012JS");
  });

  it("houdt alleen kandidaten binnen de straal over", async () => {
    const geo = new PostcodeAfstand({ geocoder });
    const binnen = await geo.binnenStraal("3512 AB", ["3512 CD", "1012 JS"], 5);
    expect(binnen).toHaveLength(1);
    expect(binnen[0]?.naar.postcode.pc6).toBe("3512CD");
  });

  it("voegt afstand toe aan voorzieningen en sorteert", async () => {
    const geo = new PostcodeAfstand({ geocoder, plaatsenZoeker });
    const winkels = await geo.plaatsenInStraal("3512 AB", 2, { tags: { shop: "supermarket" } });
    expect(winkels).toHaveLength(1);
    expect(winkels[0]?.naam).toBe("Super Dichtbij");
    expect(winkels[0]?.afstandKm).toBeLessThan(1);
  });

  it("meldt een onbekende postcode eerlijk", async () => {
    const geo = new PostcodeAfstand({ geocoder });
    await expect(geo.eisLocatie("9999 ZZ")).rejects.toBeInstanceOf(PostcodeFout);
  });
});
