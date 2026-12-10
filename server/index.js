import { mkdirSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import path from "node:path";
import { createApp } from "./app.js";
import { seed } from "./seed.js";
mkdirSync("data", { recursive: true });
// Keep development sessions valid across restarts without shipping a shared secret.
const secretFile = "data/session-secret";
if (!process.env.JWT_SECRET && !existsSync(secretFile))
  writeFileSync(secretFile, randomBytes(48).toString("hex"), { mode: 0o600 });
const secret = process.env.JWT_SECRET || readFileSync(secretFile, "utf8");
const { app, db } = createApp({
  dbPath: process.env.DATABASE_PATH || "data/gather.db",
  secret,
  staticDir: path.resolve("dist"),
});
if (process.env.SEED_DEMO === "true") seed(db);
app.listen(Number(process.env.PORT) || 3000, "0.0.0.0", () =>
  console.log("Gather listening on port " + (process.env.PORT || 3000)),
);
