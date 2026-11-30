import { describe, expect, it, vi } from "vitest";
import { PostcodeFout } from "./fouten.js";
import { OverpassPlaatsenZoeker } from "./overpass.js";

const centrum = { lat: 52.0907, lon: 5.1214 };

function antwoord(elementen: unknown[]): Response {
  return new Response(JSON.stringify({ elements: elementen }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

describe("OverpassPlaatsenZoeker", () => {
  it("bouwt een veilige query en filtert op straal en naam", async () => {
    const doe = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      expect(String(init?.body)).toContain("nwr%5B%22shop%22%3D%22supermarket%22%5D");
      expect(String(init?.body)).toContain("around%3A2000");
      return antwoord([
        {
          type: "node",
          id: 1,
          lat: 52.091,
          lon: 5.122,
          tags: { shop: "supermarket", name: "Super Dichtbij" },
        },
        {
          type: "way",
          id: 2,
          center: { lat: 52.2, lon: 5.3 },
          tags: { shop: "supermarket", name: "Super Ver" },
        },
        {
          type: "node",
          id: 3,
          lat: 52.091,
          lon: 5.122,
          tags: { shop: "bakery", name: "Geen supermarkt" },
        },
      ]);
    }) as unknown as typeof fetch;
    const zoeker = new OverpassPlaatsenZoeker({ fetch: doe });
    const plaatsen = await zoeker.zoekInStraal(centrum, 2, {
      tags: { shop: "supermarket" },
      naam: "dichtbij",
    });
    expect(plaatsen).toHaveLength(1);
    expect(plaatsen[0]?.naam).toBe("Super Dichtbij");
    expect(plaatsen[0]?.id).toBe("node/1");
    expect(plaatsen[0]?.bron).toBe("OpenStreetMap");
  });

  it("cachet dezelfde vraag en weigert een lege of gevaarlijke tag", async () => {
    const doe = vi.fn(async () => antwoord([])) as unknown as typeof fetch;
    const zoeker = new OverpassPlaatsenZoeker({ fetch: doe });
    await zoeker.zoekInStraal(centrum, 1, { tags: { leisure: "fitness_centre" } });
    await zoeker.zoekInStraal(centrum, 1, { tags: { leisure: "fitness_centre" } });
    expect(doe).toHaveBeenCalledTimes(1);
    expect(() => zoeker.zoekInStraal(centrum, 1, { tags: {} })).toThrow(PostcodeFout);
    expect(() => zoeker.zoekInStraal(centrum, 1, { tags: { 'shop"]; malicious': "x" } })).toThrow(PostcodeFout);
  });

  it("leest een leeg antwoord als geen plaatsen", async () => {
    const doe = vi.fn(async () => antwoord([])) as unknown as typeof fetch;
    const zoeker = new OverpassPlaatsenZoeker({ fetch: doe });
    await expect(zoeker.zoekInStraal(centrum, 5, { tags: { amenity: "cafe" } })).resolves.toEqual([]);
  });
});
