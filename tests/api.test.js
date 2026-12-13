import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { createApp } from "../server/app.js";
let app, db, dir, admin, user, other;
const event = {
  code: "LIVE-01",
  name: "Live music",
  venue: "The Hall",
  category: "Music",
  date: "2099-01-20T18:00:00Z",
  price: 25,
  seats: 5,
};
const auth = (t) => ({ Authorization: `Bearer ${t}` });
async function register(email) {
  const r = await request(app)
    .post("/api/auth/register")
    .send({ name: "Test User", email, password: "StrongPass123!" });
  assert.equal(r.status, 201);
  return r.body.token;
}
async function create(data = {}) {
  return request(app)
    .post("/api/events")
    .set(auth(admin))
    .send({ ...event, ...data });
}
beforeEach(async () => {
  dir = mkdtempSync(`${tmpdir()}/gather-`);
  ({ app, db } = createApp({
    dbPath: `${dir}/test.db`,
    secret: "test-secret",
  }));
  user = await register("user@test.com");
  other = await register("other@test.com");
  db.prepare("UPDATE users SET role='admin' WHERE email=?").run(
    "other@test.com",
  );
  admin = other;
});
afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});
test("registration, login and protected routes", async () => {
  const protectedResponse = await request(app).get("/api/events");
  assert.equal(protectedResponse.status, 401);
  assert.equal(protectedResponse.headers["x-content-type-options"], "nosniff");
  assert.equal(protectedResponse.headers["x-frame-options"], "DENY");
  assert.match(
    protectedResponse.headers["content-security-policy"],
    /default-src 'self'/,
  );
  assert.equal(
    (
      await request(app)
        .post("/api/auth/login")
        .send({ email: "user@test.com", password: "wrong" })
    ).status,
    401,
  );
  assert.equal(
    (
      await request(app)
        .post("/api/auth/login")
        .send({ email: "user@test.com", password: "StrongPass123!" })
    ).status,
    200,
  );
  assert.equal(
    (
      await request(app)
        .post("/api/auth/register")
        .send({ name: "X", email: "user@test.com", password: "StrongPass123!" })
    ).status,
    409,
  );
});
test("malformed and oversized JSON receive safe client errors", async () => {
  const malformed = await request(app)
    .post("/api/auth/login")
    .set("Content-Type", "application/json")
    .send("{broken");
  assert.equal(malformed.status, 400);
  assert.equal(malformed.body.error, "Invalid JSON body.");
  const oversized = await request(app)
    .post("/api/auth/register")
    .set("Content-Type", "application/json")
    .send(JSON.stringify({ name: "x".repeat(40000) }));
  assert.equal(oversized.status, 413);
  assert.equal(oversized.body.error, "Request body is too large.");
});
test("SQLite rejects out-of-range inventory, prices, and ticket values", async () => {
  const insertEvent = db.prepare(
    "INSERT INTO events(code,name,venue,category,date,priceCents,seats) VALUES(?,?,?,?,?,?,?)",
  );
  for (const [code, price, seats] of [
    ["TOO-MANY-SEATS", 100, 1000001],
    ["TOO-EXPENSIVE", 100000001, 1],
    ["FRACTIONAL-SEATS", 100, 1.5],
  ]) {
    assert.throws(() =>
      insertEvent.run(
        code,
        "Event",
        "Hall",
        "Music",
        "2099-01-20T18:00:00.000Z",
        price,
        seats,
      ),
    );
  }
  const eventId = insertEvent.run(
    "VALID-DIRECT",
    "Event",
    "Hall",
    "Music",
    "2099-01-20T18:00:00.000Z",
    100,
    5,
  ).lastInsertRowid;
  const userId = db
    .prepare("SELECT id FROM users WHERE email=?")
    .get("user@test.com").id;
  const insertBooking = db.prepare(
    "INSERT INTO bookings(userId,eventId,tickets,totalCents,createdAt) VALUES(?,?,?,?,?)",
  );
  assert.throws(() =>
    insertBooking.run(userId, eventId, 1.5, 100, new Date().toISOString()),
  );
  assert.throws(() =>
    insertBooking.run(userId, eventId, 1, -1, new Date().toISOString()),
  );
  assert.throws(() =>
    insertBooking.run(
      userId,
      eventId,
      1,
      100000000000001,
      new Date().toISOString(),
    ),
  );
});
test("admin permissions and unique codes on create and update", async () => {
  assert.equal(
    (await request(app).post("/api/events").set(auth(user)).send(event)).status,
    403,
  );
  assert.equal((await create()).status, 201);
  assert.equal((await create()).status, 409);
  const b = await create({ code: "SECOND" });
  assert.equal(
    (
      await request(app)
        .put(`/api/events/${b.body.id}`)
        .set(auth(admin))
        .send({ ...event, expectedSeats: b.body.seats })
    ).status,
    409,
  );
});
test("search filters upcoming events by text, category, date and price", async () => {
  await create();
  await create({ code: "OLD", date: "2020-01-01T00:00:00Z" });
  const r = await request(app)
    .get(
      "/api/events/search?q=Hall&category=Music&minPrice=20&maxPrice=30&from=2099-01-01&to=2099-02-01",
    )
    .set(auth(user));
  assert.equal(r.body.length, 1);
  assert.equal(
    (await request(app).get("/api/events/search?maxPrice=10").set(auth(user)))
      .body.length,
    0,
  );
});
test("booking records snapshot price and atomically decrements seats", async () => {
  const e = (await create()).body;
  const r = await request(app)
    .post(`/api/events/${e.id}/book`)
    .set(auth(user))
    .send({ tickets: 2 });
  assert.equal(r.status, 201);
  assert.equal(r.body.totalPrice, 50);
  assert.equal(
    db.prepare("SELECT seats FROM events WHERE id=?").get(e.id).seats,
    3,
  );
  await request(app)
    .put(`/api/events/${e.id}`)
    .set(auth(admin))
    .send({ ...event, price: 99, seats: 3, expectedSeats: 3 });
  const bookings = await request(app).get("/api/bookings/me").set(auth(user));
  assert.equal(bookings.body[0].totalPrice, 50);
  assert.equal(bookings.body[0].status, "confirmed");
  assert.ok(bookings.body[0].createdAt);
});
test("booking idempotency replays success and rejects key reuse with different input", async () => {
  const e = (await create()).body;
  const key = "booking-retry-key-0001";
  const send = (eventId, tickets) =>
    request(app)
      .post(`/api/events/${eventId}/book`)
      .set(auth(user))
      .set("Idempotency-Key", key)
      .send({ tickets });
  const first = await send(e.id, 2).expect(201);
  const retry = await send(e.id, 2).expect(201);
  assert.equal(retry.body.id, first.body.id);
  assert.equal(
    db.prepare("SELECT seats FROM events WHERE id=?").get(e.id).seats,
    3,
  );
  assert.equal(
    db.prepare("SELECT COUNT(*) AS count FROM bookings").get().count,
    1,
  );
  await send(e.id, 1).expect(409);
  await request(app)
    .post(`/api/events/${e.id}/book`)
    .set(auth(user))
    .set("Idempotency-Key", "short")
    .send({ tickets: 1 })
    .expect(400);
});
for (const tickets of [0, -1, 1.5, 6, "2", null])
  test(`reject invalid ticket count ${tickets} without changing inventory`, async () => {
    const e = (await create()).body;
    assert.equal(
      (
        await request(app)
          .post(`/api/events/${e.id}/book`)
          .set(auth(user))
          .send({ tickets })
      ).status,
      400,
    );
    assert.equal(
      db.prepare("SELECT seats FROM events WHERE id=?").get(e.id).seats,
      5,
    );
  });
