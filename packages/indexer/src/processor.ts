import type { Log } from "viem";
import { decodeEventLog } from "viem";
import { getDb } from "@confidential-token-wallet-backend/shared";
import { ENCRYPTED_TOKEN_ABI } from "./abi.js";
import type { DecryptionService } from "./decrypt.js";

type AnyLog = Log<bigint, number, false>;

export class EventProcessor {
  constructor(
    private readonly contractAddress: `0x${string}`,
    private readonly decryption: DecryptionService
  ) {}

  async processLogs(logs: AnyLog[]): Promise<void> {
    for (const log of logs) {
      await this.processLog(log);
    }
  }

  private async processLog(log: AnyLog): Promise<void> {
    const db = getDb();
    let decoded: ReturnType<typeof decodeEventLog>;
    try {
      decoded = decodeEventLog({
        abi: ENCRYPTED_TOKEN_ABI,
        data: log.data,
        topics: log.topics as [`0x${string}`, ...`0x${string}`[]],
      });
    } catch {
      return; // unknown event, skip
    }

    const base = {
      tx_hash: log.transactionHash ?? "0x",
      log_index: log.logIndex ?? 0,
      block_number: log.blockNumber ?? 0n,
    };

    switch (decoded.eventName) {
      case "ConfidentialTransfer":
        await this.handleConfidentialTransfer(db, base, decoded.args as {
          from: `0x${string}`;
          to: `0x${string}`;
          amount: `0x${string}`;
        });
        break;

      case "Wrapped":
        await this.handleWrapped(db, base, decoded.args as {
          to: `0x${string}`;
          amountIn: bigint;
        });
        break;

      case "UnwrapRequested":
        await this.handleUnwrapRequested(db, base, decoded.args as {
          receiver: `0x${string}`;
          unwrapRequestId: `0x${string}`;
          amount: `0x${string}`;
        });
        break;

      case "UnwrapFinalized":
        await this.handleUnwrapFinalized(db, base, decoded.args as {
          receiver: `0x${string}`;
          unwrapRequestId: `0x${string}`;
          encryptedAmount: `0x${string}`;
          cleartextAmount: bigint;
        });
        break;
    }
  }

  private async handleConfidentialTransfer(
    db: ReturnType<typeof getDb>,
    base: { tx_hash: string; log_index: number; block_number: bigint },
    args: { from: `0x${string}`; to: `0x${string}`; amount: `0x${string}` }
  ): Promise<void> {
    const decryptResult = await this.decryption.decrypt(args.amount, this.contractAddress);

    const cleartext = decryptResult.status === "decrypted" ? decryptResult.value.toString() : null;
    const status =
      decryptResult.status === "decrypted"
        ? "decrypted"
        : decryptResult.status === "not_entitled"
        ? "not_entitled"
        : "pending";

    await db`
      INSERT INTO transfers
        (tx_hash, log_index, block_number, event_type, from_address, to_address,
         encrypted_handle, cleartext_amount, decrypt_status)
      VALUES
        (${base.tx_hash}, ${base.log_index}, ${base.block_number.toString()},
         'ConfidentialTransfer',
         ${args.from.toLowerCase()}, ${args.to.toLowerCase()},
         ${args.amount}, ${cleartext}, ${status})
      ON CONFLICT (tx_hash, log_index) DO NOTHING
    `;
  }

  private async handleWrapped(
    db: ReturnType<typeof getDb>,
    base: { tx_hash: string; log_index: number; block_number: bigint },
    args: { to: `0x${string}`; amountIn: bigint }
  ): Promise<void> {
    await db`
      INSERT INTO transfers
        (tx_hash, log_index, block_number, event_type, to_address,
         cleartext_amount, decrypt_status)
      VALUES
        (${base.tx_hash}, ${base.log_index}, ${base.block_number.toString()},
         'Wrapped',
         ${args.to.toLowerCase()},
         ${args.amountIn.toString()}, 'cleartext')
      ON CONFLICT (tx_hash, log_index) DO NOTHING
    `;
  }

  private async handleUnwrapRequested(
    db: ReturnType<typeof getDb>,
    base: { tx_hash: string; log_index: number; block_number: bigint },
    args: { receiver: `0x${string}`; unwrapRequestId: `0x${string}`; amount: `0x${string}` }
  ): Promise<void> {
    const decryptResult = await this.decryption.decrypt(args.amount, this.contractAddress);

    const cleartext = decryptResult.status === "decrypted" ? decryptResult.value.toString() : null;
    const status =
      decryptResult.status === "decrypted"
        ? "decrypted"
        : decryptResult.status === "not_entitled"
        ? "not_entitled"
        : "pending";

    await db`
      INSERT INTO transfers
        (tx_hash, log_index, block_number, event_type, to_address,
         encrypted_handle, cleartext_amount, decrypt_status)
      VALUES
        (${base.tx_hash}, ${base.log_index}, ${base.block_number.toString()},
         'UnwrapRequested',
         ${args.receiver.toLowerCase()},
         ${args.amount}, ${cleartext}, ${status})
      ON CONFLICT (tx_hash, log_index) DO NOTHING
    `;
  }

  private async handleUnwrapFinalized(
    db: ReturnType<typeof getDb>,
    base: { tx_hash: string; log_index: number; block_number: bigint },
    args: {
      receiver: `0x${string}`;
      unwrapRequestId: `0x${string}`;
      encryptedAmount: `0x${string}`;
      cleartextAmount: bigint;
    }
  ): Promise<void> {
    await db`
      INSERT INTO transfers
        (tx_hash, log_index, block_number, event_type, to_address,
         encrypted_handle, cleartext_amount, decrypt_status)
      VALUES
        (${base.tx_hash}, ${base.log_index}, ${base.block_number.toString()},
         'UnwrapFinalized',
         ${args.receiver.toLowerCase()},
         ${args.encryptedAmount}, ${args.cleartextAmount.toString()}, 'cleartext')
      ON CONFLICT (tx_hash, log_index) DO NOTHING
    `;
  }

  /** Retry decryption for all pending handles. Called on startup and after ACL events. */
  async retryPendingDecryptions(): Promise<void> {
    const db = getDb();
    const rows = await db<{ id: string; encrypted_handle: string }[]>`
      SELECT id, encrypted_handle
      FROM transfers
      WHERE decrypt_status = 'pending'
        AND encrypted_handle IS NOT NULL
      LIMIT 500
    `;

    for (const row of rows) {
      const result = await this.decryption.decrypt(
        row.encrypted_handle as `0x${string}`,
        this.contractAddress
      );

      if (result.status === "decrypted") {
        await db`
          UPDATE transfers
          SET cleartext_amount = ${result.value.toString()},
              decrypt_status   = 'decrypted'
          WHERE id = ${row.id}
        `;
      } else if (result.status === "not_entitled") {
        await db`
          UPDATE transfers
          SET decrypt_status = 'not_entitled'
          WHERE id = ${row.id}
        `;
      }
      // "error" → leave as pending for next retry
    }
  }
}
