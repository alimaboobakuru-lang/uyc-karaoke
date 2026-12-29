const MAX = 2; // votes allowed in each category (the server enforces the same limit in lib/core.js)
const POLL = 6000;
const CATS = [{ key: "duet", label: "Duets", one: "Duet" }, { key: "single", label: "Singles", one: "Single" }];
const TOTAL = MAX * CATS.length;
const LIMIT = CATS.map((c) => `${MAX} ${c.label.toLowerCase()}`).join(" and ");
const STATUS = {
  upcoming: ["Voting not started", "Line-up is visible. Nobody can vote yet."],
  open: ["Voting open", "Attendees can vote. The live leaderboard is public."],
  closed: ["Voting closed", "Voting stopped. Leaderboard shows the final standings."],
  results: ["Final results", "Voting stopped. Leaderboard is labelled as the final results."],
};

let S = null; // public data from the server
let A = null; // admin data, only when signed in
const U = { step: "id", idIn: "", voter: null, picked: [], err: "", busy: false, tab: "overview", pwErr: "", tried: false,
  form: { performer: "", song: "", artist: "", category: "duet" }, editing: null, edit: null, paste: "", search: "" };

const $ = (id) => document.getElementById(id);
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const norm = (v) => String(v ?? "").toUpperCase().replace(/[\s\-_.]/g, "");
const catOne = (k) => (CATS.find((c) => c.key === k) || { one: k }).one;
const catIdx = (k) => { const i = CATS.findIndex((c) => c.key === k); return i < 0 ? 99 : i; };
const sorted = (d = S) => [...d.perfs].sort((a, b) => catIdx(a.category) - catIdx(b.category) || a.order - b.order || a.id - b.id);
const pickedIn = (cat) => U.picked.filter((id) => S.perfs.some((p) => p.id === id && p.category === cat)).length;
const logo = () => `<img class="logo" src="/logo.svg" alt="Red Crescent Youth">`;
const pill = () => `<span class="pill ${S.status}"><i></i>${STATUS[S.status][0]}</span>`;
const showLb = () => S.status !== "upcoming";
const lbTitle = () => (S.status === "open" ? "Live leaderboard" : S.status === "results" ? "Final results" : "Leaderboard");
const tag = (k) => `<span class="tag ${esc(k)}">${esc(catOne(k))}</span>`;
const songLine = (p) => `<div class="ps"><b>♪</b>${esc(p.song)}${p.artist ? ` · ${esc(p.artist)}` : ""}</div>`;
const tick = (n) => `<svg width="${n}" height="${n}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5L20 7"/></svg>`;

/* ---------- Server ---------- */
async function call(path, body) {
  let res, data;
  try {
    res = await fetch(path, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {});
    data = await res.json();
  } catch { throw Object.assign(new Error("Can't reach the server. Check your connection and try again."), { offline: true }); }
  if (!res.ok) throw Object.assign(new Error(data.error || "Something went wrong. Please try again."), { status: res.status, data });
  return data;
}
async function admin(action, body = {}) {
  try { const d = await call("/api/admin", { action, ...body }); if (d.perfs) A = d; return d; }
  catch (e) { if (e.status === 401 && A) { A = null; U.pwErr = "You've been signed out. Please sign in again."; render(); } throw e; }
}
async function refresh() {
  try {
    const next = await call("/api/state"), was = S;
    $("offline").hidden = true;
    if (JSON.stringify(next) === JSON.stringify(was)) return;
    S = next;
    const r = route();
    if (r === "admin") return;
    // Don't disturb someone who is typing or choosing; only react if voting opens or closes.
    if (r === "vote" && was && (was.status === S.status || U.step === "done" || U.step === "already")) return;
    render(true);
  } catch { $("offline").hidden = false; }
}
async function refreshAdmin() {
  if (!A || U.tab !== "overview" || U.busy) return;
  try { const before = JSON.stringify(A); await admin("state"); if (JSON.stringify(A) !== before && route() === "admin" && U.tab === "overview") render(true); } catch {}
}

