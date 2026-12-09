import { publicRoute } from '@/server/http';
import { activeBranding } from '@/server/services/periods';

// Tanpa login: halaman login juga menampilkan logo dan favicon periode aktif.
// no-cache: periode aktif bisa berganti kapan saja, jadi browser selalu menanyakan ulang.
// Gambarnya sendiri tetap di-cache lama lewat URL berversi.
export const GET = publicRoute(async ({ db }) => Response.json(await activeBranding(db), { headers: { 'cache-control': 'no-cache' } }));
