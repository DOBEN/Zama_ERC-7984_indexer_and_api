import Fastify from "fastify";
import cors from "@fastify/cors";
import { migrate, config } from "@confidential-token-wallet-backend/shared";
import { healthRoutes } from "./routes/health.js";
import { balanceRoutes } from "./routes/balance.js";
import { transferRoutes } from "./routes/transfers.js";
import { lagRoutes } from "./routes/lag.js";

async function main(): Promise<void> {
  await migrate();

  const app = Fastify({ logger: true });

  await app.register(cors, { origin: true });

  await app.register(healthRoutes);
  await app.register(lagRoutes);
  await app.register(balanceRoutes);
  await app.register(transferRoutes);

  app.setErrorHandler((err, _req, reply) => {
    app.log.error(err);
    reply.status(500).send({ error: "internal server error" });
  });

  app.setNotFoundHandler((_req, reply) => {
    reply.status(404).send({ error: "not found" });
  });

  await app.listen({ port: config.API_PORT, host: "0.0.0.0" });
  console.log(`[api] listening on :${config.API_PORT}`);
}

main().catch((err) => {
  console.error("[api] fatal:", err);
  process.exit(1);
});
