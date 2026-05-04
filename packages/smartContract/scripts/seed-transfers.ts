/**
 * Seed script — mints tokens and generates confidential transfers on a deployed
 * ConfidentialToken contract.
 *
 * Local (hardhat node):
 *   npx hardhat run scripts/seed-transfers.ts --network localhost
 *   Uses the built-in Hardhat signers as owner / alice / bob.
 *
 * Sepolia:
 *   npx hardhat run scripts/seed-transfers.ts --network sepolia
 *   Requires TOKEN_CONTRACT_ADDRESS in .env.
 *   Uses DEPLOYER_PRIVATE_KEY as owner/alice; set ALICE_PRIVATE_KEY /
 *   BOB_PRIVATE_KEY for independent sender accounts (optional).
 */
import hre, { ethers, network } from "hardhat";
import * as dotenv from "dotenv";

dotenv.config();

async function encryptTransfer(
  tokenAddress: string,
  senderAddress: string,
  amount: bigint,
): Promise<{ handle: Uint8Array; inputProof: Uint8Array }> {

  const input = hre.fhevm.createEncryptedInput(tokenAddress, senderAddress);
  input.add64(amount);
  const { handles, inputProof } = await input.encrypt();
  return { handle: handles[0], inputProof };
}

async function main() {
  // await hre.fhevm.initialize(); // 👈 ADD THIS LINE
// 
  const tokenAddress = process.env["TOKEN_CONTRACT_ADDRESS"];
  if (!tokenAddress) throw new Error("TOKEN_CONTRACT_ADDRESS is not set in .env");

  // ── Signers ──────────────────────────────────────────────────────────────
  const builtinSigners = await ethers.getSigners();
  const owner = builtinSigners[0];

  // On local networks the built-in accounts are used.
  // On live networks, optional extra keys can be provided.
  const alice = resolveExtraSigner("ALICE_PRIVATE_KEY", builtinSigners[1] ?? owner);
  const bob = resolveExtraSigner("BOB_PRIVATE_KEY", builtinSigners[2] ?? owner);

  console.log("Network:", network.name);
  console.log("Token:  ", tokenAddress);
  console.log("Owner:  ", owner.address);
  console.log("Alice:  ", alice.address);
  console.log("Bob:    ", bob.address);

  const token = await ethers.getContractAt("ConfidentialToken", tokenAddress, owner);

  // ── Mint ─────────────────────────────────────────────────────────────────
  const MINT = 1_000_000n; // 1.000000 tokens (6 decimals)

  console.log("\n── Minting ─────────────────────────────────────────────────");
  await sendAndLog("mint → alice", token.mint(alice.address, MINT));
  await sendAndLog("mint → bob", token.mint(bob.address, MINT));

  // ── Confidential transfers ────────────────────────────────────────────────
  const transfers: Array<{
    label: string;
    from: (typeof owner);
    to: string;
    amount: bigint;
  }> = [
      { label: "alice → bob  (100_000)", from: alice, to: bob.address, amount: 100_000n },
      { label: "bob   → alice  (40_000)", from: bob, to: alice.address, amount: 40_000n },
      { label: "alice → bob  (250_000)", from: alice, to: bob.address, amount: 250_000n },
      { label: "bob   → alice  (10_000)", from: bob, to: alice.address, amount: 10_000n },
      { label: "alice → owner  (50_000)", from: alice, to: owner.address, amount: 50_000n },
    ];

  console.log("\n── Confidential transfers ───────────────────────────────────");
  for (const { label, from, to, amount } of transfers) {
    const { handle, inputProof } = await encryptTransfer(tokenAddress, from.address, amount);
    const tx = await token
      .connect(from)
      .confidentialTransfer(to, handle, inputProof);
    await sendAndLog(label, Promise.resolve(tx));
  }

  // ── Burn (owner burns some of their own balance) ──────────────────────────
  console.log("\n── Burn ────────────────────────────────────────────────────");
  await sendAndLog("burn ← owner (50_000)", token.burn(owner.address, 50_000n));

  console.log("\nDone. Generated 2 mints, 5 transfers, 1 burn.");
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function resolveExtraSigner(
  envKey: string,
  fallback: Awaited<ReturnType<typeof ethers.getSigners>>[number],
) {
  const pk = process.env[envKey];
  if (!pk) return fallback;
  return new ethers.Wallet(pk, ethers.provider);
}

async function sendAndLog(
  label: string,
  txPromise: Promise<Awaited<ReturnType<ReturnType<typeof ethers.getContractAt>["mint"]>>>,
) {
  process.stdout.write(`  ${label} … `);
  const tx = await txPromise;
  const receipt = await tx.wait();
  console.log(`tx ${tx.hash}  (block ${receipt?.blockNumber})`);
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