/* ---------- Shared pieces ---------- */
function rankRows(d = S) {
  const rows = sorted(d).sort((a, b) => b.votes - a.votes);
  let rank = 0, prev = -1;
  return rows.map((r, i) => { if (r.votes !== prev) { rank = i + 1; prev = r.votes; } return { ...r, rank }; });
}
function groups(items) {
  const gs = CATS.map((c) => ({ ...c, items: [] }));
  items.forEach((p, i) => gs.find((x) => x.key === p.category)?.items.push({ p, n: i + 1 }));
  return gs.filter((g) => g.items.length);
}
function perfList() {
  const list = sorted();
  if (!list.length) return `<div class="card note">The line-up will be posted here soon.</div>`;
  return `<div class="groups">${groups(list).map((g) => `
    <div><h3 class="gt ${g.key}">${g.label} <span>${g.items.length}</span></h3><ol class="list">${g.items.map(({ p, n }) => `
      <li class="perf c${(n - 1) % 5}"><div class="num">${n}</div><div class="pb"><div class="pn">${esc(p.performer)}</div>${songLine(p)}</div></li>`).join("")}
    </ol></div>`).join("")}</div>`;
}
function leaderboard() {
  const rows = rankRows();
  if (!rows.length) return `<div class="card note">No performances yet.</div>`;
  const max = Math.max(1, ...rows.map((r) => r.votes));
  // The podium needs a clear top three; with a tie across the cut-off, everyone is shown in the list.
  const pod = rows.length >= 3 && rows[2].votes > 0 && (!rows[3] || rows[3].votes < rows[2].votes);
  const rest = pod ? rows.slice(3) : rows;
  const vl = (n) => (n === 1 ? "vote" : "votes");
  return `
    ${pod ? `<div class="podium">${[rows[1], rows[0], rows[2]].map((r, i) => `
      <div class="spot ${["p2", "p1", "p3"][i]}"><div class="medal">${r.rank}</div><div class="spn">${esc(r.performer)}</div>
      <div class="sps">♪ ${esc(r.song)}</div><div>${tag(r.category)}</div>
      <div class="spv">${r.votes}<span>${vl(r.votes)}</span></div></div>`).join("")}</div>` : ""}
    ${rest.length ? `<div class="card">${rest.map((r) => `
      <div class="lbr"><div class="rk">${r.rank}</div>
      <div><div class="pn">${esc(r.performer)} ${tag(r.category)}</div>${songLine(r)}<div class="bar"><i style="width:${(r.votes / max) * 100}%"></i></div></div>
      <div class="vt">${r.votes}<small>${vl(r.votes)}</small></div></div>`).join("")}</div>` : ""}
    <p class="hint" style="text-align:center;margin-top:14px">${S.voters} attendee${S.voters === 1 ? "" : "s"} voted.</p>`;
}

/* ---------- Public pages ---------- */
function viewHome() {
  const blurb = {
    upcoming: "Voting opens after the performances. Check out the line-up below.",
    open: `Attendees can vote now for up to ${LIMIT} using their ID card number. Follow the live leaderboard below.`,
    closed: "Voting has closed. Here are the final standings.",
    results: "The votes are in. Here's how the crowd voted.",
  }[S.status];
  return `<section class="hero">${logo()}${pill()}<h1 class="big">UYC Karaoke Challenge</h1><p>${blurb}</p>
    <div class="acts">${S.status === "open" ? `<a class="btn pri" href="#vote">Vote now</a>` : ""}${showLb() ? `<a class="btn ${S.status === "open" ? "" : "pri"}" href="#leaderboard">${S.status === "open" ? "Live leaderboard" : "See the leaderboard"}</a>` : ""}</div></section>
  ${showLb() ? `<section class="sec"><div class="sh"><h2>${lbTitle()}</h2><span class="meta">${S.status === "open" ? "Updates as votes come in" : "Ranked by votes"}</span></div>${leaderboard()}</section>` : ""}
  <section class="sec"><div class="sh"><h2>Performances</h2><span class="meta">${S.perfs.length} ${S.perfs.length === 1 ? "act" : "acts"}</span></div>${perfList()}</section>`;
}
function viewLeaderboard() {
  const body = showLb() ? leaderboard() + (S.status === "open" ? `<div class="acts"><a class="btn pri" href="#vote">Vote now</a></div>` : "")
    : `<div class="card note" style="text-align:center"><p><strong>The leaderboard appears when voting opens.</strong></p><p>Voting hasn't started yet.</p><a class="btn" href="#home">See the line-up</a></div>`;
  return `<section class="hero" style="padding-bottom:10px">${pill()}<h1 class="big">${lbTitle()}</h1>${S.status === "open" ? `<p>Updates as votes come in.</p>` : ""}</section><div class="sec">${body}</div>`;
}

