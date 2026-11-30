/** Foutcodes van de postcode- en afstandsbibliotheek. */
export type PostcodeFoutCode =
  | "ongeldige_postcode"
  | "ongeldige_coordinaat"
  | "ongeldige_filter"
  | "geen_locatie"
  | "netwerk"
  | "provider";

/** Een fout met een stabiele code en een Nederlandse melding. */
export class PostcodeFout extends Error {
  readonly code: PostcodeFoutCode;

  constructor(code: PostcodeFoutCode, message: string) {
    super(message);
    this.name = "PostcodeFout";
    this.code = code;
  }
}