test("cannot book past events or oversell concurrent requests", async () => {
  const past = (await create({ date: "2020-01-01T00:00:00Z" })).body;
  assert.equal(
    (
      await request(app)
        .post(`/api/events/${past.id}/book`)
        .set(auth(user))
        .send({ tickets: 1 })
    ).status,
    400,
  );
  const e = (await create({ code: "NEXT", seats: 1 })).body;
  const results = await Promise.all(
    [user, other].map((t) =>
      request(app)
        .post(`/api/events/${e.id}/book`)
        .set(auth(t))
        .send({ tickets: 1 }),
    ),
  );
  assert.deepEqual(results.map((r) => r.status).sort(), [201, 400]);
});
test("only owner cancels once before start and seats are restored", async () => {
  const e = (await create()).body;
  const b = (
    await request(app)
      .post(`/api/events/${e.id}/book`)
      .set(auth(user))
      .send({ tickets: 2 })
  ).body;
  assert.equal(
    (await request(app).post(`/api/bookings/${b.id}/cancel`).set(auth(other)))
      .status,
    403,
  );
  assert.equal(
    (await request(app).post(`/api/bookings/${b.id}/cancel`).set(auth(user)))
      .status,
    200,
  );
  assert.equal(
    (await request(app).post(`/api/bookings/${b.id}/cancel`).set(auth(user)))
      .status,
    400,
  );
  assert.equal(
    db.prepare("SELECT seats FROM events WHERE id=?").get(e.id).seats,
    5,
  );
});
test("cancellation after start is refused", async () => {
  const e = (await create()).body;
  const b = (
    await request(app)
      .post(`/api/events/${e.id}/book`)
      .set(auth(user))
      .send({ tickets: 1 })
  ).body;
  db.prepare("UPDATE events SET date=? WHERE id=?").run(
    "2020-01-01T00:00:00.000Z",
    e.id,
  );
  assert.equal(
    (await request(app).post(`/api/bookings/${b.id}/cancel`).set(auth(user)))
      .status,
    400,
  );
});
test("admin adds seats and deletion preserves booking records", async () => {
  const e = (await create()).body;
  assert.equal(
    (
      await request(app)
        .post(`/api/events/${e.id}/add-seats`)
        .set(auth(admin))
        .send({ seats: 3 })
    ).body.seats,
    8,
  );
  await request(app)
    .post(`/api/events/${e.id}/book`)
    .set(auth(user))
    .send({ tickets: 1 });
  assert.equal(
    (await request(app).delete(`/api/events/${e.id}`).set(auth(admin))).status,
    409,
  );
  const empty = (await create({ code: "EMPTY" })).body;
  assert.equal(
    (await request(app).delete(`/api/events/${empty.id}`).set(auth(admin)))
      .status,
    204,
  );
});
test("administrator seat additions preserve room for confirmed-ticket cancellations", async () => {
  const e = (await create({ seats: 4 })).body;
  await request(app)
    .post(`/api/events/${e.id}/book`)
    .set(auth(user))
    .send({ tickets: 2 })
    .expect(201);
  const overLimitEdit = await request(app)
    .put(`/api/events/${e.id}`)
    .set(auth(admin))
    .send({ ...event, seats: 999999, expectedSeats: 2 });
  assert.equal(overLimitEdit.status, 409);
  const result = await request(app)
    .post(`/api/events/${e.id}/add-seats`)
    .set(auth(admin))
    .send({ seats: 999997 });
  assert.equal(result.status, 400);
  assert.equal(
    db.prepare("SELECT seats FROM events WHERE id=?").get(e.id).seats,
    2,
  );
  const resultAtLimit = await request(app)
    .post(`/api/events/${e.id}/add-seats`)
    .set(auth(admin))
    .send({ seats: 999996 });
  assert.equal(resultAtLimit.status, 200);
  const booking = db.prepare("SELECT id FROM bookings").get();
  const cancelled = await request(app)
    .post(`/api/bookings/${booking.id}/cancel`)
    .set(auth(user));
  assert.equal(cancelled.status, 200);
  assert.equal(
    db.prepare("SELECT seats FROM events WHERE id=?").get(e.id).seats,
    1000000,
  );
});
test("malformed filter arrays receive a clear validation error", async () => {
  for (const query of [
    "category=Music&category=Sports",
    "from=2099-01-01&from=2099-02-01",
    "minPrice=10&minPrice=20",
  ]) {
    const r = await request(app)
      .get("/api/events/search?" + query)
      .set(auth(user));
    assert.equal(r.status, 400);
    assert.match(r.body.error, /filter/i);
  }
});
test("invalid event inputs and seat additions preserve the event", async () => {
  for (const data of [
    { price: -1 },
    { price: 1.001 },
    { seats: 1.5 },
    { date: "yesterday" },
    { name: "" },
  ])
    assert.equal((await create(data)).status, 400);
  const e = (await create()).body;
  assert.equal(
    (
      await request(app)
        .post(`/api/events/${e.id}/add-seats`)
        .set(auth(admin))
        .send({ seats: -5 })
    ).status,
    400,
  );
  assert.equal(
    (await request(app).put(`/api/events/${e.id}`).set(auth(user)).send(event))
      .status,
    403,
  );
  assert.equal(
    (await request(app).delete(`/api/events/${e.id}`).set(auth(user))).status,
    403,
  );
  assert.equal(
    db.prepare("SELECT seats FROM events WHERE id=?").get(e.id).seats,
    5,
  );
});
test("bookings are private and survive reopening the database", async () => {
  const e = (await create()).body;
  await request(app)
    .post(`/api/events/${e.id}/book`)
    .set(auth(user))
    .send({ tickets: 1 });
  assert.deepEqual(
    (await request(app).get("/api/bookings/me").set(auth(other))).body,
    [],
  );
  db.close();
  ({ app, db } = createApp({
    dbPath: `${dir}/test.db`,
    secret: "test-secret",
  }));
  assert.equal(
    (await request(app).get("/api/bookings/me").set(auth(user))).body.length,
    1,
  );
  assert.equal(
    db.prepare("SELECT seats FROM events WHERE id=?").get(e.id).seats,
    4,
  );
});