/* ---------- Voting ---------- */
function viewVote() {
  if (U.step === "already") return `<div class="shell ctr">${logo()}<h1>You've already voted</h1>
      <p class="lead">The ID card <b class="mono">${esc(U.voter.id)}</b> has already been used. Each ID card can only vote once. If that wasn't you, tell the organisers.</p>
      <div class="row jc"><button class="btn" data-act="vote-reset">Use a different ID</button><a class="btn pri" href="#leaderboard">Leaderboard</a></div></div>`;
  if (U.step === "done") return `<div class="shell ctr"><div class="okc">${tick(40)}</div><h1>Thanks, ${esc(U.voter.first)}!</h1>
      <p class="lead">Your vote has been counted. Watch the live leaderboard to see how your favourites are doing.</p>
      <div class="row jc"><a class="btn pri" href="#leaderboard">Live leaderboard</a><button class="btn" data-act="vote-reset">Next voter</button></div></div>`;
  if (S.status !== "open") return `<div class="shell ctr">${logo()}${pill()}<h1>${S.status === "upcoming" ? "Voting hasn't opened yet" : "Voting is closed"}</h1>
      <p class="lead">${S.status === "upcoming" ? "This page updates by itself when voting opens." : "Thanks to everyone who voted."}</p>
      <div class="row jc"><a class="btn" href="#home">See performances</a><a class="btn pri" href="#leaderboard">Leaderboard</a></div></div>`;
  const err = U.err ? `<div class="alert err" role="alert">${esc(U.err)}</div>` : "";
  const off = U.busy ? "disabled" : "";
  if (U.step === "id") return `<div class="shell">${logo()}<div class="eye">Attendees only</div><h1>Cast your vote</h1>
      <p class="lead">Enter the ID card number you registered with at the event. Each ID card can vote once, for up to ${LIMIT}.</p>${err}
      <form class="card pad" data-form="check"><div class="field"><label for="vid">ID card number</label>
      <input id="vid" class="in big" placeholder="A123456" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="32" value="${esc(U.idIn)}"></div>
      <button class="btn pri block" type="submit" ${off}>${U.busy ? "Checking…" : "Continue"}</button></form></div>`;
  const list = sorted();
  if (U.step === "confirm") return `<div class="shell"><div class="eye">Almost done</div><h1>Confirm your vote</h1><p class="lead">Votes are final and can't be changed once submitted.</p>${err}
      <ul class="list" style="margin-bottom:16px">${list.map((p, i) => U.picked.includes(p.id) ? `
        <li class="perf sel c${i % 5}"><div class="num">${i + 1}</div><div class="pb"><div class="pn">${esc(p.performer)} ${tag(p.category)}</div>${songLine(p)}</div></li>` : "").join("")}</ul>
      <div class="row"><button class="btn" data-act="to-pick" ${off}>Back</button><button class="btn pri grow" data-act="submit-vote" ${off}>${U.busy ? "Sending…" : "Submit my vote"}</button></div></div>`;
  return `<div class="shell"><div class="eye">Hi ${esc(U.voter.first)}</div><h1>Pick your favourites</h1>
    <p class="lead">Choose up to ${LIMIT}, ${TOTAL} votes in total.</p>${err}
    ${list.length ? `<div class="groups">${groups(list).map((g) => `<div><h3 class="gt ${g.key}">${g.label} <span>${pickedIn(g.key)} of ${MAX} selected</span></h3><div class="list">
      ${g.items.map(({ p, n }) => { const sel = U.picked.includes(p.id), lock = !sel && pickedIn(p.category) >= MAX; return `
        <button type="button" class="perf c${(n - 1) % 5} ${sel ? "sel" : ""} ${lock ? "lock" : ""}" data-act="toggle" data-id="${p.id}" aria-pressed="${sel}" ${lock ? `aria-disabled="true"` : ""}>
        <div class="num">${n}</div><div class="pb"><div class="pn">${esc(p.performer)}</div>${songLine(p)}</div><div class="chk">${tick(14)}</div></button>`; }).join("")}
      </div></div>`).join("")}</div>` : `<div class="card note">No performances have been added yet.</div>`}
    <div class="vbar"><div class="in2"><div class="cnt"><b>${U.picked.length}</b> of ${TOTAL} selected</div>
      <button class="btn ghost sm" data-act="vote-reset">Cancel</button>
      <button class="btn pri" data-act="to-confirm" ${U.picked.length ? "" : "disabled"}>Review vote</button></div></div></div>`;
}

