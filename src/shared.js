import { useEffect, useState } from "react";
import {
  LayoutGrid,
  Music2,
  Palette,
  Utensils,
  Mic2,
  Users,
} from "lucide-react";
export const categories = [
  ["All events", LayoutGrid],
  ["Music", Music2],
  ["Arts & Culture", Palette],
  ["Food & Drink", Utensils],
  ["Conference", Mic2],
  ["Sports", Users],
];
export const money = (n) =>
  n === 0
    ? "Free"
    : new Intl.NumberFormat("en-US", {
        style: "currency",
        currency: "USD",
        maximumFractionDigits: 2,
      }).format(n);
export const date = (d) =>
  new Date(d).toLocaleDateString("en-US", { month: "short", day: "numeric" });
export const time = (d) =>
  new Date(d).toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
  });

export const fallbackImage = "/images/event.jpg";

export function useCurrentTime() {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return now;
}
