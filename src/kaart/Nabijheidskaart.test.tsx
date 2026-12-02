// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { grenzenVan, formatteerKm, formatteerReistijd } from "./gedeeld.js";
import { Nabijheidskaart, type KaartPunt } from "./Nabijheidskaart.js";
import { Straalkaart } from "./Straalkaart.js";

afterEach(cleanup);

const START = { coordinaat: { lat: 52.0933, lon: 5.1204 }, naam: "Janskerkhof 1, 3512 BK Utrecht" };
const PUNTEN: KaartPunt[] = [
  { id: "a", coordinaat: { lat: 52.0929, lon: 5.1176 }, titel: "Supermarkt Neude", adres: "Neude 12, 3512 AE Utrecht", afstandKm: 0.6, reistijdSec: 120, info: [["Open", "tot 22:00"]] },
  { id: "b", coordinaat: { lat: 52.0961, lon: 5.1355 }, titel: "Supermarkt <b>Biltstraat</b>", adres: "Biltstraat 98, 3572 BH Utrecht", afstandKm: 1.25, reistijdSec: 240 },
];

describe("opmaak en grenzen", () => {
  it("rekent de grenzen om alle punten", () => {
    expect(grenzenVan([])).toBeNull();
    expect(grenzenVan([START.coordinaat, ...PUNTEN.map((p) => p.coordinaat)])).toEqual([
      [52.0929, 5.1176],
      [52.0961, 5.1355],
    ]);
  });
  it("schrijft km en minuten in het Nederlands", () => {
    expect(formatteerKm(1.25)).toBe("1,3");
    expect(formatteerKm(0)).toBe("0,0");
    expect(formatteerReistijd(20)).toBe("1 min");
    expect(formatteerReistijd(95)).toBe("2 min");
  });
});

