import type { CurrentUser } from '../../src/server/auth/permissions';
import type { TestD1 } from './d1';

// Data contoh kecil dan fiktif. Tidak memakai data backup sehingga tes bisa jalan di mana saja.
export const ids = {
  period: 'p-2026',
  oldPeriod: 'p-2025',
  organA: 'organ-a',
  organB: 'organ-b',
  campaignA: 'campaign-a',
  campaignB: 'campaign-b',
  oldCampaign: 'campaign-old',
} as const;

export const users = {
  admin: { id: 'u-admin', email: 'admin@example.test', displayName: 'Admin', role: 'admin', organId: null },
  validator: { id: 'u-validator', email: 'validator@example.test', displayName: 'Validator', role: 'validator', organId: null },
  finance: { id: 'u-finance', email: 'finance@example.test', displayName: 'Finance', role: 'finance', organId: 'organ-a' },
  viewerA: { id: 'u-viewer', email: 'viewer@example.test', displayName: 'Viewer A', role: 'viewer', organId: 'organ-a' },
} satisfies Record<string, CurrentUser>;

export const INITIAL_UPDATED_AT = '2026-02-15T00:00:00.000Z';

export function seedFixture(db: TestD1) {
  db.sqlite.exec(`
    INSERT INTO periods (id, code, name, starts_on, ends_on, target_amount, is_active) VALUES
      ('p-2026', 'REF2026', 'Kampanye 2026', '2026-02-01', '2026-03-31', 1000000, 1),
      ('p-2025', 'REF2025', 'Kampanye 2025', '2025-03-01', '2025-04-30', 500000, 0);
    INSERT INTO period_targets (id, period_id, label, starts_on, ends_on, cumulative_target) VALUES
      ('t1', 'p-2026', 'Pekan 1', '2026-02-01', '2026-02-07', 100000),
      ('t2', 'p-2026', 'Pekan 2', '2026-02-08', '2026-02-14', 300000);
    INSERT INTO organs (id, code, name) VALUES ('organ-a', 'A', 'Organ A'), ('organ-b', 'B', 'Organ B');
    INSERT INTO campaigns (id, period_id, name, organ_id, default_donation_type, unique_code) VALUES
      ('campaign-a', 'p-2026', 'Campaign A', 'organ-a', 'infak_umum', '11'),
      ('campaign-b', 'p-2026', 'Campaign B', 'organ-b', 'zakat_umum', '22'),
      ('campaign-old', 'p-2025', 'Campaign Lama', 'organ-a', 'wakaf', '11');
    INSERT INTO users (id, email, display_name, role, organ_id) VALUES
      ('u-admin', 'admin@example.test', 'Admin', 'admin', NULL),
      ('u-validator', 'validator@example.test', 'Validator', 'validator', NULL),
      ('u-finance', 'finance@example.test', 'Finance', 'finance', 'organ-a'),
      ('u-viewer', 'viewer@example.test', 'Viewer A', 'viewer', 'organ-a');
    INSERT INTO users (id, email, display_name, role, organ_id, is_active) VALUES
      ('u-inactive', 'nonaktif@example.test', 'Nonaktif', 'validator', NULL, 0);
  `);

  const insert = db.sqlite.prepare(`
    INSERT INTO transactions (id, period_id, ft_number, transacted_at, donor_name, description, amount,
      source_organ_id, campaign_id, program_organ_id, donation_type_code, donor_type, category, method,
      status, review_note, validated_by, validated_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const validated = (id: string, at: string, donor: string, amount: number, campaign: string, organ: string, category: string, period = 'p-2026') =>
    insert.run(id, period, `FT-${id}`, at, donor, 'Transfer', amount, 'organ-a', campaign, organ, 'infak_umum',
      'individu', category, 'transfer', 'validated', null, 'u-validator', '2026-02-15T00:00:00.000Z', INITIAL_UPDATED_AT);

  validated('tx-1', '2026-02-02 10:00:00', 'Andi', 50000, 'campaign-a', 'organ-a', 'uang');
  validated('tx-2', '2026-02-02 23:59:59', 'Andi', 20000, 'campaign-a', 'organ-a', 'barang');
  validated('tx-3', '2026-02-09 08:00:00', '', 100000, 'campaign-b', 'organ-b', 'uang');
  validated('tx-old', '2025-03-05 08:00:00', 'Lama', 999, 'campaign-old', 'organ-a', 'uang', 'p-2025');

  const untagged = (id: string, at: string, donor: string, amount: number, status: string, note: string | null) =>
    insert.run(id, 'p-2026', `FT-${id}`, at, donor, 'Transfer masuk', amount, 'organ-b', 'campaign-a', 'organ-a',
      null, null, null, null, status, note, null, null, INITIAL_UPDATED_AT);

  untagged('tx-pending', '2026-02-10 09:00:00', 'Budi 100%', 7000, 'pending', null);
  untagged('tx-rejected', '2026-02-11 09:00:00', 'Citra', 1000, 'rejected', 'duplikat');
  untagged('tx-review', '2026-02-12 09:00:00', 'Dewi_x', 3000, 'review', 'cek mutasi');
}
