import { hashPassword } from "./app.js";
export function seed(db) {
  for (const [name, email, role] of [
    ["Alex Morgan", "demo@gather.local", "user"],
    ["Gather Admin", "admin@gather.local", "admin"],
  ])
    if (!db.prepare("SELECT id FROM users WHERE email=?").get(email))
      db.prepare(
        "INSERT INTO users(name,email,password,role) VALUES(?,?,?,?)",
      ).run(name, email, hashPassword("GatherDemo2026!"), role);
  if (db.prepare("SELECT COUNT(*) AS n FROM events").get().n) return;
  const events = [
    [
      "NIGHT-01",
      "Under the city lights",
      "The Glasshouse, Brooklyn",
      "Music",
      3,
      45,
      120,
      "An intimate night of live music, new discoveries, and good company. Three incredible artists, one unforgettable stage.",
      "concert",
    ],
    [
      "DESIGN-02",
      "Design for what’s next",
      "Studio 45, Manhattan",
      "Conference",
      5,
      85,
      48,
      "A day of big ideas with the people shaping our creative future. Talks, conversations, and hands-on workshops.",
      "conference",
    ],
    [
      "TASTE-03",
      "A taste of the neighborhood",
      "The Foundry, Queens",
      "Food & Drink",
      7,
      35,
      32,
      "Meet the makers and discover local favorites at a delicious celebration of the neighborhood.",
      "food",
    ],
    [
      "ART-04",
      "Beyond the canvas",
      "Forma Gallery, Chelsea",
      "Arts & Culture",
      9,
      20,
      64,
      "An evening of contemporary art, fresh perspectives, and conversations with emerging artists.",
      "art",
    ],
    [
      "RUN-05",
      "Sunday social run",
      "Prospect Park, Brooklyn",
      "Sports",
      10,
      0,
      200,
      "Find your pace and your people. A relaxed community 5K followed by coffee in the park. All levels welcome.",
      "running",
    ],
    [
      "JAZZ-06",
      "Jazz after hours",
      "Blue Note Room, Manhattan",
      "Music",
      12,
      55,
      0,
      "Settle into a soulful evening of improvisation, classic cocktails, and extraordinary musicians.",
      "jazz",
    ],
  ];
  for (const [
    code,
    name,
    venue,
    category,
    days,
    price,
    seats,
    description,
    img,
  ] of events) {
    const date = new Date();
    date.setUTCDate(date.getUTCDate() + days);
    date.setUTCHours(19, 0, 0, 0);
    db.prepare(
      "INSERT INTO events(code,name,venue,category,date,priceCents,seats,description,image) VALUES(?,?,?,?,?,?,?,?,?)",
    ).run(
      code,
      name,
      venue,
      category,
      date.toISOString(),
      price * 100,
      seats,
      description,
      `/images/${img}.jpg`,
    );
  }
}
