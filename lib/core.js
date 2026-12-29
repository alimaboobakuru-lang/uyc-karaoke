import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { q } from "./db.js";

export const MAX = 2; // votes allowed in each category
export const CATS = ["duet", "single"];
export const STATUSES = ["upcoming", "open", "closed", "results"];

export class Fail extends Error {
  constructor(code, message, extra = {}) { super(message); this.code = code; this.extra = extra; }
}

export const normId = (v) => String(v ?? "").toUpperCase().replace(/[\s\-_.]/g, "").slice(0, 32);

// Every POST must be JSON from this site; that stops other websites submitting on someone's behalf.
export function handler(method, fn) {
  return async (req, res) => {
    try {
      if (req.method !== method) throw new Fail(405, "Method not allowed.");
      let body = {};
      if (method === "POST") {
        if (!/^application\/json/i.test(req.headers["content-type"] || "")) throw new Fail(415, "Bad request.");
        try { body = req.body; } catch { throw new Fail(400, "Bad request."); }
        if (!body || typeof body !== "object") throw new Fail(400, "Bad request.");
      }
      if (method === "POST") res.setHeader("Cache-Control", "no-store");
      res.status(200).json(await fn(body, req, res));
    } catch (e) {
      res.setHeader("Cache-Control", "no-store");
      if (e instanceof Fail) return res.status(e.code).json({ error: e.message, ...e.extra });
      console.error(e.message);
      res.status(500).json({ error: "Something went wrong. Please try again." });
    }
  };
}

/* ---------- Limits on guessing (counts failures only) ---------- */
const WINDOW = 10 * 60 * 1000;
const who = (req, kind) => {
  const ip = req.headers["x-real-ip"] || String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() || "local";
  return kind + ":" + createHash("sha256").update(ip).digest("hex").slice(0, 24);
};
export async function guard(req, kind, max) {
  const [r] = await q("SELECT n FROM attempts WHERE key = $1 AND bucket = $2", [who(req, kind), Math.floor(Date.now() / WINDOW)]);
  if (r && r.n >= max) throw new Fail(429, "Too many wrong attempts. Please wait 10 minutes, or ask the organisers.");
}
export async function strike(req, kind) {
  const bucket = Math.floor(Date.now() / WINDOW);
  await q("INSERT INTO attempts VALUES ($1, $2, 1) ON CONFLICT (key, bucket) DO UPDATE SET n = attempts.n + 1", [who(req, kind), bucket]);
  await q("DELETE FROM attempts WHERE bucket < $1", [bucket - 1]);
}

/* ---------- Admin session ---------- */
const HOURS = 12;
const hash = (v) => createHash("sha256").update(String(v)).digest();
function password() {
  const p = process.env.ADMIN_PASSWORD || "";
  if (p.length < 10) throw new Fail(503, "Admin is not set up. Add an ADMIN_PASSWORD of at least 10 characters in Vercel, then redeploy.");
  return p;
}
const sign = (exp) => createHmac("sha256", hash("uyc-session:" + password())).update(String(exp)).digest("hex");
export const passwordOk = (p) => timingSafeEqual(hash(p), hash(password()));
export function setSession(res, on) {
  const exp = Date.now() + HOURS * 3600e3;
  res.setHeader("Set-Cookie", `uyc_admin=${on ? `${exp}.${sign(exp)}` : ""}; Path=/api; HttpOnly; Secure; SameSite=Strict; Max-Age=${on ? HOURS * 3600 : 0}`);
}
export function requireAdmin(req) {
  const m = /(?:^|;\s*)uyc_admin=(\d+)\.([0-9a-f]{64})/.exec(req.headers.cookie || "");
  if (!m || +m[1] < Date.now() || !timingSafeEqual(hash(m[2]), hash(sign(m[1])))) throw new Fail(401, "Please sign in.");
}

/* ---------- Reading results ---------- */
export async function publicState() {
  const [s] = await q(`SELECT (SELECT status FROM settings) AS status,
    (SELECT count(*)::int FROM ballots) AS voters,
    (SELECT coalesce(json_agg(p), '[]'::json) FROM (
      SELECT id, performer, song, artist, category, sort AS "order",
        (SELECT count(*)::int FROM ballots b WHERE performances.id = ANY(b.picks)) AS votes
      FROM performances ORDER BY sort, id) p) AS perfs`);
  if (s.status === "upcoming") { s.voters = 0; s.perfs.forEach((p) => (p.votes = 0)); }
  return s;
}
export async function adminState() {
  const [s] = await q(`SELECT (SELECT status FROM settings) AS status,
    (SELECT count(*)::int FROM ballots) AS voters,
    (SELECT coalesce(json_agg(p), '[]'::json) FROM (
      SELECT id, performer, song, artist, category, sort AS "order",
        (SELECT count(*)::int FROM ballots b WHERE performances.id = ANY(b.picks)) AS votes
      FROM performances ORDER BY sort, id) p) AS perfs,
    (SELECT coalesce(json_agg(a), '[]'::json) FROM (
      SELECT id, name, EXISTS (SELECT 1 FROM ballots b WHERE b.attendee_id = attendees.id) AS voted
      FROM attendees ORDER BY name) a) AS attendees`);
  return s;
}
