import { describe, expect, it } from "vitest";
import { PostcodeFout } from "./fouten.js";
import { eisPostcode, formatteerPostcode, normaliseerPostcode, postcodeSleutel, zelfdePostcode } from "./postcode.js";

describe("postcode", () => {
  it("leest PC6 en PC4 zonder iets te verzinnen", () => {
    const pc6 = normaliseerPostcode("3512 ab");
    expect(pc6).toEqual({
      ruw: "3512 ab",
      cijfers: "3512",
      letters: "AB",
      pc4: "3512",
      pc6: "3512AB",
      land: "NL",
    });
    expect(pc6 === null ? null : formatteerPostcode(pc6)).toBe("3512 AB");
    expect(pc6 && postcodeSleutel(pc6)).toBe("3512AB");

    const pc4 = normaliseerPostcode("3512");
    expect(pc4?.pc6).toBeNull();
    expect(pc4 && postcodeSleutel(pc4)).toBe("3512");
    expect(pc4 && formatteerPostcode(pc4)).toBe("3512");
  });

  it("weigert halve en ongeldige postcodes", () => {
    for (const waarde of ["", "0123 AB", "3512 A", "3512 ABC", "3512 AB extra", "ABCD EF", null, undefined]) {
      expect(normaliseerPostcode(waarde), String(waarde)).toBeNull();
      expect(() => eisPostcode(waarde)).toThrow(PostcodeFout);
    }
  });

  it("vergelijkt op PC6 en anders op PC4", () => {
    const a = eisPostcode("3512 AB");
    const b = eisPostcode("3512AB");
    const c = eisPostcode("3512 CD");
    const d = eisPostcode("3512");
    expect(zelfdePostcode(a, b)).toBe(true);
    expect(zelfdePostcode(a, c)).toBe(false);
    expect(zelfdePostcode(a, d)).toBe(false);
  });
});
