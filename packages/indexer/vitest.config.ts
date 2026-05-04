import { defineConfig } from "vitest/config";
import { fileURLToPath } from "url";
import { resolve, dirname } from "path";

const __dirname = dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  test: {
    globals: true,
    environment: "node",
    setupFiles: ["./tests/setup.ts"],
    fileParallelism: false, // avoids concurrent DDL race against shared postgres
    // Set env vars before any module is evaluated (avoids config.ts throwing on missing vars)
    env: {
      TOKEN_CONTRACT_ADDRESS: "0x1234567890123456789012345678901234567890",
      DATABASE_URL:
        process.env["TEST_DATABASE_URL"] ??
        "postgres://postgres:password@localhost:5432/indexer",
    },
  },
  resolve: {
    alias: {
      "@confidential-token-wallet-backend/shared": resolve(__dirname, "../shared/src/index.ts"),
    },
  },
});
