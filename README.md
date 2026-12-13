# Gather — Event Ticket Booking

A full-stack event discovery and ticket booking application built for the TDD Event Ticket Booking kata. React 19, HTML5, CSS3 and Tailwind 4 provide the responsive interface. Express 5 handles the REST API; **a real, file-backed SQLite database** stores users, events and bookings.

The original assignment and delivered scope are described in [PROJECT_BRIEF.md](PROJECT_BRIEF.md).

The assessment implementation lives at this repository’s root and uses Node.js, Express, React, Tailwind and persistent SQLite. `incubyte-python-starter/` preserves the earlier Python domain exercise and its original history bundle. The full application implements the required API and UI workflows.

## Run locally

Prerequisite: **Node.js 24 or newer** and npm. No database service is needed.

```bash
npm ci
npm run build
SEED_DEMO=true npm start
```

Open http://localhost:3000. `SEED_DEMO=true` creates example events and two demonstration accounts only when needed:

| Account | Email | Password |
| --- | --- | --- |
| Attendee | demo@gather.local | GatherDemo2026! |
| Administrator | admin@gather.local | GatherDemo2026! |

Click **Try the demo account** on the welcome screen to prefill the attendee login. Registration creates regular users only. Event and booking endpoints require authentication, so sign in to see events.

For frontend hot reload, run `npm run server` in one terminal and `npm run dev` in another, then open http://localhost:5173. Vite proxies `/api` to port 3000. To seed during development use `SEED_DEMO=true npm run server`.

For a clean installation, omit `SEED_DEMO`. Start the server once to create the schema, then provision an administrator with:

```bash
ADMIN_EMAIL=you@example.com ADMIN_PASSWORD='choose-a-long-unique-password' npm run admin
```

The admin command creates an account, or promotes an existing one and replaces its password. Demo accounts are for local assessment use only.

### Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| PORT | 3000 | HTTP port; binds to 0.0.0.0 |
| DATABASE_PATH | data/gather.db | SQLite file; parent directory must exist |
| JWT_SECRET | Random local secret saved with mode 0600 | Set a strong environment secret for deployment |
| SEED_DEMO | false | Explicitly opt in to sample accounts and events |
| CHROMIUM_PATH | /usr/bin/chromium | Browser executable for the browser test |

The database and local secret persist across restarts and are excluded from Git. Run commands from the repository root. Dates are stored in UTC and displayed in the browser’s local time. Prices are USD, stored in integer cents, and captured at booking time.

## Features and behavior

- Registration, scrypt password hashing, 12-hour JWT sessions, server-enforced administrator permissions, and basic login throttling. JSON bodies are capped at 32 KB; malformed and oversized bodies receive safe 4xx responses. Responses set content, framing, referrer and permissions security headers.
- Event search by name, venue or category; category, date-range and price-range filters; soonest/lowest-price sorting.
- Admin event creation, editing, deletion and seat additions. Codes are trimmed, normalized to uppercase and enforced unique by SQLite.
- Admin seat changes include confirmed reservations in the one-million-ticket ceiling, leaving enough inventory headroom for valid cancellations.
- Booking quantities must be positive integers within available inventory. Past events and sold-out events cannot be booked.
- `BEGIN IMMEDIATE` transactions wrap inventory updates and booking/cancellation writes. Concurrent requests cannot oversell seats or cancel the same booking twice. Booking requests accept an `Idempotency-Key`, allowing a retry after a lost response to return the original booking.
- Bookings retain the owner, event reference, ticket count, booking date, price snapshot and status. Only the owner can cancel, and only before the event starts.
- SQLite triggers enforce the API’s upper bounds and integer requirements for event inventory/prices and booking ticket totals, including when an existing database is opened.
- Cancellation returns seats to inventory. Events with any booking history cannot be deleted, preserving the required records; admins receive a clear conflict error.
- Responsive interface with loading/error/empty states, labeled forms, keyboard-operable dialogs and focus restoration. Local event photography avoids external-image loading delays.

## REST API

Send `Authorization: Bearer <token>` on all event and booking endpoints. JSON errors use `{ "error": "Human-readable explanation" }`.

| Method | Endpoint | Access / behavior |
| --- | --- | --- |
| POST | /api/auth/register | Public; `{name,email,password}` returns token and user |
| POST | /api/auth/login | Public; `{email,password}` returns token and user |
| GET | /api/auth/me | Signed-in profile |
| GET | /api/events | Upcoming events; admins can request `all=true` |
| GET | /api/events/search | `q`, `category`, `from`, `to`, `minPrice`, `maxPrice` |
| POST | /api/events | Admin; create event |
| PUT | /api/events/:id | Admin; replace event details |
| DELETE | /api/events/:id | Admin; 204 or 409 when booking history exists |
| POST | /api/events/:id/book | Signed in; `{tickets:2}`; optional `Idempotency-Key` header for safe retries |
| POST | /api/events/:id/add-seats | Admin; `{seats:50}` |
| GET | /api/bookings/me | Only the signed-in user’s bookings |
| POST | /api/bookings/:id/cancel | Owner only; once, before start |

