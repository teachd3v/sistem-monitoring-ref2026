-- Alumni TEACH masih satu organ dengan TEACH, jadi digabung.
-- Semua data Alumni TEACH (campaign, pengguna, transaksi, event, kemitraan) dipindah ke TEACH,
-- lalu Alumni TEACH dinonaktifkan (tidak dihapus) supaya riwayatnya tetap bisa dilacak.
-- Nama campaign tidak diubah, mis. "Infak Alumni TEACH" tetap ada sebagai campaign TEACH.
-- Daftar baris yang dipindah dicatat di audit_log, jadi penggabungan bisa dibalik kalau perlu.
-- Tidak melakukan apa-apa kalau salah satu organ tidak ada (mis. database tes yang kosong).

INSERT INTO audit_log (id, user_id, action, entity_type, entity_id, details)
SELECT
  lower(hex(randomblob(16))),
  NULL,
  'organ.merge',
  'organ',
  alumni.id,
  json_object(
    'intoOrganId', teach.id,
    'campaigns', json((SELECT json_group_array(id) FROM campaigns WHERE organ_id = alumni.id)),
    'users', json((SELECT json_group_array(id) FROM users WHERE organ_id = alumni.id)),
    'sourceTransactions', json((SELECT json_group_array(id) FROM transactions WHERE source_organ_id = alumni.id)),
    'programTransactions', json((SELECT json_group_array(id) FROM transactions WHERE program_organ_id = alumni.id)),
    'events', json((SELECT json_group_array(id) FROM events WHERE organ_id = alumni.id)),
    'partnerships', json((SELECT json_group_array(id) FROM partnerships WHERE organ_id = alumni.id))
  )
FROM organs AS alumni
JOIN organs AS teach ON teach.code = 'TEACH'
WHERE alumni.code = 'Alumni TEACH' AND alumni.is_active = 1;

UPDATE campaigns SET organ_id = (SELECT id FROM organs WHERE code = 'TEACH')
WHERE organ_id = (SELECT id FROM organs WHERE code = 'Alumni TEACH')
  AND EXISTS (SELECT 1 FROM organs WHERE code = 'TEACH');

UPDATE users SET organ_id = (SELECT id FROM organs WHERE code = 'TEACH')
WHERE organ_id = (SELECT id FROM organs WHERE code = 'Alumni TEACH')
  AND EXISTS (SELECT 1 FROM organs WHERE code = 'TEACH');

UPDATE transactions SET source_organ_id = (SELECT id FROM organs WHERE code = 'TEACH')
WHERE source_organ_id = (SELECT id FROM organs WHERE code = 'Alumni TEACH')
  AND EXISTS (SELECT 1 FROM organs WHERE code = 'TEACH');

UPDATE transactions SET program_organ_id = (SELECT id FROM organs WHERE code = 'TEACH')
WHERE program_organ_id = (SELECT id FROM organs WHERE code = 'Alumni TEACH')
  AND EXISTS (SELECT 1 FROM organs WHERE code = 'TEACH');

UPDATE events SET organ_id = (SELECT id FROM organs WHERE code = 'TEACH')
WHERE organ_id = (SELECT id FROM organs WHERE code = 'Alumni TEACH')
  AND EXISTS (SELECT 1 FROM organs WHERE code = 'TEACH');

UPDATE partnerships SET organ_id = (SELECT id FROM organs WHERE code = 'TEACH')
WHERE organ_id = (SELECT id FROM organs WHERE code = 'Alumni TEACH')
  AND EXISTS (SELECT 1 FROM organs WHERE code = 'TEACH');

UPDATE organs SET is_active = 0
WHERE code = 'Alumni TEACH'
  AND EXISTS (SELECT 1 FROM organs WHERE code = 'TEACH');