/* ---------- Admin ---------- */
function viewAdmin() {
  if (!A && !U.tried) return `<p class="hint loading">Loading…</p>`;
  if (!A) return `<div class="shell" style="max-width:400px">${logo()}<div class="eye">Organisers</div><h1>Admin login</h1>
      ${U.pwErr ? `<div class="alert err" role="alert">${esc(U.pwErr)}</div>` : ""}
      <form class="card pad" data-form="login"><div class="field"><label for="apw">Password</label><input id="apw" type="password" class="in" autocomplete="current-password"></div>
      <button class="btn pri block" type="submit" ${U.busy ? "disabled" : ""}>${U.busy ? "Signing in…" : "Sign in"}</button></form></div>`;
  const tabs = [["overview", "Voting & results"], ["perfs", "Performances"], ["people", "Attendees"], ["reset", "Reset"]];
  const body = { overview: adminOverview, perfs: adminPerfs, people: adminPeople, reset: adminReset }[U.tab]();
  return `<div class="adm-h"><div class="grow"><div class="eye">Organiser panel</div><h1>Karaoke admin</h1></div>
      <a class="btn sm" href="#home">View site</a><button class="btn sm ghost" data-act="logout">Log out</button></div>
    <div class="tabs" role="tablist">${tabs.map(([k, l]) => `<button role="tab" class="${U.tab === k ? "on" : ""}" aria-selected="${U.tab === k}" data-act="tab" data-tab="${k}">${l}</button>`).join("")}</div>${body}`;
}
function adminOverview() {
  const votes = A.perfs.reduce((t, p) => t + p.votes, 0), n = A.attendees.length;
  const rows = rankRows(A), max = Math.max(1, ...rows.map((r) => r.votes));
  return `<div class="stats">
      <div class="card stat"><div class="l">Attendees on list</div><div class="v">${n}</div></div>
      <div class="card stat"><div class="l">Have voted</div><div class="v">${A.voters}</div></div>
      <div class="card stat"><div class="l">Turnout</div><div class="v">${n ? Math.round((A.voters / n) * 100) : 0}%</div></div>
      <div class="card stat"><div class="l">Total votes cast</div><div class="v">${votes}</div></div></div>
    ${n ? "" : `<div class="alert err">No attendees yet. Add them in the Attendees tab before opening voting.</div>`}
    <div class="sh"><h2>Voting status</h2></div>
    <div class="sgrid">${Object.entries(STATUS).map(([k, [l, h]]) => `<button class="sopt ${A.status === k ? "on" : ""}" aria-pressed="${A.status === k}" data-act="status" data-s="${k}"><b>${l}</b><span>${h}</span></button>`).join("")}</div>
    <div class="sh"><h2>Live results</h2><button class="btn sm" data-act="copy-results">Copy as CSV</button></div>
    <div class="card scroll"><table><thead><tr><th>#</th><th>Performer</th><th>Song</th><th>Category</th><th style="width:18%"></th><th>Votes</th></tr></thead><tbody>
      ${rows.map((r) => `<tr><td>${r.rank}</td><td><b>${esc(r.performer)}</b></td><td>${esc(r.song)}</td><td>${tag(r.category)}</td>
        <td><div class="bar" style="margin:0"><i style="width:${(r.votes / max) * 100}%"></i></div></td><td><b>${r.votes}</b></td></tr>`).join("") || `<tr><td colspan="6">No performances yet.</td></tr>`}
    </tbody></table></div>`;
}
function adminPerfs() {
  const list = sorted(A), f = U.form;
  return `${A.status === "open" ? `<div class="alert err">Voting is open. Avoid changing the line-up until it closes.</div>` : ""}
    <div class="sh"><h2>Add a performance</h2></div>
    <form class="card pad" data-form="add-perf" style="margin-bottom:22px"><div class="g3">
      <div class="field" style="margin:0"><label for="fp">Performer name(s)</label><input id="fp" class="in" value="${esc(f.performer)}" placeholder="e.g. Aishath Ali"></div>
      <div class="field" style="margin:0"><label for="fs">Song</label><input id="fs" class="in" value="${esc(f.song)}" placeholder="Song title"></div>
      <div class="field" style="margin:0"><label for="fa">Original artist (optional)</label><input id="fa" class="in" value="${esc(f.artist)}"></div>
      <button class="btn pri" type="submit">Add</button></div>
      <div class="row" style="margin-top:14px"><span class="meta">Category:</span>
      ${CATS.map((c) => `<label class="row" style="gap:6px"><input type="radio" name="fcat" value="${c.key}" ${f.category === c.key ? "checked" : ""}> ${c.one}</label>`).join("")}</div></form>
    <div class="sh"><h2>Line-up</h2><span class="meta">${list.length} performances</span></div>
    <div class="card scroll"><table><thead><tr><th style="width:110px">Order</th><th>Performer</th><th>Song</th><th>Category</th><th style="width:160px"></th></tr></thead><tbody>
    ${list.map((p, i) => U.editing === p.id ? `
      <tr><td>${i + 1}</td><td><input class="in" id="ep" aria-label="Performer" value="${esc(U.edit.performer)}"></td><td><input class="in" id="es" aria-label="Song" value="${esc(U.edit.song)}"></td>
      <td><select class="in" id="ec" aria-label="Category">${CATS.map((c) => `<option value="${c.key}" ${U.edit.category === c.key ? "selected" : ""}>${c.one}</option>`).join("")}</select></td>
      <td><div class="row"><button class="btn sm pri" data-act="save-edit">Save</button><button class="btn sm ghost" data-act="cancel-edit">Cancel</button></div></td></tr>` : `
      <tr><td><div class="row" style="gap:4px;flex-wrap:nowrap"><span style="width:18px">${i + 1}</span>
        <button class="ib" aria-label="Move up" data-act="move" data-id="${p.id}" data-d="-1" ${list[i - 1]?.category !== p.category ? "disabled" : ""}>↑</button>
        <button class="ib" aria-label="Move down" data-act="move" data-id="${p.id}" data-d="1" ${list[i + 1]?.category !== p.category ? "disabled" : ""}>↓</button></div></td>
      <td><b>${esc(p.performer)}</b></td><td>${esc(p.song)}</td><td>${tag(p.category)}</td>
      <td><div class="row" style="flex-wrap:nowrap"><button class="btn sm" data-act="edit" data-id="${p.id}">Edit</button><button class="btn sm dng" data-act="del-perf" data-id="${p.id}">Delete</button></div></td></tr>`).join("")
      || `<tr><td colspan="5">No performances yet.</td></tr>`}
    </tbody></table></div>`;
}
function parseRows(text) {
  const looksId = (s) => /^[A-Za-z]{0,2}\d{4,}$/.test(s.replace(/[\s\-_.]/g, ""));
  const rows = [], skipped = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim(); if (!line) continue;
    const d = line.includes("\t") ? "\t" : line.includes(";") && !line.includes(",") ? ";" : ",";
    const cells = line.split(d).map((c) => c.trim().replace(/^"|"$/g, "").trim()).filter(Boolean);
    const ii = cells.findIndex(looksId), ni = cells.findIndex((c, i) => i !== ii && /\p{L}/u.test(c) && !looksId(c));
    if (ii < 0 || ni < 0) { if (!/\bname\b/i.test(line)) skipped.push(line); continue; }
    rows.push({ id: norm(cells[ii]), name: cells[ni] });
  }
  return { rows, skipped };
}
const countText = (p) => (U.paste.trim() ? `${p.rows.length} valid row${p.rows.length === 1 ? "" : "s"} found${p.skipped.length ? ` · ${p.skipped.length} skipped` : ""}` : "");
function peopleRows() {
  const s = U.search.trim().toLowerCase();
  return A.attendees.filter((a) => !s || a.name.toLowerCase().includes(s) || a.id.toLowerCase().includes(s))
    .map((a) => `<tr><td class="mono">${esc(a.id)}</td><td>${esc(a.name)}</td><td>${a.voted ? `<span class="yes">Voted</span>` : `<span class="no">Not yet</span>`}</td>
      <td><button class="btn sm dng" data-act="del-person" data-id="${esc(a.id)}">Remove</button></td></tr>`).join("")
    || `<tr><td colspan="4">${A.attendees.length ? "No matches." : "No attendees yet."}</td></tr>`;
}
function adminPeople() {
  const p = parseRows(U.paste);
  return `<div class="sh"><h2>Add attendees</h2></div>
    <div class="card pad" style="margin-bottom:22px"><p style="margin-top:0;color:var(--muted)">Paste one person per line as <span class="mono">ID card, Name</span>, or copy two columns from Excel or Google Sheets.</p>
      <textarea id="paste" class="in" aria-label="Attendees to add" placeholder="A123456, Aishath Ali&#10;A234567, Mohamed Hassan">${esc(U.paste)}</textarea>
      <div class="row" style="margin-top:12px"><span class="grow hint" id="pcount">${countText(p)}</span>
      <button class="btn pri" data-act="import" ${p.rows.length ? "" : "disabled"} id="impbtn">Import ${p.rows.length || ""}</button></div></div>
    <div class="sh"><h2>Attendee list</h2><span class="meta">${A.attendees.length} people · ${A.voters} voted</span></div>
    <div class="row" style="margin-bottom:12px"><input id="search" class="in" style="max-width:340px" aria-label="Search attendees" placeholder="Search by name or ID" value="${esc(U.search)}"></div>
    <div class="card scroll"><table><thead><tr><th>ID card</th><th>Name</th><th>Voted</th><th></th></tr></thead><tbody id="ptable">${peopleRows()}</tbody></table></div>`;
}
function adminReset() {
  return `<div class="sh"><h2>Reset votes</h2></div><div class="card pad">
    <p style="margin-top:0;color:var(--muted)">Use this after a test run, before the real event. It permanently deletes every vote and lets every attendee vote again. The line-up and attendee list stay as they are.</p>
    <button class="btn dng" data-act="reset-votes">Delete all votes</button></div>`;
}

