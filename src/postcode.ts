import { PostcodeFout } from "./fouten.js";

/** Een Nederlandse postcode, opgesplitst zonder iets te verzinnen. */
export interface Postcode {
  /** De invoer zoals de gebruiker die gaf, alleen aan de randen getrimd. */
  readonly ruw: string;
  /** Vier cijfers. */
  readonly cijfers: string;
  /** Twee letters, of `null` als de invoer alleen vier cijfers had. */
  readonly letters: string | null;
  /** Altijd de vier cijfers. */
  readonly pc4: string;
  /** Vier cijfers plus twee letters, of `null` bij een PC4. */
  readonly pc6: string | null;
  readonly land: "NL";
}

/**
 * Leest een Nederlandse postcode. `1234 AB`, `1234AB` en `1234` zijn geldig; een half adres
 * (`1234 A`) of een verkeerde vorm is ongeldig. De functie verzint geen letters of cijfers.
 */
export function normaliseerPostcode(waarde: string | null | undefined): Postcode | null {
  if (typeof waarde !== "string") return null;
  const schoon = waarde.replace(/\s+/g, "").toUpperCase();
  const m = /^([1-9][0-9]{3})([A-Z]{2})?$/.exec(schoon);
  if (!m) return null;
  const cijfers = m[1];
  const letters = m[2] ?? null;
  if (cijfers === undefined) return null;
  return {
    ruw: waarde.trim(),
    cijfers,
    letters,
    pc4: cijfers,
    pc6: letters === null ? null : `${cijfers}${letters}`,
    land: "NL",
  };
}

/** Zoals {@link normaliseerPostcode}, maar een ongeldige postcode geeft een Nederlandse fout. */
export function eisPostcode(waarde: string | null | undefined): Postcode {
  const postcode = normaliseerPostcode(waarde);
  if (postcode === null) {
    throw new PostcodeFout("ongeldige_postcode", `"${waarde ?? ""}" is geen geldige Nederlandse postcode.`);
  }
  return postcode;
}

/** `1234 AB`; bij een PC4 alleen `1234`. */
export function formatteerPostcode(postcode: Postcode): string {
  return postcode.letters === null ? postcode.pc4 : `${postcode.pc4} ${postcode.letters}`;
}

/** De sleutel voor cache en vergelijking: PC6 als die er is, anders PC4. */
export function postcodeSleutel(postcode: Postcode): string {
  return postcode.pc6 ?? postcode.pc4;
}

/** Of twee postcodes dezelfde PC6 (of, zonder letters, dezelfde PC4) zijn. */
export function zelfdePostcode(a: Postcode, b: Postcode): boolean {
  return postcodeSleutel(a) === postcodeSleutel(b);
}
