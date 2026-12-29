import { neon } from "@neondatabase/serverless";

let run;
export const setQuery = (fn) => { run = fn; ready = null; };

function raw(text, params = []) {
  if (!run) {
    const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
    if (!url) throw new Error("DATABASE_URL is not set. Connect a Neon database in Vercel, then redeploy.");
    const sql = neon(url);
    run = (t, p) => sql.query(t, p);
  }
  return run(text, params);
}

// Creates the tables and the line-up the first time the site runs. Safe to repeat.
const SETUP = `DO $setup$ BEGIN
  PERFORM pg_advisory_xact_lock(7302026);
  CREATE TABLE IF NOT EXISTS settings (id int PRIMARY KEY CHECK (id = 1), status text NOT NULL);
  CREATE TABLE IF NOT EXISTS performances (id serial PRIMARY KEY, performer text NOT NULL, song text NOT NULL,
    artist text NOT NULL DEFAULT '', category text NOT NULL, sort int NOT NULL);
  CREATE TABLE IF NOT EXISTS attendees (id text PRIMARY KEY, name text NOT NULL);
  CREATE TABLE IF NOT EXISTS ballots (attendee_id text PRIMARY KEY REFERENCES attendees(id) ON DELETE CASCADE,
    picks int[] NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
  CREATE TABLE IF NOT EXISTS attempts (key text NOT NULL, bucket bigint NOT NULL, n int NOT NULL, PRIMARY KEY (key, bucket));
  IF NOT EXISTS (SELECT 1 FROM settings) THEN
    INSERT INTO settings VALUES (1, 'upcoming');
    INSERT INTO performances (performer, song, category, sort) VALUES
      ('Ali Rayaan and Ahmed Ma’aadh', 'Why this Kolaveri Di?', 'duet', 1),
      ('Salwa Kareem and Abdul Latheef Ahmed', 'Mendhan Vumun Mihaaru', 'duet', 2),
      ('Mariyam Saya Hassan and Mohamed Alim Aboobakuru', 'Magey Rasreethi Ran Kamanaa', 'duet', 3),
      ('Mariyam Saya Hassan and Shaamikhu Mohamed Adam', 'Nereyshe Hiyvaru', 'duet', 4),
      ('Moosa Aboobakuru', 'Mi Gaumee Jihaadhaa, Mi Minivan Handhaanaa', 'single', 5),
      ('Aishath Mohamed', 'Fehi Fehi Aazaadhee', 'single', 6),
      ('Abdul Rahman Adam', 'Joashey Genaimee Gaumee Ufaa', 'single', 7),
      ('Aishath Yoosuf', 'Roveniyyey Hama Themeniyye (TBC)', 'single', 8);
  END IF;
END $setup$`;

let ready = null;
export async function q(text, params) {
  ready ??= raw(SETUP).catch((e) => { ready = null; throw e; });
  await ready;
  return raw(text, params);
}