/* ---------- Router, dialogs, events ---------- */
const views = { home: viewHome, vote: viewVote, leaderboard: viewLeaderboard, admin: viewAdmin };
const route = () => { const r = location.hash.slice(1); return Object.hasOwn(views, r) ? r : "home"; };
function render(keepScroll) {
  const r = route(), y = scrollY;
  if (!S && r !== "admin") return;
  $("app").innerHTML = views[r]();
  document.querySelectorAll("#nav a").forEach((a) => a.classList.toggle("on", a.dataset.r === r && r !== "vote"));
  if (keepScroll) scrollTo(0, y);
}
async function openAdmin() {
  if (A || U.tried) return;
  try { await admin("state"); } catch (e) { if (e.status !== 401) U.pwErr = e.message; }
  U.tried = true; if (route() === "admin") render();
}
function toast(text, kind = "ok") {
  $("toast").innerHTML = `<div class="alert ${kind}" style="margin:0;box-shadow:0 8px 24px rgba(0,0,0,.12)">${esc(text)}</div>`;
  clearTimeout(toast.t); toast.t = setTimeout(() => ($("toast").innerHTML = ""), 4000);
}
function ask(title, text, yesLabel, onYes, typeWord) {
  const m = $("modal"), close = () => (m.innerHTML = "");
  m.innerHTML = `<div class="modal"><div class="card" role="dialog" aria-modal="true" aria-label="${esc(title)}"><h3>${esc(title)}</h3><p>${esc(text)}</p>
    ${typeWord ? `<div class="field"><label for="mtype">Type ${typeWord} to confirm</label><input id="mtype" class="in" autocomplete="off"></div>` : ""}
    <div class="row" style="justify-content:flex-end"><button class="btn" data-m="no">Cancel</button><button class="btn pri" data-m="yes">${esc(yesLabel)}</button></div></div></div>`;
  m.querySelector('[data-m="no"]').onclick = close;
  m.querySelector(".modal").onkeydown = (e) => { if (e.key === "Escape") close(); };
  m.querySelector('[data-m="yes"]').onclick = () => {
    if (typeWord && $("mtype").value.trim() !== typeWord) return toast(`Type ${typeWord} to confirm`, "err");
    close(); onYes();
  };
  (m.querySelector("#mtype") || m.querySelector('[data-m="no"]')).focus();
}
// Runs an admin change, then redraws from what the server actually saved.
async function change(action, body, done) {
  if (U.busy) return;
  U.busy = true;
  try { const d = await admin(action, body); U.busy = false; if (typeof done === "function") toast(done(d)); else toast(done); render(true); return true; }
  catch (e) { toast(e.message, "err"); return false; }
  finally { U.busy = false; }
}
const resetVoter = () => Object.assign(U, { step: "id", idIn: "", voter: null, picked: [], err: "" });

