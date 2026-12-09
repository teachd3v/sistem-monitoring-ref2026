import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { migratedDb } from './support/d1';
import { seedFixture } from './support/fixture';

const MIGRATION = readFileSync(path.join(__dirname, '../db/migrations/0004_merge_alumni_teach.sql'), 'utf8');

describe('migrasi gabung Alumni TEACH ke TEACH', () => {
  it('memindah semua data ke TEACH, menonaktifkan Alumni TEACH, dan mencatat baris yang dipindah', () => {
    const db = migratedDb();
    seedFixture(db);
    db.sqlite.exec("UPDATE organs SET code = 'Alumni TEACH' WHERE id = 'organ-a'; UPDATE organs SET code = 'TEACH' WHERE id = 'organ-b';");

    db.sqlite.exec(MIGRATION);
    // Aman dijalankan ulang: tidak ada yang berubah lagi dan audit tidak dobel.
    db.sqlite.exec(MIGRATION);

    const count = (sql: string) => (db.sqlite.prepare(sql).get() as { n: number }).n;
    expect(count("SELECT COUNT(*) AS n FROM campaigns WHERE organ_id = 'organ-a'")).toBe(0);
    expect(count("SELECT COUNT(*) AS n FROM users WHERE organ_id = 'organ-a'")).toBe(0);
    expect(count("SELECT COUNT(*) AS n FROM transactions WHERE source_organ_id = 'organ-a' OR program_organ_id = 'organ-a'")).toBe(0);
    expect(count("SELECT COUNT(*) AS n FROM campaigns WHERE organ_id = 'organ-b'")).toBe(3);
    expect(db.sqlite.prepare("SELECT is_active FROM organs WHERE id = 'organ-a'").get()).toEqual({ is_active: 0 });

    const audit = db.sqlite.prepare("SELECT entity_id, details FROM audit_log WHERE action = 'organ.merge'").all() as { entity_id: string; details: string }[];
    expect(audit).toHaveLength(1);
    expect(audit[0].entity_id).toBe('organ-a');
    const details = JSON.parse(audit[0].details);
    expect(details).toMatchObject({ intoOrganId: 'organ-b', events: [], partnerships: [] });
    expect(details.campaigns.sort()).toEqual(['campaign-a', 'campaign-old']);
    expect(details.users.sort()).toEqual(['u-finance', 'u-viewer']);
    expect(details.programTransactions).toHaveLength(6);
    expect(details.sourceTransactions.sort()).toEqual(['tx-1', 'tx-2', 'tx-3', 'tx-old']);
  });

  it('tidak mengubah apa pun kalau organ TEACH tidak ada', () => {
    const db = migratedDb();
    seedFixture(db);
    db.sqlite.exec("UPDATE organs SET code = 'Alumni TEACH' WHERE id = 'organ-a';");
    db.sqlite.exec(MIGRATION);
    expect(db.sqlite.prepare("SELECT is_active FROM organs WHERE id = 'organ-a'").get()).toEqual({ is_active: 1 });
    expect(db.sqlite.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'organ.merge'").get()).toEqual({ n: 0 });
  });
});
