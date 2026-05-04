import type { FastifyInstance } from "fastify";
import { getDb, config } from "@confidential-token-wallet-backend/shared";

const BLOCK_TIME_MS = 12_000; // ~12 s per block on Sepolia / mainnet

async function fetchChainHead(): Promise<bigint> {
  const res = await fetch(config.RPC_URL, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", method: "eth_blockNumber", params: [], id: 1 }),
  });
  if (!res.ok) throw new Error(`RPC returned ${res.status}`);
  const { result, error } = (await res.json()) as { result?: string; error?: { message: string } };
  if (error) throw new Error(error.message);
  return BigInt(result!);
}

export async function lagRoutes(app: FastifyInstance): Promise<void> {
  app.get("/v0/lag", async (_req, reply) => {
    const db = getDb();

    const [[stateRow], chainHead] = await Promise.all([
      db<{ last_indexed_block: string }[]>`
        SELECT last_indexed_block FROM indexer_state WHERE singleton_key = 1
      `,
      fetchChainHead().catch((err: unknown) => {
        app.log.warn({ err }, "could not fetch chain head");
        return null;
      }),
    ]);

    const indexerBlock = BigInt(stateRow?.last_indexed_block ?? "0");

    if (chainHead === null) {
      return reply.status(503).send({
        error: "could not reach RPC to determine chain head",
        indexer_block: indexerBlock.toString(),
      });
    }

    // Subtract the confirmation buffer — that lag is intentional.
    const lag = chainHead - indexerBlock - BigInt(config.CONFIRMATIONS);
    const blocksBehind = lag > 0n ? Number(lag) : 0;
    const secondsBehind = Math.round((blocksBehind * BLOCK_TIME_MS) / 1000);

    return reply.send({
      indexer_block:   indexerBlock.toString(),
      chain_head:      chainHead.toString(),
      blocks_behind:   blocksBehind,
      seconds_behind:  secondsBehind,
      status:          blocksBehind === 0 ? "synced" : "syncing",
    });
  });
}