const actions = {
  toggle(el) {
    const id = +el.dataset.id, p = S.perfs.find((x) => x.id === id); U.err = "";
    if (p) U.picked = U.picked.includes(id) ? U.picked.filter((x) => x !== id) : pickedIn(p.category) >= MAX ? U.picked : [...U.picked, id];
    render(true); document.querySelector(`[data-act="toggle"][data-id="${id}"]`)?.focus({ preventScroll: true });
  },
  "to-confirm"() { U.step = "confirm"; render(); scrollTo(0, 0); },
  "to-pick"() { U.step = "pick"; U.err = ""; render(); },
  async "submit-vote"() {
    if (U.busy) return;
    U.busy = true; U.err = ""; render(true);
    try { await call("/api/vote", { id: U.voter.id, picks: U.picked }); U.step = "done"; }
    catch (e) {
      if (e.data?.voted) U.step = "already";
      else { U.err = e.message; if (e.status === 400) { U.step = "pick"; U.picked = []; } }
      if (e.data?.closed || e.status === 400) { try { S = await call("/api/state"); } catch {} }
    }
    U.busy = false; render(); scrollTo(0, 0); refresh();
  },
  "vote-reset"() { resetVoter(); render(); scrollTo(0, 0); },
  async logout() { try { await call("/api/admin", { action: "logout" }); A = null; U.pwErr = ""; render(); } catch (e) { toast(e.message, "err"); } },
  tab(el) { U.tab = el.dataset.tab; U.editing = null; render(); refreshAdmin(); },
  status(el) {
    const s = el.dataset.s; if (s === A.status) return;
    ask("Change voting status?", `${STATUS[s][0]}: ${STATUS[s][1]}`, "Change", () => change("status", { status: s }, `Status changed: ${STATUS[s][0]}`));
  },
  async "copy-results"() {
    const cell = (c) => { c = String(c); if (/^[=+\-@]/.test(c)) c = "'" + c; return `"${c.replace(/"/g, '""')}"`; };
    const csv = [["Rank", "Performer", "Song", "Category", "Votes"], ...rankRows(A).map((r) => [r.rank, r.performer, r.song, catOne(r.category), r.votes])].map((r) => r.map(cell).join(",")).join("\n");
    try { await navigator.clipboard.writeText(csv); toast("Results copied"); } catch { toast("Your browser blocked copying", "err"); }
  },
  move(el) { const l = sorted(A), i = l.findIndex((p) => p.id === +el.dataset.id), o = l[i + +el.dataset.d]; if (o) change("swap", { a: l[i].id, b: o.id }, "Order saved"); },
  edit(el) { const p = A.perfs.find((x) => x.id === +el.dataset.id); U.editing = p.id; U.edit = { ...p }; render(true); },
  "cancel-edit"() { U.editing = null; render(true); },
  async "save-edit"() {
    const id = U.editing; U.edit = { ...U.edit, performer: $("ep").value, song: $("es").value, category: $("ec").value };
    U.editing = null; if (!await change("save-perf", { ...U.edit, id }, "Saved")) { U.editing = id; if (A) render(true); }
  },
  "del-perf"(el) {
    const p = A.perfs.find((x) => x.id === +el.dataset.id);
    ask("Delete performance?", `${p.performer} – ${p.song}\n\nIts ${p.votes} vote${p.votes === 1 ? "" : "s"} will be deleted too. This can't be undone.`, "Delete", () => change("del-perf", { id: p.id }, "Deleted"));
  },
  async import() {
    const { rows } = parseRows(U.paste), kept = U.paste; U.paste = "";
    if (!await change("import", { rows }, (d) => `Imported: ${d.added} added, ${d.updated} updated`)) U.paste = kept;
  },
  "del-person"(el) {
    const a = A.attendees.find((x) => x.id === el.dataset.id);
    ask("Remove attendee?", `${a.name} (${a.id})${a.voted ? "\n\nThis person has already voted. Their votes will be removed too." : ""}`, "Remove", () => change("del-person", { id: a.id }, "Removed"));
  },
  "reset-votes": () => ask("Delete all votes?", "Every attendee will be able to vote again. This can't be undone.", "Delete all votes", () => change("reset-votes", { confirm: "RESET" }, "All votes deleted"), "RESET"),
};
document.addEventListener("click", (e) => { const el = e.target.closest("[data-act]"); if (el && Object.hasOwn(actions, el.dataset.act)) { e.preventDefault(); actions[el.dataset.act](el); } });

