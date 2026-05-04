/**
 * Happy-path: a ConfidentialTransfer event processed by the indexer produces
 * the correct cleartext amount when queried through the API balance endpoint.
 *
 * SDK decryption is mocked so no real FHE network is required.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import Fastify from "fastify";
import { encodeEventTopics, padHex } from "viem";
import { getDb } from "@confidential-token-wallet-backend/shared";
import { ENCRYPTED_TOKEN_ABI } from "../src/abi.js";
import { EventProcessor } from "../src/processor.js";
import type { DecryptionService } from "../src/decrypt.js";
import { balanceRoutes } from "../../api/src/routes/balance.js";
import { transferRoutes } from "../../api/src/routes/transfers.js";

const CONTRACT = "0x1234567890123456789012345678901234567890" as const;
const ALICE     = "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" as const;
const BOB       = "0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb" as const;
const HANDLE    = "0xdeadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeef" as const;
const CLEARTEXT = 500n;

// Compute the event selector so decodeEventLog can match this event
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

async function cleanTransfers(): Promise<void> {
  const db = getDb();
  await db`DELETE FROM transfers`;
}

function mockDecryption(value: bigint): DecryptionService {
  return {
    decrypt:          vi.fn().mockResolvedValue({ status: "decrypted", value }),
    delegatedDecrypt: vi.fn().mockResolvedValue({ status: "decrypted", value }),
    dispose:          vi.fn().mockResolvedValue(undefined),
  };
}

describe("happy-path: ConfidentialTransfer → correct cleartext in API", () => {
  let processor: EventProcessor;

  beforeEach(async () => {
    await cleanTransfers();
    processor = new EventProcessor(CONTRACT, mockDecryption(CLEARTEXT));
  });

  it("stores the decrypted amount in the database", async () => {
    const TX = "0xabc0000000000000000000000000000000000000000000000000000000000001" as const;
    await processor.processLogs([makeTransferLog(TX, 100n)]);

    const db = getDb();
    const rows = await db<{ cleartext_amount: string; decrypt_status: string }[]>`
      SELECT cleartext_amount, decrypt_status FROM transfers
      WHERE tx_hash = ${TX}
    `;

    expect(rows).toHaveLength(1);
    expect(rows[0]!.decrypt_status).toBe("decrypted");
    expect(rows[0]!.cleartext_amount).toBe(CLEARTEXT.toString());
  });

  it("returns the correct cleartext balance from GET /v0/balance/:address", async () => {
    const TX = "0xabc0000000000000000000000000000000000000000000000000000000000002" as const;
    await processor.processLogs([makeTransferLog(TX, 200n)]);

    const app = Fastify();
    await app.register(balanceRoutes);
    await app.register(transferRoutes);

    const res = await app.inject({ method: "GET", url: `/v0/balance/${BOB}` });

    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.balance).toBe(CLEARTEXT.toString());
    expect(body.balance_status).toBe("complete");
    expect(body.pending_transfers).toBe(0);

    await app.close();
  });

  it("returns the transfer with cleartext amount in GET /v0/transfers/:address", async () => {
    const TX = "0xabc0000000000000000000000000000000000000000000000000000000000003" as const;
    await processor.processLogs([makeTransferLog(TX, 300n)]);

    const app = Fastify();
    await app.register(transferRoutes);

    const res = await app.inject({ method: "GET", url: `/v0/transfers/${BOB}` });

    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.transfers).toHaveLength(1);
    expect(body.transfers[0].amount).toBe(CLEARTEXT.toString());
    expect(body.transfers[0].amount_status).toBe("decrypted");

    await app.close();
  });
});
