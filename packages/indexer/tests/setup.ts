import { migrate, closeDb } from "@confidential-token-wallet-backend/shared";

beforeAll(async () => {
  await migrate();
});

afterAll(async () => {
  await closeDb();
});
