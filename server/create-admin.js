import { DatabaseSync } from "node:sqlite";
import { hashPassword } from "./app.js";
const {
  ADMIN_EMAIL,
  ADMIN_PASSWORD,
  ADMIN_NAME = "Administrator",
} = process.env;
if (
  !ADMIN_EMAIL ||
  ADMIN_EMAIL.length > 254 ||
  !/^\S+@\S+\.\S+$/.test(ADMIN_EMAIL) ||
  !ADMIN_PASSWORD ||
  ADMIN_PASSWORD.length < 10 ||
  ADMIN_PASSWORD.length > 128 ||
  !ADMIN_NAME.trim() ||
  ADMIN_NAME.length > 80
) {
  console.error(
    "Set ADMIN_EMAIL and ADMIN_PASSWORD (10–128 characters). Start the server once to initialize its database.",
  );
  process.exit(1);
}
const db = new DatabaseSync(process.env.DATABASE_PATH || "data/gather.db");
try {
  db.prepare(
    "INSERT INTO users(name,email,password,role) VALUES(?,?,?,?) ON CONFLICT(email) DO UPDATE SET role=excluded.role,password=excluded.password",
  ).run(
    ADMIN_NAME.trim(),
    ADMIN_EMAIL.trim().toLowerCase(),
    hashPassword(ADMIN_PASSWORD),
    "admin",
  );
  console.log("Administrator account ready.");
} finally {
  db.close();
}
