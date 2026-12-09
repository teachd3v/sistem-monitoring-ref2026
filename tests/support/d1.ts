// D1Database tiruan di atas node:sqlite (engine SQLite yang sama), cukup untuk
// API yang dipakai repository: prepare/bind/all/first/run dan batch.
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

class Statement {
  constructor(
    private readonly db: DatabaseSync,
    readonly sql: string,
    private readonly params: SQLInputValue[] = [],
  ) {}

  bind(...params: unknown[]) {
    return new Statement(this.db, this.sql, params as SQLInputValue[]);
  }

  private prepared() {
    return this.db.prepare(this.sql);
  }

  returnsRows() {
    return this.prepared().columns().length > 0;
  }

  allSync<T>() {
    const results = this.prepared().all(...this.params) as T[];
    return { results, success: true, meta: { changes: 0 } };
  }

  async all<T>() {
    return this.allSync<T>();
  }

  async first<T>(column?: string) {
    const row = (this.prepared().get(...this.params) ?? null) as Record<string, unknown> | null;
    if (row && column) return row[column] as T;
    return row as T | null;
  }

  runSync() {
    const result = this.prepared().run(...this.params);
    return { results: [], success: true, meta: { changes: Number(result.changes) } };
  }

  async run() {
    return this.runSync();
  }
}

export class TestD1 {
  readonly sqlite: DatabaseSync;

  constructor() {
    this.sqlite = new DatabaseSync(':memory:');
    this.sqlite.exec('PRAGMA foreign_keys = ON');
  }

  prepare(sql: string) {
    return new Statement(this.sqlite, sql);
  }

  async batch(statements: Statement[]) {
    // Sinkron dari BEGIN sampai COMMIT supaya batch lain (Promise.all) tidak menyela.
    this.sqlite.exec('BEGIN');
    try {
      const results = [];
      for (const statement of statements) {
        results.push(statement.returnsRows() ? statement.allSync() : statement.runSync());
      }
      this.sqlite.exec('COMMIT');
      return results;
    } catch (error) {
      this.sqlite.exec('ROLLBACK');
      throw error;
    }
  }

  asD1() {
    return this as unknown as D1Database;
  }
}

export function migratedDb(): TestD1 {
  const db = new TestD1();
  const dir = path.resolve(import.meta.dirname, '../../db/migrations');
  for (const file of readdirSync(dir).filter(name => name.endsWith('.sql')).sort()) {
    db.sqlite.exec(readFileSync(path.join(dir, file), 'utf8'));
  }
  return db;
}
