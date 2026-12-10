from datetime import datetime, timedelta, timezone
import unittest

from backend.booking import Event, RejectBooking, book, cancel

NOW = datetime(2026, 12, 10, 17, tzinfo=timezone.utc)


class BookingTests(unittest.TestCase):
    def setUp(self):
        self.event = Event("show", NOW + timedelta(hours=1), 1299, 3)

    def test_booking_snapshots_total_records_owner_and_decreases_seats(self):
        updated, booking = book(self.event, "alice", 2, NOW)
        self.assertEqual(updated.seats, 1)
        self.assertEqual(self.event.seats, 3)
        self.assertEqual(
            (booking.event_id, booking.user_id, booking.tickets,
             booking.total_minor, booking.booked_at, booking.status),
            ("show", "alice", 2, 2598, NOW, "confirmed"),
        )

    def test_invalid_ticket_counts_do_not_change_seats(self):
        for count in (0, -1, True, 1.5, "2", 4):
            with self.subTest(count=count), self.assertRaises(RejectBooking):
                book(self.event, "alice", count, NOW)
        self.assertEqual(self.event.seats, 3)

    def test_cannot_book_at_or_after_start(self):
        for time in (self.event.starts_at, self.event.starts_at + timedelta(seconds=1)):
            with self.assertRaisesRegex(RejectBooking, "already started"):
                book(self.event, "alice", 1, time)

    def test_owner_can_cancel_once_and_restore_seats(self):
        booked_event, booking = book(self.event, "alice", 3, NOW)
        restored, cancelled = cancel(booked_event, booking, "alice", NOW)
        self.assertEqual((restored.seats, cancelled.status), (3, "cancelled"))
        self.assertEqual(cancelled.total_minor, booking.total_minor)
        with self.assertRaisesRegex(RejectBooking, "already cancelled"):
            cancel(restored, cancelled, "alice", NOW)
        self.assertEqual(restored.seats, 3)

    def test_other_user_and_late_cancellation_are_rejected(self):
        booked_event, booking = book(self.event, "alice", 1, NOW)
        with self.assertRaisesRegex(RejectBooking, "owner"):
            cancel(booked_event, booking, "bob", NOW)
        with self.assertRaisesRegex(RejectBooking, "already started"):
            cancel(booked_event, booking, "alice", self.event.starts_at)
        self.assertEqual((booked_event.seats, booking.status), (2, "confirmed"))

    def test_booking_cannot_restore_inventory_for_a_different_event(self):
        _, booking = book(self.event, "alice", 1, NOW)
        other = Event("other", self.event.starts_at, 1299, 3)
        with self.assertRaisesRegex(RejectBooking, "different event"):
            cancel(other, booking, "alice", NOW)
