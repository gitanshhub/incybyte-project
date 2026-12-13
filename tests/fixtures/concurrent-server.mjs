import { createApp } from "../../server/app.js";
const { app } = createApp({
  dbPath: process.env.TEST_DATABASE_PATH,
  secret: "concurrency-test-only",
});
const server = app.listen(0, "127.0.0.1", () => {
  process.send({ port: server.address().port });
});
