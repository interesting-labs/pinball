// The online part of SHIP IT! Pinball: high scores and anonymous play statistics.
// Runs as a Cloudflare Pages Function with a D1 database bound as DB.
//
//   POST /api/visit   {returning}                  the page was opened
//   POST /api/start   {returning}                  a game started
//   POST /api/end     {score, duration, stats}     a game ended -> {id, token, kind, rank, of}
//   POST /api/name    {id, token, name}            put a name on that game
//   POST /api/quit    {run, score, duration, stats} the tab was hidden or closed in mid-game
//   GET  /api/scores                               the lists
//   GET  /api/stats                                numbers for the owner; the key travels in the
//                                                  Authorization header, never in the address
//
// Scores are counted in the player's browser, so anybody can send in anything. Nothing is
// blocked: a result no person could have played, or one that says it was a bot, goes on a
// list of its own (MACHINES). That list is only shown once it has MACHINE_LIST_FROM entries.

const MACHINE_LIST_FROM = 3;
const PER_VISITOR_PER_DAY = 80;       // submissions of any kind from one visitor in a day
const MAX_POINTS_PER_SECOND = 700000; // far above what the table can pay by hand
const RUDE = ['FUCK', 'SHIT', 'CUNT', 'NIGG', 'FAGG', 'HITLER', 'NAZI', 'RAPE', 'KUK', 'FITTA', 'HORA'];

const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const today = () => new Date().toISOString().slice(0, 10);

