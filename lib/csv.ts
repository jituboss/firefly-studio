export type CsvRow = Record<string, string | number | null | undefined>;

const SIGNED_AMOUNT = /^[+-][\d\s.,%\p{Sc}]*( ?[A-Z]{3})?$/u;

/**
 * RFC 4180 quoting. A category called `Food, drink` or a note containing a
 * newline would otherwise shift every following column by one.
 */
function toCsvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  let text = String(value);
  // A spreadsheet runs a cell that starts like a formula, and payee names and
  // notes come from outside. Signed amounts are left as numbers.
  if (/^[=@\t\r]/.test(text) || (/^[+-]/.test(text) && !SIGNED_AMOUNT.test(text))) {
    text = `'${text}`;
  }
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export function rowsToCsv(rows: CsvRow[]): string {
  if (rows.length === 0) return '';
  // Union of every row's keys, not just the first row's, so an optional column
  // present only on later rows is not silently dropped.
  const columns = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  const lines = [
    columns.map(toCsvCell).join(','),
    ...rows.map((row) => columns.map((column) => toCsvCell(row[column])).join(',')),
  ];
  return lines.join('\r\n');
}
