import { migrate, closeDb } from "@confidential-indexer/shared";

beforeAll(async () => {
  await migrate();
});

afterAll(async () => {
  await closeDb();
});
