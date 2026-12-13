import React, { useEffect, useState } from "react";
import {
  X,
  ArrowRight,
  CalendarDays,
  MapPin,
  Ticket,
  Check,
} from "lucide-react";
import {
  categories,
  money,
  time,
  fallbackImage,
  useCurrentTime,
} from "./shared.js";
export function Modal({ children, onClose }) {
  useEffect(() => {
    const before = document.activeElement;
    const original = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const listener = (e) => {
      if (e.key === "Escape") onClose();
      if (e.key === "Tab") {
        const items = [
          ...document.querySelectorAll(
            '[role="dialog"] button:not([disabled]),[role="dialog"] input,[role="dialog"] select,[role="dialog"] textarea',
          ),
        ];
        const first = items[0],
          last = items.at(-1);
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last?.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first?.focus();
        }
      }
    };
    document.addEventListener("keydown", listener);
    document
      .querySelector('[role="dialog"] input, [role="dialog"] button')
      ?.focus();
    return () => {
      document.body.style.overflow = original;
      document.removeEventListener("keydown", listener);
      before?.focus();
    };
  }, []);
  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="modal-title"
        className="modal"
      >
        <button
          className="modal-close icon-button"
          aria-label="Close dialog"
          onClick={onClose}
        >
          <X size={20} />
        </button>
        {children}
      </section>
    </div>
  );
}
export function ModalContent({ modal, setModal, api, signedIn, done }) {
  const now = useCurrentTime();
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [tickets, setTickets] = useState(1),
    [addSeats, setAddSeats] = useState(10),
    [confirmDelete, setConfirmDelete] = useState(false);
  const bookingKey = React.useRef(crypto.randomUUID());
  const e = modal.event;
  async function run(action) {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  const submitAuth = (ev) => {
    ev.preventDefault();
    const data = Object.fromEntries(new FormData(ev.target));
    run(async () =>
      signedIn(
        await api("/auth/" + modal.type, {
          method: "POST",
          body: JSON.stringify(data),
        }),
      ),
    );
  };
  if (["login", "register"].includes(modal.type))
    return (
      <>
        <div className="modal-symbol">✳</div>
        <div className="eyebrow muted">YOUR PEOPLE ARE OUT THERE</div>
        <h2 id="modal-title">
          {modal.type === "login"
            ? "Good to see you again."
            : "Make room for memorable."}
        </h2>
        <p className="modal-intro">
          {modal.type === "login"
            ? "Sign in and find your next great experience."
            : "Create your account. Your next adventure is waiting."}
        </p>
        <form onSubmit={submitAuth} key={modal.type}>
          {modal.type === "register" && (
            <label>
              Your name
              <input
                name="name"
                autoComplete="name"
                required
                maxLength={80}
                placeholder="Alex Morgan"
              />
            </label>
          )}
          <label>
            Email address
            <input
              name="email"
              type="email"
              autoComplete="email"
              required
              defaultValue={modal.demo ? "demo@gather.local" : ""}
              placeholder="you@example.com"
            />
          </label>
          <label>
            Password
            <input
              name="password"
              type="password"
              autoComplete={
                modal.type === "login" ? "current-password" : "new-password"
              }
              minLength={modal.type === "register" ? 10 : undefined}
              maxLength={128}
              required
              defaultValue={modal.demo ? "GatherDemo2026!" : ""}
              placeholder={
                modal.type === "register"
                  ? "At least 10 characters"
                  : "Your password"
              }
            />
          </label>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <button className="button full" disabled={busy}>
            {busy
              ? "One moment…"
              : modal.type === "login"
                ? "Log in"
                : "Create account"}
            <ArrowRight size={17} />
          </button>
        </form>
        <p className="switch-auth">
          {modal.type === "login"
            ? "New around here?"
            : "Already part of the crowd?"}{" "}
          <button
            onClick={() => {
              setError("");
              setModal({ type: modal.type === "login" ? "register" : "login" });
            }}
          >
            {modal.type === "login" ? "Create an account" : "Log in"}
          </button>
        </p>
        {modal.demo && (
          <p className="demo-note">
            Demo login is prefilled. Admin: admin@gather.local with the same
            password.
          </p>
        )}
      </>
    );
  if (modal.type === "book")
    return (
      <>
        <img
          className="modal-event-image"
          src={e.image || fallbackImage}
          alt=""
        />
        <span className="eyebrow muted">
          {e.category} · {e.code}
        </span>
        <h2 id="modal-title">{e.name}</h2>
        <p className="detail-line">
          <CalendarDays size={17} />
          {new Date(e.date).toLocaleDateString("en-US", {
            dateStyle: "full",
          })}{" "}
          · {time(e.date)}
        </p>
        <p className="detail-line">
          <MapPin size={17} />
          {e.venue}
        </p>
        <p className="modal-intro">{e.description}</p>
        <form
          onSubmit={(ev) => {
            ev.preventDefault();
            run(async () => {
              await api(`/events/${e.id}/book`, {
                method: "POST",
                headers: { "Idempotency-Key": bookingKey.current },
                body: JSON.stringify({ tickets: Number(tickets) }),
              });
              done("You’re going! Your tickets are in My bookings.");
            });
          }}
        >
          <div className="ticket-picker">
            <div>
              <strong>Your tickets</strong>
              <small>
                {e.seats} available · {money(e.price)} each
              </small>
            </div>
            <input
              aria-label="Number of tickets"
              type="number"
              min="1"
              max={e.seats}
              step="1"
              required
              value={tickets}
              onChange={(ev) => setTickets(ev.target.value)}
            />
          </div>
          <div className="total">
            <span>Total</span>
            <strong>{money(e.price * Number(tickets))}</strong>
          </div>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <button
            className="button full"
            disabled={
              busy || e.seats === 0 || new Date(e.date).getTime() <= now
            }
          >
            {busy
              ? "Reserving your spot…"
              : e.seats === 0
                ? "Sold out"
                : "Confirm booking"}
            <Ticket size={17} />
          </button>
          <p className="fine-print">
            Cancel any time before the event starts. No payment is collected in
            this demo.
          </p>
        </form>
      </>
    );
  if (modal.type === "cancel")
    return (
      <>
        <div className="modal-symbol">
          <Ticket />
        </div>
        <h2 id="modal-title">Plans changed?</h2>
        <p className="modal-intro">
          Cancel your {modal.booking.tickets} ticket(s) for{" "}
          <strong>{modal.booking.event.name}</strong>? Your seats will be made
          available to someone else.
        </p>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <button
          className="button full danger"
          disabled={busy}
          onClick={() =>
            run(async () => {
              await api(`/bookings/${modal.booking.id}/cancel`, {
                method: "POST",
              });
              done("Booking cancelled. We’ll see you at the next one.");
            })
          }
        >
          {busy ? "Cancelling…" : "Yes, cancel booking"}
        </button>
        <button className="text-button full" onClick={() => setModal(null)}>
          Keep my tickets
        </button>
      </>
    );
  if (modal.type === "edit")
    return (
      <>
        <div className="eyebrow muted">FOR THE MOMENTS THAT MATTER</div>
        <h2 id="modal-title">
          {e ? "Edit your event." : "Create something great."}
        </h2>
        <form
          onSubmit={(ev) => {
            ev.preventDefault();
            const data = Object.fromEntries(new FormData(ev.target));
            data.price = Number(data.price);
            data.seats = Number(data.seats);
            if (e) data.expectedSeats = e.seats;
            data.date = new Date(data.date).toISOString();
            run(async () => {
              await api(e ? `/events/${e.id}` : "/events", {
                method: e ? "PUT" : "POST",
                body: JSON.stringify(data),
              });
              done(e ? "Event updated." : "Your event is ready to discover.");
            });
          }}
        >
          <label>
            Event name
            <input
              name="name"
              defaultValue={e?.name}
              required
              maxLength={160}
            />
          </label>
          <div className="form-grid">
            <label>
              Unique event code
              <input
                name="code"
                defaultValue={e?.code}
                required
                maxLength={160}
              />
            </label>
            <label>
              Category
              <input
                name="category"
                list="event-categories"
                defaultValue={e?.category || "Music"}
                required
                maxLength={160}
              />
              <datalist id="event-categories">
                {categories.slice(1).map(([c]) => (
                  <option key={c} value={c} />
                ))}
                <option value="Theatre" />
              </datalist>
            </label>
          </div>
          <label>
            Venue
            <input
              name="venue"
              defaultValue={e?.venue}
              required
              maxLength={160}
            />
          </label>
          <label>
            Date and time (your local time)
            <input
              name="date"
              type="datetime-local"
              defaultValue={
                e
                  ? new Date(
                      new Date(e.date) -
                        new Date(e.date).getTimezoneOffset() * 60000,
                    )
                      .toISOString()
                      .slice(0, 16)
                  : ""
              }
              required
            />
          </label>
          <div className="form-grid">
            <label>
              Ticket price ($)
              <input
                name="price"
                type="number"
                min="0"
                max="1000000"
                step="0.01"
                defaultValue={e?.price ?? 0}
                required
              />
            </label>
            <label>
              Available seats
              <input
                name="seats"
                type="number"
                min="0"
                max="1000000"
                step="1"
                defaultValue={e?.seats ?? 100}
                required
              />
            </label>
          </div>
          <label>
            Description
            <textarea
              name="description"
              defaultValue={e?.description}
              maxLength={5000}
              rows="3"
            />
          </label>
          <label>
            Image URL (HTTPS or /images/ path)
            <input
              name="image"
              type="text"
              pattern="(https://.*|/images/[a-zA-Z0-9_-]+\.[a-zA-Z0-9]+)"
              defaultValue={e?.image}
              placeholder="https://images.unsplash.com/..."
            />
          </label>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <button className="button full" disabled={busy}>
            {busy ? "Saving…" : e ? "Save changes" : "Create event"}
            <Check size={17} />
          </button>
        </form>
        {e && (
          <div className="admin-extras">
            <form
              onSubmit={(ev) => {
                ev.preventDefault();
                run(async () => {
                  await api(`/events/${e.id}/add-seats`, {
                    method: "POST",
                    body: JSON.stringify({ seats: Number(addSeats) }),
                  });
                  done("Extra seats added.");
                });
              }}
            >
              <label>
                Add more seats
                <input
                  aria-label="Additional seats"
                  type="number"
                  min="1"
                  max="1000000"
                  step="1"
                  required
                  value={addSeats}
                  onChange={(ev) => setAddSeats(ev.target.value)}
                />
              </label>
              <button className="outline-button" disabled={busy}>
                Add seats
              </button>
            </form>
            <button
              className="delete-button"
              disabled={busy}
              onClick={() => {
                if (!confirmDelete) {
                  setConfirmDelete(true);
                  return;
                }
                run(async () => {
                  await api(`/events/${e.id}`, { method: "DELETE" });
                  done("Event deleted.");
                });
              }}
            >
              {confirmDelete ? "Confirm permanent deletion" : "Delete event"}
            </button>
            {confirmDelete && (
              <p className="fine-print">
                Events with booking records are protected from deletion.
              </p>
            )}
          </div>
        )}
      </>
    );
}