Event create/update body:

```json
{
  "code": "LIVE-2027",
  "name": "An evening together",
  "venue": "The Glasshouse, Brooklyn",
  "category": "Music",
  "date": "2027-12-20T19:00:00Z",
  "price": 45,
  "seats": 120,
  "description": "Live music and good company.",
  "image": "/images/concert.jpg"
}
```

`description` and `image` are optional. Images accept HTTPS URLs or bundled `/images/filename.ext` paths. `seats` means **currently available seats**, not original capacity. Updating it is an explicit administrative inventory adjustment.

## Tests and TDD history

```bash
npm test
npm run test:coverage
npm run build
# With the demo-seeded server running on port 3000 and Chromium installed:
npm run test:browser
npm run format:check
```

The API suite creates an isolated, temporary **file-backed** SQLite database per test. It tests real HTTP handlers, authentication, administrator authorization, validation, unique codes, search, overselling, pricing snapshots, cancellation, privacy, idempotent retries, malformed/oversized bodies, and persistence after reopening the database.

The browser suite uses Playwright with headless Chromium. It performs real registration/login, category/text search, booking/cancellation and administrator create/edit/add-seats/delete flows. It captures desktop and mobile screenshots and checks 390px layouts for horizontal overflow. It writes a test account and cancelled booking to the demo database, and deletes its temporary admin event. Run it against demo data, not a live deployment.

Reports:
- Current API test run: 35 tests passed; coverage is 96.23% line, 84.56% branch, and 91.43% function. `docs/test-report.txt` remains an older snapshot.
- [Browser test report](docs/browser-report.txt): eight passing flow/check groups, including lost-response booking retry and reuse of the same idempotency key.
- [Initial test-first attempt](docs/tdd-red.txt), [initial green run](docs/tdd-green.txt).
- [Validation regression red run](docs/validation-red.txt), [green run](docs/validation-green.txt).

Tests were committed before the API implementation. The initial red execution was blocked by missing dependencies while the environment proxy was unreachable, rather than a business assertion. The later validation cycle records an actual assertion failure (500 instead of 400 for repeated filter parameters), followed by its fix. The history retains both facts instead of presenting infrastructure failures as passing TDD evidence.

## Additional code review

A stale administrator edit could overwrite seats sold after the edit form opened. The form sends `expectedSeats` with event updates, and the API now requires and checks it atomically. It returns HTTP 409 if inventory changed. The interface refreshes the list so closing and reopening the editor loads current availability.

Administrator provisioning now enforces the same password length limits as login. Tests cover the command with a rejected 129-character password and a working 128-character password. Additional tests verify that a failed booking insert rolls back inventory and simultaneous cancellation requests restore seats once. The production dependency audit reported zero known vulnerabilities at review time.

See [the requirement-by-requirement audit](docs/assessment-audit.md) for implementation evidence, defects fixed, TDD history and verification limits.

## Concurrent bookings

The booking handler uses SQLite `BEGIN IMMEDIATE` before reading availability. The write lock serializes competing bookings across connections and processes. Availability validation, seat deduction and booking insertion occur in the same transaction, and a failed operation rolls back. The existing implementation passed the new concurrency tests without a production-code change.

`tests/concurrency.test.js` starts two independent HTTP server processes against one temporary database. Twenty simultaneous requests produce exactly one successful last-seat booking, or five successful two-ticket bookings for ten available seats. Excess requests receive a clear error, recorded ticket totals equal capacity, and remaining inventory is zero. These tests run with `npm test`.

Shared-write tests also exercise simultaneous cancellations, seat additions at the inventory limit, duplicate registrations, and booking versus event deletion. Seat additions and deletion now run their checks and writes inside transactions. The database uniqueness constraint resolves competing registrations, and the API translates the losing insert into HTTP 409. Tests check foreign keys and SQLite integrity after these races. The failing runs are recorded in `docs/shared-data-red.txt` and `docs/registration-race-red.txt`.

## Time handling

Event timestamps are normalized to UTC. The editor interprets input in the browser’s local timezone, and event times are displayed in that timezone. Explicit offsets such as `+05:30` and `-05:00` are covered by API tests. Booking and cancellation are allowed strictly before the start instant and rejected at or after it. Tests cover one millisecond before, exactly at, and one millisecond after the start. The server makes the final decision using its clock; interface controls refresh once per second.