test("price filters respect exact bounds between cents", async () => {
  await create({ price: 25 });
  for (const query of ["minPrice=25.001", "maxPrice=24.999"]) {
    const response = await request(app)
      .get(`/api/events/search?${query}`)
      .set(auth(user));
    assert.equal(response.status, 200);
    assert.deepEqual(response.body, []);
  }
});

test("registration cannot grant administrator privileges", async () => {
  const response = await request(app).post("/api/auth/register").send({
    name: "New user",
    email: "new@test.com",
    password: "StrongPass123!",
    role: "admin",
  });
  assert.equal(response.status, 201);
  assert.equal(response.body.user.role, "user");
  const e = (await create()).body;
  const denied = await request(app)
    .post(`/api/events/${e.id}/add-seats`)
    .set(auth(response.body.token))
    .send({ seats: 10 });
  assert.equal(denied.status, 403);
  assert.equal(
    db.prepare("SELECT seats FROM events WHERE id=?").get(e.id).seats,
    5,
  );
});

test("stale administrator edits cannot restore tickets already booked", async () => {
  const e = (await create()).body;
  const missingPrecondition = await request(app)
    .put(`/api/events/${e.id}`)
    .set(auth(admin))
    .send({ ...event, name: "Unsafe update" });
  assert.equal(missingPrecondition.status, 400);
  await request(app)
    .post(`/api/events/${e.id}/book`)
    .set(auth(user))
    .send({ tickets: 2 })
    .expect(201);
  const response = await request(app)
    .put(`/api/events/${e.id}`)
    .set(auth(admin))
    .send({ ...event, name: "Edited title", expectedSeats: e.seats });
  assert.equal(response.status, 409);
  assert.equal(
    db.prepare("SELECT seats FROM events WHERE id=?").get(e.id).seats,
    3,
  );
  await request(app)
    .put(`/api/events/${e.id}`)
    .set(auth(admin))
    .send({ ...event, name: "Edited title", seats: 3, expectedSeats: 3 })
    .expect(200);
});

