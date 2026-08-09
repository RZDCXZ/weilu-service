import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL(".", import.meta.url)),
    },
  },
  test: {
    env: {
      TESTCONTAINERS_RYUK_DISABLED: "true",
    },
    environment: "node",
    fileParallelism: false,
    hookTimeout: 60_000,
    include: ["tests/**/*.test.ts"],
    testTimeout: 30_000,
  },
});
