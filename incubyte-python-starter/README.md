# Event Ticket Booking System — starter checkpoint

This directory preserves the first slice of the Incubyte kata. The completed React/Express/SQLite application is at the parent repository root. See [the main README](../README.md) for setup, tests, screenshots and remaining submission evidence. Run all six Python tests from this directory:

```sh
python -m unittest discover -v
```

Tests were committed first. The next commit implements the booking and cancellation rules. Money uses integer minor units, and booking prices are captured at booking time. The domain uses an explicit clock value for deterministic tests. The code does not persist state yet.

## Earlier checkpoint plan

1. Write API integration tests, then add FastAPI and file-backed SQLite. Enforce unique event codes at the database level. Write inventory and booking changes in one transaction, and test two requests competing for the last seat.
2. Add registration/login and JWT checks; admin-only event changes, event search, and booking history. Do not let registration choose an admin role.
3. Build React/Tailwind screens for auth, event search and booking, booking history and cancellation, and admin controls.
4. Record full test results and screenshots. Complete the AI disclosure and add the original user-visible assessment chat to `prompts/` as required. Verify bundle contents before sharing.

## My AI Usage

ChatGPT read the assessment, generated the initial tests and implementation, and updated the cancellation error after a failing test exposed a mismatch. Starting with domain tests isolated the booking rules from web and database concerns. The candidate still needs to review and understand the implementation, validate it independently, and add their own honest reflection. This checkpoint does not include the required chat export.
