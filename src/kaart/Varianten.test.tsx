// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import L from "leaflet";
import type { AdresZoeker } from "../adreszoeker.js";
import { PostcodeFout } from "../fouten.js";
import type { RouteLijnBepaler } from "../route.js";
import { AdresZoekveld } from "./AdresZoekveld.js";
import { Nabijheidskaart, type KaartPunt } from "./Nabijheidskaart.js";
import { Straalkaart } from "./Straalkaart.js";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const START = { coordinaat: { lat: 52.0933, lon: 5.1204 }, naam: "Janskerkhof 1, Utrecht" };
const PUNTEN: KaartPunt[] = [
  { id: "a", coordinaat: { lat: 52.0929, lon: 5.1176 }, titel: "Neude", afstandKm: 0.6 },
  { id: "b", coordinaat: { lat: 52.0961, lon: 5.1355 }, titel: "Biltstraat", afstandKm: 1.3 },
  { id: "c", coordinaat: { lat: 52.0918, lon: 5.0991 }, titel: "Lombok", afstandKm: 2.2 },
];
const rij = (naam: string) => screen.getByRole("button", { name: new RegExp(naam) });

function minderBewegingAan() {
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("reduce"), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false }));
}

describe("Nabijheidskaart: aanwijzen en spelden", () => {
  it("kleurt speld en regel samen bij aanwijzen of focus en haalt dat weer weg", async () => {
    const { container } = render(<Nabijheidskaart start={START} maxKm={4} punten={PUNTEN} bron="route" />);
    expect(container.querySelectorAll(".pa-pin[data-actief]")).toHaveLength(0);
    await userEvent.hover(rij("Biltstraat"));
    expect(container.querySelectorAll(".pa-pin[data-actief]")).toHaveLength(1);
    expect(rij("Biltstraat").closest("li")).toHaveAttribute("data-licht");
    expect(rij("Neude").closest("li")).not.toHaveAttribute("data-licht");
    await userEvent.unhover(rij("Biltstraat"));
    expect(container.querySelectorAll(".pa-pin[data-actief]")).toHaveLength(0);
    await act(async () => rij("Neude").focus());
    expect(container.querySelectorAll("li[data-licht]")).toHaveLength(1);
    expect(container.querySelectorAll(".pa-pin[data-actief]")).toHaveLength(1);
  });

  it("laat de spelden gespreid invallen binnen 600 ms", () => {
    const { container } = render(<Nabijheidskaart start={START} maxKm={4} punten={PUNTEN} bron="route" />);
    const spelden = Array.from(container.querySelectorAll<HTMLElement>(".pa-valpin"));
    expect(spelden).toHaveLength(3);
    const vertragingen = spelden.map((e) => Number.parseInt(e.style.getPropertyValue("--pa-vertraging"), 10));
    expect(vertragingen).toEqual([0, 70, 140]);
    expect(Math.max(...vertragingen) + 360).toBeLessThanOrEqual(600);
  });

  it("toont tijdens het laden een skelet in de lijst en geen resultaten", () => {
    const { container } = render(<Nabijheidskaart start={START} maxKm={4} punten={PUNTEN} bron="route" status="laden" />);
    expect(container.querySelectorAll(".pa-resultaten .pa-skelregel")).toHaveLength(3);
    expect(screen.queryByRole("list", { name: "Resultaten" })).not.toBeInTheDocument();
  });
});

describe("Nabijheidskaart: pannen en schuiven", () => {
  it("vliegt bij pannen naar het punt, anders schuift de kaart alleen", async () => {
    const vlieg = vi.spyOn(L.Map.prototype, "flyTo");
    const schuif = vi.spyOn(L.Map.prototype, "panInside");
    const { rerender } = render(<Nabijheidskaart start={START} maxKm={4} punten={PUNTEN} bron="route" />);
    await userEvent.click(rij("Biltstraat"));
    expect(vlieg).not.toHaveBeenCalled();
    expect(schuif).toHaveBeenCalledTimes(1);
    rerender(<Nabijheidskaart start={START} maxKm={4} punten={PUNTEN} bron="route" pannen />);
    await userEvent.click(rij("Lombok"));
    expect(vlieg).toHaveBeenCalledTimes(1);
    expect(vlieg.mock.calls[0]?.[1]).toBeGreaterThanOrEqual(15);
  });

  it("vliegt niet bij minder beweging, ook niet met pannen", async () => {
    minderBewegingAan();
    const vlieg = vi.spyOn(L.Map.prototype, "flyTo");
    render(<Nabijheidskaart start={START} maxKm={4} punten={PUNTEN} bron="route" pannen />);
    await userEvent.click(rij("Biltstraat"));
    expect(vlieg).not.toHaveBeenCalled();
  });

  it("laat regels alleen met schuiven naar hun nieuwe plek glijden", () => {
    const animatie = vi.fn();
    Object.defineProperty(HTMLElement.prototype, "animate", { configurable: true, value: animatie });
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      const li = this.closest("li[data-id]");
      const top = li === null ? 0 : Array.from(li.parentElement?.children ?? []).indexOf(li) * 50;
      return { top, bottom: top + 50, left: 0, right: 0, width: 0, height: 50, x: 0, y: top, toJSON: () => ({}) };
    });
    const omgekeerd = [...PUNTEN].reverse();
    const { rerender } = render(<Nabijheidskaart start={START} maxKm={4} punten={PUNTEN} bron="route" />);
    rerender(<Nabijheidskaart start={START} maxKm={4} punten={omgekeerd} bron="route" />);
    expect(animatie).not.toHaveBeenCalled();
    rerender(<Nabijheidskaart start={START} maxKm={4} punten={PUNTEN} bron="route" schuiven />);
    animatie.mockClear();
    rerender(<Nabijheidskaart start={START} maxKm={4} punten={omgekeerd} bron="route" schuiven />);
    // a gaat van plek 0 naar 2 (+100), c van 2 naar 0 (-100); b blijft staan.
    const verschuivingen = animatie.mock.calls.map((c) => (c[0] as Array<{ transform: string }>)[0]?.transform);
    expect(verschuivingen.sort()).toEqual(["translateY(-100px)", "translateY(100px)"]);
    delete (HTMLElement.prototype as { animate?: unknown }).animate;
  });
});

