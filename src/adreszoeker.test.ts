import { PdokAdresZoeker } from "./adreszoeker.js";

function antwoord(json: unknown, status = 200): Response {
  return new Response(JSON.stringify(json), { status, headers: { "Content-Type": "application/json" } });
}

describe("PdokAdresZoeker", () => {
  it("vraagt suggesties voor adressen en postcodes en laat andere soorten weg", async () => {
    let url = "";
    const zoeker = new PdokAdresZoeker({
      fetch: async (u) => {
        url = String(u);
        return antwoord({
          response: {
            docs: [
              { id: "adr-1", weergavenaam: "Janskerkhof 1, 3512BK Utrecht", type: "adres" },
              { id: "pcd-1", weergavenaam: "3512BK Utrecht", type: "postcode" },
              { id: "wpl-1", weergavenaam: "Utrecht", type: "woonplaats" },
            ],
          },
        });
      },
    });
    const uit = await zoeker.suggesties("  janskerkhof 1 ");
    expect(uit).toEqual([
      { id: "adr-1", weergave: "Janskerkhof 1, 3512BK Utrecht", soort: "adres" },
      { id: "pcd-1", weergave: "3512BK Utrecht", soort: "postcode" },
    ]);
    const params = new URL(url).searchParams;
    expect(new URL(url).pathname).toMatch(/\/suggest$/);
    expect(params.get("q")).toBe("janskerkhof 1");
    expect(params.get("fq")).toBe("type:(adres OR postcode)");
  });

  it("vraagt niets bij minder dan twee tekens", async () => {
    let gevraagd = false;
    const zoeker = new PdokAdresZoeker({ fetch: async () => { gevraagd = true; return antwoord({}); } });
    expect(await zoeker.suggesties(" 3 ")).toEqual([]);
    expect(gevraagd).toBe(false);
  });

  it("leest de details met het punt en de nauwkeurigheid per soort", async () => {
    const zoeker = new PdokAdresZoeker({
      fetch: async (u) =>
        antwoord({
          response: {
            docs: [
              String(u).includes("pcd")
                ? { id: "pcd-1", weergavenaam: "3512BK Utrecht", type: "postcode", centroide_ll: "POINT(5.12 52.09)" }
                : { id: "adr-1", weergavenaam: "Janskerkhof 1, 3512BK Utrecht", type: "adres", centroide_ll: "POINT(5.12044041 52.09331449)" },
            ],
          },
        }),
    });
    expect(await zoeker.details("adr-1")).toEqual({
      id: "adr-1",
      weergave: "Janskerkhof 1, 3512BK Utrecht",
      soort: "adres",
      coordinaat: { lat: 52.09331449, lon: 5.12044041 },
      bron: "PDOK Locatieserver (BAG/Kadaster)",
      nauwkeurigheidKm: 0.1,
    });
    expect((await zoeker.details("pcd-1"))?.nauwkeurigheidKm).toBe(0.25);
  });

  it("geeft null bij een onbekend id of een antwoord zonder punt", async () => {
    const leeg = new PdokAdresZoeker({ fetch: async () => antwoord({ response: { docs: [] } }) });
    expect(await leeg.details("x")).toBeNull();
    const zonderPunt = new PdokAdresZoeker({
      fetch: async () => antwoord({ response: { docs: [{ id: "x", weergavenaam: "X", type: "adres", centroide_ll: "kapot" }] } }),
    });
    expect(await zonderPunt.details("x")).toBeNull();
  });

  it("geeft een Nederlandse fout bij een foutstatus of een netwerkfout", async () => {
    const status = new PdokAdresZoeker({ fetch: async () => antwoord({}, 503) });
    await expect(status.suggesties("utrecht")).rejects.toMatchObject({ code: "provider", message: expect.stringContaining("503") });
    const netwerk = new PdokAdresZoeker({ fetch: async () => { throw new TypeError("x"); } });
    await expect(netwerk.details("adr-1")).rejects.toMatchObject({ code: "netwerk" });
  });
});
