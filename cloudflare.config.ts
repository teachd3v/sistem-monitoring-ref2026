import { readFileSync } from "node:fs";
import { bindings, defineConfig, defineWorker } from "cf/config";

// Nilai Cloudflare Access tidak rahasia (team domain & AUD tag), tapi beda per akun.
// Isi lewat environment saat deploy: ACCESS_TEAM_DOMAIN=https://<tim>.cloudflareaccess.com
// dan ACCESS_AUD=<application audience tag>. Kosong = semua request ditolak di produksi.
const accessTeamDomain = process.env.ACCESS_TEAM_DOMAIN ?? "";
const accessAud = process.env.ACCESS_AUD ?? "";

/** Email login palsu untuk `vite dev`, dari .dev.vars (tidak ikut build produksi). */
function devAuthEmail(): string {
  try {
    const line = readFileSync(".dev.vars", "utf8")
      .split(/\r?\n/)
      .find((entry) => entry.startsWith("DEV_AUTH_EMAIL="));
    return line?.slice("DEV_AUTH_EMAIL=".length).trim() ?? "";
  } catch {
    return "";
  }
}

export default defineConfig({
  worker: (ctx) =>
    defineWorker({
      name: "monitoring-ref",
      entrypoint: "vinext/server/fetch-handler",
      compatibilityDate: "2026-12-08",
      assets: {
        htmlHandling: "none",
        notFoundHandling: "none",
        runWorkerFirst: ["/*", "!/_next/static/*", "!/*/_next/static/*"],
      },
      observability: {
        enabled: true,
        logs: { enabled: true, invocationLogs: true },
      },
      env: {
        ASSETS: bindings.assets(),
        // ID hanya untuk deploy; dev lokal tetap memakai database lokal yang sudah berisi data.
        DB: bindings.d1(
          ctx.mode === "development" ? { name: "monitoring-ref" } : { name: "monitoring-ref", id: "3fc5f58a-f64d-4986-bd27-b6663834c99a" },
        ),
        FILES: bindings.r2({ name: "monitoring-ref-files" }),
        // Membuat foto mini lampiran (paket Free: 5.000 transformasi unik per bulan).
        IMAGES: bindings.images(),
        ACCESS_TEAM_DOMAIN: bindings.text(accessTeamDomain),
        ACCESS_AUD: bindings.text(accessAud),
        ...(ctx.mode === "development" ? { DEV_AUTH_EMAIL: bindings.text(devAuthEmail()) } : {}),
      },
    }),
});
