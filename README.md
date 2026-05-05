# Confidential Token Indexer and API for a Backend Wallet Service

Two-service system that watch an ERC-7984 confidential token contract, decrypts transfer amounts via the Zama SDK (if on the ACL list), and exposes an API.

- [indexer service](./packages/indexer): Traversing the chain, inserting data into the database as it is generated on the blockchain.
- [api service](./packages/api): Providing an API for querying the database for wallets to consume.

Some logic is shared among the two services:
- [shared logic](./packages/shared)

## Prerequisites

To run the services, the following dependencies are required:
- Running PostgreSQL database
- Deployed ERC-7984 contract
- Node.js ≥ 22

## Getting started

```bash
# 1. Install JS dependencies (from repo root)
npm install

# 2. Start Postgres
docker run -p 5432:5432 -e POSTGRES_PASSWORD=password -e POSTGRES_DB="indexer" --rm postgres

# 3. Start indexer + API (separate terminals, from repo root)
cp .env.example .env # Fill in the environmental variables
npm run build
npm run dev:indexer
npm run dev:api
```

## API

Base URL: `http://localhost:3000`

### `GET /v0/health`

```json
{
  "status": "healthy",
  "indexer_block": "7654321",
  "pending_decryptions": 0
}
```

```
curl -X GET http://localhost:3000/v0/health
```

### `GET /v0/lag`

How far behind the indexer is relative to the chain head.

```json
{
  "indexer_block":  "10782552",
  "chain_head":     "10784001",
  "blocks_behind":  1447,
  "seconds_behind": 17364,
  "status":         "syncing"
}
```

```
curl http://localhost:3000/v0/lag
```

`status` values:
- `"synced"` — indexer is at chain head (within the confirmation buffer)
- `"syncing"` — indexer is catching up

`blocks_behind` already subtracts the `CONFIRMATIONS` buffer, so a fully-caught-up indexer reports `0`. Returns `503` if the RPC is unreachable, with `indexer_block` still populated from the database.


### `GET /v0/balance/:address`

```json
{
  "address": "0xabc...",
  "balance": "1000000",
  "balance_status": "complete",
  "pending_transfers": 0,
  "as_of_block": "7654321"
}
```

```
curl -X GET "http://localhost:3000/v0/balance/0x2E801888545b65379e7E75909813D9dB348f5D50" | jq
```

The balance figure represents only the cleartext portion.

### `GET /v0/transfers/:address?page=1&limit=20`

```json
{
  "transfers": [
    {
      "tx_hash": "0x...",
      "block_number": "7654321",
      "log_index": 0,
      "event_type": "ConfidentialTransfer",
      "from": "0x...",
      "to": "0x...",
      "amount": "500000",
      "amount_status": "decrypted",
      "timestamp": "2025-01-01T00:00:00.000Z"
    }
  ],
  "pagination": { "page": 1, "limit": 20, "total": 45, "pages": 3 }
}
```

```
curl -s "http://localhost:3000/v0/transfers/0x2E801888545b65379e7E75909813D9dB348f5D50?page=1&limit=20" | jq
```

## Smart contracts with Hardhat (`packages/smartContract`)

The `packages/smartContract` directory contains a Hardhat project with the `ConfidentialToken` ERC-7984 contract.

### Deploy to Sepolia

```bash
cd packages/smartContract
cp .env.example .env
# Fill in SEPOLIA_RPC_URL and DEPLOYER_PRIVATE_KEY (must have Sepolia ETH)
npm run compile
npm run deploy:sepolia
```

The deploy script prints an `npx hardhat verify` command for Etherscan verification.

### Deploy locally

```bash
# Terminal 1 — local hardhat node
cd packages/smartContract && npm run node

# Terminal 2 — deploy (auto-deploys MockERC20 as underlying)
npm run deploy:local
```

> **Node.js 22+ required** for the smart contract package — the `@fhevm/hardhat-plugin` loads WASM features unavailable in older runtimes.

## Tests

```bash
# Run once (requires Postgres to be running)
npm test

# Run a single test file
npm -w packages/indexer run test -- tests/happy-path.test.ts
```

The test suite uses a real Postgres connection (same docker instance) and mocks only the Zama SDK decryption.

## Indexer behaviour notes

**Backfill on startup**: on every start, the indexer reads `last_indexed_block` from the database and replays missed events before switching to live polling.

**Pending decryptions**: if the indexer cannot decrypt a handle (not yet in ACL), the row is stored with `decrypt_status='not_entitled or pending'`.
Future work: Call `retryPendingDecryptions()` (triggered automatically on startup) after granting ACL delegation to backfill cleartext or other methods should be tested/developed or watching for events on the `ACL` smart contract when calling the `delegateForUserDecryption()` in transaction calls. Backfill and decode transactions that are now allowed to be decoded in the database should be tested properly.

**Deduplication**: the `(tx_hash, log_index)` unique constraint prevents double-processing across restarts.
