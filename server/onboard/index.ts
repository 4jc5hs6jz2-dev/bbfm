// BBFM subcontractor onboarding: its own home, separate from every other system.
// Takes each application from the onboarding page, keeps it, and emails it from BBFM's own
// Microsoft 365 mailbox (compliance@bbfm.co.uk): BBFM's copy with every document, and the
// contractor's copy with their signed agreement. BBFM's IT connects the mailbox once at /connect.html.
// No keys live in this file. The Microsoft secret and sign-in are kept encrypted in the database.
import { createClient } from "npm:@supabase/supabase-js@2";

const SITE = "https://4jc5hs6jz2-dev.github.io/bbfm/";
const DOMAIN = "bbfm.co.uk";
const SCOPES = "offline_access User.Read Mail.Send Mail.ReadWrite";
const REF_RE = /^BBFM-SC-[0-9A-Z-]{4,30}$/;
const EMAIL_RE = /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]{2,}$/;
const MAX_TOTAL = 15 * 1024 * 1024;
const FOOT = "Blue Bridge Facility Management · 020 8800 5111 · www.bbfm.co.uk";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...CORS, "Content-Type": "application/json" } });

/* ---------- small helpers ---------- */
const esc = (v: unknown) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const str = (v: unknown, n = 300) => String(v ?? "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").trim().slice(0, n);
const b64 = (u: Uint8Array) => { let s = ""; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
async function key() {
  const raw = new TextEncoder().encode("bbfm-onboarding-ms|" + Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"));
  return crypto.subtle.importKey("raw", await crypto.subtle.digest("SHA-256", raw), "AES-GCM", false, ["encrypt", "decrypt"]);
}
async function seal(t: string) { const iv = crypto.getRandomValues(new Uint8Array(12)); const c = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await key(), new TextEncoder().encode(t))); return b64(iv) + "." + b64(c); }
async function open(s: string | null) { if (!s) return ""; const [iv, c] = s.split("."); return new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(iv) }, await key(), unb64(c))); }
const ipOf = (req: Request) => (req.headers.get("x-forwarded-for") || "").split(",")[0].trim().slice(0, 60);

async function settings() {
  const { data } = await db.from("settings").select("*").eq("id", 1).maybeSingle();
  return data || { bbfm_to: "compliance@bbfm.co.uk", bbfm_cc: "" };
}
async function ms() { const { data } = await db.from("ms").select("*").eq("id", 1).maybeSingle(); return data; }

/* Rate limits: keep the mailbox from ever being used to send in bulk. */
async function allowed(kind: string, ip: string, to: string) {
  const hour = new Date(Date.now() - 3600e3).toISOString(), day = new Date(Date.now() - 86400e3).toISOString();
  const c = async (q: any) => (await q).count ?? 0;
  if (await c(db.from("sends").select("id", { count: "exact", head: true }).gte("at", hour)) >= 60) return false;
  if (ip && await c(db.from("sends").select("id", { count: "exact", head: true }).eq("ip", ip).gte("at", hour)) >= 12) return false;
  if (to && kind === "contractor" && await c(db.from("sends").select("id", { count: "exact", head: true }).eq("to_addr", to).eq("kind", kind).gte("at", day)) >= 3) return false;
  return true;
}
const logSend = (kind: string, ref: string, to: string, ip: string, ok: boolean, err = "") => db.from("sends").insert({ kind, ref, to_addr: to, ip, ok, err: err.slice(0, 500) });

