import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import type { AdresSuggestie, AdresZoeker, GekozenAdres } from "../adreszoeker.js";
import { PostcodeFout } from "../fouten.js";

export interface AdresZoekveldProps {
  /** De bron van suggesties en details, bijvoorbeeld `new PdokAdresZoeker()`. */
  zoeker: AdresZoeker;
  /** Het gekozen adres (gecontroleerd); `null` als er niets gekozen is. */
  waarde: GekozenAdres | null;
  onWijzig: (adres: GekozenAdres | null) => void;
  label?: ReactNode;
  hulptekst?: ReactNode;
  placeholder?: string;
  /** Wachttijd na de laatste toets voordat er gezocht wordt, in ms. */
  vertragingMs?: number;
  /** Minimaal aantal tekens voordat er gezocht wordt. */
  minTekens?: number;
  uitgeschakeld?: boolean;
  id?: string;
  /**
   * Wat er gebeurt als het veld focus krijgt, naast de altijd zichtbare focusrand:
   * `onderlijn` (standaard) laat een lijn onderaan groeien, `ring` laat een kleurverloop eenmaal
   * rond het veld lopen (alternatief), `geen` doet niets.
   */
  focusEffect?: "onderlijn" | "ring" | "geen";
  /** Accent: bij een gekozen adres valt een speld in het bevestigingsblok. Standaard uit. */
  keuzeAnimatie?: boolean;
}

type Toestand =
  | { soort: "rust" }
  | { soort: "zoeken" }
  | { soort: "suggesties"; lijst: readonly AdresSuggestie[] }
  | { soort: "geen" }
  | { soort: "details" }
  | { soort: "fout"; melding: string };

function meldingVan(fout: unknown): string {
  return fout instanceof PostcodeFout ? fout.message : "Er ging iets mis bij het zoeken. Probeer het opnieuw.";
}

const Zoek = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
    <circle cx="11" cy="11" r="7" />
    <path d="m20 20-3.5-3.5" />
  </svg>
);
const Speld = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
    <path d="M12 21s-7-6.2-7-11a7 7 0 1 1 14 0c0 4.8-7 11-7 11z" />
    <circle cx="12" cy="10" r="2.5" />
  </svg>
);

/**
 * Invoer van een Nederlands adres of een postcode met suggesties (WAI-ARIA combobox met lijst).
 * Pijltjes kiezen, Enter bevestigt, Esc sluit. Na de keuze toont het veld hoe nauwkeurig het punt is.
 */
