export const MAX_PASTED_LINES = 50;
const MAX_TITLE = 200;

export interface PastedLine {
  title: string;
  /** Full text when the line does not fit in a title. */
  description?: string;
}

// "- milk", "* milk", "• milk", "1. milk", "2) milk", each with an optional checkbox.
const MARKER = /^(?:[-*+•·‣◦\u2013\u2014]\s+|\d{1,3}[.)]\s+)?(?:\[[ xX]?\]\s*|[☐☑☒✓✔✅]\s*)?/u;

/** One task per non-empty line, without the list marker. */
export function parsePastedLines(text: string): PastedLine[] {
  return text
    .split(/\r\n|\r|\n|\u2028/)
    .map((line) => line.trim().replace(MARKER, '').trim())
    .filter(Boolean)
    .map((line) =>
      line.length > MAX_TITLE
        ? { title: `${line.slice(0, MAX_TITLE - 1).trimEnd()}…`, description: line.slice(0, 5000) }
        : { title: line },
    );
}
