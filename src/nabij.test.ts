import { afstandKm } from "./afstand.js";
import { PostcodeFout } from "./fouten.js";
import { binnenRouteafstand } from "./nabij.js";
import type { RouteAfstand, RouteBepaler } from "./route.js";

const START = { lat: 52.0933, lon: 5.1204 };
const punten = [
  { id: "dichtbij", coordinaat: { lat: 52.0929, lon: 5.1176 } }, // ± 0,2 km
  { id: "midden", coordinaat: { lat: 52.0961, lon: 5.1355 } }, // ± 1,1 km
  { id: "omweg", coordinaat: { lat: 52.1153, lon: 5.1155 } }, // ± 2,5 km
  { id: "ver", coordinaat: { lat: 52.3676, lon: 4.9041 } }, // Amsterdam, ± 34 km
];

function nepRouter(meters: Record<string, number | null>): RouteBepaler & { gevraagd: number[] } {
  const gevraagd: number[] = [];
  return {
    naam: "nep",
    gevraagd,
    async afstanden(_van, naar) {
      gevraagd.push(naar.length);
      return naar.map((c): RouteAfstand | null => {
        const p = punten.find((x) => x.coordinaat === c);
        const m = p === undefined ? null : meters[p.id];
        return m === null || m === undefined ? null : { meters: m, seconden: m / 10 };
      });
    },
  };
}

describe("binnenRouteafstand", () => {
  it("vraagt alleen punten die hemelsbreed binnen de afstand liggen aan de routedienst", async () => {
    const router = nepRouter({ dichtbij: 300, midden: 1500, omweg: 2800 });
    await binnenRouteafstand(START, 4, punten, { router });
    expect(router.gevraagd).toEqual([3]);
  });

  it("filtert op de routeafstand, niet op de hemelsbrede afstand, en sorteert van dichtbij naar ver", async () => {
    // "omweg" ligt hemelsbreed binnen 3 km, maar via de weg op 3,4 km.
    const router = nepRouter({ dichtbij: 300, midden: 1500, omweg: 3400 });
    const uit = await binnenRouteafstand(START, 3, punten, { router });
    expect(uit.bron).toBe("route");
    expect(uit.omwegfactor).toBeNull();
    expect(uit.punten.map((p) => p.id)).toEqual(["dichtbij", "midden"]);
    expect(uit.punten[1]).toMatchObject({ afstandKm: 1.5, reistijdSec: 150 });
    expect(uit.punten[1]?.hemelsbreedKm).toBeCloseTo(afstandKm(START, punten[1]?.coordinaat ?? START), 10);
  });

  it("neemt een punt op de rand mee en laat een punt zonder route weg", async () => {
    const router = nepRouter({ dichtbij: null, midden: 2000, omweg: 2500 });
    const uit = await binnenRouteafstand(START, 2, punten, { router });
    expect(uit.punten.map((p) => p.id)).toEqual(["midden"]);
  });

  it("schat zonder routedienst met de omwegfactor en zegt dat", async () => {
    const uit = await binnenRouteafstand(START, 2, punten, { omwegfactor: 1.5 });
    expect(uit.bron).toBe("geschat");
    expect(uit.omwegfactor).toBe(1.5);
    for (const p of uit.punten) {
      expect(p.afstandKm).toBeCloseTo(p.hemelsbreedKm * 1.5, 10);
      expect(p.afstandKm).toBeLessThanOrEqual(2);
      expect(p.reistijdSec).toBeNull();
    }
    expect(uit.punten.map((p) => p.id)).toEqual(["dichtbij", "midden"]);
  });

  it("geeft een lege lijst zonder de dienst te vragen als niets in de buurt ligt", async () => {
    const router = nepRouter({});
    const uit = await binnenRouteafstand(START, 0.05, punten, { router });
    expect(uit).toEqual({ punten: [], bron: "route", omwegfactor: null });
    expect(router.gevraagd).toEqual([]);
  });

  it("laat een fout van de routedienst door in plaats van stil te schatten", async () => {
    const router: RouteBepaler = {
      naam: "kapot",
      afstanden: async () => {
        throw new PostcodeFout("netwerk", "De routedienst is niet bereikbaar.");
      },
    };
    await expect(binnenRouteafstand(START, 4, punten, { router })).rejects.toMatchObject({ code: "netwerk" });
  });

  it("weigert een antwoord met te weinig routes en een ongeldige afstand", async () => {
    const kort: RouteBepaler = { naam: "kort", afstanden: async () => [] };
    await expect(binnenRouteafstand(START, 4, punten, { router: kort })).rejects.toMatchObject({ code: "provider" });
    await expect(binnenRouteafstand(START, 0, punten)).rejects.toMatchObject({ code: "ongeldige_filter" });
    await expect(binnenRouteafstand(START, Number.NaN, punten)).rejects.toMatchObject({ code: "ongeldige_filter" });
  });
});
