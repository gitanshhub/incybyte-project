# Incubyte: Event Ticket Booking System

This folder contains the earlier Python starter, not the full-stack implementation at the repository root. See the existing [project brief](../PROJECT_BRIEF.md) for the full assignment and root project's scope.

The assessment asks for a REST API with a persistent database, registration/login and token authentication, upcoming-event search, admin event management, and booking and cancellation. Events must have unique codes. A booking must record the owner, event, ticket count, time and price at purchase. Requests cannot oversell tickets or book events that have started. Only the booking owner may cancel before the event starts, and seats are returned only once.

The frontend must use React and Tailwind. Submission requires test-first Git history, setup instructions, screenshots, test results, AI co-author credit, a README section titled **My AI Usage**, and original assessment chat exports or share links under `prompts/`.

This Python checkpoint implements the domain rules only. Run `python -m unittest discover -v` from this folder.
