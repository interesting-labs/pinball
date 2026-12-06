-- SHIP IT! Pinball online data (Cloudflare D1). No IP addresses, no cookies, no e-mail.
-- `visitor` is a one-day fingerprint: a hash of address + browser + date + a secret, so it
-- cannot be turned back into a person and does not match the same person on another day.
CREATE TABLE IF NOT EXISTS games (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created TEXT NOT NULL,
  day TEXT NOT NULL,
  visitor TEXT NOT NULL,
  country TEXT,
  kind TEXT NOT NULL,          -- 'human' or 'machine' (bots, autopilot, results that cannot be played)
  why TEXT,                    -- why it was filed under machine
  score INTEGER NOT NULL,
  duration REAL NOT NULL,      -- seconds of play, as the browser measured them
  name TEXT,                   -- set later by the player, may stay empty
  token TEXT NOT NULL,         -- lets the same browser put a name on this row, once
  stats TEXT                   -- JSON: apps, users, rank, modes, flips, window size ...
);
CREATE INDEX IF NOT EXISTS games_top ON games (kind, score DESC);
CREATE INDEX IF NOT EXISTS games_day ON games (day);
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created TEXT NOT NULL,
  day TEXT NOT NULL,
  visitor TEXT NOT NULL,
  country TEXT,
  type TEXT NOT NULL,          -- 'visit' (page opened) or 'start' (a game started)
  back INTEGER NOT NULL DEFAULT 0  -- 1 = this browser had played before
);
CREATE INDEX IF NOT EXISTS events_day ON events (day, type);