describe("Nabijheidskaart: routelijn", () => {
  function nepLijn(uitkomst: "ok" | "fout"): RouteLijnBepaler & { aanroepen: Array<[unknown, unknown]> } {
    const aanroepen: Array<[unknown, unknown]> = [];
    return {
      naam: "nep",
      aanroepen,
      async lijn(van, naar) {
        aanroepen.push([van, naar]);
        if (uitkomst === "fout") throw new PostcodeFout("provider", "De routedienst gaf geen bruikbaar antwoord (429).");
        return [van, { lat: 52.095, lon: 5.13 }, naar];
      },
    };
  }

  it("tekent na een keuze de route van het startpunt naar dat punt en vervangt hem bij een ander punt", async () => {
    const router = nepLijn("ok");
    const { container } = render(<Nabijheidskaart start={START} maxKm={4} punten={PUNTEN} bron="route" routelijn={router} />);
    expect(router.aanroepen).toHaveLength(0);
    await userEvent.click(rij("Biltstraat"));
    await act(async () => {});
    expect(router.aanroepen).toEqual([[START.coordinaat, PUNTEN[1]?.coordinaat]]);
    expect(container.querySelectorAll("path.pa-routelijn")).toHaveLength(1);
    await userEvent.click(rij("Lombok"));
    await act(async () => {});
    expect(router.aanroepen).toHaveLength(2);
    expect(container.querySelectorAll("path.pa-routelijn")).toHaveLength(1);
  });

  it("zoomt na het tekenen zo dat de hele route in beeld is, en zonder animatie bij minder beweging", async () => {
    const zoom = vi.spyOn(L.Map.prototype, "fitBounds");
    const router = nepLijn("ok");
    render(<Nabijheidskaart start={START} maxKm={4} punten={PUNTEN} bron="route" routelijn={router} />);
    zoom.mockClear();
    await userEvent.click(rij("Biltstraat"));
    await act(async () => {});
    expect(zoom).toHaveBeenCalledTimes(1);
    const [grenzen, opties] = zoom.mock.calls[0] as [L.LatLngBounds, L.FitBoundsOptions];
    expect(grenzen.contains([START.coordinaat.lat, START.coordinaat.lon])).toBe(true);
    expect(grenzen.contains([PUNTEN[1]?.coordinaat.lat ?? 0, PUNTEN[1]?.coordinaat.lon ?? 0])).toBe(true);
    expect(opties.animate).toBe(true);
    cleanup();
    minderBewegingAan();
    render(<Nabijheidskaart start={START} maxKm={4} punten={PUNTEN} bron="route" routelijn={router} />);
    zoom.mockClear();
    await userEvent.click(rij("Biltstraat"));
    await act(async () => {});
    expect((zoom.mock.calls[0]?.[1] as L.FitBoundsOptions).animate).toBe(false);
  });

  it("vraagt zonder routelijn-dienst niets en tekent niets", async () => {
    const { container } = render(<Nabijheidskaart start={START} maxKm={4} punten={PUNTEN} bron="route" />);
    await userEvent.click(rij("Biltstraat"));
    await act(async () => {});
    expect(container.querySelectorAll("path.pa-routelijn")).toHaveLength(0);
    expect(screen.queryByText("Route ophalen…")).not.toBeInTheDocument();
  });

  it("meldt een fout van de routedienst als melding en laat de kaart en lijst werken", async () => {
    const router = nepLijn("fout");
    const { container } = render(<Nabijheidskaart start={START} maxKm={4} punten={PUNTEN} bron="route" routelijn={router} />);
    await userEvent.click(rij("Biltstraat"));
    expect(await screen.findByRole("alert")).toHaveTextContent("De route kon niet worden getekend: De routedienst gaf geen bruikbaar antwoord (429).");
    expect(container.querySelectorAll("path.pa-routelijn")).toHaveLength(0);
    expect(container.querySelectorAll(".pa-pin")).toHaveLength(3);
    expect(screen.getAllByRole("button", { name: /Lombok/ })).toHaveLength(1);
  });

  it("zegt dat de route wordt opgehaald zolang de dienst nog bezig is", async () => {
    const router: RouteLijnBepaler = { naam: "traag", lijn: () => new Promise(() => {}) };
    render(<Nabijheidskaart start={START} maxKm={4} punten={PUNTEN} bron="route" routelijn={router} />);
    await userEvent.click(rij("Biltstraat"));
    expect(await screen.findByRole("status", { name: "" })).toHaveTextContent("Route ophalen…");
  });
});

