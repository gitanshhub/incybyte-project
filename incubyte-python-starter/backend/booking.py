"""Booking rules independent of HTTP and storage.

The eventual database service must read and write inventory and booking state
in one transaction. Immutable values here alone do not prevent overselling.
"""
from dataclasses import dataclass, replace
from datetime import datetime
from typing import Literal


class RejectBooking(ValueError):
    """A request breaks a booking rule."""


@dataclass(frozen=True)
class Event:
    id: str
    starts_at: datetime
    price_minor: int
    seats: int


@dataclass(frozen=True)
class Booking:
    event_id: str
    user_id: str
    tickets: int
    total_minor: int
    booked_at: datetime
    status: Literal["confirmed", "cancelled"]


def book(event: Event, user_id: str, tickets: int, now: datetime) -> tuple[Event, Booking]:
    if type(tickets) is not int or tickets < 1:
        raise RejectBooking("Ticket count must be a whole number of at least 1.")
    if now >= event.starts_at:
        raise RejectBooking("The event has already started.")
    if tickets > event.seats:
        raise RejectBooking("Not enough seats are available.")
    booking = Booking(event.id, user_id, tickets, event.price_minor * tickets, now, "confirmed")
    return replace(event, seats=event.seats - tickets), booking


def cancel(event: Event, booking: Booking, user_id: str, now: datetime) -> tuple[Event, Booking]:
    if booking.event_id != event.id:
        raise RejectBooking("This booking belongs to a different event.")
    if booking.user_id != user_id:
        raise RejectBooking("Only the booking owner can cancel it.")
    if booking.status == "cancelled":
        raise RejectBooking("This booking is already cancelled.")
    if now >= event.starts_at:
        raise RejectBooking("The event has already started.")
    return replace(event, seats=event.seats + booking.tickets), replace(booking, status="cancelled")
