// Ubah isi file rekening koran (CSV/XLSX yang sudah dibaca jadi tabel) menjadi
// baris untuk API upload. Validasi isi dilakukan di server.

export type Cell = string | number | boolean | Date | null | undefined;

export const REQUIRED_COLUMNS = ['Date', 'Description', 'Amount', 'FT Number'] as const;

export interface StatementRow {
  line: number;
  date: string;
  description: string;
  amount: string;
  ftNumber: string;
}

export interface StatementTable {
  headers: string[];
  missing: string[];
  rows: StatementRow[];
}

const pad = (value: number) => String(value).padStart(2, '0');

/** Sel tanggal Excel dibaca sebagai Date UTC yang mewakili jam dinding lokal. */
function cellText(cell: Cell): string {
  if (cell === null || cell === undefined) return '';
  if (cell instanceof Date) {
    if (Number.isNaN(cell.getTime())) return '';
    return `${cell.getUTCFullYear()}-${pad(cell.getUTCMonth() + 1)}-${pad(cell.getUTCDate())} ${pad(cell.getUTCHours())}:${pad(cell.getUTCMinutes())}:${pad(cell.getUTCSeconds())}`;
  }
  return String(cell).trim();
}

const normalize = (header: string) => header.trim().toLowerCase().replace(/\s+/g, ' ');

export function toStatementTable(table: Cell[][]): StatementTable {
  const [headerRow = [], ...body] = table;
  const headers = headerRow.map(cellText);
  const index = new Map(headers.map((header, i) => [normalize(header), i]));
  const missing = REQUIRED_COLUMNS.filter(column => !index.has(normalize(column)));
  if (missing.length > 0) return { headers: headers.filter(Boolean), missing, rows: [] };

  const column = (row: Cell[], name: (typeof REQUIRED_COLUMNS)[number]) => cellText(row[index.get(normalize(name))!]);
  const rows: StatementRow[] = [];
  body.forEach((row, i) => {
    if (row.every(cell => cellText(cell) === '')) return;
    rows.push({
      line: i + 2,
      date: column(row, 'Date'),
      description: column(row, 'Description'),
      amount: column(row, 'Amount'),
      ftNumber: column(row, 'FT Number'),
    });
  });
  return { headers, missing: [], rows };
}

/** Pemisah CSV ditebak dari baris pertama: titik koma (Excel Indonesia) atau koma. */
export function detectDelimiter(text: string): ',' | ';' {
  const firstLine = text.split(/\r?\n/, 1)[0] ?? '';
  return (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ';' : ',';
}

/** Baca File di browser menjadi tabel. */
export async function readStatementFile(file: File): Promise<StatementTable> {
  if (/\.xlsx$/i.test(file.name)) {
    const { readSheet } = await import('read-excel-file/browser');
    return toStatementTable((await readSheet(file)) as Cell[][]);
  }
  if (/\.csv$/i.test(file.name)) {
    const { parse } = await import('csv-parse/browser/esm/sync');
    const text = (await file.text()).replace(/^\uFEFF/, '');
    const records = parse(text, { delimiter: detectDelimiter(text), relax_column_count: true, skip_empty_lines: true }) as string[][];
    return toStatementTable(records);
  }
  throw new Error('Format file harus .csv atau .xlsx.');
}
