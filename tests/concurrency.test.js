import { test } from "node:test";
import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { createApp } from "../server/app.js";

for (const [capacity, tickets] of [
  [1, 1],
  [10, 2],
]) {
  test(
    `separate servers preserve shared data with ${capacity} starting seats`,
    { timeout: 20000 },
    async (t) => {
      const dir = mkdtempSync(`${tmpdir()}/gather-concurrency-`);
      const dbPath = `${dir}/test.db`;
      const { db } = createApp({ dbPath, secret: "concurrency-test-only" });
      const children = [];
      t.after(async () => {
        await Promise.all(
          children.map(async (child) => {
            if (child.exitCode !== null || child.signalCode !== null) return;
            const exited = once(child, "exit");
            child.kill();
            await exited;
          }),
        );
        db.close();
        rmSync(dir, { recursive: true, force: true });
      });
      const urls = [];
      for (let i = 0; i < 2; i++) {
        const child = fork(
          new URL("./fixtures/concurrent-server.mjs", import.meta.url),
          [],
          {
            env: { ...process.env, TEST_DATABASE_PATH: dbPath },
            stdio: ["ignore", "ignore", "inherit", "ipc"],
          },
        );
        children.push(child);
        const ready = new Promise((resolve, reject) => {
          child.once("message", resolve);
          child.once("error", reject);
          child.once("exit", (code) =>
            reject(new Error(`Test server exited with ${code}`)),
          );
        });
        const { port } = await ready;
        urls.push(`http://127.0.0.1:${port}`);
      }
      const registration = await fetch(`${urls[0]}/api/auth/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "Concurrent User",
          email: "concurrent@test.local",
          password: "ConcurrentTest123!",
        }),
      });
      assert.equal(registration.status, 201);
      const { token } = await registration.json();
      db.prepare(
        "INSERT INTO events(code,name,venue,category,date,priceCents,seats) VALUES(?,?,?,?,?,?,?)",
      ).run(
        "CONCURRENT",
        "Concurrent event",
        "Test hall",
        "Music",
        "2099-01-01T00:00:00.000Z",
        2500,
        capacity,
      );
      const responses = await Promise.all(
        Array.from({ length: 20 }, (_, index) =>
          fetch(`${urls[index % 2]}/api/events/1/book`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({ tickets }),
          }),
        ),
      );
      assert.equal(
        responses.filter((r) => r.status === 201).length,
        capacity / tickets,
      );
      assert.equal(
        responses.filter((r) => r.status === 400).length,
        20 - capacity / tickets,
      );
      for (const response of responses) {
        const body = await response.json();
        if (response.status === 400)
          assert.match(body.error, /not enough seats/i);
      }
      assert.equal(
        db.prepare("SELECT seats FROM events WHERE id=1").get().seats,
        0,
      );
      const bookings = db
        .prepare(
          "SELECT COUNT(*) AS count, SUM(tickets) AS tickets FROM bookings",
        )
        .get();
      assert.equal(bookings.count, capacity / tickets);
      assert.equal(bookings.tickets, capacity);
      const headers = {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      };
      const bookingId = db.prepare("SELECT id FROM bookings LIMIT 1").get().id;
      const cancellations = await Promise.all(
        urls.map((url) =>
          fetch(`${url}/api/bookings/${bookingId}/cancel`, {
            method: "POST",
            headers,
          }),
        ),
      );
      assert.deepEqual(cancellations.map((r) => r.status).sort(), [200, 400]);
      assert.equal(
        db.prepare("SELECT seats FROM events WHERE id=1").get().seats,
        tickets,
      );
      db.prepare("UPDATE users SET role='admin'").run();
      const confirmed = db
        .prepare(
          "SELECT COALESCE(SUM(tickets),0) AS tickets FROM bookings WHERE eventId=1 AND status='confirmed'",
        )
        .get().tickets;
      db.prepare("UPDATE events SET seats=? WHERE id=1").run(
        999999 - confirmed,
      );
      const additions = await Promise.all(
        Array.from({ length: 20 }, (_, i) =>
          fetch(`${urls[i % 2]}/api/events/1/add-seats`, {
            method: "POST",
            headers,
            body: JSON.stringify({ seats: 1 }),
          }),
        ),
      );
      assert.equal(additions.filter((r) => r.status === 200).length, 1);
      assert.equal(additions.filter((r) => r.status === 400).length, 19);
      assert.equal(
        db.prepare("SELECT seats FROM events WHERE id=1").get().seats,
        1000000 - confirmed,
      );
      const registrations = await Promise.all(
        urls.map((url) =>
          fetch(`${url}/api/auth/register`, {
            method: "POST",
            headers,
            body: JSON.stringify({
              name: "Duplicate",
              email: "duplicate@test.local",
              password: "ConcurrentTest123!",
            }),
          }),
        ),
      );
      assert.deepEqual(registrations.map((r) => r.status).sort(), [201, 409]);
      assert.equal(
        db
          .prepare(
            "SELECT COUNT(*) AS count FROM users WHERE email='duplicate@test.local'",
          )
          .get().count,
        1,
      );
      for (let attempt = 0; attempt < 5; attempt++) {
        const inserted = db
          .prepare(
            "INSERT INTO events(code,name,venue,category,date,priceCents,seats) VALUES(?,?,?,?,?,?,?)",
          )
          .run(
            `DELETE-${attempt}`,
            "Deletion race",
            "Hall",
            "Music",
            "2099-01-01T00:00:00.000Z",
            2500,
            1,
          );
        const id = Number(inserted.lastInsertRowid);
        const [booking, deletion] = await Promise.all([
          fetch(`${urls[0]}/api/events/${id}/book`, {
            method: "POST",
            headers,
            body: JSON.stringify({ tickets: 1 }),
          }),
          fetch(`${urls[1]}/api/events/${id}`, { method: "DELETE", headers }),
        ]);
        if (booking.status === 201) {
          assert.equal(deletion.status, 409);
          assert.equal(
            db.prepare("SELECT seats FROM events WHERE id=?").get(id).seats,
            0,
          );
        } else {
          assert.equal(booking.status, 404);
          assert.equal(deletion.status, 204);
          assert.equal(
            db
              .prepare("SELECT COUNT(*) AS count FROM bookings WHERE eventId=?")
              .get(id).count,
            0,
          );
        }
        await booking.arrayBuffer();
        await deletion.arrayBuffer();
      }
      assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
      assert.equal(
        db.prepare("PRAGMA integrity_check").get().integrity_check,
        "ok",
      );
    },
  );
}
