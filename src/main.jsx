import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  ArrowUpRight,
  ArrowRight,
  Search,
  MapPin,
  CalendarDays,
  Ticket,
  Music2,
  Palette,
  Utensils,
  Mic2,
  MoveUpRight,
  SlidersHorizontal,
  X,
  Check,
  Plus,
  LogOut,
  LayoutGrid,
  Users,
  LoaderCircle,
} from "lucide-react";
import "./style.css";
import { Modal, ModalContent } from "./Dialogs.jsx";
import {
  categories,
  money,
  date,
  time,
  fallbackImage,
  useCurrentTime,
} from "./shared.js";
function App() {
  const now = useCurrentTime();
  const [session, setSession] = useState(() => {
    try {
      return JSON.parse(sessionStorage.getItem("gather-session"));
    } catch {
      return null;
    }
  });
  const [view, setView] = useState("discover"),
    [events, setEvents] = useState([]),
    [bookings, setBookings] = useState([]),
    [loading, setLoading] = useState(false),
    [error, setError] = useState(""),
    [toast, setToast] = useState(""),
    [modal, setModal] = useState(null),
    [category, setCategory] = useState("All events"),
    [query, setQuery] = useState(""),
    [filters, setFilters] = useState({
      from: "",
      to: "",
      minPrice: "",
      maxPrice: "",
    }),
    [showFilters, setShowFilters] = useState(false),
    [sort, setSort] = useState("date"),
    [refresh, setRefresh] = useState(0);
  async function api(url, options = {}) {
    let res;
    try {
      res = await fetch("/api" + url, {
        ...options,
        signal: options.signal || AbortSignal.timeout(15000),
        headers: {
          "Content-Type": "application/json",
          ...(session ? { Authorization: `Bearer ${session.token}` } : {}),
          ...options.headers,
        },
      });
    } catch (error) {
      if (error.name === "TimeoutError")
        throw new Error(
          "The server took too long to respond. Please try again.",
        );
      if (error.name === "AbortError") throw error;
      throw new Error(
        "Network connection failed. Check your connection and retry.",
      );
    }
    let data = null;
    if (res.status !== 204) {
      try {
        data = await res.json();
      } catch {
        throw new Error(
          "The server returned an unreadable response. Please try again.",
        );
      }
    }
    if (!res.ok) {
      if (res.status === 409) setRefresh((value) => value + 1);
      if (res.status === 401 && session) {
        setSession(null);
        sessionStorage.removeItem("gather-session");
      }
      throw new Error(data?.error || "Unable to complete request.");
    }
    return data;
  }
  function signedIn(s) {
    setSession(s);
    sessionStorage.setItem("gather-session", JSON.stringify(s));
    setModal(null);
    setError("");
  }
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(""), 5000);
    return () => clearTimeout(t);
  }, [toast]);
  useEffect(() => {
    if (!session) {
      setEvents([]);
      setBookings([]);
      return;
    }
    let active = true;
    setLoading(true);
    setError("");
    const params = new URLSearchParams({
      ...filters,
      q: query,
      ...(category !== "All events" ? { category } : {}),
      ...(view === "admin" ? { all: "true" } : {}),
    });
    const timer = setTimeout(async () => {
      try {
        const data = await api(
          view === "bookings" ? "/bookings/me" : "/events/search?" + params,
        );
        if (active) {
          if (view === "bookings") setBookings(data);
          else setEvents(data);
        }
      } catch (e) {
        if (active) setError(e.message);
      } finally {
        if (active) setLoading(false);
      }
    }, 180);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [session, view, query, category, filters, refresh]);
  function navigate(v) {
    setView(v);
    setQuery("");
    setCategory("All events");
    setFilters({ from: "", to: "", minPrice: "", maxPrice: "" });
    setError("");
  }
  const sorted = [...events].sort((a, b) =>
    sort === "price" ? a.price - b.price : new Date(a.date) - new Date(b.date),
  );
  const changed = () => setRefresh((n) => n + 1);
  return (
    <>
      <header>
        <a
          className="brand"
          href="#"
          onClick={(e) => {
            e.preventDefault();
            navigate("discover");
          }}
        >
          <span className="brand-mark">
            g<span>✳</span>
          </span>
          gather<span className="brand-dot">.</span>
        </a>
        <nav aria-label="Main navigation">
          <button
            className={view === "discover" ? "active" : ""}
            onClick={() => navigate("discover")}
          >
            Discover events
          </button>
          <button
            className={view === "bookings" ? "active" : ""}
            onClick={() => navigate("bookings")}
          >
            My bookings
          </button>
          {session?.user.role === "admin" && (
            <button
              className={view === "admin" ? "active" : ""}
              onClick={() => navigate("admin")}
            >
              Manage events
            </button>
          )}
        </nav>
        <div className="account">
          {session ? (
            <>
              <span className="avatar">{session.user.name.slice(0, 1)}</span>
              <span className="account-name">
                {session.user.name.split(" ")[0]}
              </span>
              <button
                className="icon-button"
                aria-label="Sign out"
                onClick={() => {
                  setSession(null);
                  sessionStorage.removeItem("gather-session");
                  navigate("discover");
                }}
              >
                <LogOut size={18} />
              </button>
            </>
          ) : (
            <>
              <button
                className="login"
                onClick={() => setModal({ type: "login" })}
              >
                Log in
              </button>
              <button
                className="button small"
                onClick={() => setModal({ type: "register" })}
              >
                Get started <ArrowUpRight size={16} />
              </button>
            </>
          )}
        </div>
      </header>
      <main className="selection:bg-emerald-100">
        {view === "discover" && (
          <section className="hero">
            <div className="hero-copy">
              <div className="eyebrow">
                <span /> GOOD TIMES START HERE
              </div>
              <h1>
                Less scrolling.
                <br />
                More <em>living.</em>
              </h1>
              <p>
                Find the moments that move you.
                <br />
                Live music, fresh ideas, and your next favorite memory.
              </p>
              <a className="hero-link" href="#explore">
                Find your next experience <ArrowRight size={18} />
              </a>
              <div className="social-proof">
                <div className="mini-avatars">
                  <img src="https://i.pravatar.cc/64?img=47" alt="" />
                  <img src="https://i.pravatar.cc/64?img=12" alt="" />
                  <img src="https://i.pravatar.cc/64?img=49" alt="" />
                </div>
                <span>A little less ordinary. A lot more together.</span>
              </div>
            </div>
            <div className="hero-photo">
              <img
                src="/images/concert.jpg"
                alt="A crowd enjoying an atmospheric live concert"
              />
              <div className="photo-shade" />
              <div className="hero-tag">
                <span className="live-dot" /> OUT THERE, TOGETHER
              </div>
              <div className="hero-caption">
                <span>For the nights you’ll talk about.</span>
                <span className="circle-arrow">
                  <MoveUpRight size={27} />
                </span>
              </div>
              <span className="photo-credit">
                YOUR NEXT “YOU HAD TO BE THERE.”
              </span>
            </div>
          </section>
        )}
        <section className="explore" id="explore">
          <div className="section-top">
            <div>
              <div className="eyebrow muted">
                {view === "discover"
                  ? "GO OUT. TUNE IN. SHOW UP."
                  : view === "bookings"
                    ? "YOUR NEXT GREAT MEMORY"
                    : "THE ORGANIZER’S DESK"}
              </div>
              <h2>
                {view === "discover"
                  ? "Something for your kind of curious."
                  : view === "bookings"
                    ? "Your plans, all in one place."
                    : "Make good things happen."}
              </h2>
              <p>
                {view === "discover"
                  ? "Big nights. Small discoveries. Find what feels like you."
                  : view === "bookings"
                    ? "The experiences you’re looking forward to, and the ones you’ve lived."
                    : "Create experiences and keep every detail in check."}
              </p>
            </div>
            {view === "admin" && (
              <button
                className="button"
                onClick={() => setModal({ type: "edit" })}
              >
                <Plus size={18} />
                Create event
              </button>
            )}
            {view === "bookings" && (
              <button
                className="text-button"
                onClick={() => navigate("discover")}
              >
                Explore events <ArrowUpRight size={17} />
              </button>
            )}
          </div>
          {view !== "bookings" && (
            <>
              <div className="search-row">
                <div className="search-box">
                  <Search size={20} />
                  <input
                    aria-label="Search events"
                    placeholder="Search events, venues, or a little inspiration..."
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                  {query && (
                    <button
                      className="icon-button"
                      aria-label="Clear search"
                      onClick={() => setQuery("")}
                    >
                      <X size={16} />
                    </button>
                  )}
                  <span className="search-location">
                    <MapPin size={16} />
                    Anywhere
                  </span>
                </div>
                <button
                  className={"filter-button " + (showFilters ? "selected" : "")}
                  onClick={() => setShowFilters(!showFilters)}
                >
                  <SlidersHorizontal size={17} />
                  Filters
                  {Object.values(filters).some(Boolean) && (
                    <span className="filter-dot" />
                  )}
                </button>
              </div>
              {showFilters && (
                <div className="filter-panel">
                  {[
                    ["from", "From date", "date"],
                    ["to", "To date", "date"],
                    ["minPrice", "Min price ($)", "number"],
                    ["maxPrice", "Max price ($)", "number"],
                  ].map(([key, label, type]) => (
                    <label key={key}>
                      {label}
                      <input
                        type={type}
                        min={type === "number" ? 0 : undefined}
                        value={filters[key]}
                        onChange={(e) =>
                          setFilters({ ...filters, [key]: e.target.value })
                        }
                      />
                    </label>
                  ))}
                  <button
                    className="text-button"
                    onClick={() =>
                      setFilters({
                        from: "",
                        to: "",
                        minPrice: "",
                        maxPrice: "",
                      })
                    }
                  >
                    Reset
                  </button>
                </div>
              )}
              <div className="category-row">
                <div className="categories">
                  {categories.map(([name, Icon]) => (
                    <button
                      key={name}
                      className={category === name ? "selected" : ""}
                      onClick={() => setCategory(name)}
                    >
                      <Icon size={16} />
                      {name}
                    </button>
                  ))}
                </div>
                <label className="sort">
                  Sort by{" "}
                  <select
                    aria-label="Sort events"
                    value={sort}
                    onChange={(e) => setSort(e.target.value)}
                  >
                    <option value="date">Soonest first</option>
                    <option value="price">Lowest price</option>
                  </select>
                </label>
              </div>
            </>
          )}
          {!session ? (
            <div className="welcome-panel">
              <div className="welcome-icon">
                <Ticket size={30} />
              </div>
              <h3>Your next great story starts here.</h3>
              <p>Sign in to explore what’s happening and save your spot.</p>
              <div className="welcome-actions">
                <button
                  className="button"
                  onClick={() => setModal({ type: "register" })}
                >
                  Join the good times <ArrowUpRight size={17} />
                </button>
                <button
                  className="outline-button"
                  onClick={() => setModal({ type: "login" })}
                >
                  I have an account
                </button>
              </div>
              <p className="demo-note">
                Just looking around?{" "}
                <button onClick={() => setModal({ type: "login", demo: true })}>
                  Try the demo account →
                </button>
              </p>
            </div>
          ) : loading ? (
            <div className="loading">
              <LoaderCircle className="spin" />
              Finding your next experience…
            </div>
          ) : error ? (
            <div className="empty">
              <p role="alert">{error}</p>
              <button className="button" onClick={changed}>
                Try again
              </button>
            </div>
          ) : view === "bookings" ? (
            <div className="bookings">
              {bookings.length === 0 ? (
                <div className="empty">
                  <Ticket size={36} />
                  <h3>A little room for adventure.</h3>
                  <p>You haven’t booked an experience yet.</p>
                  <button
                    className="button"
                    onClick={() => navigate("discover")}
                  >
                    Discover events <ArrowRight size={16} />
                  </button>
                </div>
              ) : (
                bookings.map((b) => (
                  <article className="booking-card" key={b.id}>
                    <img src={b.event.image || fallbackImage} alt="" />
                    <div className="booking-info">
                      <span className={"status " + b.status}>{b.status}</span>
                      <h3>{b.event.name}</h3>
                      <p>
                        <CalendarDays size={14} />
                        {date(b.event.date)} · {time(b.event.date)}
                      </p>
                      <p>
                        <MapPin size={14} />
                        {b.event.venue}
                      </p>
                      <small>
                        Booking #{String(b.id).padStart(5, "0")} · {b.tickets}{" "}
                        {b.tickets === 1 ? "ticket" : "tickets"} ·{" "}
                        {money(b.totalPrice)}
                      </small>
                    </div>
                    {b.status === "confirmed" &&
                    new Date(b.event.date).getTime() > now ? (
                      <button
                        className="outline-button"
                        onClick={() => setModal({ type: "cancel", booking: b })}
                      >
                        Cancel booking
                      </button>
                    ) : (
                      <span className="booking-ended">
                        {b.status === "cancelled"
                          ? "See you at the next one."
                          : "Thanks for being there."}
                      </span>
                    )}
                  </article>
                ))
              )}
            </div>
          ) : (
            <>
              <div className="results-count">
                {sorted.length}{" "}
                {view === "admin"
                  ? "events in your collection"
                  : "experiences to look forward to"}
                <span>Something memorable is just a ticket away.</span>
              </div>
              {sorted.length ? (
                <div className="event-grid">
                  {sorted.map((e) => (
                    <article className="event-card" key={e.id}>
                      <button
                        className="event-image"
                        onClick={() => setModal({ type: "book", event: e })}
                        aria-label={`View ${e.name}`}
                      >
                        <img src={e.image || fallbackImage} alt={e.name} />
                        <span className="category-badge">{e.category}</span>
                        <span className="date-badge">
                          <strong>{new Date(e.date).getDate()}</strong>
                          {new Date(e.date)
                            .toLocaleDateString("en-US", { month: "short" })
                            .toUpperCase()}
                        </span>
                        {e.seats === 0 && (
                          <span className="sold-out">SOLD OUT</span>
                        )}
                      </button>
                      <div className="event-body">
                        <div className="event-meta">
                          {new Date(e.date).toLocaleDateString("en-US", {
                            weekday: "short",
                          })}{" "}
                          · {time(e.date)}
                          <span>
                            {e.seats === 0
                              ? "See you next time"
                              : e.seats < 50
                                ? `Only ${e.seats} spots left`
                                : `${e.seats} spots available`}
                          </span>
                        </div>
                        <h3>
                          <button
                            onClick={() => setModal({ type: "book", event: e })}
                          >
                            {e.name}
                          </button>
                        </h3>
                        <p className="venue">
                          <MapPin size={15} />
                          {e.venue}
                        </p>
                        <div className="event-bottom">
                          <span>
                            <strong>{money(e.price)}</strong>
                            {e.price > 0 && <small> / person</small>}
                          </span>
                          {view === "admin" ? (
                            <button
                              className="book-button"
                              onClick={() =>
                                setModal({ type: "edit", event: e })
                              }
                            >
                              Manage <ArrowUpRight size={16} />
                            </button>
                          ) : (
                            <button
                              className="book-button"
                              disabled={
                                e.seats === 0 ||
                                new Date(e.date).getTime() <= now
                              }
                              onClick={() =>
                                setModal({ type: "book", event: e })
                              }
                            >
                              {e.seats === 0 ? "Sold out" : "Get tickets"}
                              <ArrowUpRight size={16} />
                            </button>
                          )}
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
              ) : (
                <div className="empty">
                  <Search size={32} />
                  <h3>No matches just yet.</h3>
                  <p>Try a different search or clear your filters.</p>
                  <button
                    className="outline-button"
                    onClick={() => {
                      setQuery("");
                      setCategory("All events");
                      setFilters({
                        from: "",
                        to: "",
                        minPrice: "",
                        maxPrice: "",
                      });
                    }}
                  >
                    Clear filters
                  </button>
                </div>
              )}
            </>
          )}
        </section>
        {view === "discover" && (
          <section className="bottom-banner">
            <span className="banner-spark">✳</span>
            <div>
              <h3>Life’s better when you show up.</h3>
              <p>
                Make space for new people, new places, and a little spontaneity.
              </p>
            </div>
            <span className="banner-script">See you out there.</span>
          </section>
        )}
      </main>
      <footer>
        <a className="brand" href="#" onClick={() => navigate("discover")}>
          gather.
        </a>
        <span>Good people. Great experiences.</span>
        <span className="copyright">© {new Date().getFullYear()} Gather</span>
      </footer>
      {toast && (
        <div className="toast" role="status">
          <Check size={18} />
          {toast}
          <button
            aria-label="Dismiss notification"
            onClick={() => setToast("")}
          >
            <X size={16} />
          </button>
        </div>
      )}
      {modal && (
        <Modal onClose={() => setModal(null)}>
          <ModalContent
            modal={modal}
            setModal={setModal}
            api={api}
            signedIn={signedIn}
            done={(message) => {
              setModal(null);
              setToast(message);
              changed();
            }}
          />
        </Modal>
      )}
    </>
  );
}
createRoot(document.getElementById("root")).render(<App />);