describe("Nabijheidskaart", () => {
  it("toont titel, label en een genummerde lijst met afstanden via de weg", () => {
    render(<Nabijheidskaart start={START} maxKm={4} punten={PUNTEN} bron="route" soort={["supermarkt", "supermarkten"]} />);
    expect(screen.getByText("2 supermarkten binnen 4 km via de weg")).toBeInTheDocument();
    expect(screen.getByText("via de weg")).toBeInTheDocument();
    const regels = within(screen.getByRole("list", { name: "Resultaten" })).getAllByRole("button");
    expect(regels.map((r) => r.getAttribute("aria-label"))).toEqual([
      "1. Supermarkt Neude, Neude 12, 3512 AE Utrecht, 0,6 kilometer",
      "2. Supermarkt <b>Biltstraat</b>, Biltstraat 98, 3572 BH Utrecht, 1,3 kilometer",
    ]);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("opent het venster bij een klik in de lijst, markeert de regel en toont meegestuurde tekst als tekst", async () => {
    const gekozen: string[] = [];
    const { container } = render(<Nabijheidskaart start={START} maxKm={4} punten={PUNTEN} bron="route" onKies={(p) => gekozen.push(p.id)} />);
    const regel = screen.getAllByRole("button", { name: /Biltstraat/ })[0] as HTMLElement;
    await userEvent.click(regel);
    expect(gekozen).toEqual(["b"]);
    expect(regel).toHaveAttribute("aria-current", "true");
    const venster = container.querySelector(".leaflet-popup-content");
    expect(venster).not.toBeNull();
    expect(venster).toHaveTextContent("Supermarkt <b>Biltstraat</b>");
    expect(venster?.querySelector("b")).toBeNull();
    expect(venster).toHaveTextContent("Biltstraat 98, 3572 BH Utrecht");
    expect(venster).toHaveTextContent("1,3 km · 4 min");
    expect(container.querySelectorAll(".pa-pin[data-actief]")).toHaveLength(1);
  });

  it("toont extra info van de aanroeper in het venster", async () => {
    const { container } = render(<Nabijheidskaart start={START} maxKm={4} punten={PUNTEN} bron="route" />);
    await userEvent.click(screen.getAllByRole("button", { name: /Neude/ })[0] as HTMLElement);
    const venster = container.querySelector(".leaflet-popup-content");
    expect(venster).toHaveTextContent("Open");
    expect(venster).toHaveTextContent("tot 22:00");
  });

  it("zet een speld per punt plus het startpunt op de kaart", () => {
    const { container } = render(<Nabijheidskaart start={START} maxKm={4} punten={PUNTEN} bron="route" />);
    expect(container.querySelectorAll(".pa-pin")).toHaveLength(2);
    expect(container.querySelectorAll(".pa-startpin")).toHaveLength(1);
  });

  it("zegt bij een schatting dat de routedienst ontbreekt en met welke factor", () => {
    render(<Nabijheidskaart start={START} maxKm={4} punten={PUNTEN} bron="geschat" omwegfactor={1.3} soort={["trainer", "trainers"]} />);
    expect(screen.getByRole("status", { name: "" })).toHaveTextContent("De routedienst is niet ingesteld. Afstanden zijn geschat: hemelsbreed maal 1,3.");
    expect(screen.getByText("2 trainers binnen ongeveer 4 km")).toBeInTheDocument();
    expect(screen.getByText("geschat")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /ongeveer 0,6 kilometer/ })).toHaveLength(1);
  });

  it("toont een lege toestand zonder lijst", () => {
    const { container } = render(<Nabijheidskaart start={START} maxKm={1} punten={[]} bron="route" soort={["supermarkt", "supermarkten"]} />);
    expect(screen.getByText("Geen supermarkten binnen 1 km via de weg")).toBeInTheDocument();
    expect(screen.getByText(/Niets gevonden binnen 1 km/)).toBeInTheDocument();
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
    expect(container.querySelectorAll(".pa-pin")).toHaveLength(0);
  });

  it("toont een fout met opnieuw proberen en laat dan geen punten zien", async () => {
    let opnieuw = 0;
    const { container } = render(<Nabijheidskaart start={START} maxKm={4} punten={PUNTEN} bron="route" status="fout" onOpnieuw={() => opnieuw++} />);
    expect(screen.getByRole("alert")).toHaveTextContent("Er is niets gefilterd op afstand via de weg.");
    expect(screen.getByText("Afstanden konden niet worden berekend")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Opnieuw proberen" }));
    expect(opnieuw).toBe(1);
    expect(container.querySelectorAll(".pa-pin")).toHaveLength(0);
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
  });

  it("toont tijdens het laden een bezig-melding op de kaart", () => {
    render(<Nabijheidskaart start={START} maxKm={4} punten={PUNTEN} bron="route" status="laden" />);
    expect(screen.getByRole("status")).toHaveTextContent("Afstanden berekenen…");
    expect(screen.getByRole("region")).toHaveAttribute("aria-busy", "true");
  });
});

describe("Straalkaart", () => {
  it("tekent het middelpunt en de cirkel met een titel in km", () => {
    const { container } = render(<Straalkaart middelpunt={START.coordinaat} straalKm={3} middelpuntNaam="Janskerkhof 1, Utrecht" />);
    expect(screen.getByText("Binnen 3 km van Janskerkhof 1, Utrecht")).toBeInTheDocument();
    expect(screen.getByText("hemelsbreed")).toBeInTheDocument();
    expect(container.querySelectorAll(".pa-startpin")).toHaveLength(1);
    expect(container.querySelectorAll("path.leaflet-interactive, svg path")).not.toHaveLength(0);
    expect(screen.getByRole("region")).toHaveAccessibleName("Kaart met een cirkel van 3 km hemelsbreed rond Janskerkhof 1, Utrecht");
  });

  it("toont zonder middelpunt geen cirkel en wel de laadtoestand", () => {
    const { container } = render(<Straalkaart middelpunt={null} straalKm={3} laden />);
    expect(screen.getByText("Gebied tonen")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Adres opzoeken…");
    expect(container.querySelectorAll(".pa-startpin")).toHaveLength(0);
    expect(screen.queryByText("hemelsbreed")).not.toBeInTheDocument();
  });
});