test("failed booking writes roll back inventory changes", async () => {
  const e = (await create()).body;
  db.exec(
    "CREATE TRIGGER reject_booking BEFORE INSERT ON bookings BEGIN SELECT RAISE(ABORT, 'test booking write failure'); END;",
  );
  await request(app)
    .post(`/api/events/${e.id}/book`)
    .set(auth(user))
    .send({ tickets: 2 })
    .expect(500);
  assert.equal(
    db.prepare("SELECT seats FROM events WHERE id=?").get(e.id).seats,
    5,
  );
  assert.equal(
    db.prepare("SELECT COUNT(*) AS count FROM bookings").get().count,
    0,
  );
  db.exec("DROP TRIGGER reject_booking");
  await request(app)
    .post(`/api/events/${e.id}/book`)
    .set(auth(user))
    .send({ tickets: 2 })
    .expect(201);
});

test("simultaneous cancellations restore inventory exactly once", async () => {
  const e = (await create()).body;
  const booking = await request(app)
    .post(`/api/events/${e.id}/book`)
    .set(auth(user))
    .send({ tickets: 2 });
  const responses = await Promise.all(
    [1, 2].map(() =>
      request(app)
        .post(`/api/bookings/${booking.body.id}/cancel`)
        .set(auth(user)),
    ),
  );
  assert.deepEqual(responses.map((r) => r.status).sort(), [200, 400]);
  assert.equal(
    db.prepare("SELECT seats FROM events WHERE id=?").get(e.id).seats,
    5,
  );
});

