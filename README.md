# postcode-afstand

Nederlandse postcodes, **benaderde** afstanden en zoeken binnen een straal. De bibliotheek is los
van de boekhouding en bruikbaar in elk TypeScript-project: een werkbonplanning, een winkellocator,
een lijst met personal trainers of een eenvoudige nabijheidszoeker.

> **Belangrijk:** De wegafstand is de hemelsbrede afstand maal een omwegfactor. Gebruik voor een
> echte route en reistijd een router (OSRM, GraphHopper, others). De waarde hier is een schatting:
> zeg dat ook in de gebruikersinterface en gebruik haar niet als enige bron voor een belofte over
> aankomst of reistijd.

## Wat het doet

- **Postcodes normaliseren**: `1234 AB`, `1234ab` en `1234` worden herkend; halve of ongeldige
  postcodes worden geweigerd.
- **Postcodes geocoderen** via de PDOK Locatieserver (BAG/Kadaster). Een PC6 valt terug op de PC4
  als de PC6 niet als postcodevlak bestaat; de grovere nauwkeurigheid blijft zichtbaar.
- **Afstand berekenen** tussen postcodes of coördinaten, met een instelbare omwegfactor.
- **Binnen een straal zoeken**: postcodes filteren, sorteren en de afstand per resultaat teruggeven.
- **Voorzieningen zoeken** via OSM/Overpass: supermarkten, sportscholen, personal trainers, cafés,
  enz. De tag-selectie wordt gevalideerd; vrije tekst komt niet in de Overpass-query.
- **Providers zijn vervangbaar**: `Geocoder` en `PlaatsenZoeker` zijn kleine interfaces. Een eigen
  dataset, een andere geocoder of een interne bedrijfsdatabase kan dezelfde rol krijgen.

## Installatie

Binnen een workspace:

```json
{
  "dependencies": {
    "postcode-afstand": "workspace:*"
  }
}
```

Vanuit Git:

```bash
pnpm add github:JW-1980/postcode-afstand
```

De bron wordt als TypeScript geleverd en is bedoeld voor een bundler (Vite, esbuild, tsup) of een
TypeScript-project. `pnpm build` maakt daarnaast een `dist/` met declaraties voor Node-gebruik.

## Voorbeeld: afstand tussen twee postcodes

```ts
import { PdokGeocoder, PostcodeAfstand } from "postcode-afstand";

const geo = new PostcodeAfstand({
  geocoder: new PdokGeocoder(),
  omwegfactor: 1.3,
});

const afstand = await geo.afstand("3512 AB", "1012 JS");
console.log(afstand.hemelsbreedKm, afstand.wegKm);
console.log(afstand.van.weergave, "→", afstand.naar.weergave);
```

## Voorbeeld: supermarkten binnen twee kilometer

```ts
import { OverpassPlaatsenZoeker, PdokGeocoder, PostcodeAfstand } from "postcode-afstand";

const geo = new PostcodeAfstand({
  geocoder: new PdokGeocoder(),
  plaatsenZoeker: new OverpassPlaatsenZoeker(),
});

const winkels = await geo.plaatsenInStraal("3512 AB", 2, {
  tags: { shop: "supermarket" },
  max: 10,
});

for (const winkel of winkels) {
  console.log(winkel.naam, winkel.afstandKm.toFixed(1), "km");
}
```

Personal trainers zijn vaak een combinatie van tags; geef meerdere waarden mee:

```ts
const trainers = await geo.plaatsenInStraal("3512 AB", 5, {
  tags: {
    leisure: ["fitness_centre", "sports_centre"],
    sport: ["fitness", "personal_training"],
  },
  naam: /trainer|personal/i,
});
```

## Voorbeeld: kandidaten uit een eigen lijst

```ts
const binnen = await geo.binnenStraal("3512 AB", ["3512 CD", "1012 JS", "9999 ZZ"], 10);
for (const regel of binnen) {
  console.log(regel.naar.postcode.pc6 ?? regel.naar.postcode.pc4, regel.afstandKm.toFixed(1));
}
```

## Bronnen en grenzen

- **PDOK Locatieserver** gebruikt BAG-gegevens van het Kadaster. De publieke dienst heeft
  gebruiksvoorwaarden en snelheidsgrenzen; kies voor productie een passende afspraak of eigen
  installatie. De bibliotheek cachet per postcode en adres, maar doet geen belofte over
  beschikbaarheid.