document.addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = e.target.dataset.form;
  if (U.busy) return;
  if (f === "check") {
    U.idIn = $("vid").value; U.err = "";
    if (!norm(U.idIn)) { U.err = "Please enter your ID card number."; return render(); }
    U.busy = true; render();
    try { const v = await call("/api/check", { id: U.idIn }); U.voter = v; U.picked = []; U.step = v.voted ? "already" : "pick"; }
    catch (x) { U.err = x.message; if (x.data?.closed) refresh(); }
    U.busy = false; render(); scrollTo(0, 0);
  } else if (f === "login") {
    const password = $("apw").value; U.pwErr = ""; U.busy = true; render();
    try { await admin("login", { password }); } catch (x) { U.pwErr = x.message; }
    U.busy = false; render();
  } else if (f === "add-perf") {
    U.form = { performer: $("fp").value, song: $("fs").value, artist: $("fa").value, category: document.querySelector('input[name="fcat"]:checked').value };
    const kept = U.form; U.form = { performer: "", song: "", artist: "", category: kept.category };
    if (!await change("add-perf", kept, "Performance added")) { U.form = kept; }
  }
});
document.addEventListener("input", (e) => {
  if (e.target.id === "paste") {
    U.paste = e.target.value; const p = parseRows(U.paste);
    $("pcount").textContent = countText(p); $("impbtn").disabled = !p.rows.length; $("impbtn").textContent = `Import ${p.rows.length || ""}`;
  } else if (e.target.id === "search") { U.search = e.target.value; $("ptable").innerHTML = peopleRows(); }
  else if (e.target.id === "vid") U.idIn = e.target.value;
});
addEventListener("hashchange", () => { U.err = ""; if (U.step === "done" || U.step === "already") resetVoter(); render(); scrollTo(0, 0); if (route() === "admin") openAdmin(); });
document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(); });
setInterval(() => { if (document.hidden) return; route() === "admin" ? refreshAdmin() : refresh(); }, POLL);

render();
if (route() === "admin") openAdmin();
refresh();
