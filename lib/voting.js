import { q } from "./db.js";
import { Fail, MAX, CATS, normId, guard, strike } from "./core.js";

const MISS = "This ID card number is not on the attendee list. Check the number, or ask the organisers at the desk.";
const LOOKUP_LIMIT = 100; // wrong IDs per 10 minutes per network; high because a venue shares one Wi-Fi

export async function check(body, req) {
  const id = normId(body.id);
  if (!id) throw new Fail(400, "Please enter your ID card number.");
  await guard(req, "id", LOOKUP_LIMIT);
  const [r] = await q(`SELECT (SELECT status FROM settings) AS status, a.name,
    EXISTS (SELECT 1 FROM ballots WHERE attendee_id = a.id) AS voted
    FROM (SELECT 1) x LEFT JOIN attendees a ON a.id = $1`, [id]);
  if (r.status !== "open") throw new Fail(409, "Voting is closed.", { closed: true });
  if (!r.name) { await strike(req, "id"); throw new Fail(404, MISS); }
  return { id, first: r.name.trim().split(/\s+/)[0], voted: r.voted };
}

export async function vote(body, req) {
  const { id } = await check(body, req);
  const picks = Array.isArray(body.picks) ? [...new Set(body.picks)] : [];
  if (!picks.length || picks.length > MAX * CATS.length || !picks.every((n) => Number.isInteger(n) && n > 0 && n < 2 ** 31))
    throw new Fail(400, "Please choose your performances again.");
  const arr = `{${picks.join(",")}}`;
  const rows = await q("SELECT category, count(*)::int AS n FROM performances WHERE id = ANY($1::int[]) GROUP BY category", [arr]);
  if (rows.reduce((t, r) => t + r.n, 0) !== picks.length) throw new Fail(400, "The line-up has changed. Please choose again.");
  if (rows.some((r) => r.n > MAX)) throw new Fail(400, `You can choose up to ${MAX} duets and ${MAX} singles.`);
  // One statement: checks voting is open and saves the ballot. The primary key makes a second ballot impossible.
  const saved = await q(`INSERT INTO ballots (attendee_id, picks)
    SELECT a.id, $2::int[] FROM attendees a, settings s WHERE a.id = $1 AND s.status = 'open'
    ON CONFLICT (attendee_id) DO NOTHING RETURNING attendee_id`, [id, arr]);
  if (!saved.length) throw new Fail(409, "This ID card has already voted.", { voted: true });
  return { ok: true };
}
