import { leesLijn, leesMatrix, OpenrouteserviceRouter } from "./route.js";
import { PostcodeFout } from "./fouten.js";

const START = { lat: 52.0933, lon: 5.1204 };
const A = { lat: 52.0929, lon: 5.1176 };
const B = { lat: 52.0961, lon: 5.1355 };
const C = { lat: 52.1153, lon: 5.1155 };

function antwoord(json: unknown, status = 200): Response {
  return new Response(JSON.stringify(json), { status, headers: { "Content-Type": "application/json" } });
}

describe("OpenrouteserviceRouter", () => {
  it("stuurt één vertrekpunt en de bestemmingen als lon,lat en leest meters en seconden", async () => {
    const verzoeken: Array<{ url: string; init: RequestInit | undefined }> = [];
    const router = new OpenrouteserviceRouter({
      basisUrl: "/api/route/",
      fetch: async (url, init) => {
        verzoeken.push({ url: String(url), init });
        return antwoord({ distances: [[600, 1300]], durations: [[120, 240]] });
      },
    });
    const uit = await router.afstanden(START, [A, B]);
    expect(uit).toEqual([
      { meters: 600, seconden: 120 },
      { meters: 1300, seconden: 240 },
    ]);
    expect(verzoeken).toHaveLength(1);
    expect(verzoeken[0]?.url).toBe("/api/route/v2/matrix/driving-car");
    const body = JSON.parse(String(verzoeken[0]?.init?.body));
    expect(body.locations).toEqual([
      [START.lon, START.lat],
      [A.lon, A.lat],
      [B.lon, B.lat],
    ]);
    expect(body.sources).toEqual([0]);
    expect(body.destinations).toEqual([1, 2]);
  });

  it("vraagt grote lijsten in delen en houdt de volgorde", async () => {
    const aantallen: number[] = [];
    const router = new OpenrouteserviceRouter({
      basisUrl: "/api/route",
      bestemmingenPerAanvraag: 2,
      fetch: async (_url, init) => {
        const body = JSON.parse(String(init?.body));
        const n = body.destinations.length as number;
        aantallen.push(n);
        const eerste = body.locations[1][1] as number;
        return antwoord({ distances: [Array.from({ length: n }, (_, i) => Math.round(eerste * 10) + i)] });
      },
    });
    const uit = await router.afstanden(START, [A, B, C]);
    expect(aantallen).toEqual([2, 1]);
    expect(uit.map((r) => r?.meters)).toEqual([Math.round(A.lat * 10), Math.round(A.lat * 10) + 1, Math.round(C.lat * 10)]);
    expect(uit.every((r) => r?.seconden === null)).toBe(true);
  });

  it("geeft null voor een bestemming zonder route", async () => {
    const router = new OpenrouteserviceRouter({ basisUrl: "/r", fetch: async () => antwoord({ distances: [[null, 900]] }) });
    expect(await router.afstanden(START, [A, B])).toEqual([null, { meters: 900, seconden: null }]);
  });

  it("faalt met een Nederlandse melding bij een foutstatus, een netwerkfout of een vreemd antwoord", async () => {
    const status = new OpenrouteserviceRouter({ basisUrl: "/r", fetch: async () => antwoord({ error: "x" }, 403) });
    await expect(status.afstanden(START, [A])).rejects.toMatchObject({ code: "provider", message: expect.stringContaining("403") });
    const netwerk = new OpenrouteserviceRouter({ basisUrl: "/r", fetch: async () => { throw new TypeError("fetch failed"); } });
    await expect(netwerk.afstanden(START, [A])).rejects.toMatchObject({ code: "netwerk" });
    const vorm = new OpenrouteserviceRouter({ basisUrl: "/r", fetch: async () => antwoord({ distances: [[1, 2, 3]] }) });
    await expect(vorm.afstanden(START, [A])).rejects.toBeInstanceOf(PostcodeFout);
  });

  it("weigert een leeg adres en een ongeldig aantal per aanvraag", () => {
    expect(() => new OpenrouteserviceRouter({ basisUrl: " " })).toThrow(PostcodeFout);
    expect(() => new OpenrouteserviceRouter({ basisUrl: "/r", bestemmingenPerAanvraag: 0 })).toThrow(PostcodeFout);
  });
});

describe("leesMatrix", () => {
  it("weigert een antwoord zonder afstanden", () => {
    expect(() => leesMatrix({ durations: [[1]] }, 1)).toThrow(PostcodeFout);
    expect(() => leesMatrix(null, 1)).toThrow(PostcodeFout);
  });
  it("behandelt een negatieve of niet-numerieke afstand als geen route", () => {
    expect(leesMatrix({ distances: [[-1, "x", 5]] }, 3)).toEqual([null, null, { meters: 5, seconden: null }]);
  });
});

describe("OpenrouteserviceRouter.lijn", () => {
  const GEOJSON = { features: [{ geometry: { coordinates: [[5.1204, 52.0933], [5.13, 52.095], [5.1355, 52.0961]] } }] };

  it("vraagt de route van twee punten als lon,lat en geeft de lijn als lat,lon terug", async () => {
    let url = "";
    let body: { coordinates: number[][] } = { coordinates: [] };
    const router = new OpenrouteserviceRouter({
      basisUrl: "/api/route",
      profiel: "cycling-regular",
      fetch: async (u, init) => {
        url = String(u);
        body = JSON.parse(String(init?.body));
        return antwoord(GEOJSON);
      },
    });
    const lijn = await router.lijn(START, B);
    expect(url).toBe("/api/route/v2/directions/cycling-regular/geojson");
    expect(body.coordinates).toEqual([[START.lon, START.lat], [B.lon, B.lat]]);
    expect(lijn).toEqual([{ lat: 52.0933, lon: 5.1204 }, { lat: 52.095, lon: 5.13 }, { lat: 52.0961, lon: 5.1355 }]);
  });

  it("faalt met een Nederlandse melding bij een foutstatus of een netwerkfout", async () => {
    const status = new OpenrouteserviceRouter({ basisUrl: "/r", fetch: async () => antwoord({}, 429) });
    await expect(status.lijn(START, A)).rejects.toMatchObject({ code: "provider", message: expect.stringContaining("429") });
    const netwerk = new OpenrouteserviceRouter({ basisUrl: "/r", fetch: async () => { throw new TypeError("x"); } });
    await expect(netwerk.lijn(START, A)).rejects.toMatchObject({ code: "netwerk" });
  });

  it("weigert een afgebroken aanvraag met een eigen melding", async () => {
    const afbreker = new AbortController();
    const router = new OpenrouteserviceRouter({
      basisUrl: "/r",
      fetch: (_u, init) => new Promise((_ok, fout) => init?.signal?.addEventListener("abort", () => fout(new DOMException("x", "AbortError")))),
    });
    const belofte = router.lijn(START, A, afbreker.signal);
    afbreker.abort();
    await expect(belofte).rejects.toMatchObject({ code: "netwerk", message: expect.stringContaining("afgebroken") });
  });
});

describe("leesLijn", () => {
  it("weigert een antwoord zonder lijn, met te weinig punten of met onbruikbare punten", () => {
    expect(() => leesLijn(null)).toThrow(PostcodeFout);
    expect(() => leesLijn({ features: [] })).toThrow(PostcodeFout);
    expect(() => leesLijn({ features: [{ geometry: { coordinates: [[5, 52]] } }] })).toThrow(PostcodeFout);
    expect(() => leesLijn({ features: [{ geometry: { coordinates: [[5, 52], ["x", 1]] } }] })).toThrow(PostcodeFout);
  });
});
