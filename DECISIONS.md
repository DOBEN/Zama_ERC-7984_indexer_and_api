# DECISIONS.md

## Architecture 

The system is composed of two main services: an indexer and an API service.
This separation allows the API service to scale horizontally. Multiple instances can run in parallel to increase throughput and reduce response times. Under heavy load, additional API instances can be dynamically deployed, including across different geographic regions to improve latency and resilience.

The indexer, on the other hand, is maintained as a single instance to ensure data consistency and avoid synchronization conflicts, acting as the authoritative source of indexed data. For extremely large transaction/event processing load, this design might need some further performance optimization to ensure the indexer keeps up with the top of the chain.

## Architecture Indexer

Custom indexing library:

The indexer is built as a custom solution, which provides flexibility for optimization but also requires careful design decisions around concurrency, resource management, and scalability. Nonetheless, I went with that design instead of using an off-the-shelf library as it allowed me to get started faster and experiment easier with ZAMA's custom `decryption` process. 

### Indexer Performance

The indexer is designed to process blockchain data in batches, which significantly improves speed when syncing compared to processing blocks individually.

There are several areas for further performance optimization:

- Parallelization/multi-threading:
Some data processing might be be better done in parallel or multi-threaded to spead up indexer performance.
- Decryption bottleneck & throttling:
Decryption is one of the most computationally expensive operations in the pipeline (gut-feeling as I don't know enough about Zama's FHE technology yet). Introducing a throttling mechanism may be necessary to balance performance and resource usage. This requires a deeper understanding of Zama’s FHE technology to determine optimal handling and limits.
- DDoS protection:
If above decryption is expensive it would be good to evaluate if massive "dust" transfer events that trigger 
the indexer to decrypt could affect the indexer perforamance negatively or could be maliciously abused.

### Indexer (future work):

Pipeline separation (processing architecture):
A potential improvement is to split the indexer into two distinct stages:

- A parallel preprocessing layer responsible for fetching block batches/events and handling decryption.
- A sequential database writer that ensures consistent and ordered inserts into the database with an advisory lock on the database.

This separation would allow better utilization of parallelism while maintaining data integrity at the persistence layer.

Database migration logic should be added on the service in the future. This is useful if a live deployment as been initiated as re-syncing the indexer from scratch when new features are added to the service is time and rescource intensive so that database migrations should be used instead most of the time.  

## Architecture API

**Fastify** was chosen as the HTTP layer due to its high performance, low overhead, and strong plugin ecosystem. It provides efficient request handling and schema-based validation, which fits well with high-throughput API services.
Additionally, its active maintenance and widespread adoption make it a reliable long-term choice.

I used a monorepo architecture with **npm workspaces** as it allows AI assisted coding to better get context and understand the connection between the indexer and the API. 

The API endpoints are versioned (e.g., `/v0/`) to ensure backward compatibility as the system evolves. Over time, new wallet features may require changes or extensions to the API.
Since clients (wallets) cannot be forced to upgrade, existing versions must remain supported. Versioning allows us to introduce new endpoints (e.g., `/v1/`) for breaking changes while continuing to maintain older versions for existing users/wallets.

### Architecture API (future work):

**Observability and monitoring:**
Introducing a monitoring stack (e.g., Prometheus and Grafana) would significantly improve observability of the system. This would enable real-time insights into service health, request performance, and resource usage, as well as support alerting and more efficient incident response in production. Additionally, endpoints for `readiness`/`health` are often requested by DevOps teams to ease their deployment/monitoring.

**Database connection pooling:**
Adding a database connection pool would improve resource management and scalability of the API layer. This becomes particularly important as multiple API instances are deployed.

### Open discussion points

- I would like to go through each smart contract event in the `ERC-7984 confidential token standard` together with the third party wallet team to understand their business needs. E.g. a clarification discussion around which events should be captured (or not captured) with regards to the transfer history display in the wallet.

- How does Zama SDK work with different types of keys and signers (fireblocks keys, keys in IBM vaults, ledger hardware wallets keys, file-based keys, keys stored in AWS, ...) when decrypting. Just curious around how the data model/classes look like and how much support there is.

## What I cut

- **ACL event watching** — the contract emits events when delegation changes. Watching those events to trigger `retryPendingDecryptions` proactively would cut the backfill latency from "next restart" to "seconds after delegation". Omitted for time. In general I would like some more thinking around that back-filling architecture as `retryPendingDecryptions` could look up only the events associated to that `delegator` but that still could be many events so that a smarter design might be needed here. I haven't started looking into the ACL smart contract logic yet.

- **Delegators for the `delegatedUserDecrypt` function** — the API doesn't currently know which delegator address to pass for a given handle. In addition, a partner integration would likely need to register their `delgator` private key to the service. In general, appropriate key handling should be discussed when running prodcution system.

- **Rate limiting / auth on the API** — appropriate for production but out of scope for an demo service.

## What might break

- **Self-transfers (transfer events where `from`=`to`)** — These are edge-case events that often showcase potential accounting inconsistencies. I have not yet been generated such an event to investigate the accounting logic.

- The indexer would benefit from some mechanism to handle re-orgs (chain with probabilistic finality) better as that might break (cause inconsistency) in the indexed data.

- **The most fragile piece is `EventProcessor.retryPendingDecryptions`** which needs more testing/work. It loads up to 500 pending rows and fires a separate `sdk.userDecrypt` call per row. Under load (high transfer volume, many not-yet-delegated users) this becomes a problem.

## AI assistance

I used Claude Code to research the prerelease SDK API (via `WebFetch` calls to the GitHub raw endpoints), scaffold the project structure, and write the implementation.

## Feedback

### Task

A link to the deployed `ERC-7984` contracts and the scripts to generate confidential transactions would have helped me to get started faster. Initially I started building/deploying my own `ERC-7984` contracts and writing my own transaction generation scripts.

[ERC-7984 contracts](https://docs.zama.org/protocol/protocol-apps/addresses/testnet/sepolia)

[Scripts to generate transactions](https://github.com/zama-ai/sdk/tree/main/examples)

### SDK example scripts

Running the scripts across multiple recent Node.js versions (rather than targeting only the latest) and using backward-compatible syntax could improve usability for external developers. During execution, I had to make minor adjustments due to differences in my local Node.js version, as well as modify the script to properly load environment variables.

In some cases, the scripts did not complete successfully on the first run, requiring manual re-execution.

[Scripts to generate transactions](https://github.com/zama-ai/sdk/tree/main/examples)

### Token Faucet

In addition to above SDK example script, a running faucet front-end might improve usability for external developers even more to acquire tokens (generate some test transactions).

### How expensive is `decrypting`

I would like to have found more info around how expensive the decryption logic is as this part is ZAMA FHE specific. I have a gut-feeling that throttling or a careful design to avoid DDoS attacks might be needed when using these functions.

