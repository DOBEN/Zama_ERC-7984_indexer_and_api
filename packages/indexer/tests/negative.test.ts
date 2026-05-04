/**
 * Negative test: a ConfidentialTransfer where the indexer is NOT entitled to
 * decrypt must be stored with decrypt_status='not_entitled' — it must NOT be
 * silently dropped. Silent drops would make backfill impossible once ACL rights
 * are granted later.
 *
 * This is the failure mode we care most about: a dropped row can never be
 * recovered; a not_entitled row can be retried.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import Fastify from "fastify";
import { encodeEventTopics, padHex } from "viem";
import { getDb } from "@confidential-token-wallet-backend/shared";
import { ENCRYPTED_TOKEN_ABI } from "../src/abi.js";
import { EventProcessor } from "../src/processor.js";
import type { DecryptionService } from "../src/decrypt.js";
import { transferRoutes } from "../../api/src/routes/transfers.js";

const CONTRACT = "0x1234567890123456789012345678901234567890" as const;
const ALICE     = "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" as const;
const BOB       = "0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb" as const;
const HANDLE    = "0xcafecafecafecafecafecafecafecafecafecafecafecafecafecafecafecafe" as const;

const [TRANSFER_TOPIC0] = encodeEventTopics({
  abi: ENCRYPTED_TOKEN_ABI,
  eventName: "ConfidentialTransfer",
});

function makeTransferLog(txHash: `0x${string}`, blockNumber: bigint) {
  return {
    address: CONTRACT,
    blockNumber,
    transactionHash: txHash,
    logIndex: 0,
    transactionIndex: 0,
    removed: false,
    data: "0x" as `0x${string}`,
    topics: [
      TRANSFER_TOPIC0,
      padHex(ALICE, { size: 32 }),
      padHex(BOB,   { size: 32 }),
      HANDLE,
    ] as [`0x${string}`, ...`0x${string}`[]],
  };
}

function mockUnauthorized(): DecryptionService {
  return {
    decrypt:          vi.fn().mockResolvedValue({ status: "not_entitled" }),
    delegatedDecrypt: vi.fn().mockResolvedValue({ status: "not_entitled" }),
    dispose:          vi.fn().mockResolvedValue(undefined),
  };
}

async function cleanTransfers(): Promise<void> {
  const db = getDb();
  await db`DELETE FROM transfers`;
}

describe("negative: unauthorized transfer is retained, not silently dropped", () => {
  let processor: EventProcessor;

  beforeEach(async () => {
    await cleanTransfers();
    processor = new EventProcessor(CONTRACT, mockUnauthorized());
  });

  it("stores the row with decrypt_status=not_entitled and no cleartext", async () => {
    const TX = "0xdead000000000000000000000000000000000000000000000000000000000001" as const;
    await processor.processLogs([makeTransferLog(TX, 300n)]);

    const db = getDb();
    const rows = await db<{ decrypt_status: string; cleartext_amount: string | null }[]>`
      SELECT decrypt_status, cleartext_amount FROM transfers WHERE tx_hash = ${TX}
    `;

    // Row must exist — not silently dropped
    expect(rows).toHaveLength(1);
    expect(rows[0]!.decrypt_status).toBe("not_entitled");
    // No fabricated cleartext
    expect(rows[0]!.cleartext_amount).toBeNull();
  });

  it("exposes the transfer through the API with amount=null and amount_status=not_entitled", async () => {
    const TX = "0xdead000000000000000000000000000000000000000000000000000000000002" as const;
    await processor.processLogs([makeTransferLog(TX, 400n)]);

    const app = Fastify();
    await app.register(transferRoutes);

    const res = await app.inject({ method: "GET", url: `/v0/transfers/${BOB}` });
    expect(res.statusCode).toBe(200);

    const body = res.json();
    expect(body.transfers).toHaveLength(1);
    expect(body.transfers[0].amount_status).toBe("not_entitled");
    expect(body.transfers[0].amount).toBeNull();

    await app.close();
  });

  it("retryPendingDecryptions does not promote a not_entitled row to pending", async () => {
    const TX = "0xdead000000000000000000000000000000000000000000000000000000000003" as const;
    await processor.processLogs([makeTransferLog(TX, 500n)]);

    // retryPendingDecryptions only processes rows with decrypt_status='pending'
    await processor.retryPendingDecryptions();

    const db = getDb();
    const rows = await db<{ decrypt_status: string }[]>`
      SELECT decrypt_status FROM transfers WHERE tx_hash = ${TX}
    `;
    // Must remain not_entitled — retry does not touch it
    expect(rows[0]!.decrypt_status).toBe("not_entitled");
  });
});
