import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

// Unit tests target the pure logic modules (lib/*.test.ts). The "@/" alias
// mirrors tsconfig so tests import the same way app code does.
export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./", import.meta.url)),
    },
  },
  test: {
    environment: "node",
    // Some tests re-import lib/subsplash per case, which can pass 5s on a
    // busy machine or CI runner.
    testTimeout: 20_000,
    include: ["lib/**/*.test.ts"],
  },
});
