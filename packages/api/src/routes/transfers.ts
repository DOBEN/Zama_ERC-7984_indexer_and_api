import type { FastifyInstance } from "fastify";
import { getDb } from "@confidential-token-wallet-backend/shared";
import type { TransferRow } from "@confidential-token-wallet-backend/shared";

interface TransferParams {
  address: string;
}

interface TransferQuery {
  page?: string;
  limit?: string;
}

function serializeTransfer(row: TransferRow) {
  return {
    id: row.id,
    tx_hash: row.tx_hash,
    block_number: row.block_number,
    log_index: row.log_index,
    event_type: row.event_type,
    from: row.from_address,
    to: row.to_address,
    amount: row.cleartext_amount,
    amount_status: row.decrypt_status,
    timestamp: row.created_at,
  };
}

export async function transferRoutes(app: FastifyInstance): Promise<void> {
  app.get<{ Params: TransferParams; Querystring: TransferQuery }>(
    "/v0/transfers/:address",
    async (req, reply) => {
      const address = req.params.address.toLowerCase();

      if (!/^0x[0-9a-f]{40}$/i.test(address)) {
        return reply.status(400).send({ error: "invalid address" });
      }

      const page = Math.max(1, parseInt(req.query.page ?? "1", 10) || 1);
      const limit = Math.min(100, Math.max(1, parseInt(req.query.limit ?? "20", 10) || 20));
      const offset = (page - 1) * limit;

      const db = getDb();

      const [{ total }] = await db<{ total: string }[]>`
        SELECT COUNT(*)::text AS total
        FROM transfers
        WHERE from_address = ${address}
           OR to_address   = ${address}
      `;

      const rows = await db<TransferRow[]>`
        SELECT *
        FROM transfers
        WHERE from_address = ${address}
           OR to_address   = ${address}
        ORDER BY block_number DESC, log_index DESC
        LIMIT  ${limit}
        OFFSET ${offset}
      `;

      return reply.send({
        transfers: rows.map(serializeTransfer),
        pagination: {
          page,
          limit,
          total: Number(total),
          pages: Math.ceil(Number(total) / limit),
        },
      });
    }
  );
}
