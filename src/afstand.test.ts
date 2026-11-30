import { describe, expect, it } from "vitest";
import {
  afstandKm,
  benaderdeWegKm,
  ligtBinnenStraal,
  maakAfstand,
  puntenBinnenStraal,
  STANDAARD_OMWEGFACTOR,
} from "./afstand.js";
import { PostcodeFout } from "./fouten.js";

const utrecht = { lat: 52.0907, lon: 5.1214 };
const amsterdam = { lat: 52.3676, lon: 4.9041 };
const zeist = { lat: 52.09, lon: 5.2333 };

describe("afstand", () => {
  it("berekent de hemelsbrede afstand en de benaderde wegafstand", () => {
    const hemelsbreed = afstandKm(utrecht, amsterdam);
    expect(hemelsbreed).toBeGreaterThan(30);
    expect(hemelsbreed).toBeLessThan(40);
    expect(benaderdeWegKm(hemelsbreed)).toBeCloseTo(hemelsbreed * STANDAARD_OMWEGFACTOR, 8);
    const afstand = maakAfstand(utrecht, amsterdam, 1.4);
    expect(afstand.wegKm).toBeCloseTo(afstand.hemelsbreedKm * 1.4, 8);
    expect(afstand.benaderd).toBe(true);
  });

  it("filtert en sorteert punten binnen een straal", () => {
    const punten = [
      { id: "amsterdam", coordinaat: amsterdam },
      { id: "zeist", coordinaat: zeist },
    ];
    const binnen = puntenBinnenStraal(utrecht, punten, 10);
    expect(binnen.map((p) => p.id)).toEqual(["zeist"]);
    expect(binnen[0]?.afstandKm).toBeLessThan(10);
    expect(ligtBinnenStraal(utrecht, zeist, 10)).toBe(true);
    expect(ligtBinnenStraal(utrecht, amsterdam, 10)).toBe(false);
  });

  it("weigert ongeldige coördinaten, stralen en factoren", () => {
    expect(() => afstandKm({ lat: 100, lon: 5 }, utrecht)).toThrow(PostcodeFout);
    expect(() => benaderdeWegKm(-1)).toThrow(PostcodeFout);
    expect(() => benaderdeWegKm(5, 4)).toThrow(PostcodeFout);
    expect(() => puntenBinnenStraal(utrecht, [], -1)).toThrow(PostcodeFout);
  });
});
