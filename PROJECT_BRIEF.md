# Project brief: TDD Event Ticket Booking System

## Requested work

Build a complete event ticket booking application from the assessment supplied as screenshots. The goal is to demonstrate API development, persistent database design, frontend implementation, testing, clean code, Git workflows and transparent AI assistance.

## Backend requirements

- Build a REST API using an allowed backend stack. This implementation uses Node.js and Express.
- Use a persistent database, not an in-memory substitute. This implementation uses file-backed SQLite.
- Support user registration and login, with token-based authentication for protected endpoints.
- Provide administrator-only event creation, updating, deletion and seat additions.
- Provide upcoming-event discovery and search by event name, venue, category, date range and price range.
- Let authenticated users book a chosen number of tickets, view their own bookings and cancel eligible bookings.
- Store each event’s ID, unique event code, name, venue, category, date/time, price and available seats.

### Required endpoints

- `POST /api/auth/register`
- `POST /api/auth/login`
- `POST /api/events` — administrator
- `GET /api/events`
- `GET /api/events/search`
- `PUT /api/events/:id` — administrator
- `DELETE /api/events/:id` — administrator
- `POST /api/events/:id/book` — body includes `tickets`
- `POST /api/events/:id/add-seats` — administrator; body includes `seats`
- `GET /api/bookings/me`
- `POST /api/bookings/:id/cancel` — booking owner

### Business rules

1. Event codes must be unique. Duplicate codes on create or update must produce a clear error.
2. Ticket counts must be whole numbers of at least one and cannot exceed availability. Invalid requests must not change inventory.
3. Events whose start time has passed cannot be booked.
4. A successful booking stores the user, event, ticket quantity, total price at booking time, creation timestamp and confirmed/cancelled status.
5. Only the booking owner can cancel, only before the event starts, and only once. Cancellation restores the booked seats.

## Frontend requirements

Build a responsive, visually appealing single-page application using HTML5, CSS3, Tailwind and React, including:

- Registration and login forms.
- Upcoming-event dashboard with search and filtering.
- Ticket quantity selection and booking, disabled for sold-out or started events.
- A My Bookings page with cancellation for eligible bookings.
- Administrator forms for event creation, editing, deletion and additional seats.

The delivered application is named **Gather** and uses a green/cream visual theme with event photography, desktop/mobile layouts, status messages and accessible dialogs.

## Process and deliverables

- Start a fresh repository and write meaningful tests before implementation, preserving red/green/refactor evidence in Git.
- Keep code readable and maintainable, with clear names and useful documentation.
- Include AI co-author trailers on assisted commits and a detailed **My AI Usage** README section.
- Deliver the complete source, local setup instructions, application screenshots and a test report.
- Include every AI conversation as an unedited export or public share link in `prompts/` before assessment submission.
- Submit a public GitHub repository or a verified Git bundle. A deployed application is optional.

## Delivered implementation and verification

The repository contains the Express/SQLite API, React/Tailwind interface, demo data, administrator provisioning command, API integration tests, headless browser checks, screenshots and setup documentation. The recorded API run passed **24 tests**, with **95.93% line coverage** and **82.31% branch coverage**. Eight browser flow/check groups passed, covering registration, login, discovery/filtering, booking/cancellation, administrator actions, mobile overflow and runtime errors.

The initial test-first execution encountered missing dependencies; a later validation regression records a real failing assertion followed by its fix. The README documents this distinction. Events with booking history cannot be deleted, preserving booking records. This assessment app does not collect payments.

**Remaining assessment evidence:** the complete conversation export/share link must be supplied in `prompts/`; the environment has no supported conversation-export tool. See [prompts/README.md](prompts/README.md). See [README.md](README.md) for setup, demo credentials, API details, test commands, screenshots and AI disclosure.
