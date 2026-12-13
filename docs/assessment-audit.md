# Assessment audit

This review covers the executable application, the preserved Python starter, test scripts, manifests, runtime configuration, styles, and submission documentation. The root Node/Express application is the submitted implementation. The Python directory preserves an earlier domain exercise.

## Requirements and evidence

| Kata requirement | Implementation | Verification |
| --- | --- | --- |
| Allowed backend and persistent database | Express and file-backed SQLite in `server/app.js` | API tests create temporary database files and reopen a database to verify persistence |
| Registration, login and token authentication | Password hashing, JWT sessions, protected `/api` middleware | Authentication and browser registration/login tests |
| Administrator-only event creation, updates, deletion and seat additions | Admin middleware on all four mutation routes | Permission tests and browser admin workflow |
| Upcoming event list and name, venue, category, date and price search | `/api/events` and `/api/events/search` | Combined search test, malformed query tests, exact price bounds and date format regression |
| Event fields and unique code | SQLite event schema and event validation | Duplicate create/update and invalid input tests |
| Whole positive ticket count within availability | Booking validation inside a transaction | Invalid counts, overselling and inventory assertions |
| Reject bookings for started events | Server timestamp check and frontend controls | Past-event API test and browser clock advancement |
| Record owner, event, tickets, booking time, captured price and status | Booking table and price snapshot | Booking record, price-edit and persistence tests |
| Owner-only cancellation before start, once only, returning seats | Transactional cancellation handler | Ownership, expiry, repeated and simultaneous cancellation tests |
| Failed writes preserve consistent inventory | Transaction rollback | Deliberately rejected booking insert leaves seats and bookings unchanged; a later booking succeeds |
| React, Tailwind, HTML and CSS SPA | `src/main.jsx`, `src/Dialogs.jsx`, `src/style.css` | Production build and browser workflows |
| Auth forms, discovery, filters, quantity selection and My Bookings | React views and dialogs | End-to-end registration, discovery, booking and cancellation |
| Admin forms | Event editor and seat-addition form | Browser create/edit/add/delete flow |
| Responsive presentation | CSS breakpoints and mobile dialogs | 390px overflow assertions and desktop/mobile screenshots |
| README, setup, screenshots and test report | Root README and `docs/` | Commands executed and recorded reports inspected |
| AI usage disclosure and co-authorship | README and Git trailers | Review commits include OpenAI Codex trailers |
| Complete original AI conversation evidence | Instructions in `prompts/README.md` | External evidence remains outstanding |
| Fresh repository created after assessment receipt | Existing Git history | Receipt date unavailable; compare the first commit with the invitation |
| Public repository or verified bundle | GitHub repository and generated bundle | Push confirmed and `git bundle verify` passed |
| Optional live deployment | Local cloud service used for verification | Public deployment has not been performed |

## Defects fixed during review

- Exact price bounds were rounded, allowing events outside the requested range.
- Open pages did not update time-dependent booking controls when events started.
- An outdated administrator form could restore inventory already sold. The form now sends `expectedSeats`, and an atomic SQL condition rejects stale saves with HTTP 409. Reopening the form uses refreshed availability.
- Administrator provisioning accepted passwords longer than the login endpoint supports.
- Valid non-ISO date filters could trigger an invalid date conversion and HTTP 500.

The inventory precondition is optional for existing API callers. The application always sends it when editing. Clients intentionally replacing seat counts through the API should supply the observed `expectedSeats` to obtain conflict protection.

- The administrator category selector only supported fixed categories. It now accepts custom categories with suggestions, including Theatre. The browser workflow verifies creation and category preservation through an edit.

- Simultaneous seat additions could exceed the inventory limit. The check and increment now share a write transaction.
- Simultaneous same-email registrations could return HTTP 500. The losing unique insert now returns HTTP 409.
- Event deletion now checks booking history and deletes within one transaction. Cross-process booking/deletion tests require a consistent outcome and validate foreign keys and database integrity.

## TDD evidence and limits

The history preserves failing tests before fixes for malformed queries, exact price bounds, expiry controls, stale inventory edits and non-ISO date filtering. The `*-red.txt` files record those failures. The initial test execution failed on missing dependencies, so it does not demonstrate a failing business assertion. Some supplementary coverage, including the administrator provisioning regression, was added after the implementation change. The history accurately records that sequence.

Current evidence comprises 30 API tests, eight browser check groups, six Python starter tests, a successful production build and formatting checks. The API report contains current coverage figures. The production dependency audit found zero known vulnerabilities at review time.

Concurrency tests send 20 overlapping HTTP booking requests across two independent server processes sharing one SQLite file. They verify the last-seat case and multi-ticket requests, exact successful booking counts, sold ticket totals and zero remaining inventory. These checks do not establish distributed load performance. Browser checks use Chromium at desktop and 390px mobile sizes. They do not establish compatibility with every browser or a full accessibility certification. The codebase remains a single-service assessment application.

The required raw conversations and receipt-date evidence cannot be reconstructed from source code. Add authentic exports or public share links for all AI sessions before submitting, then regenerate the bundle. Review the implementation and AI disclosure before the assessment interview.