- **OSM/Overpass** is communitydata. Gebruik de standaard-endpoint niet voor zware of commerciële
  productie zonder de [Overpass-gebruiksvoorwaarden](https://wiki.openstreetmap.org/wiki/Overpass_API)
  en de OSM-attributie te respecteren. Kies bij volume een eigen of toegestane mirror.
- **Nauwkeurigheid**: een PC4-centroïde is grover dan een PC6. De bibliotheek noemt de indicatieve
  nauwkeurigheid (`nauwkeurigheidKm`) en liegt niet over een exacte positie. De exacte locatie van
  een persoon of voertuig hoort hier niet in; gebruik daarvoor een aparte, beveiligde stroom.
- **Geen juridische of fiscale betekenis**: de uitkomst is een technische schatting.

## API in het kort

| Export | Doel |
|---|---|
| `normaliseerPostcode`, `eisPostcode`, `formatteerPostcode` | Postcodes lezen en tonen |
| `afstandKm`, `benaderdeWegKm`, `maakAfstand` | Hemelsbreed en benaderd |
| `ligtBinnenStraal`, `puntenBinnenStraal` | Coördinaten filteren |
| `PdokGeocoder` | Postcode/adres → punt via PDOK (BAG/Kadaster) |
| `OverpassPlaatsenZoeker` | Voorzieningen binnen een straal via OSM |
| `PostcodeAfstand` | De combinatielaag met cache en sortering |
| `PostcodeFout` | Stabiele foutcodes en Nederlandse meldingen |

## Ontwikkelen

```bash
pnpm install
pnpm test
pnpm typecheck
pnpm lint
pnpm build
```

De tests gebruiken geen netwerk: alle externe antwoorden worden vervangen door een nep-`fetch`.

## Kaartcomponenten (React)

`postcode-afstand/kaart` levert drie React-componenten met een OpenStreetMap-kaart (Leaflet 1.9.4).
React 19 is een optionele peer dependency: wie alleen de rekenfuncties gebruikt, heeft React niet nodig.

```ts
import "leaflet/dist/leaflet.css";
import "postcode-afstand/kaart.css";
import { AdresZoekveld, Straalkaart, Nabijheidskaart } from "postcode-afstand/kaart";
```

- **`AdresZoekveld`**: postcode met huisnummer of een vrij adres, met suggesties van PDOK
  (`new PdokAdresZoeker()`). Toont na de keuze of het punt een adres (BAG) of alleen een postcode is.
- **`Straalkaart`**: een middelpunt met een halfdoorzichtige cirkel (hemelsbreed); de kaart zoomt zo
  dat de cirkel net past.
- **`Nabijheidskaart`**: het startpunt en de gevonden punten met een genummerde lijst ernaast. Geen
  cirkel: de kaart zoomt zo dat start en alle punten net passen. Een klik op een punt of regel opent
  een venster met de meegestuurde info (`titel`, `adres`, `info`; altijd als tekst, nooit als HTML).

### Beweging (immersieve varianten)

Standaard aan, en stil bij `prefers-reduced-motion: reduce` (dan staat direct de eindtoestand):
onderlijn bij focus, ontvouwende suggestielijst, skelet tijdens zoeken, groeiende cirkel, vallende
spelden, speld en regel die samen oplichten, skelet in de lijst tijdens berekenen.

Accent en alternatief staan uit tot je ze aanzet; gebruik hoogstens één accent per scherm.

| Component | Prop | Wat het doet |
|---|---|---|
| `AdresZoekveld` | `keuzeAnimatie` (accent) | Een speld valt in bij een gekozen adres |
| | `focusEffect="ring"` (alternatief) | Een kleurverloop loopt eenmaal rond het veld; `"geen"` zet de lijn uit |
| `Straalkaart` | `vlieg` (accent) | De kaart vliegt naar een nieuw gebied in plaats van te springen |
| | `middelpuntPuls` (alternatief) | Het middelpunt pulseert twee keer |
| `Nabijheidskaart` | `pannen` (accent) | Een klik op een regel vliegt de kaart naar het punt |
| | `schuiven` (alternatief) | Regels glijden naar hun nieuwe plek bij een nieuwe volgorde |
| | `routelijn` (alternatief) | Tekent de route van het startpunt naar het gekozen punt en zoomt op de hele route |

`routelijn` vraagt één extra aanroep per gekozen punt: geef er een `RouteLijnBepaler` aan mee, zoals
`OpenrouteserviceRouter` (`POST {basisUrl}/v2/directions/{profiel}/geojson`). Een fout verschijnt als
melding; de kaart en de lijst blijven werken. Het ontwerp en de beweging staan in
`design/kaart/immersief.html`.

### Afstand via de weg

```ts
import { binnenRouteafstand, OpenrouteserviceRouter } from "postcode-afstand";

// De browser praat met de eigen backend; die voegt de API-sleutel uit het beheerpaneel toe.
const router = new OpenrouteserviceRouter({ basisUrl: "/api/route" });
const uitkomst = await binnenRouteafstand(start, 4, puntenUitDatabase, { router });
// uitkomst.bron is "route"; zonder router "geschat" (hemelsbreed maal de omwegfactor).
```

Eerst valt alles af wat hemelsbreed verder ligt dan de grens (een route is nooit korter), daarna
vraagt de router de afstand via de weg voor de rest. Faalt de routedienst, dan faalt de functie:
er komt nooit stil een geschatte lijst terug. De backendroute stuurt `POST {basisUrl}/v2/matrix/{profiel}`
door naar `https://api.openrouteservice.org` met de kopregel `Authorization: <sleutel>`.

### Huisstijl en donker thema

Alle kleuren zijn CSS-variabelen (`--pa-primair`, `--pa-start`, `--pa-tekst`, …, zie `src/kaart/kaart.css`).
Zet ze in de eigen app, of zet `data-pa-thema="donker"` op een omhullend element.

### Kaarttegels

Standaard `tile.openstreetmap.org` met de verplichte bronvermelding. Die server is bedoeld voor
beperkt gebruik; geef voor productie met veel verkeer een eigen tegelbron mee via de prop `tegels`.

### Demo

`pnpm demo` start een demopagina op `http://localhost:5199` met de echte componenten en live PDOK.