Date-only search bounds currently represent UTC calendar days. The event editor has no separate venue timezone selector. During daylight-saving transitions, ambiguous or nonexistent local times follow the browser’s JavaScript date conversion rules. Supply an explicit UTC offset through the API when the distinction matters.

## Assessment review

The latest review verified all required REST routes, JWT authentication, administrator permissions, persistent SQLite storage, unique event codes, inventory validation, price snapshots, booking ownership and cancellation rules. Browser checks cover registration, login, search, booking, cancellation, event administration and the mobile layout.

Regression tests exposed and fixed two additional issues. Price filters now preserve exact bounds between cents. Booking and cancellation controls refresh as time passes so an open page reflects event start times. The failing runs are recorded in `docs/review-red.txt` and `docs/expiry-red.txt`; current passing results are in the API and browser reports.

The required original conversation evidence still needs the exports or public share links from every AI session. The assessment receipt date is unavailable here, so the requirement that the first commit postdate receipt needs verification against your invitation. Public deployment is optional.

## Project structure

```text
server/app.js          Database schema, authentication and REST handlers
server/index.js        HTTP startup, persistent local secret
server/seed.js         Opt-in demo users and upcoming events
server/create-admin.js Administrator provisioning command
src/main.jsx          Discovery, navigation, bookings and admin event list
src/Dialogs.jsx       Accessible dialog shell and auth/booking/admin forms
src/shared.js         Categories and display formatting
src/style.css         Tailwind import, responsive design and component styles
public/images/        Bundled event photography
 tests/               API integration and browser tests
 docs/                Test evidence and screenshots
 prompts/             Conversation export instructions
```

## Screenshots

![Desktop event discovery](docs/screenshots/discover-desktop.png)

[Mobile discovery](docs/screenshots/discover-mobile.png) · [My bookings](docs/screenshots/bookings.png) · [Admin dashboard](docs/screenshots/admin.png)

## My AI Usage

**Tool used:** OpenAI Codex in this ChatGPT conversation.

**How it was used:** Codex assisted with the Express/SQLite backend, React frontend, validation, tests, browser checks, screenshots and documentation. The linked public repository currently has 26 commits, each carrying a `Co-authored-by` trailer, from Dec 10 to Dec 13, 2026. This working folder has no `.git` metadata, and its latest changes have not been synced to that remote. No source code was copied from another repository.

**Impact and reflection:** AI sped up implementation, broad test coverage and responsive UI construction. Verification still mattered: the first dependency/test attempts were blocked by sandbox networking, a regression test exposed malformed filter handling, and visual inspection found external photographs had not loaded. Those issues were addressed and checks repeated. The user should review the implementation, understand the transaction and authentication choices, and add their own honest reflection before discussing it in an interview. This document does not claim the user manually authored or reviewed the generated code.

**Completion review:** The recorded assessment review included browser checks and Python starter tests. In this checkout, the latest verified runs are 35 API and concurrency tests, eight browser check groups, a production build, formatting checks, and API coverage. See the reports and audit for their dates and limitations.

**Conversation evidence:** This environment does not provide a supported raw conversation export API. `prompts/README.md` explains how to add the unedited export or a public share link. A fabricated or summarized transcript is deliberately not included. **Add the complete conversation evidence before submitting the assessment.**

## Scope and deployment notes

This is a working assessment app, not a payment processor: no money is collected. Email verification, password resets, refunds, observability and multi-region deployment are outside the requested scope. SQLite supports this single-service application; horizontally scaling would call for a shared transactional database. The basic auth limiter is process-local. Tokens use session storage and expire after 12 hours; an internet deployment should review session management, HTTPS, security headers and operational configuration.

Fonts and small avatar images use Google Fonts and Pravatar with CSS/font fallbacks. Event photographs are bundled from Unsplash; sources are in [image credits](docs/image-credits.md).

## Submit

The public repository is [gitanshhub/incybyte-project](https://github.com/gitanshhub/incybyte-project). Its current 26-commit history and AI co-author trailers were verified on Dec 13, 2026. This workspace copy has no `.git` directory, and the code/doc changes made here are not on the remote yet. The assessment receipt date is still needed to check whether the first commit followed receipt. After syncing these changes into the original repository and adding the complete conversation export/share link:

```bash
git add prompts README.md
git commit -m "docs: add complete assessment conversation evidence"
git bundle create your-full-name.bundle --all
git bundle verify your-full-name.bundle
```

Upload a verified bundle using the assessment’s upload link, or submit the verified public repository. Regenerate the bundle after adding the required conversation evidence. No public application deployment has been performed.