export function AdresZoekveld({
  zoeker,
  waarde,
  onWijzig,
  label = "Adres of postcode",
  hulptekst = "Vul een postcode met huisnummer in, of straat en plaats.",
  placeholder = "Bijvoorbeeld 3512 BK 1 of Janskerkhof 1, Utrecht",
  vertragingMs = 250,
  minTekens = 3,
  uitgeschakeld = false,
  id,
  focusEffect = "onderlijn",
  keuzeAnimatie = false,
}: AdresZoekveldProps) {
  const eigenId = useId();
  const veldId = id ?? `pa-adres-${eigenId}`;
  const lijstId = `${veldId}-lijst`;
  const hulpId = `${veldId}-hulp`;
  const [tekst, setTekst] = useState(waarde?.weergave ?? "");
  const [toestand, setToestand] = useState<Toestand>({ soort: "rust" });
  const [actief, setActief] = useState(0);
  const lopend = useRef<AbortController | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Een nieuwe waarde van buiten zet de tekst gelijk (aanpassen tijdens het renderen, zonder effect).
  const [vorige, setVorige] = useState(waarde);
  if (vorige !== waarde) {
    setVorige(waarde);
    if (waarde !== null) setTekst(waarde.weergave);
  }

  useEffect(
    () => () => {
      lopend.current?.abort();
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  function stopLopend() {
    lopend.current?.abort();
    lopend.current = null;
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  }

  function typ(nieuw: string) {
    setTekst(nieuw);
    if (waarde !== null) onWijzig(null);
    stopLopend();
    if (nieuw.trim().length < minTekens) {
      setToestand({ soort: "rust" });
      return;
    }
    setToestand({ soort: "zoeken" });
    timer.current = setTimeout(() => {
      const afbreker = new AbortController();
      lopend.current = afbreker;
      zoeker
        .suggesties(nieuw, afbreker.signal)
        .then((lijst) => {
          if (afbreker.signal.aborted) return;
          setActief(0);
          setToestand(lijst.length === 0 ? { soort: "geen" } : { soort: "suggesties", lijst });
        })
        .catch((fout: unknown) => {
          if (afbreker.signal.aborted) return;
          setToestand({ soort: "fout", melding: meldingVan(fout) });
        });
    }, vertragingMs);
  }

  function kies(s: AdresSuggestie) {
    stopLopend();
    setTekst(s.weergave);
    setToestand({ soort: "details" });
    const afbreker = new AbortController();
    lopend.current = afbreker;
    zoeker
      .details(s.id, afbreker.signal)
      .then((adres) => {
        if (afbreker.signal.aborted) return;
        if (adres === null) {
          setToestand({ soort: "fout", melding: "Van dit adres is geen locatie bekend. Kies een ander adres." });
          return;
        }
        setToestand({ soort: "rust" });
        onWijzig(adres);
      })
      .catch((fout: unknown) => {
        if (afbreker.signal.aborted) return;
        setToestand({ soort: "fout", melding: meldingVan(fout) });
      });
  }

  function toets(e: KeyboardEvent<HTMLInputElement>) {
    if (toestand.soort !== "suggesties") {
      if (e.key === "Escape") setToestand({ soort: "rust" });
      return;
    }
    const n = toestand.lijst.length;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActief((a) => (a + 1) % n);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActief((a) => (a - 1 + n) % n);
    } else if (e.key === "Enter") {
      e.preventDefault();
      const s = toestand.lijst[actief];
      if (s) kies(s);
    } else if (e.key === "Escape") {
      e.preventDefault();
      setToestand({ soort: "rust" });
    }
  }

  const open = toestand.soort === "suggesties";
  const bezig = toestand.soort === "zoeken" || toestand.soort === "details";
  const fout = toestand.soort === "fout" ? toestand.melding : toestand.soort === "geen" ? "Geen adres of postcode gevonden. Controleer de invoer." : null;
  const actiefId = open ? `${lijstId}-${actief}` : undefined;

  return (
    <div className="pa pa-veld">
      <label htmlFor={veldId}>{label}</label>
      <div className="pa-anker">
      <div className="pa-invoer" data-focus={focusEffect} data-fout={fout !== null ? "" : undefined}>
        {waarde !== null ? <Speld /> : <Zoek />}
        <input
          id={veldId}
          type="text"
          role="combobox"
          autoComplete="off"
          aria-autocomplete="list"
          aria-expanded={open}
          aria-controls={lijstId}
          aria-activedescendant={actiefId}
          aria-describedby={hulpId}
          aria-invalid={fout !== null || undefined}
          placeholder={placeholder}
          value={tekst}
          disabled={uitgeschakeld}
          onChange={(e) => typ(e.target.value)}
          onKeyDown={toets}
          onBlur={() => {
            if (toestand.soort === "suggesties") setTimeout(() => setToestand((t) => (t.soort === "suggesties" ? { soort: "rust" } : t)), 150);
          }}
        />
        {bezig ? <span className="pa-spinner" aria-hidden="true" /> : null}
      </div>
      {toestand.soort === "zoeken" ? (
        <div className="pa-lijst pa-skelet" aria-hidden="true">
          <div className="pa-skelregel" />
          <div className="pa-skelregel" />
        </div>
      ) : null}
      <ul className="pa-lijst pa-ontvouw" id={lijstId} role="listbox" aria-label="Suggesties" hidden={!open}>
        {open
          ? toestand.lijst.map((s, i) => {
              const [eerste, ...rest] = s.weergave.split(", ");
              return (
                <li
                  key={s.id}
                  id={`${lijstId}-${i}`}
                  role="option"
                  aria-selected={i === actief}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => kies(s)}
                >
                  {eerste}
                  <span className="pa-sub">{s.soort === "postcode" ? `Postcode${rest.length ? ` · ${rest.join(", ")}` : ""}` : rest.join(", ")}</span>
                </li>
              );
            })
          : null}
      </ul>
      </div>
      <p className="pa-hulp" id={hulpId} data-fout={fout !== null ? "" : undefined} role={fout !== null ? "alert" : undefined}>
        {fout ?? (bezig ? (toestand.soort === "details" ? "Locatie ophalen…" : "Adressen zoeken…") : hulptekst)}
      </p>
      {waarde !== null ? (
        <div className="pa-gekozen" role="status">
          {keuzeAnimatie ? (
            <span className="pa-val" aria-hidden="true">
              <Speld />
            </span>
          ) : null}
          {waarde.soort === "adres" ? (
            <>
              <span>Gevonden op adresniveau.</span>
              <span className="pa-chip">BAG-adres</span>
            </>
          ) : (
            <>
              <span>Alleen het midden van de postcode is bekend; afstanden zijn grover.</span>
              <span className="pa-chip" data-let-op="">
                Postcode
              </span>
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}
