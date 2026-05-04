import type { FastifyInstance } from "fastify";
import { getDb } from "@confidential-token-wallet-backend/shared";

export async function healthRoutes(app: FastifyInstance): Promise<void> {
  app.get("/v0/health", async (_req, reply) => {
    const db = getDb();

    try {
      const [state] = await db<{ last_indexed_block: string }[]>`
        SELECT last_indexed_block FROM indexer_state WHERE singleton_key = 1
      `;
      const [pending] = await db<{ count: string }[]>`
        SELECT COUNT(*)::text AS count FROM transfers WHERE decrypt_status = 'pending'
      `;

      const indexerBlock = BigInt(state?.last_indexed_block ?? "0");

      return reply.send({
        status: "healthy",
        indexer_block: indexerBlock.toString(),
        pending_decryptions: Number(pending?.count ?? 0),
      });
    } catch (err) {
      return reply.status(503).send({
        status: "unhealthy",
        error: err instanceof Error ? err.message : "db unreachable",
      });
    }
  });
}
