// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import type { AdresSuggestie, AdresZoeker, GekozenAdres } from "../adreszoeker.js";
import { PostcodeFout } from "../fouten.js";
import { AdresZoekveld } from "./AdresZoekveld.js";

afterEach(cleanup);

const JANSKERKHOF: GekozenAdres = {
  id: "adr-1",
  weergave: "Janskerkhof 1, 3512BK Utrecht",
  soort: "adres",
  coordinaat: { lat: 52.0933, lon: 5.1204 },
  bron: "PDOK",
  nauwkeurigheidKm: 0.1,
};
const POSTCODE: GekozenAdres = { ...JANSKERKHOF, id: "pcd-1", weergave: "3512BK Utrecht", soort: "postcode", nauwkeurigheidKm: 0.25 };

function nepZoeker(overrides: Partial<AdresZoeker> = {}): AdresZoeker & { gevraagd: string[] } {
  const gevraagd: string[] = [];
  return {
    gevraagd,
    async suggesties(tekst): Promise<readonly AdresSuggestie[]> {
      gevraagd.push(tekst);
      return [
        { id: "adr-1", weergave: "Janskerkhof 1, 3512BK Utrecht", soort: "adres" },
        { id: "pcd-1", weergave: "3512BK Utrecht", soort: "postcode" },
      ];
    },
    async details(id) {
      return id === "adr-1" ? JANSKERKHOF : id === "pcd-1" ? POSTCODE : null;
    },
    ...overrides,
  };
}

function Omhulsel({ zoeker, opWijzig }: { zoeker: AdresZoeker; opWijzig?: (a: GekozenAdres | null) => void }) {
  const [waarde, setWaarde] = useState<GekozenAdres | null>(null);
  return (
    <AdresZoekveld
      zoeker={zoeker}
      waarde={waarde}
      vertragingMs={0}
      onWijzig={(a) => {
        setWaarde(a);
        opWijzig?.(a);
      }}
    />
  );
}

describe("AdresZoekveld", () => {
  it("toont suggesties na typen en kiest er één met pijltjes en Enter", async () => {
    const gekozen: Array<GekozenAdres | null> = [];
    const zoeker = nepZoeker();
    render(<Omhulsel zoeker={zoeker} opWijzig={(a) => gekozen.push(a)} />);
    const veld = screen.getByRole("combobox", { name: "Adres of postcode" });
    await userEvent.type(veld, "jansk");
    const opties = await screen.findAllByRole("option");
    expect(opties).toHaveLength(2);
    expect(veld).toHaveAttribute("aria-expanded", "true");
    expect(opties[0]).toHaveAttribute("aria-selected", "true");
    await userEvent.keyboard("{ArrowDown}");
    expect(screen.getAllByRole("option")[1]).toHaveAttribute("aria-selected", "true");
    expect(veld).toHaveAttribute("aria-activedescendant", screen.getAllByRole("option")[1]?.id);
    await userEvent.keyboard("{Enter}");
    expect(await screen.findByText(/Alleen het midden van de postcode is bekend/)).toBeInTheDocument();
    expect(gekozen.at(-1)).toEqual(POSTCODE);
    expect(veld).toHaveValue("3512BK Utrecht");
    expect(veld).toHaveAttribute("aria-expanded", "false");
  });

  it("kiest met een klik en meldt een BAG-adres", async () => {
    render(<Omhulsel zoeker={nepZoeker()} />);
    await userEvent.type(screen.getByRole("combobox"), "jansk");
    await userEvent.click((await screen.findAllByRole("option"))[0] as HTMLElement);
    expect(await screen.findByText("Gevonden op adresniveau.")).toBeInTheDocument();
    expect(screen.getByText("BAG-adres")).toBeInTheDocument();
  });

  it("zoekt niet onder het minimum aantal tekens", async () => {
    const zoeker = nepZoeker();
    render(<Omhulsel zoeker={zoeker} />);
    await userEvent.type(screen.getByRole("combobox"), "ja");
    await act(async () => {});
    expect(zoeker.gevraagd).toEqual([]);
    expect(screen.queryAllByRole("option")).toHaveLength(0);
  });

  it("zegt het als er niets gevonden is", async () => {
    render(<Omhulsel zoeker={nepZoeker({ suggesties: async () => [] })} />);
    const veld = screen.getByRole("combobox");
    await userEvent.type(veld, "9999 ZZ");
    expect(await screen.findByRole("alert")).toHaveTextContent("Geen adres of postcode gevonden");
    expect(veld).toHaveAttribute("aria-invalid", "true");
  });

  it("toont de Nederlandse melding van een fout van de bron", async () => {
    render(
      <Omhulsel
        zoeker={nepZoeker({
          suggesties: async () => {
            throw new PostcodeFout("netwerk", "PDOK is niet bereikbaar. Controleer de internetverbinding.");
          },
        })}
      />,
    );
    await userEvent.type(screen.getByRole("combobox"), "utrecht");
    expect(await screen.findByRole("alert")).toHaveTextContent("PDOK is niet bereikbaar");
  });

  it("meldt een suggestie zonder locatie en kiest dan niets", async () => {
    const gekozen: Array<GekozenAdres | null> = [];
    render(<Omhulsel zoeker={nepZoeker({ details: async () => null })} opWijzig={(a) => gekozen.push(a)} />);
    await userEvent.type(screen.getByRole("combobox"), "jansk");
    await userEvent.click((await screen.findAllByRole("option"))[0] as HTMLElement);
    expect(await screen.findByRole("alert")).toHaveTextContent("geen locatie bekend");
    expect(gekozen.filter((a) => a !== null)).toEqual([]);
  });

  it("wist de keuze zodra de gebruiker weer typt", async () => {
    const gekozen: Array<GekozenAdres | null> = [];
    render(<Omhulsel zoeker={nepZoeker()} opWijzig={(a) => gekozen.push(a)} />);
    const veld = screen.getByRole("combobox");
    await userEvent.type(veld, "jansk");
    await userEvent.click((await screen.findAllByRole("option"))[0] as HTMLElement);
    await screen.findByText("Gevonden op adresniveau.");
    await userEvent.type(veld, "x");
    expect(gekozen.at(-1)).toBeNull();
    expect(screen.queryByText("Gevonden op adresniveau.")).not.toBeInTheDocument();
  });

  it("sluit de lijst met Escape", async () => {
    render(<Omhulsel zoeker={nepZoeker()} />);
    const veld = screen.getByRole("combobox");
    await userEvent.type(veld, "jansk");
    await screen.findAllByRole("option");
    await userEvent.keyboard("{Escape}");
    expect(veld).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryAllByRole("option")).toHaveLength(0);
  });
});
