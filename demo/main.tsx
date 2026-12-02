import "leaflet/dist/leaflet.css";
import "../src/kaart/kaart.css";
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { PdokAdresZoeker, PostcodeFout, type Coordinaat, type GekozenAdres, type RouteLijnBepaler } from "../src/index.js";
import { AdresZoekveld, Nabijheidskaart, Straalkaart, type KaartPunt } from "../src/kaart/index.js";

const thema = new URLSearchParams(location.search).get("thema");
if (thema === "donker") document.documentElement.dataset.paThema = "donker";

const zoeker = new PdokAdresZoeker();

// Alleen voor de demo: de openbare OSRM-demoserver (niet voor productie, zonder sleutel). In een app
// gebruik je `new OpenrouteserviceRouter({ basisUrl: "/api/route" })` met een route in de eigen backend.
const demoRoute: RouteLijnBepaler = {
  naam: "OSRM-demo",
  async lijn(van: Coordinaat, naar: Coordinaat, signaal?: AbortSignal) {
    const url = `https://router.project-osrm.org/route/v1/driving/${van.lon},${van.lat};${naar.lon},${naar.lat}?overview=full&geometries=geojson`;
    let antwoord: Response;
    try {
      antwoord = await fetch(url, signaal ? { signal: signaal } : {});
    } catch {
      throw new PostcodeFout("netwerk", "De demo-routedienst is niet bereikbaar.");
    }
    if (!antwoord.ok) throw new PostcodeFout("provider", `De demo-routedienst gaf geen bruikbaar antwoord (${antwoord.status}).`);
    const json = (await antwoord.json()) as { routes?: Array<{ geometry?: { coordinates?: number[][] } }> };
    const punten = json.routes?.[0]?.geometry?.coordinates;
    if (!punten || punten.length < 2) throw new PostcodeFout("provider", "De demo-routedienst vond geen route.");
    return punten.map(([lon, lat]) => ({ lat: lat as number, lon: lon as number }));
  },
};
const START = { coordinaat: { lat: 52.09331449, lon: 5.12044041 }, naam: "Janskerkhof 1, 3512 BK Utrecht" };
// Voorbeeldpunten voor de demo; in een app komen ze uit de eigen database en binnenRouteafstand.
const WINKELS: KaartPunt[] = [
  { id: "1", coordinaat: { lat: 52.0929, lon: 5.1176 }, titel: "Supermarkt Neude", adres: "Neude 12, 3512 AE Utrecht", afstandKm: 0.6, reistijdSec: 120, info: [["Open", "tot 22:00"]] },
  { id: "2", coordinaat: { lat: 52.0961, lon: 5.1355 }, titel: "Supermarkt Biltstraat", adres: "Biltstraat 98, 3572 BH Utrecht", afstandKm: 1.3, reistijdSec: 240, info: [["Open", "tot 21:00"]] },
  { id: "3", coordinaat: { lat: 52.0918, lon: 5.0991 }, titel: "Supermarkt Lombok", adres: "Kanaalstraat 50, 3531 CL Utrecht", afstandKm: 2.2, reistijdSec: 420 },
  { id: "4", coordinaat: { lat: 52.0862, lon: 5.1367 }, titel: "Supermarkt Wittevrouwen", adres: "Burgemeester Reigerstraat 4, 3581 KP Utrecht", afstandKm: 2.6, reistijdSec: 480 },
  { id: "5", coordinaat: { lat: 52.1153, lon: 5.1155 }, titel: "Supermarkt Overvecht", adres: "Zamenhofdreef 9, 3562 JV Utrecht", afstandKm: 3.7, reistijdSec: 600 },
];

function Demo() {
  const [adres, setAdres] = useState<GekozenAdres | null>(null);
  return (
    <main className="pa">
      <section id="adres">
        <h2>Adres-zoekveld en straalkaart (live PDOK)</h2>
        <AdresZoekveld zoeker={zoeker} waarde={adres} onWijzig={setAdres} keuzeAnimatie />
        <div style={{ marginTop: 16 }}>
          <Straalkaart middelpunt={adres?.coordinaat ?? null} straalKm={3} vlieg {...(adres ? { middelpuntNaam: adres.weergave } : {})} />
        </div>
      </section>
      <section id="nabij">
        <h2>Nabijheidskaart</h2>
        <Nabijheidskaart start={START} maxKm={4} punten={WINKELS} bron="route" soort={["supermarkt", "supermarkten"]} routelijn={demoRoute} pannen />
      </section>
      <section id="geschat">
        <h2>Geschat, leeg en fout</h2>
        <div style={{ display: "grid", gap: 24, gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))" }}>
          <Nabijheidskaart start={START} maxKm={4} punten={WINKELS.slice(0, 3)} bron="geschat" omwegfactor={1.3} soort={["personal trainer", "personal trainers"]} />
          <Nabijheidskaart start={START} maxKm={1} punten={[]} bron="route" soort={["supermarkt", "supermarkten"]} />
          <Nabijheidskaart start={START} maxKm={4} punten={[]} bron="route" status="fout" onOpnieuw={() => undefined} />
        </div>
      </section>
    </main>
  );
}

const el = document.getElementById("app");
if (el) createRoot(el).render(<Demo />);
