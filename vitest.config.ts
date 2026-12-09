import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Terpisah dari vite.config.ts supaya tes jalan di Node tanpa plugin Cloudflare.
export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    include: ["tests/**/*.test.ts"],
    environment: "node",
  },
});