/* ---------- Microsoft ---------- */
async function msToken(m: any, body: Record<string, string>) {
  const r = await fetch(`https://login.microsoftonline.com/${encodeURIComponent(m.tenant)}/oauth2/v2.0/token`, {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: m.client_id, client_secret: await open(m.secret_enc), scope: SCOPES, ...body }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw new Error((j.error_description || j.error || "Microsoft sign-in failed").toString().split("\r\n")[0].slice(0, 300));
  return j;
}
async function access(m: any) {
  const t = await msToken(m, { grant_type: "refresh_token", refresh_token: await open(m.refresh_enc) });
  if (t.refresh_token) await db.from("ms").update({ refresh_enc: await seal(t.refresh_token), updated_at: new Date().toISOString() }).eq("id", 1);
  return t.access_token as string;
}
async function g(tok: string, path: string, init: RequestInit = {}) {
  const r = await fetch("https://graph.microsoft.com/v1.0" + path, { ...init, headers: { Authorization: "Bearer " + tok, "Content-Type": "application/json", ...(init.headers || {}) } });
  if (!r.ok) { const t = await r.text(); throw new Error(`Microsoft said ${r.status}: ${t.slice(0, 300)}`); }
  return r.status === 202 || r.status === 204 ? null : r.json();
}
type Att = { name: string; mime: string; bytes: Uint8Array; inline?: string };
type Mail = { subject: string; html: string; to: string[]; cc?: string[]; replyTo?: string; atts: Att[] };
/* A draft in the signed-in mailbox, then each attachment (big ones in pieces), then send. Works up to 150 MB.
   If the signed-in person sends on behalf of compliance@ (a shared mailbox), "from" is set and they need Send As on it. */
async function send(tok: string, m: any, mail: Mail) {
  const box = "/me", rcp = (a: string[]) => a.filter(Boolean).map((x) => ({ emailAddress: { address: x } }));
  const other = (m.account || "").toLowerCase() !== (m.send_from || "").toLowerCase();
  const msg = await g(tok, `${box}/messages`, { method: "POST", body: JSON.stringify({
    subject: mail.subject, body: { contentType: "HTML", content: mail.html }, ...(other ? { from: { emailAddress: { address: m.send_from } } } : {}),
    toRecipients: rcp(mail.to), ccRecipients: rcp(mail.cc || []), ...(mail.replyTo ? { replyTo: rcp([mail.replyTo]) } : {}) }) });
  const id = encodeURIComponent(msg.id);
  for (const a of mail.atts) {
    if (a.bytes.length < 3 * 1024 * 1024) {
      await g(tok, `${box}/messages/${id}/attachments`, { method: "POST", body: JSON.stringify({
        "@odata.type": "#microsoft.graph.fileAttachment", name: a.name, contentType: a.mime, contentBytes: b64(a.bytes),
        ...(a.inline ? { isInline: true, contentId: a.inline } : {}) }) });
    } else {
      const s = await g(tok, `${box}/messages/${id}/attachments/createUploadSession`, { method: "POST", body: JSON.stringify({ AttachmentItem: { attachmentType: "file", name: a.name, size: a.bytes.length } }) });
      const step = 12 * 327680;
      for (let at = 0; at < a.bytes.length; at += step) {
        const part = a.bytes.subarray(at, Math.min(at + step, a.bytes.length));
        const r = await fetch(s.uploadUrl, { method: "PUT", headers: { "Content-Length": String(part.length), "Content-Range": `bytes ${at}-${at + part.length - 1}/${a.bytes.length}` }, body: part });
        if (!r.ok && r.status !== 201) throw new Error(`Microsoft refused an attachment (${r.status})`);
      }
    }
  }
  await g(tok, `${box}/messages/${id}/send`, { method: "POST" });
}

/* ---------- the emails ---------- */
let LOGO: Att = { name: "bbfm.png", mime: "image/png", bytes: new Uint8Array(), inline: "bbfmlogo" };
async function logo() { // the BBFM logo from the onboarding site, fetched once
  if (!LOGO.bytes.length) try { const r = await fetch(SITE + "logo.png"); if (r.ok) LOGO = { ...LOGO, bytes: new Uint8Array(await r.arrayBuffer()) }; } catch { /* sent without it */ }
  return LOGO.bytes.length ? [LOGO] : [];
}
function frame(title: string, inner: string) {
  return `<!doctype html><html><body style="margin:0;background:#f4f2ec;font-family:Arial,Helvetica,sans-serif;color:#1b1d2e">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f2ec"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#ffffff;border-radius:14px;overflow:hidden">
<tr><td style="background:#070b2c;padding:22px 28px"><img src="cid:bbfmlogo" width="56" height="56" alt="BBFM" style="display:inline-block;vertical-align:middle;border:0">
<span style="display:inline-block;vertical-align:middle;margin-left:14px;color:#ffffff;font-size:17px;letter-spacing:.4px">Blue Bridge Facility Management</span></td></tr>
<tr><td style="height:3px;background:#d8b678;font-size:0;line-height:0">&nbsp;</td></tr>
<tr><td style="padding:26px 28px 8px"><h1 style="margin:0 0 14px;font-size:20px;font-weight:normal;color:#070b2c">${esc(title)}</h1>${inner}</td></tr>
<tr><td style="padding:18px 28px 24px;color:#7a7d90;font-size:12px;border-top:1px solid #eceae2">${esc(FOOT)}</td></tr>
</table></td></tr></table></body></html>`;
}
const row = (k: string, v: string) => `<tr><td style="padding:7px 10px 7px 0;color:#7a7d90;font-size:13px;vertical-align:top;width:38%">${esc(k)}</td><td style="padding:7px 0;font-size:14px;vertical-align:top">${esc(v).replace(/\n/g, "<br>")}</td></tr>`;
const btn = (label: string, url: string) => `<p style="margin:20px 0 8px"><a href="${esc(url)}" style="display:inline-block;background:#070b2c;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:10px;font-size:14px">${esc(label)}</a></p>`;
const p = (t: string) => `<p style="margin:0 0 12px;font-size:14px;line-height:1.55">${esc(t)}</p>`;

function bbfmMail(rec: any, test: boolean, n: number) {
  const d = rec.data || {}, later = rec.outstanding_titles || [];
  const subject = (test ? "[TEST] " : "") + `New onboarding application: ${rec.company} (${later.length ? later.length + " to follow" : "all documents in"})`;
  const rows = [
    row("Reference", rec.ref), row("Company", rec.company), row("Business type", d.bizType), row(d.regLabel || "Registration", d.reg), row("VAT", d.vat || "Not registered"),
    row("Address", d.address), row("Trades", d.trades), row("Areas covered", d.areas), row("Mobile", rec.mobile), row("Contractor email", rec.email),
    row("Conflict of interest", d.conflict === "disclose" ? "DISCLOSED: " + (d.conflictText || "") : "None to declare"),
    row("Signed by", `${rec.signer}${d.signPos ? ", " + d.signPos : ""}`), row("Signed at", d.signedAt),
    row("Documents received", (d.received || []).join("\n") || "None"), row("Documents to follow", later.join("\n") || "None"),
    ...((d.na || []).length ? [row("Not applicable", d.na.join("\n"))] : []),
    row("Payment", later.length ? "ON HOLD until the outstanding documents are received" : "Clear: all documents received"),
  ].join("");
  const html = frame("New onboarding application", `<table role="presentation" cellpadding="0" cellspacing="0" width="100%">${rows}</table>
${btn("Review & sign", SITE + "?sign")}<p style="margin:6px 0 14px;color:#7a7d90;font-size:12px">${n} document${n === 1 ? "" : "s"} attached. Reply to this email to reach the contractor.</p>`);
  return { subject, html };
}
function contractorMail(rec: any, test: boolean) {
  const later = rec.outstanding_titles || [], keys = rec.outstanding || [];
  const subject = (test ? "[TEST] " : "") + "Your BBFM onboarding application has been received";
  let inner = p(`Dear ${rec.signer || "Sir or Madam"},`) +
    p("Thank you for submitting your onboarding application to Blue Bridge Facility Management. Your signed agreement is attached for your records. We will email your countersigned copy once BBFM has signed.") +
    `<table role="presentation" cellpadding="0" cellspacing="0" width="100%">${row("Reference", rec.ref)}${row("Company", rec.company)}</table>`;
  if (later.length) {
    const link = SITE + "?docs&ref=" + encodeURIComponent(rec.ref) + "&need=" + keys.map(encodeURIComponent).join(",") + "&co=" + encodeURIComponent(rec.company);
    inner += `<div style="margin:18px 0 4px;padding:14px 16px;background:#faf6ec;border-radius:10px;border:1px solid #efe3c4">
<p style="margin:0 0 8px;font-size:14px"><b>Still to send</b></p><p style="margin:0 0 10px;font-size:14px;line-height:1.55">${later.map(esc).join("<br>")}</p>
<p style="margin:0;font-size:13px;color:#5b5e70">To keep your payments running smoothly, please send these as soon as you can. Payment is released once every document has been received and verified.</p></div>
${btn("Send your outstanding documents", link)}`;
  }
  inner += p("Kind regards,") + p("Blue Bridge Facility Management");
  return { subject, html: frame("Application received", inner) };
}
function docsMail(r: any) {
  const subject = `Outstanding documents: ${r.company || "Subcontractor"}${r.ref ? " (" + r.ref + ")" : ""}`;
  const html = frame("Outstanding documents received", `<table role="presentation" cellpadding="0" cellspacing="0" width="100%">
${row("Reference", r.ref)}${row("Company", r.company || "Not given")}${row("Documents sent", r.titles)}</table>`);
  return { subject, html };
}

/* Each file was uploaded by the page into this application's own folder. */
async function load(ref: string, files: any[]) {
  const out: (Att & { kind: string })[] = []; let total = 0;
  for (const f of files.slice(0, 30)) {
    const path = str(f.path, 300);
    if (!path.startsWith(ref + "/")) continue;
    const { data, error } = await db.storage.from("files").download(path);
    if (error || !data) continue;
    const bytes = new Uint8Array(await data.arrayBuffer()); total += bytes.length;
    if (total > MAX_TOTAL) break;
    out.push({ kind: str(f.kind, 40), name: str(f.name, 150) || "document", mime: str(f.mime, 100) || data.type || "application/octet-stream", bytes });
  }
  return out;
}
const cleanFiles = (a: unknown) => (Array.isArray(a) ? a : []).slice(0, 30).map((f: any) => ({ kind: str(f?.kind, 40), name: str(f?.name, 150), path: str(f?.path, 300), mime: str(f?.mime, 100), size: Number(f?.size) || 0 }));
const cleanList = (a: unknown, n = 12) => (Array.isArray(a) ? a : []).slice(0, n).map((x) => str(x, 200)).filter(Boolean);

/* ---------- actions ---------- */
async function submit(b: any, ip: string) {
  const r = b.rec || {}, test = !!b.test, ref = str(r.ref, 40);
  if (!REF_RE.test(ref)) return json({ error: "bad ref" }, 400);
  const email = str(r.email, 200).toLowerCase(), company = str(r.company, 200);
  if (!company || !EMAIL_RE.test(email)) return json({ error: "missing details" }, 400);
  const d = r.data || {};
  const rec = {
    ref, company, email, signer: str(r.signer, 200), mobile: str(r.mobile, 40), test,
    outstanding: cleanList(r.outstanding).map((x) => x.slice(0, 20)), outstanding_titles: cleanList(r.outstandingTitles),
    files: cleanFiles(r.files), ip,
    data: { bizType: str(d.bizType, 80), regLabel: str(d.regLabel, 80), reg: str(d.reg, 40), vat: str(d.vat, 40), address: str(d.address, 400),
      trades: str(d.trades, 400), areas: str(d.areas, 400), conflict: str(d.conflict, 20), conflictText: str(d.conflictText, 1500),
      signPos: str(d.signPos, 120), signedAt: str(d.signedAt, 120), device: str(d.device, 200), rtwShareCode: str(d.rtwShareCode, 40),
      received: cleanList(d.received), na: cleanList(d.na) },
  };
  const ins = await db.from("applications").insert(rec);
  let cur: any = rec;
  if (ins.error) {
    if (ins.error.code !== "23505") return json({ error: "not stored" }, 500);
    const { data } = await db.from("applications").select("*").eq("ref", ref).maybeSingle();
    if (!data || data.email !== email) return json({ error: "already used" }, 409);
    cur = data;
  }
  const res: Record<string, string> = { stored: "yes", bbfm: cur.bbfm_mailed_at ? "sent" : "off", contractor: cur.contractor_mailed_at ? "sent" : "off" };
  if (res.bbfm === "sent" && res.contractor === "sent") return json(res);
  const m = await ms();
  if (!m?.refresh_enc) return json(res);
  const s = await settings(), atts = await load(ref, cur.files || []);
  let tok = "";
  try { tok = await access(m); } catch (e) { res.why = String((e as Error).message); res.bbfm = res.bbfm === "sent" ? "sent" : "failed"; res.contractor = res.contractor === "sent" ? "sent" : "failed"; return json(res); }
  if (res.bbfm !== "sent") {
    if (!(await allowed("bbfm", ip, s.bbfm_to))) res.bbfm = "busy";
    else try {
      const e = bbfmMail(cur, test, atts.length);
      await send(tok, m, { ...e, to: [s.bbfm_to], cc: str(s.bbfm_cc, 300).split(/[,;\s]+/).filter((x: string) => EMAIL_RE.test(x)), replyTo: email, atts: [...(await logo()), ...atts] });
      await db.from("applications").update({ bbfm_mailed_at: new Date().toISOString() }).eq("ref", ref);
      await logSend("bbfm", ref, s.bbfm_to, ip, true); res.bbfm = "sent";
    } catch (e) { await logSend("bbfm", ref, s.bbfm_to, ip, false, String(e)); res.bbfm = "failed"; res.why = String((e as Error).message); }
  }
  if (res.contractor !== "sent") {
    if (!(await allowed("contractor", ip, email))) res.contractor = "busy";
    else try {
      const e = contractorMail(cur, test), pack = atts.filter((a) => a.kind === "pack");
      await send(tok, m, { ...e, to: [email], replyTo: s.bbfm_to, atts: [...(await logo()), ...pack] });
      await db.from("applications").update({ contractor_mailed_at: new Date().toISOString() }).eq("ref", ref);
      await logSend("contractor", ref, email, ip, true); res.contractor = "sent";
    } catch (e) { await logSend("contractor", ref, email, ip, false, String(e)); res.contractor = "failed"; res.why = String((e as Error).message); }
  }
  return json(res);
}

async function docs(b: any, ip: string) {
  const ref = str(b.ref, 40);
  if (!REF_RE.test(ref)) return json({ error: "bad ref" }, 400);
  const row0 = { ref, company: str(b.company, 200), keys: cleanList(b.keys).map((x) => x.slice(0, 20)), titles: str(b.titles, 1000), files: cleanFiles(b.files), ip };
  const { data: saved, error } = await db.from("later_docs").insert(row0).select("id").single();
  if (error) return json({ error: "not stored" }, 500);
  const { data: app } = await db.from("applications").select("outstanding,outstanding_titles,log").eq("ref", ref).maybeSingle();
  if (app) {
    const left = (app.outstanding || []).filter((k: string) => !row0.keys.includes(k));
    await db.from("applications").update({ outstanding: left, status: left.length ? "Papers to follow" : "All papers in", updated_at: new Date().toISOString(),
      log: [...(app.log || []), { at: new Date().toISOString(), what: "Sent papers: " + row0.titles }] }).eq("ref", ref);
  }
  const m = await ms();
  if (!m?.refresh_enc) return json({ stored: "yes", bbfm: "off" });
  const s = await settings();
  if (!(await allowed("docs", ip, s.bbfm_to))) return json({ stored: "yes", bbfm: "busy" });
  try {
    const tok = await access(m), atts = await load(ref, row0.files), e = docsMail(row0);
    await send(tok, m, { ...e, to: [s.bbfm_to], atts: [...(await logo()), ...atts] });
    await db.from("later_docs").update({ mailed_at: new Date().toISOString() }).eq("id", saved.id);
    await logSend("docs", ref, s.bbfm_to, ip, true);
    return json({ stored: "yes", bbfm: "sent" });
  } catch (e) { await logSend("docs", ref, s.bbfm_to, ip, false, String(e)); return json({ stored: "yes", bbfm: "failed", why: String((e as Error).message) }); }
}

/* ---------- connecting BBFM's mailbox (done once by BBFM's IT at connect.html) ---------- */
async function status() {
  const m = await ms(), s = await settings();
  return json({ app: !!m?.client_id, connected: !!m?.refresh_enc, account: m?.account || "", send_from: m?.send_from || "compliance@bbfm.co.uk", bbfm_to: s.bbfm_to });
}
async function app(b: any) {
  const m = await ms();
  if (m?.refresh_enc) return json({ error: "The mailbox is already connected. To change it, ask for a reset first." }, 409);
  const tenant = str(b.tenant, 80), client_id = str(b.client_id, 80), secret = str(b.secret, 200), send_from = str(b.send_from || "compliance@bbfm.co.uk", 200).toLowerCase();
  const guid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!guid.test(tenant) || !guid.test(client_id)) return json({ error: "The Directory (tenant) ID and the Application (client) ID each look like 8-4-4-4-12 letters and numbers. Copy them from the app's Overview page." }, 400);
  if (secret.length < 20 || guid.test(secret)) return json({ error: "That looks like the secret's ID. Copy the secret's Value instead (it is only shown once, straight after you add it)." }, 400);
  if (!send_from.endsWith("@" + DOMAIN)) return json({ error: `The sending address must be a ${DOMAIN} address.` }, 400);
  await db.from("ms").upsert({ id: 1, tenant, client_id, secret_enc: await seal(secret), send_from, refresh_enc: null, account: null, updated_at: new Date().toISOString() });
  return json({ ok: true });
}
async function start(b: any) {
  const m = await ms();
  if (!m?.client_id) return json({ error: "Save the app details first." }, 400);
  if (m.refresh_enc) return json({ error: "Already connected." }, 409);
  const state = b64(crypto.getRandomValues(new Uint8Array(18))).replace(/[+/=]/g, "x");
  await db.from("ms").update({ state, state_at: new Date().toISOString() }).eq("id", 1);
  const q = new URLSearchParams({ client_id: m.client_id, response_type: "code", redirect_uri: SITE + "connect.html", response_mode: "query", scope: SCOPES, state, prompt: "select_account", login_hint: m.send_from });
  return json({ url: `https://login.microsoftonline.com/${encodeURIComponent(m.tenant)}/oauth2/v2.0/authorize?${q}` });
}
async function finish(b: any) {
  const m = await ms();
  if (!m?.client_id || !m.state || str(b.state, 80) !== m.state || Date.now() - Date.parse(m.state_at) > 15 * 60e3) return json({ error: "That sign-in has expired. Press Sign in with Microsoft again." }, 400);
  await db.from("ms").update({ state: null }).eq("id", 1);
  try {
    const t = await msToken(m, { grant_type: "authorization_code", code: str(b.code, 4000), redirect_uri: SITE + "connect.html" });
    const me = await g(t.access_token, "/me?$select=mail,userPrincipalName");
    const account = String(me.mail || me.userPrincipalName || "").toLowerCase();
    if (!account.endsWith("@" + DOMAIN)) return json({ error: `Sign in with a ${DOMAIN} account (you signed in as ${account || "an unknown account"}).` }, 400);
    const org = await g(t.access_token, "/organization?$select=verifiedDomains");
    const doms = ((org?.value?.[0]?.verifiedDomains) || []).map((x: any) => String(x.name || "").toLowerCase());
    if (!doms.includes(DOMAIN)) return json({ error: `This Microsoft account isn't in BBFM's own Microsoft 365 (${DOMAIN} is not one of its domains).` }, 400);
    if (!t.refresh_token) return json({ error: "Microsoft didn't allow staying signed in. Add offline_access to the app's permissions, grant consent, and try again." }, 400);
    await db.from("ms").update({ refresh_enc: await seal(t.refresh_token), account, connected_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("id", 1);
    return json({ ok: true, account, send_from: m.send_from });
  } catch (e) { return json({ error: String((e as Error).message) }, 400); }
}
async function testMail(ip: string) {
  const m = await ms();
  if (!m?.refresh_enc) return json({ error: "Not connected yet." }, 400);
  if (!(await allowed("test", ip, m.send_from))) return json({ error: "Too many tests. Try again in an hour." }, 429);
  try {
    const tok = await access(m);
    await send(tok, m, { subject: "BBFM onboarding: email connection works", to: [m.send_from], atts: await logo(),
      html: frame("The onboarding email is connected", p(`Onboarding emails will now be sent from ${m.send_from}. BBFM receives every application here, and each contractor receives their signed copy.`)) });
    await logSend("test", "", m.send_from, ip, true);
    return json({ ok: true, to: m.send_from });
  } catch (e) { await logSend("test", "", m.send_from, ip, false, String(e)); return json({ error: String((e as Error).message) }, 400); }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  const len = Number(req.headers.get("content-length") || 0);
  if (len > 300000) return json({ error: "too big" }, 413);
  let b: any = {}; try { b = await req.json(); } catch { return json({ error: "bad request" }, 400); }
  const ip = ipOf(req);
  try {
    switch (b.action) {
      case "submit": return await submit(b, ip);
      case "docs": return await docs(b, ip);
      case "status": return await status();
      case "app": return await app(b);
      case "start": return await start(b);
      case "finish": return await finish(b);
      case "test": return await testMail(ip);
      default: return json({ error: "unknown action" }, 400);
    }
  } catch (e) { return json({ error: "Something went wrong", why: String((e as Error).message).slice(0, 300) }, 500); }
});
