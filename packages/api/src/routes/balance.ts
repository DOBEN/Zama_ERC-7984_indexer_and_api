import type { FastifyInstance } from "fastify";
import { getDb } from "@confidential-token-wallet-backend/shared";

interface BalanceParams {
  address: string;
}

export async function balanceRoutes(app: FastifyInstance): Promise<void> {
  app.get<{ Params: BalanceParams }>(
    "/v0/balance/:address",
    async (req, reply) => {
      const address = req.params.address.toLowerCase();

      if (!/^0x[0-9a-f]{40}$/i.test(address)) {
        return reply.status(400).send({ error: "invalid address" });
      }

      const db = getDb();

      // Inflows: Wrapped(to=address) and ConfidentialTransfer(to=address)
      const [inflow] = await db<{ amount: string; pending: string }[]>`
        SELECT
          COALESCE(SUM(cleartext_amount), 0)::text                                AS amount,
          COUNT(*) FILTER (WHERE decrypt_status = 'pending')::text                AS pending
        FROM transfers
        WHERE to_address = ${address}
          AND event_type IN ('ConfidentialTransfer', 'Wrapped')
          AND decrypt_status IN ('decrypted', 'cleartext')
      `;

      // Outflows: ConfidentialTransfer(from=address) and UnwrapFinalized(to=address)
      const [outflow] = await db<{ amount: string; pending: string }[]>`
        SELECT
          COALESCE(SUM(cleartext_amount), 0)::text                                AS amount,
          COUNT(*) FILTER (WHERE decrypt_status = 'pending')::text                AS pending
        FROM transfers
        WHERE (
          (from_address = ${address} AND event_type = 'ConfidentialTransfer')
          OR
          (to_address   = ${address} AND event_type = 'UnwrapFinalized')
        )
        AND decrypt_status IN ('decrypted', 'cleartext')
      `;

      const [state] = await db<{ last_indexed_block: string }[]>`
        SELECT last_indexed_block FROM indexer_state WHERE singleton_key = 1
      `;

      const balance = BigInt(inflow?.amount ?? "0") - BigInt(outflow?.amount ?? "0");
      const pendingCount =
        Number(inflow?.pending ?? 0) + Number(outflow?.pending ?? 0);

      return reply.send({
        address,
        balance: balance.toString(),
        balance_status: pendingCount > 0 ? "partial" : "complete",
        pending_transfers: pendingCount,
        as_of_block: state?.last_indexed_block ?? "0",
      });
    }
  );
}