async function visitorOf(request, env) {
  const ip = request.headers.get('cf-connecting-ip') || '';
  const ua = request.headers.get('user-agent') || '';
  const data = new TextEncoder().encode(`${ip}|${ua}|${today()}|${env.VISITOR_SALT || 'ship-it'}`);
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
  return [...hash.slice(0, 9)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function cleanName(raw) {
  let name = String(raw || '').toUpperCase().replace(/[^A-Z0-9 .!?_-]/g, '').replace(/\s+/g, ' ').trim().slice(0, 8);
  const flat = name.replace(/[^A-Z]/g, '');
  if (RUDE.some((w) => flat.includes(w))) name = 'NAME DELETED';
  return name;
}

// Why a result belongs on the machines' list, or '' for a person.
function machineReason(score, duration, stats) {
  if (stats.bot) return 'autopilot';
  if (stats.webdriver) return 'automated browser';
  if (!Number.isInteger(score) || score < 0) return 'not a score';
  if (score > 3e9) return 'score beyond the table';
  if (score > 150000 && duration < 12) return 'too fast';
  if (score / Math.max(duration, 1) > MAX_POINTS_PER_SECOND) return 'too many points per second';
  if (score > 250000 && !(stats.flips > 0)) return 'no flipper was pressed';
  return '';
}

async function tooMany(env, visitor) {
  const day = today();
  const row = await env.DB.prepare('SELECT (SELECT COUNT(*) FROM games WHERE day = ?1 AND visitor = ?2) + (SELECT COUNT(*) FROM events WHERE day = ?1 AND visitor = ?2) AS n').bind(day, visitor).first();
  return (row?.n || 0) >= PER_VISITOR_PER_DAY;
}

// ---- The public board (high scores and totals) is stored ready-made --------------------------------
// Reading it costs a handful of rows however many visits there are. It is rebuilt only when it can
// have changed: a result for the machines' list, a name put on a score. The counters go up by one
// at every start. "players24" (different people who started a game in the last 24 hours) is
// recounted at most every 10 minutes. Free-tier D1 allows a limited number of row reads a day, and
// this used to be recomputed from whole tables for every visitor, every minute.
let ready = null;
function ensure(env) {
  return (ready ||= env.DB.batch([
    env.DB.prepare('CREATE TABLE IF NOT EXISTS board (k TEXT PRIMARY KEY, v TEXT NOT NULL)'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS day_players (day TEXT NOT NULL, visitor TEXT NOT NULL, PRIMARY KEY (day, visitor))'),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS events_created ON events (created)'),
  ]).catch((e) => { ready = null; throw e; }));
}

async function topLists(env) {
  const top = (kind, n) => env.DB.prepare("SELECT name, score, created FROM games WHERE kind = ?1 AND (name IS NOT NULL OR ?1 = 'machine') ORDER BY score DESC, id ASC LIMIT ?2").bind(kind, n).all();
  const [human, machines, count] = await Promise.all([top('human', 20), top('machine', 10), env.DB.prepare("SELECT COUNT(*) AS n FROM games WHERE kind = 'machine'").first()]);
  const row = (r) => ({ name: r.name || 'UNNAMED AGENT', score: r.score, day: r.created.slice(0, 10) });
  return { human: human.results.map(row), machine: (count?.n || 0) >= MACHINE_LIST_FROM ? machines.results.map(row) : null };
}

async function putBoard(env, k, v) {
  await env.DB.prepare('INSERT INTO board (k, v) VALUES (?1, ?2) ON CONFLICT(k) DO UPDATE SET v = ?2').bind(k, typeof v === 'string' ? v : JSON.stringify(v)).run();
}
const rebuildLists = async (env) => putBoard(env, 'lists', await topLists(env));

async function players24(env) {
  const since = new Date(Date.now() - 24 * 3600000).toISOString();
  const r = await env.DB.prepare("SELECT COUNT(DISTINCT visitor) AS n FROM events WHERE type = 'start' AND created > ?1").bind(since).first();
  return r?.n || 0;
}

async function lists(env) {
  await ensure(env);
  const rows = Object.fromEntries((await env.DB.prepare('SELECT k, v FROM board').all()).results.map((r) => [r.k, r.v]));
  if (!('lists' in rows)) { rows.lists = JSON.stringify(await topLists(env)); await putBoard(env, 'lists', rows.lists); }
  if (!('games' in rows)) { // first time ever (or after the table was emptied): count once from the full history
    await env.DB.prepare("INSERT OR IGNORE INTO day_players SELECT DISTINCT day, visitor FROM events WHERE type = 'start'").run();
    rows.games = String((await env.DB.prepare("SELECT COUNT(*) AS n FROM events WHERE type = 'start'").first()).n);
    rows.players = String((await env.DB.prepare('SELECT COUNT(*) AS n FROM day_players').first()).n);
    await putBoard(env, 'games', rows.games); await putBoard(env, 'players', rows.players);
  }
  let p24 = null;
  try { p24 = JSON.parse(rows.p24); } catch {}
  if (!p24 || Date.now() - p24.at > 600000) { p24 = { n: await players24(env), at: Date.now() }; await putBoard(env, 'p24', p24); }
  const l = JSON.parse(rows.lists);
  return { human: l.human, machine: l.machine, totals: { games: Number(rows.games), players: Number(rows.players), players24: p24.n } };
}

// a game started: one more game, and one more player if this visitor has not started one today
async function countStart(env, day, visitor) {
  await ensure(env);
  const r = await env.DB.prepare('INSERT OR IGNORE INTO day_players (day, visitor) VALUES (?1, ?2)').bind(day, visitor).run();
  await env.DB.batch([
    env.DB.prepare("UPDATE board SET v = CAST(v AS INTEGER) + 1 WHERE k = 'games'"),
    env.DB.prepare("UPDATE board SET v = CAST(v AS INTEGER) + ?1 WHERE k = 'players'").bind(r.meta.changes ? 1 : 0),
    // the 24-hour count goes up at once for a new player; the next recount (10 minutes) corrects any double
    env.DB.prepare("UPDATE board SET v = json_set(v, '$.n', json_extract(v, '$.n') + ?1) WHERE k = 'p24'").bind(r.meta.changes ? 1 : 0),
  ]);
}

// Most people playing at the same moment, overall and per day. A game with a report (finished or
// left) is known to the second. A start with no report at all is counted as GUESS seconds of play.
const GUESS = 120;
async function peaks(env) {
  const [starts, games] = await Promise.all([
    env.DB.prepare("SELECT created, visitor FROM events WHERE type = 'start' ORDER BY id DESC LIMIT 20000").all(),
    env.DB.prepare('SELECT created, visitor, duration FROM games ORDER BY id DESC LIMIT 20000').all(),
  ]);
  const open = {};
  for (const s of starts.results) (open[s.visitor] ||= []).push(Date.parse(s.created));
  const spans = [];
  for (const g of games.results) {
    const end = Date.parse(g.created);
    spans.push([end - g.duration * 1000, end]);
    // the start that belongs to this report: the latest one before its end
    const list = open[g.visitor] || [];
    let best = -1;
    for (let i = 0; i < list.length; i++) if (list[i] <= end + 5000 && (best < 0 || list[i] > list[best])) best = i;
    if (best >= 0) list.splice(best, 1);
  }
  let guessed = 0;
  for (const list of Object.values(open)) for (const t of list) { spans.push([t, t + GUESS * 1000]); guessed++; }
  const marks = spans.flatMap(([a, b]) => [[a, 1], [b, -1]]).sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  const all = { n: 0, at: null };
  const byDay = {};
  let n = 0;
  for (const [t, step] of marks) {
    n += step;
    if (step < 0) continue;
    const at = new Date(t).toISOString();
    const day = at.slice(0, 10);
    if (n > all.n) { all.n = n; all.at = at; }
    if (n > (byDay[day]?.n || 0)) byDay[day] = { n, at };
  }
  return { all, byDay, guessed, guess_seconds: GUESS };
}

export async function onRequest({ request, env, params }) {
  const route = (params.route || []).join('/');
  if (!env.DB) return json({ error: 'no database' }, 503);
  try {
    if (request.method === 'GET' && route === 'scores') return json(await lists(env));

    if (request.method === 'GET' && route === 'stats') {
      const key = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
      if (!env.ADMIN_KEY || key !== env.ADMIN_KEY) return json({ error: 'not allowed' }, 403);
      const q = (sql) => env.DB.prepare(sql).all().then((r) => r.results);
      const [days, totals, kinds, countries, depth, recent, hours, live, left, peak] = await Promise.all([
        q("SELECT e.day, COUNT(DISTINCT e.visitor) AS visitors, SUM(e.type = 'visit') AS visits, SUM(e.type = 'start') AS games_started, SUM(e.type = 'start' AND e.back) AS started_by_returning, (SELECT COUNT(*) FROM games g WHERE g.day = e.day AND g.kind != 'quit') AS games_finished, (SELECT COUNT(*) FROM games g WHERE g.day = e.day AND g.kind = 'quit') AS games_left, (SELECT ROUND(AVG(duration)) FROM games g WHERE g.day = e.day AND g.kind != 'quit') AS avg_seconds, (SELECT MAX(score) FROM games g WHERE g.day = e.day AND g.kind = 'human') AS best FROM events e GROUP BY e.day ORDER BY e.day DESC LIMIT 60"),
        q("SELECT COUNT(*) AS games, COUNT(name) AS named, ROUND(AVG(duration)) AS avg_seconds, ROUND(AVG(score)) AS avg_score, MAX(score) AS best, (SELECT COUNT(*) FROM events WHERE type = 'start') AS started, (SELECT COUNT(*) FROM events WHERE type = 'visit') AS visits, (SELECT COUNT(*) FROM (SELECT DISTINCT day, visitor FROM events)) AS visitors, (SELECT COUNT(*) FROM (SELECT DISTINCT day, visitor FROM events WHERE type = 'start')) AS players FROM games WHERE kind = 'human'"),
        q('SELECT kind, why, COUNT(*) AS n FROM games GROUP BY kind, why'),
        q('SELECT country, COUNT(DISTINCT visitor) AS visitors FROM events GROUP BY country ORDER BY visitors DESC LIMIT 20'),
        q("SELECT ROUND(AVG(json_extract(stats, '$.apps'))) AS apps, ROUND(AVG(json_extract(stats, '$.users')), 1) AS users, ROUND(AVG(json_extract(stats, '$.modes')), 1) AS modes, ROUND(AVG(json_extract(stats, '$.flips'))) AS flips, ROUND(100.0 * AVG(json_extract(stats, '$.finale') > 0)) AS reached_finale_pct, ROUND(100.0 * AVG(json_extract(stats, '$.touch'))) AS touch_pct, ROUND(100.0 * AVG(json_extract(stats, '$.returning'))) AS returning_pct FROM games WHERE kind = 'human'"),
        q('SELECT created, kind, why, score, ROUND(duration) AS seconds, name, country, stats FROM games ORDER BY id DESC LIMIT 60'),
        q("SELECT substr(created, 1, 13) AS hour, SUM(type = 'visit') AS visits, SUM(type = 'start') AS starts FROM events WHERE created > strftime('%Y-%m-%dT%H:%M:%S', 'now', '-2 days') GROUP BY hour ORDER BY hour"),
        lists(env),
        q("SELECT COUNT(*) AS n, ROUND(AVG(duration)) AS avg_seconds, SUM(duration < 30) AS under_30s, SUM(duration >= 30 AND duration < 120) AS under_2min, SUM(duration >= 120 AND duration < 300) AS under_5min, SUM(duration >= 300) AS longer, SUM(json_extract(stats, '$.ball') = 1) AS ball1, SUM(json_extract(stats, '$.ball') = 2) AS ball2, SUM(json_extract(stats, '$.ball') >= 3) AS ball3, SUM(json_extract(stats, '$.flips') = 0) AS never_flipped FROM games WHERE kind = 'quit'"),
        peaks(env),
      ]);
      const games = recent.map((g) => { let s = {}; try { s = JSON.parse(g.stats || '{}'); } catch {} return { ...g, stats: s }; });
      return json({ at: new Date().toISOString(), players24: live.totals.players24, days, totals: totals[0], kinds, countries, how_they_play: depth[0], recent: games, hours, top: live.human, machines: live.machine, left: left[0], peak: { all: peak.all, guessed: peak.guessed, guess_seconds: peak.guess_seconds }, days: days.map((x) => ({ ...x, peak: peak.byDay[x.day]?.n || 0, peak_at: peak.byDay[x.day]?.at || null })) });
    }

    if (request.method !== 'POST') return json({ error: 'not found' }, 404);
    const body = await request.json().catch(() => ({}));
    const visitor = await visitorOf(request, env);
    const country = request.cf?.country || null;
    const now = new Date().toISOString();

    if (route === 'visit' || route === 'start') {
      if (await tooMany(env, visitor)) return json({ ok: false }, 429);
      await env.DB.prepare('INSERT INTO events (created, day, visitor, country, type, back) VALUES (?, ?, ?, ?, ?, ?)').bind(now, today(), visitor, country, route, body.returning ? 1 : 0).run();
      if (route === 'start') await countStart(env, today(), visitor);
      return json({ ok: true });
    }

    if (route === 'end' || route === 'quit') {
      const run = String(body.run || '').slice(0, 64);
      // a game that was reported as left (tab hidden or closed) is replaced by any later report of it
      if (run) await env.DB.prepare("DELETE FROM games WHERE kind = 'quit' AND token = ?1 AND visitor = ?2").bind(run, visitor).run();
      if (await tooMany(env, visitor)) return json({ ok: false }, 429);
      const score = Number(body.score);
      const duration = Math.max(0, Math.min(86400, Number(body.duration) || 0));
      const stats = body.stats && typeof body.stats === 'object' ? body.stats : {};
      const text = JSON.stringify(stats).slice(0, 4000);
      if (!Number.isFinite(score)) return json({ error: 'no score' }, 400);
      if (route === 'quit') {
        if (!run) return json({ error: 'no run' }, 400);
        // Closing a tab fires two reports at the same instant (hidden, then gone). Removing the old
        // row and writing the new one in one transaction keeps exactly one row per game.
        await env.DB.batch([
          env.DB.prepare("DELETE FROM games WHERE kind = 'quit' AND token = ?1 AND visitor = ?2").bind(run, visitor),
          env.DB.prepare("INSERT INTO games (created, day, visitor, country, kind, score, duration, token, stats) VALUES (?, ?, ?, ?, 'quit', ?, ?, ?, ?)").bind(now, today(), visitor, country, Math.max(0, Math.min(Number.MAX_SAFE_INTEGER, Math.round(score))), duration, run, text),
        ]);
        return json({ ok: true });
      }
      const why = machineReason(score, duration, stats);
      const kind = why ? 'machine' : 'human';
      const token = crypto.randomUUID();
      const safe = Math.max(0, Math.min(Number.MAX_SAFE_INTEGER, Math.round(score)));
      const res = await env.DB.prepare('INSERT INTO games (created, day, visitor, country, kind, why, score, duration, token, stats) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').bind(now, today(), visitor, country, kind, why || null, safe, duration, token, text).run();
      await ensure(env);
      if (kind === 'machine') await rebuildLists(env); // a human result only shows once it has a name
      const place = await env.DB.prepare('SELECT (SELECT COUNT(*) FROM games WHERE kind = ?1 AND score > ?2) + 1 AS rank, (SELECT COUNT(*) FROM games WHERE kind = ?1) AS of').bind(kind, safe).first();
      return json({ id: res.meta.last_row_id, token, kind, rank: place.rank, of: place.of });
    }

    if (route === 'name') {
      const name = cleanName(body.name);
      if (!name) return json({ error: 'no name' }, 400);
      const res = await env.DB.prepare("UPDATE games SET name = ?1 WHERE id = ?2 AND token = ?3 AND name IS NULL AND kind != 'quit'").bind(name, Number(body.id) || 0, String(body.token || '')).run();
      if (!res.meta.changes) return json({ error: 'not yours, or already named' }, 409);
      await ensure(env);
      await rebuildLists(env);
      return json({ ok: true, name, ...(await lists(env)) });
    }
    return json({ error: 'not found' }, 404);
  } catch (err) {
    return json({ error: 'server', detail: String(err?.message || err).slice(0, 200) }, 500);
  }
}
