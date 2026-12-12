/** People's formatted bodies: iOS's bound, in UTF-8 bytes. */
export const MATRIX_RICH_PERSON_MAX_BYTES = 65_536

/** Shared by the headless message projection and the renderer. Keep this module parser-free. */
export function withinPersonHtmlLimit(html: string): boolean {
  // A UTF-16 unit is at most 3 UTF-8 bytes: skip the encode for anything clearly inside.
  return html.length * 3 <= MATRIX_RICH_PERSON_MAX_BYTES ||
    new TextEncoder().encode(html).length <= MATRIX_RICH_PERSON_MAX_BYTES
}
