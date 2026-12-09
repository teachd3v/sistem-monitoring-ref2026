// Dibaca vinext (tidak ada Next.js di proyek ini). Hanya dipakai untuk header keamanan.

const SECURITY_HEADERS = [
  // Halaman tidak boleh disematkan di situs lain (mencegah clickjacking di halaman login).
  { key: 'Content-Security-Policy', value: "frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'" },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'same-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=()' },
  { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' },
];

/** @type {{ headers: () => Promise<{ source: string; headers: { key: string; value: string }[] }[]> }} */
const config = {
  async headers() {
    return [{ source: '/:path*', headers: SECURITY_HEADERS }];
  },
};

export default config;
