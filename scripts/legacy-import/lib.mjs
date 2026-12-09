import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { parse } from 'csv-parse/sync';

export function parseArgs(argv, defaults) {
  const args = { ...defaults };
  for (let i = 0; i < argv.length; i++) {
    const match = argv[i].match(/^--([\w-]+)$/);
    if (!match || argv[i + 1] === undefined) throw new Error(`Argumen tidak dikenal: ${argv[i]}`);
    args[match[1]] = argv[++i];
  }
  return args;
}

export function readCsv(filePath) {
  return parse(fs.readFileSync(filePath), { columns: true, skip_empty_lines: true });
}

/** UUID deterministik dari sebuah nilai, supaya impor ulang menghasilkan id yang sama. */
export function stableId(namespace, value) {
  const hex = createHash('sha256').update(`${namespace}:${value}`).digest('hex');
  const variant = ((parseInt(hex[16], 16) & 0x3) | 0x8).toString(16);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

export function sqlLiteral(value) {
  if (value === null || value === undefined) return 'NULL';
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value)) throw new Error(`Angka di luar batas integer: ${value}`);
    return String(value);
  }
  if (typeof value === 'boolean') return value ? '1' : '0';
  return `'${String(value).replaceAll("'", "''")}'`;
}

// D1 membatasi satu statement SQL maksimal 100 KB.
const MAX_STATEMENT_BYTES = 90_000;

export function insertStatements(table, rows) {
  if (rows.length === 0) return [];
  const columns = Object.keys(rows[0]);
  const head = `INSERT INTO ${table} (${columns.join(', ')}) VALUES\n`;
  const statements = [];
  let values = [];
  let size = Buffer.byteLength(head);

  for (const row of rows) {
    const tuple = `  (${columns.map(column => sqlLiteral(row[column])).join(', ')})`;
    const tupleSize = Buffer.byteLength(tuple) + 2;
    if (values.length > 0 && size + tupleSize > MAX_STATEMENT_BYTES) {
      statements.push(`${head}${values.join(',\n')};`);
      values = [];
      size = Buffer.byteLength(head);
    }
    values.push(tuple);
    size += tupleSize;
  }
  statements.push(`${head}${values.join(',\n')};`);
  return statements;
}

export function ensureDir(dirPath) {
  fs.mkdirSync(dirPath, { recursive: true });
}

export function resolveFromRoot(...segments) {
  return path.resolve(import.meta.dirname, '..', '..', ...segments);
}