describe("Straalkaart: varianten", () => {
  const A = { lat: 52.0933, lon: 5.1204 };
  const B = { lat: 52.0116, lon: 4.3571 };

  it("laat de cirkel groeien en pulseert het middelpunt alleen op verzoek", () => {
    const { container, rerender } = render(<Straalkaart middelpunt={A} straalKm={3} />);
    expect(container.querySelector("path.pa-groeit")).not.toBeNull();
    expect(container.querySelector(".pa-puls")).toBeNull();
    rerender(<Straalkaart middelpunt={A} straalKm={3} middelpuntPuls />);
    expect(container.querySelector(".pa-puls .pa-startpin")).not.toBeNull();
  });

  it("vliegt naar een nieuw gebied alleen met vlieg, nooit bij de eerste keer en nooit bij minder beweging", () => {
    const vlieg = vi.spyOn(L.Map.prototype, "flyToBounds");
    const { rerender } = render(<Straalkaart middelpunt={A} straalKm={3} vlieg />);
    expect(vlieg).not.toHaveBeenCalled();
    rerender(<Straalkaart middelpunt={B} straalKm={3} vlieg />);
    expect(vlieg).toHaveBeenCalledTimes(1);
    rerender(<Straalkaart middelpunt={A} straalKm={3} />);
    expect(vlieg).toHaveBeenCalledTimes(1);
    minderBewegingAan();
    rerender(<Straalkaart middelpunt={B} straalKm={3} vlieg />);
    expect(vlieg).toHaveBeenCalledTimes(1);
  });
});

describe("AdresZoekveld: varianten", () => {
  const zoeker = (suggesties: AdresZoeker["suggesties"]): AdresZoeker => ({ suggesties, details: async () => null });
  const gekozen = { id: "adr-1", weergave: "Janskerkhof 1, 3512BK Utrecht", soort: "adres" as const, coordinaat: { lat: 52.0933, lon: 5.1204 }, bron: "PDOK", nauwkeurigheidKm: 0.1 };

  it("kent een onderlijn als standaard en een ring of niets als alternatief", () => {
    const basis = { zoeker: zoeker(async () => []), waarde: null, onWijzig: () => {} };
    const { container, rerender } = render(<AdresZoekveld {...basis} />);
    expect(container.querySelector(".pa-invoer")).toHaveAttribute("data-focus", "onderlijn");
    rerender(<AdresZoekveld {...basis} focusEffect="ring" />);
    expect(container.querySelector(".pa-invoer")).toHaveAttribute("data-focus", "ring");
    rerender(<AdresZoekveld {...basis} focusEffect="geen" />);
    expect(container.querySelector(".pa-invoer")).toHaveAttribute("data-focus", "geen");
  });

  it("toont een skelet zolang er gezocht wordt en daarna de suggesties", async () => {
    let klaar: (v: Awaited<ReturnType<AdresZoeker["suggesties"]>>) => void = () => {};
    const traag = zoeker(() => new Promise((ok) => { klaar = ok; }));
    const { container } = render(<AdresZoekveld zoeker={traag} waarde={null} onWijzig={() => {}} vertragingMs={0} />);
    await userEvent.type(screen.getByRole("combobox"), "jansk");
    expect(container.querySelectorAll(".pa-skelet .pa-skelregel")).toHaveLength(2);
    expect(container.querySelector(".pa-skelet")).toHaveAttribute("aria-hidden", "true");
    await act(async () => klaar([{ id: "adr-1", weergave: "Janskerkhof 1, 3512BK Utrecht", soort: "adres" }]));
    expect(container.querySelector(".pa-skelet")).toBeNull();
    expect(await screen.findByRole("option")).toBeInTheDocument();
  });

  it("laat de speld alleen op verzoek invallen bij een gekozen adres", () => {
    const basis = { zoeker: zoeker(async () => []), waarde: gekozen, onWijzig: () => {} };
    const { container, rerender } = render(<AdresZoekveld {...basis} />);
    expect(container.querySelector(".pa-val")).toBeNull();
    rerender(<AdresZoekveld {...basis} keuzeAnimatie />);
    expect(container.querySelector(".pa-val")).not.toBeNull();
    expect(container.querySelector(".pa-val")).toHaveAttribute("aria-hidden", "true");
  });
});
