import { createPublicClient, http, type PublicClient } from "viem";
import { sepolia, hardhat } from "viem/chains";
import { getDb, config } from "@confidential-token-wallet-backend/shared";
import { ENCRYPTED_TOKEN_ABI } from "./abi.js";
import { EventProcessor } from "./processor.js";

// The four events we care about, extracted once for reuse in getLogs calls
const WATCHED_ABI = ENCRYPTED_TOKEN_ABI.filter(
  (x): x is Extract<typeof x, { type: "event" }> =>
    x.type === "event" &&
    ["ConfidentialTransfer", "Wrapped", "UnwrapRequested", "UnwrapFinalized"].includes(x.name)
);

function buildClient(): PublicClient {
  const isLocal =
    config.RPC_URL.includes("localhost") || config.RPC_URL.includes("127.0.0.1");
  return createPublicClient({
    chain: isLocal ? hardhat : sepolia,
    transport: http(config.RPC_URL),
  }) as PublicClient;
}

async function getLastIndexedBlock(db: ReturnType<typeof getDb>): Promise<bigint> {
  const [row] = await db<{ last_indexed_block: string }[]>`
    SELECT last_indexed_block FROM indexer_state WHERE singleton_key = 1
  `;
  const fromDb = BigInt(row?.last_indexed_block ?? "0");
  return fromDb > config.START_BLOCK ? fromDb : config.START_BLOCK;
}

async function saveLastIndexedBlock(
  db: ReturnType<typeof getDb>,
  block: bigint
): Promise<void> {
  await db`
    UPDATE indexer_state
    SET last_indexed_block = ${block.toString()}, updated_at = NOW()
    WHERE singleton_key = 1
  `;
}

async function backfill(
  client: PublicClient,
  processor: EventProcessor,
  fromBlock: bigint,
  toBlock: bigint
): Promise<void> {
  const db = getDb();
  let cursor = fromBlock;
  while (cursor <= toBlock) {
    const chunkEnd =
      cursor + BigInt(config.CHUNK_SIZE) - 1n < toBlock
        ? cursor + BigInt(config.CHUNK_SIZE) - 1n
        : toBlock;

    console.log(`[indexer] backfill blocks ${cursor}–${chunkEnd}`);

    const logs = await client.getLogs({
      address: config.TOKEN_CONTRACT_ADDRESS as `0x${string}`,
      events: WATCHED_ABI,
      fromBlock: cursor,
      toBlock: chunkEnd,
    });

    await processor.processLogs(logs);
    await saveLastIndexedBlock(db, chunkEnd);
    cursor = chunkEnd + 1n;
  }
}

export async function startWatcher(processor: EventProcessor): Promise<() => void> {
  const client = buildClient();
  const db = getDb();

  const chainHead = await client.getBlockNumber();
  const safeHead = chainHead - BigInt(config.CONFIRMATIONS);
  const fromBlock = await getLastIndexedBlock(db);

  if (fromBlock < safeHead) {
    console.log(`[indexer] backfilling from block ${fromBlock} to ${safeHead}`);
    await backfill(client, processor, fromBlock, safeHead);
  }

  await processor.retryPendingDecryptions();

  let latestProcessed = safeHead;
  const interval = setInterval(async () => {
    try {
      const head = await client.getBlockNumber();
      const safe = head - BigInt(config.CONFIRMATIONS);
      if (safe <= latestProcessed) return;

      const logs = await client.getLogs({
        address: config.TOKEN_CONTRACT_ADDRESS as `0x${string}`,
        events: WATCHED_ABI,
        fromBlock: latestProcessed + 1n,
        toBlock: safe,
      });

      if (logs.length > 0) {
        console.log(`[indexer] processing ${logs.length} new log(s) up to block ${safe}`);
        await processor.processLogs(logs);
      }

      await saveLastIndexedBlock(db, safe);
      latestProcessed = safe;
    } catch (err) {
      console.error("[indexer] poll error:", err);
    }
  }, config.POLL_INTERVAL_MS);

  console.log(
    `[indexer] watching from block ${safeHead} (polling every ${config.POLL_INTERVAL_MS}ms)`
  );

  return () => clearInterval(interval);
}
