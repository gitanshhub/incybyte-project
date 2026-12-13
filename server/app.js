import express from "express";
import jwt from "jsonwebtoken";
import { DatabaseSync } from "node:sqlite";
import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import path from "node:path";

const fail = (status, message) => {
  throw Object.assign(new Error(message), { status });
};
const integer = (n, min = 0) =>
  Number.isSafeInteger(n) && n >= min && n <= 1000000;
export function hashPassword(password) {
  const salt = randomBytes(16).toString("hex");
  return `${salt}:${scryptSync(password, salt, 64).toString("hex")}`;
}
function passwordMatches(password, stored) {
  const [salt, hash] = stored.split(":");
  return timingSafeEqual(
    Buffer.from(hash, "hex"),
    scryptSync(password, salt, 64),
  );
}
const publicUser = ({ id, name, email, role }) => ({ id, name, email, role });
const eventJSON = (e) => ({
  ...e,
  price: e.priceCents / 100,
  priceCents: undefined,
});
const bookingJSON = (b) => ({
  ...b,
  totalPrice: b.totalCents / 100,
  totalCents: undefined,
});
export function createApp({ dbPath, secret, staticDir } = {}) {
  if (!secret) throw new Error("JWT secret is required");
  const db = new DatabaseSync(dbPath);
  db.exec(`PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
 CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY,name TEXT NOT NULL,email TEXT NOT NULL UNIQUE,password TEXT NOT NULL,role TEXT NOT NULL DEFAULT 'user');
 CREATE TABLE IF NOT EXISTS events(id INTEGER PRIMARY KEY,code TEXT NOT NULL UNIQUE,name TEXT NOT NULL,venue TEXT NOT NULL,category TEXT NOT NULL,date TEXT NOT NULL,priceCents INTEGER NOT NULL CHECK(priceCents>=0),seats INTEGER NOT NULL CHECK(seats>=0),description TEXT NOT NULL DEFAULT '',image TEXT NOT NULL DEFAULT '');
 CREATE TABLE IF NOT EXISTS bookings(id INTEGER PRIMARY KEY,userId INTEGER NOT NULL REFERENCES users(id),eventId INTEGER NOT NULL REFERENCES events(id),tickets INTEGER NOT NULL CHECK(tickets>0),totalCents INTEGER NOT NULL,createdAt TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'confirmed' CHECK(status IN ('confirmed','cancelled')));
 CREATE TABLE IF NOT EXISTS bookingRequests(userId INTEGER NOT NULL REFERENCES users(id),requestKey TEXT NOT NULL,eventId INTEGER NOT NULL REFERENCES events(id),tickets INTEGER NOT NULL,bookingId INTEGER NOT NULL REFERENCES bookings(id),PRIMARY KEY(userId,requestKey));
 CREATE TRIGGER IF NOT EXISTS events_bounds_insert BEFORE INSERT ON events WHEN typeof(NEW.seats) <> 'integer' OR NEW.seats > 1000000 OR typeof(NEW.priceCents) <> 'integer' OR NEW.priceCents > 100000000 BEGIN SELECT RAISE(ABORT, 'event values out of range'); END;
 CREATE TRIGGER IF NOT EXISTS events_bounds_update BEFORE UPDATE OF seats,priceCents ON events WHEN typeof(NEW.seats) <> 'integer' OR NEW.seats > 1000000 OR typeof(NEW.priceCents) <> 'integer' OR NEW.priceCents > 100000000 BEGIN SELECT RAISE(ABORT, 'event values out of range'); END;
 CREATE TRIGGER IF NOT EXISTS bookings_bounds_insert BEFORE INSERT ON bookings WHEN typeof(NEW.tickets) <> 'integer' OR NEW.tickets > 1000000 OR typeof(NEW.totalCents) <> 'integer' OR NEW.totalCents < 0 OR NEW.totalCents > 100000000000000 BEGIN SELECT RAISE(ABORT, 'booking values out of range'); END;
 CREATE TRIGGER IF NOT EXISTS bookings_bounds_update BEFORE UPDATE OF tickets,totalCents ON bookings WHEN typeof(NEW.tickets) <> 'integer' OR NEW.tickets > 1000000 OR typeof(NEW.totalCents) <> 'integer' OR NEW.totalCents < 0 OR NEW.totalCents > 100000000000000 BEGIN SELECT RAISE(ABORT, 'booking values out of range'); END;`);
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "32kb" }));
  app.use((req, res, next) => {
    res.set("X-Content-Type-Options", "nosniff");
    res.set("X-Frame-Options", "DENY");
    res.set("Referrer-Policy", "strict-origin-when-cross-origin");
    res.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    res.set(
      "Content-Security-Policy",
      "default-src 'self'; script-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' https: data:; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'",
    );
    next();
  });
  const session = (u) => ({
    token: jwt.sign({ sub: String(u.id) }, secret, {
      expiresIn: "12h",
      algorithm: "HS256",
    }),
    user: publicUser(u),
  });
  const attempts = new Map();
  app.use("/api/auth", (req, res, next) => {
    const key = req.ip;
    const now = Date.now();
    for (const [ip, a] of attempts) if (a.until < now) attempts.delete(ip);
    const item = attempts.get(key) || { count: 0, until: now + 60000 };
    item.count++;
    attempts.set(key, item);
    if (item.count > 50)
      return res
        .status(429)
        .json({ error: "Too many attempts. Try again in one minute." });
    next();
  });
  app.post("/api/auth/register", (req, res) => {
    const { name, email, password } = req.body || {};
    if (
      typeof name !== "string" ||
      !name.trim() ||
      name.length > 80 ||
      typeof email !== "string" ||
      email.length > 254 ||
      !/^\S+@\S+\.\S+$/.test(email) ||
      typeof password !== "string" ||
      password.length < 10 ||
      password.length > 128
    )
      fail(
        400,
        "Enter a name, valid email, and password of 10–128 characters.",
      );
    const normalized = email.trim().toLowerCase();
    if (db.prepare("SELECT id FROM users WHERE email=?").get(normalized))
      fail(409, "An account with this email already exists.");
    const id = db
      .prepare("INSERT INTO users(name,email,password) VALUES(?,?,?)")
      .run(name.trim(), normalized, hashPassword(password)).lastInsertRowid;
    res
      .status(201)
      .json(session(db.prepare("SELECT * FROM users WHERE id=?").get(id)));
  });
  app.post("/api/auth/login", (req, res) => {
    const { email, password } = req.body || {};
    if (
      typeof email !== "string" ||
      typeof password !== "string" ||
      password.length > 128
    )
      fail(401, "Invalid email or password.");
    const u = db
      .prepare("SELECT * FROM users WHERE email=?")
      .get(email.trim().toLowerCase());
    if (!u || !passwordMatches(password, u.password))
      fail(401, "Invalid email or password.");
    res.json(session(u));
  });
  app.use("/api", (req, res, next) => {
    try {
      const token = req.headers.authorization?.replace(/^Bearer /, "");
      const payload = jwt.verify(token, secret, { algorithms: ["HS256"] });
      req.user = db
        .prepare("SELECT * FROM users WHERE id=?")
        .get(Number(payload.sub));
      if (!req.user) throw new Error();
      next();
    } catch {
      res.status(401).json({ error: "Please sign in to continue." });
    }
  });
  app.get("/api/auth/me", (req, res) => res.json(publicUser(req.user)));
  const admin = (req, res, next) => {
    if (req.user.role !== "admin")
      return res.status(403).json({ error: "Administrator access required." });
    next();
  };
  const getEvent = (id) => {
    const e = db.prepare("SELECT * FROM events WHERE id=?").get(Number(id));
    if (!e) fail(404, "Event not found.");
    return e;
  };
  const validateEvent = (b) => {
    for (const k of ["code", "name", "venue", "category"])
      if (typeof b[k] !== "string" || !b[k].trim() || b[k].length > 160)
        fail(400, `${k} is required (maximum 160 characters).`);
    const dateParts =
      typeof b.date === "string" && /^(\d{4})-(\d{2})-(\d{2})T/.exec(b.date);
    const calendarDateValid = dateParts
      ? new Date(
          Date.UTC(
            Number(dateParts[1]),
            Number(dateParts[2]) - 1,
            Number(dateParts[3]),
          ),
        )
          .toISOString()
          .slice(0, 10) === b.date.slice(0, 10)
      : false;
    if (
      typeof b.date !== "string" ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/.test(
        b.date,
      ) ||
      !calendarDateValid ||
      !Number.isFinite(Date.parse(b.date))
    )
      fail(400, "A valid event date is required.");
    if (
      typeof b.price !== "number" ||
      !Number.isFinite(b.price) ||
      b.price < 0 ||
      b.price > 1000000 ||
      Math.abs(b.price * 100 - Math.round(b.price * 100)) > 0.00001
    )
      fail(400, "Price must be non-negative with at most two decimal places.");
    if (!integer(b.seats))
      fail(400, "Seats must be a whole number between 0 and 1,000,000.");
    if (
      b.description !== undefined &&
      (typeof b.description !== "string" || b.description.length > 5000)
    )
      fail(400, "Description is too long.");
    if (
      b.image !== undefined &&
      (typeof b.image !== "string" ||
        b.image.length > 2000 ||
        (b.image &&
          !/^https:\/\//.test(b.image) &&
          !/^\/images\/[a-zA-Z0-9_-]+\.[a-zA-Z0-9]+$/.test(b.image)))
    )
      fail(400, "Image must be an HTTPS URL or a local /images/ path.");
    return [
      b.code.trim().toUpperCase(),
      b.name.trim(),
      b.venue.trim(),
      b.category.trim(),
      new Date(b.date).toISOString(),
      Math.round(b.price * 100),
      b.seats,
      b.description || "",
      b.image || "",
    ];
  };
  const list = (req, res) => {
    for (const key of [
      "q",
      "category",
      "from",
      "to",
      "minPrice",
      "maxPrice",
      "all",
    ])
      if (req.query[key] !== undefined && typeof req.query[key] !== "string")
        fail(400, "Each filter must have a single text value.");
    let sql = "SELECT * FROM events WHERE 1=1";
    const params = [];
    if (!(req.query.all === "true" && req.user.role === "admin")) {
      sql += " AND date > ?";
      params.push(new Date().toISOString());
    }
    const { q, category, from, to, minPrice, maxPrice } = req.query;
    if (q) {
      if (typeof q !== "string") fail(400, "Invalid search.");
      sql += " AND (name LIKE ? OR venue LIKE ? OR category LIKE ?)";
      params.push(...Array(3).fill(`%${q}%`));
    }
    if (category) {
      sql += " AND category=?";
      params.push(category);
    }
    for (const [value, operator] of [
      [from, ">="],
      [to, "<="],
    ])
      if (value) {
        if (!Number.isFinite(Date.parse(value)))
          fail(400, "Invalid date filter.");
        sql += ` AND date ${operator} ?`;
        params.push(
          new Date(
            /^\d{4}-\d{2}-\d{2}$/.test(value) && operator === "<="
              ? `${value}T23:59:59.999Z`
              : value,
          ).toISOString(),
        );
      }
    for (const [value, operator] of [
      [minPrice, ">="],
      [maxPrice, "<="],
    ])
      if (value !== undefined && value !== "") {
        if (!Number.isFinite(Number(value)) || Number(value) < 0)
          fail(400, "Invalid price filter.");
        sql += ` AND priceCents / 100.0 ${operator} ?`;
        params.push(Number(value));
      }
    sql += " ORDER BY date,id";
    res.json(
      db
        .prepare(sql)
        .all(...params)
        .map(eventJSON),
    );
  };
  app.get("/api/events", list);
  app.get("/api/events/search", list);
  app.post("/api/events", admin, (req, res) => {
    const values = validateEvent(req.body || {});
    const id = db
      .prepare(
        "INSERT INTO events(code,name,venue,category,date,priceCents,seats,description,image) VALUES(?,?,?,?,?,?,?,?,?)",
      )
      .run(...values).lastInsertRowid;
    res.status(201).json(eventJSON(getEvent(id)));
  });
  app.put("/api/events/:id", admin, (req, res) => {
    getEvent(req.params.id);
    const values = validateEvent(req.body || {});
    const expectedSeats = req.body?.expectedSeats;
    if (!integer(expectedSeats))
      fail(
        400,
        "Expected seats must be supplied as a non-negative whole number.",
      );
    const result = db
      .prepare(
        "UPDATE events SET code=?,name=?,venue=?,category=?,date=?,priceCents=?,seats=?,description=?,image=? WHERE id=? AND (? IS NULL OR seats=?) AND ? + (SELECT COALESCE(SUM(tickets),0) FROM bookings WHERE eventId=events.id AND status='confirmed') <= 1000000",
      )
      .run(
        ...values,
        Number(req.params.id),
        expectedSeats ?? null,
        expectedSeats ?? null,
        values[6],
      );
    if (!result.changes)
      fail(
        409,
        "Inventory changed or available seats plus confirmed bookings would exceed 1,000,000. Refresh the event before saving.",
      );
    res.json(eventJSON(getEvent(req.params.id)));
  });
  app.delete("/api/events/:id", admin, (req, res) => {
    transaction(() => {
      getEvent(req.params.id);
      if (
        db
          .prepare("SELECT id FROM bookings WHERE eventId=?")
          .get(Number(req.params.id))
      )
        fail(409, "Events with booking records cannot be deleted.");
      db.prepare("DELETE FROM events WHERE id=?").run(Number(req.params.id));
    });
    res.status(204).end();
  });
  app.post("/api/events/:id/add-seats", admin, (req, res) => {
    const updated = transaction(() => {
      const e = getEvent(req.params.id);
      const reserved = db
        .prepare(
          "SELECT COALESCE(SUM(tickets),0) AS tickets FROM bookings WHERE eventId=? AND status='confirmed'",
        )
        .get(e.id).tickets;
      if (
        !integer(req.body?.seats, 1) ||
        !integer(e.seats + req.body.seats + reserved)
      )
        fail(
          400,
          "Added seats plus available and booked tickets cannot exceed 1,000,000.",
        );
      db.prepare("UPDATE events SET seats=seats+? WHERE id=?").run(
        req.body.seats,
        e.id,
      );
      return eventJSON(getEvent(e.id));
    });
    res.json(updated);
  });
  // BEGIN IMMEDIATE serializes inventory changes across SQLite connections/processes.
  const transaction = (fn) => {
    db.exec("BEGIN IMMEDIATE");
    try {
      const result = fn();
      db.exec("COMMIT");
      return result;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  };
  app.post("/api/events/:id/book", (req, res) => {
    const tickets = req.body?.tickets;
    if (!integer(tickets, 1))
      fail(400, "Tickets must be a positive whole number.");
    const requestKey = req.get("Idempotency-Key");
    if (requestKey !== undefined && !/^[\w-]{16,128}$/.test(requestKey))
      fail(
        400,
        "Idempotency-Key must contain 16–128 letters, numbers, _ or -.",
      );
    const b = transaction(() => {
      if (requestKey) {
        const prior = db
          .prepare(
            "SELECT * FROM bookingRequests WHERE userId=? AND requestKey=?",
          )
          .get(req.user.id, requestKey);
        if (prior) {
          if (
            prior.eventId !== Number(req.params.id) ||
            prior.tickets !== tickets
          )
            fail(
              409,
              "This idempotency key was already used for a different booking.",
            );
          return db
            .prepare("SELECT * FROM bookings WHERE id=?")
            .get(prior.bookingId);
        }
      }
      const e = getEvent(req.params.id);
      if (e.date <= new Date().toISOString())
        fail(400, "This event has already started.");
      if (e.seats < tickets) fail(400, "Not enough seats available.");
      db.prepare("UPDATE events SET seats=seats-? WHERE id=?").run(
        tickets,
        e.id,
      );
      const id = db
        .prepare(
          "INSERT INTO bookings(userId,eventId,tickets,totalCents,createdAt) VALUES(?,?,?,?,?)",
        )
        .run(
          req.user.id,
          e.id,
          tickets,
          e.priceCents * tickets,
          new Date().toISOString(),
        ).lastInsertRowid;
      if (requestKey)
        db.prepare(
          "INSERT INTO bookingRequests(userId,requestKey,eventId,tickets,bookingId) VALUES(?,?,?,?,?)",
        ).run(req.user.id, requestKey, e.id, tickets, id);
      return db.prepare("SELECT * FROM bookings WHERE id=?").get(id);
    });
    res.status(201).json(bookingJSON(b));
  });
  app.get("/api/bookings/me", (req, res) => {
    const records = db
      .prepare(
        "SELECT * FROM bookings WHERE userId=? ORDER BY createdAt DESC,id DESC",
      )
      .all(req.user.id);
    res.json(
      records.map((b) => ({
        ...bookingJSON(b),
        event: eventJSON(getEvent(b.eventId)),
      })),
    );
  });
  app.post("/api/bookings/:id/cancel", (req, res) => {
    const b = transaction(() => {
      const b = db
        .prepare("SELECT * FROM bookings WHERE id=?")
        .get(Number(req.params.id));
      if (!b) fail(404, "Booking not found.");
      if (b.userId !== req.user.id)
        fail(403, "Only the booking owner can cancel.");
      if (b.status === "cancelled")
        fail(400, "This booking is already cancelled.");
      const e = getEvent(b.eventId);
      if (e.date <= new Date().toISOString())
        fail(400, "An event that has started cannot be cancelled.");
      db.prepare("UPDATE bookings SET status='cancelled' WHERE id=?").run(b.id);
      db.prepare("UPDATE events SET seats=seats+? WHERE id=?").run(
        b.tickets,
        e.id,
      );
      return { ...b, status: "cancelled" };
    });
    res.json(bookingJSON(b));
  });
  app.use("/api", (req, res) =>
    res.status(404).json({ error: "Endpoint not found." }),
  );
  if (staticDir) {
    app.use(express.static(staticDir));
    app.get("/{*path}", (req, res) =>
      res.sendFile(path.join(staticDir, "index.html")),
    );
  }
  app.use((error, req, res, next) => {
    if (error.message?.includes("UNIQUE constraint failed: users.email"))
      return res
        .status(409)
        .json({ error: "An account with this email already exists." });
    if (error.message?.includes("UNIQUE constraint failed: events.code"))
      return res
        .status(409)
        .json({ error: "An event with this code already exists." });
    if (error.type === "entity.parse.failed")
      return res.status(400).json({ error: "Invalid JSON body." });
    if (error.type === "entity.too.large")
      return res.status(413).json({ error: "Request body is too large." });
    if (!error.status) console.error(error);
    res.status(error.status || 500).json({
      error: error.status
        ? error.message
        : "Something went wrong. Please try again.",
    });
  });
  return { app, db };
}
