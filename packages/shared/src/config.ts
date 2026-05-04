import { config as dotenvConfig } from "dotenv";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";

// Walk up from cwd until a .env file is found — works regardless of which
// directory npm workspaces sets as the script's working directory.
function findEnv(dir: string): string | undefined {
  const candidate = join(dir, ".env");
  if (existsSync(candidate)) return candidate;
  const parent = dirname(dir);
  return parent === dir ? undefined : findEnv(parent);
}

const envPath = findEnv(process.cwd());
if (envPath) dotenvConfig({ path: envPath });

export const config = {
  DATABASE_URL:
    process.env["DATABASE_URL"] ??
    "postgres://postgres:password@localhost:5432/indexer",

  RPC_URL: process.env["RPC_URL"] ?? "https://rpc.sepolia.org",

  // well-known Hardhat account #0 — safe toy default, never fund on mainnet
  INDEXER_PRIVATE_KEY:
    process.env["INDEXER_PRIVATE_KEY"] ??
    "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80",

  TOKEN_CONTRACT_ADDRESS: process.env["TOKEN_CONTRACT_ADDRESS"] ?? "",

  START_BLOCK: BigInt(process.env["START_BLOCK"] ?? "0"),
  CHUNK_SIZE: Number(process.env["CHUNK_SIZE"] ?? "2000"),
  POLL_INTERVAL_MS: Number(process.env["POLL_INTERVAL_MS"] ?? "12000"),
  API_PORT: Number(process.env["API_PORT"] ?? "3000"),
  CONFIRMATIONS: Number(process.env["CONFIRMATIONS"] ?? "2"),
} as const;
