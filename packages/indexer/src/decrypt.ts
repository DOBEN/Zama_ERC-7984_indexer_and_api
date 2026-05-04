import {
  ZamaSDK,
  MemoryStorage,
  type DecryptHandle,
  type ClearValueType,
  type Handle,
  type FheChain,
} from "@zama-fhe/sdk";
import { node } from "@zama-fhe/sdk/node";
import { cleartext } from "@zama-fhe/sdk";
import { createConfig } from "@zama-fhe/sdk/ethers";
import { sepolia as zamaSepolia, hardhat as zamaHardhat } from "@zama-fhe/sdk/chains";
import { ethers } from "ethers";
import { config } from "@confidential-token-wallet-backend/shared";

export type DecryptResult =
  | { status: "decrypted"; value: bigint }
  | { status: "not_entitled" }
  | { status: "error"; message: string };

export interface DecryptionService {
  decrypt(
    handle: `0x${string}`,
    contractAddress: `0x${string}`
  ): Promise<DecryptResult>;
  delegatedDecrypt(
    handle: `0x${string}`,
    contractAddress: `0x${string}`,
    delegator: `0x${string}`
  ): Promise<DecryptResult>;
  dispose(): Promise<void>;
}

function isAuthorizationError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  const msg = err.message.toLowerCase();
  return (
    msg.includes("not authorized") ||
    msg.includes("acl") ||
    msg.includes("access denied") ||
    msg.includes("not entitled") ||
    ("isDelegated" in err)
  );
}

function buildSdkConfig(ethersSigner: ethers.Wallet, isLocal: boolean) {
  const storage = new MemoryStorage();

  if (isLocal) {
    const chain = {
      ...zamaHardhat,
      network: config.RPC_URL,
    } satisfies FheChain;
    return createConfig({
      signer: ethersSigner,
      chains: [chain] as const,
      relayers: { [chain.id]: cleartext() },
      storage,
    });
  }

  const chain = {
    ...zamaSepolia,
    network: config.RPC_URL,
  } satisfies FheChain;
  return createConfig({
    signer: ethersSigner,
    chains: [chain] as const,
    relayers: { [chain.id]: node() },
    storage,
  });
}

export async function createDecryptionService(): Promise<DecryptionService> {
  const isLocal =
    config.RPC_URL.includes("localhost") || config.RPC_URL.includes("127.0.0.1");

  const ethersSigner = new ethers.Wallet(
    config.INDEXER_PRIVATE_KEY,
    new ethers.JsonRpcProvider(config.RPC_URL)
  );

  const sdkConfig = buildSdkConfig(ethersSigner, isLocal);
  const sdk = new ZamaSDK(sdkConfig);

  async function runUserDecrypt(
    handles: DecryptHandle[],
    delegator?: `0x${string}`
  ): Promise<Record<Handle, ClearValueType>> {
    if (delegator) {
      return sdk.delegatedUserDecrypt(handles, delegator);
    }
    return sdk.userDecrypt(handles);
  }

  return {
    async decrypt(handle, contractAddress): Promise<DecryptResult> {
      try {
        const results = await runUserDecrypt([{ handle, contractAddress }]);
        const value = results[handle];
        if (value === undefined) return { status: "not_entitled" };
        return { status: "decrypted", value: BigInt(value as bigint) };
      } catch (err) {
        if (isAuthorizationError(err)) return { status: "not_entitled" };
        return {
          status: "error",
          message: err instanceof Error ? err.message : String(err),
        };
      }
    },

    async delegatedDecrypt(handle, contractAddress, delegator): Promise<DecryptResult> {
      try {
        const results = await runUserDecrypt([{ handle, contractAddress }], delegator);
        const value = results[handle];
        if (value === undefined) return { status: "not_entitled" };
        return { status: "decrypted", value: BigInt(value as bigint) };
      } catch (err) {
        if (isAuthorizationError(err)) return { status: "not_entitled" };
        return {
          status: "error",
          message: err instanceof Error ? err.message : String(err),
        };
      }
    },

    async dispose(): Promise<void> {
      sdk[Symbol.dispose]?.();
    },
  };
}
