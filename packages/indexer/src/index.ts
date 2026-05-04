import { migrate, config } from "@confidential-token-wallet-backend/shared";
import { createDecryptionService } from "./decrypt.js";
import { EventProcessor } from "./processor.js";
import { startWatcher } from "./watcher.js";

async function main(): Promise<void> {
  if (!config.TOKEN_CONTRACT_ADDRESS) {
    throw new Error("TOKEN_CONTRACT_ADDRESS env var is required");
  }

  console.log("[indexer] starting...");
  console.log(`[indexer] contract: ${config.TOKEN_CONTRACT_ADDRESS}`);
  console.log(`[indexer] rpc:      ${config.RPC_URL}`);

  await migrate();
  console.log("[indexer] schema ready");

  const decryption = await createDecryptionService();
  const processor = new EventProcessor(
    config.TOKEN_CONTRACT_ADDRESS as `0x${string}`,
    decryption
  );

  const stop = await startWatcher(processor);

  const shutdown = async (): Promise<void> => {
    console.log("[indexer] shutting down...");
    stop();
    await decryption.dispose();
    process.exit(0);
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((err) => {
  console.error("[indexer] fatal:", err);
  process.exit(1);
});
