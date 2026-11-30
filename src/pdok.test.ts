import { describe, expect, it, vi } from "vitest";
import { PostcodeFout } from "./fouten.js";
import { PdokGeocoder } from "./pdok.js";
import { eisPostcode } from "./postcode.js";

function antwoord(docs: unknown[]): Response {
  return new Response(JSON.stringify({ response: { docs } }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

describe("PdokGeocoder", () => {
  it("leest het postcodecentroïde en cachet de aanvraag", async () => {
    const doe = vi.fn(async () =>
      antwoord([{ centroide_ll: "POINT(5.1214 52.0907)", weergavenaam: "3512 AB" }]),
    ) as unknown as typeof fetch;
    const geocoder = new PdokGeocoder({ fetch: doe });
    const eerste = await geocoder.zoekPostcode(eisPostcode("3512 AB"));
    expect(eerste?.coordinaat.lat).toBeCloseTo(52.0907);
    expect(eerste?.coordinaat.lon).toBeCloseTo(5.1214);
    expect(eerste?.bron).toContain("PDOK");
    const tweede = await geocoder.zoekPostcode(eisPostcode("3512 AB"));
    expect(tweede).toBe(eerste);
    expect(doe).toHaveBeenCalledTimes(1);
  });

  it("valt bij een onbekende PC6 terug op de PC4", async () => {
    let aanroepen = 0;
    const doe = vi.fn(async () => {
      aanroepen += 1;
      return aanroepen === 1
        ? antwoord([])
        : antwoord([{ centroide_ll: "POINT(5.1214 52.0907)", weergavenaam: "3512" }]);
    }) as unknown as typeof fetch;
    const geocoder = new PdokGeocoder({ fetch: doe });
    const uitkomst = await geocoder.zoekPostcode(eisPostcode("3512 AB"));
    expect(uitkomst?.coordinaat.lat).toBeCloseTo(52.0907);
    expect(doe).toHaveBeenCalledTimes(2);
  });

  it("geeft een Nederlandse fout bij een providerfout", async () => {
    const doe = vi.fn(async () => new Response("kapot", { status: 500 })) as unknown as typeof fetch;
    const geocoder = new PdokGeocoder({ fetch: doe });
    await expect(geocoder.zoekPostcode(eisPostcode("3512 AB"))).rejects.toBeInstanceOf(PostcodeFout);
  });
});
