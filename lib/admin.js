import { q } from "./db.js";
import { Fail, CATS, STATUSES, normId, guard, strike, passwordOk, setSession, requireAdmin, adminState } from "./core.js";

const text = (v, max = 200) => String(v ?? "").trim().slice(0, max);
function perf(b) {
  const p = [text(b.performer), text(b.song), text(b.artist), b.category];
  if (!p[0] || !p[1]) throw new Fail(400, "Performer name and song are required.");
  if (!CATS.includes(p[3])) throw new Fail(400, "Choose a category.");
  return p;
}
const intId = (v) => { if (!Number.isInteger(v)) throw new Fail(400, "Bad request."); return v; };

const actions = {
  state: async () => {},
  async status(b) {
    if (!STATUSES.includes(b.status)) throw new Fail(400, "Bad status.");
    await q("UPDATE settings SET status = $1 WHERE id = 1", [b.status]);
  },
  async "add-perf"(b) {
    await q("INSERT INTO performances (performer, song, artist, category, sort) SELECT $1, $2, $3, $4, coalesce(max(sort), 0) + 1 FROM performances", perf(b));
  },
  async "save-perf"(b) {
    await q("UPDATE performances SET performer = $1, song = $2, artist = $3, category = $4 WHERE id = $5", [...perf(b), intId(b.id)]);
  },
  async "del-perf"(b) {
    const id = intId(b.id);
    await q("DELETE FROM performances WHERE id = $1", [id]);
    await q("UPDATE ballots SET picks = array_remove(picks, $1::int) WHERE $1::int = ANY(picks)", [id]);
    await q("DELETE FROM ballots WHERE cardinality(picks) = 0");
  },
  async swap(b) {
    await q(`UPDATE performances p SET sort = o.sort FROM performances o
      WHERE (p.id = $1 AND o.id = $2) OR (p.id = $2 AND o.id = $1)`, [intId(b.a), intId(b.b)]);
  },
  async import(b) {
    if (!Array.isArray(b.rows) || b.rows.length > 5000) throw new Fail(400, "Import up to 5,000 people at a time.");
    const map = new Map();
    for (const r of b.rows) { const id = normId(r?.id), name = text(r?.name, 120); if (id && name) map.set(id, name); }
    if (!map.size) throw new Fail(400, "No valid rows found.");
    const rows = await q(`INSERT INTO attendees (id, name) SELECT id, name FROM json_to_recordset($1::json) AS t(id text, name text)
      ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name RETURNING (xmax = 0) AS added`,
      [JSON.stringify([...map].map(([id, name]) => ({ id, name })))]);
    const added = rows.filter((r) => r.added).length;
    return { added, updated: rows.length - added };
  },
  async "del-person"(b) { await q("DELETE FROM attendees WHERE id = $1", [normId(b.id)]); },
  async "reset-votes"(b) {
    if (b.confirm !== "RESET") throw new Fail(400, "Type RESET to confirm.");
    await q("DELETE FROM ballots");
  },
};

export async function admin(b, req, res) {
  if (b.action === "login") {
    await guard(req, "login", 30);
    if (!passwordOk(b.password)) { await strike(req, "login"); throw new Fail(401, "Wrong password."); }
    setSession(res, true);
    return adminState();
  }
  if (b.action === "logout") { setSession(res, false); return { ok: true }; }
  requireAdmin(req);
  if (!Object.hasOwn(actions, b.action)) throw new Fail(400, "Bad request.");
  const extra = await actions[b.action](b);
  return { ...(await adminState()), ...extra };
}