test("administrator setup only accepts passwords supported by login", async () => {
  for (const [length, status] of [
    [129, 1],
    [128, 0],
  ]) {
    const result = spawnSync(process.execPath, ["server/create-admin.js"], {
      env: {
        ...process.env,
        DATABASE_PATH: `${dir}/test.db`,
        ADMIN_EMAIL: "cli@test.com",
        ADMIN_NAME: "CLI Admin",
        ADMIN_PASSWORD: "a".repeat(length),
      },
    });
    assert.equal(result.status, status);
  }
  const response = await request(app)
    .post("/api/auth/login")
    .send({ email: "cli@test.com", password: "a".repeat(128) });
  assert.equal(response.status, 200);
  assert.equal(response.body.user.role, "admin");
});

test("valid non-ISO date filters return results without a server error", async () => {
  await create();
  const response = await request(app)
    .get("/api/events/search")
    .query({ to: "02/01/2099" })
    .set(auth(user));
  assert.equal(response.status, 200);
  assert.equal(response.body.length, 1);
});

for (const delta of [-1, 0, 1]) {
  test(`booking and cancellation at start ${delta}ms`, async (t) => {
    const start = Date.now() + 60000;
    const e = (await create({ date: new Date(start).toISOString() })).body;
    const existing = await request(app)
      .post(`/api/events/${e.id}/book`)
      .set(auth(user))
      .send({ tickets: 1 })
      .expect(201);
    t.mock.timers.enable({ apis: ["Date"], now: start + delta });
    const book = await request(app)
      .post(`/api/events/${e.id}/book`)
      .set(auth(user))
      .send({ tickets: 1 });
    const cancel = await request(app)
      .post(`/api/bookings/${existing.body.id}/cancel`)
      .set(auth(user));
    assert.equal(book.status, delta < 0 ? 201 : 400);
    assert.equal(cancel.status, delta < 0 ? 200 : 400);
    const upcoming = await request(app).get("/api/events").set(auth(user));
    assert.equal(upcoming.body.length, delta < 0 ? 1 : 0);
    assert.equal(
      db.prepare("SELECT seats FROM events WHERE id=?").get(e.id).seats,
      4,
    );
  });
}

test("timezone offsets normalize to the same UTC event instant", async () => {
  for (const [index, date] of [
    "2099-01-20T18:00:00Z",
    "2099-01-20T23:30:00+05:30",
    "2099-01-20T13:00:00-05:00",
  ].entries()) {
    const response = await create({ code: `ZONE-${index}`, date });
    assert.equal(response.status, 201);
    assert.equal(response.body.date, "2099-01-20T18:00:00.000Z");
  }
});
test("event timestamps require an explicit timezone and unambiguous ISO format", async () => {
  for (const date of [
    "2099-01-20",
    "01/20/2099 18:00",
    "2099-02-30T10:00:00Z",
    "2099-02-29T10:00:00+05:30",
  ]) {
    assert.equal((await create({ date })).status, 400);
  }
});
