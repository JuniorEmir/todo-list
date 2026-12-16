// Supabase > Edge Functions > "bildirim" (kurulumda "Verify JWT" kapalı olmalı).
// Herkes çağırabilir ama yalnızca saati gelmiş bildirimleri gönderir ve liste hakkında bir şey döndürmez.
// Bildirim içeriği cihazın anahtarıyla şifrelenir (RFC 8291); aradaki bildirim servisi okuyamaz.
const SITE = "https://junioremir.github.io/todo-list/";
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "apikey, authorization, content-type", "Access-Control-Allow-Methods": "GET, POST, OPTIONS" };
const env = (k) => (globalThis.Deno ? Deno.env.get(k) : globalThis.process.env[k]);
const utf8 = (s) => new TextEncoder().encode(s);
const b64 = (b) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64 = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const join = (...parts) => new Uint8Array(parts.flatMap((p) => [...new Uint8Array(p)]));
const EC = { name: "ECDSA", namedCurve: "P-256" }, DH = { name: "ECDH", namedCurve: "P-256" };

// Supabase'in işleve kendiliğinden verdiği sunucu anahtarı (yeni ya da eski biçim)
function serverKey() {
  try {
    const all = JSON.parse(env("SUPABASE_SECRET_KEYS") || "{}"), k = all.default || Object.values(all)[0];
    if (typeof k === "string") return k;
  } catch (e) {}
  return env("SUPABASE_SERVICE_ROLE_KEY");
}
async function db(path, options = {}) {
  const key = serverKey();
  const r = await fetch(env("SUPABASE_URL") + "/rest/v1/" + path, {
    ...options, headers: { apikey: key, ...(key.startsWith("eyJ") ? { Authorization: "Bearer " + key } : {}), "Content-Type": "application/json", ...options.headers },
  });
  if (!r.ok) throw new Error("db " + r.status + " " + (await r.text()).slice(0, 200));
  const text = await r.text();
  return text ? JSON.parse(text) : null;
}

async function keys() {
  const read = async () => (await db("push_keys?select=public_key,private_key"))[0];
  let k = await read();
  if (!k) {
    const pair = await crypto.subtle.generateKey(EC, true, ["sign", "verify"]);
    await db("push_keys?on_conflict=id", { method: "POST", headers: { Prefer: "resolution=ignore-duplicates" }, body: JSON.stringify({
      id: 1, public_key: b64(await crypto.subtle.exportKey("raw", pair.publicKey)), private_key: await crypto.subtle.exportKey("jwk", pair.privateKey) }) });
    k = await read();
  }
  return k;
}

async function vapid(endpoint, k) {
  const part = (o) => b64(utf8(JSON.stringify(o)));
  const head = part({ typ: "JWT", alg: "ES256" }) + "." + part({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: SITE });
  const { kty, crv, x, y, d } = k.private_key;
  const key = await crypto.subtle.importKey("jwk", { kty, crv, x, y, d }, EC, false, ["sign"]);
  const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, utf8(head));
  return `vapid t=${head}.${b64(sig)}, k=${k.public_key}`;
}

async function hkdf(secret, salt, info, length) {
  const key = await crypto.subtle.importKey("raw", secret, "HKDF", false, ["deriveBits"]);
  return crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, length * 8);
}
async function encrypt(text, p256dh, auth, pair, salt) {
  pair = pair || await crypto.subtle.generateKey(DH, true, ["deriveBits"]);
  salt = salt || crypto.getRandomValues(new Uint8Array(16));
  const ours = await crypto.subtle.exportKey("raw", pair.publicKey), theirs = unb64(p256dh);
  const shared = await crypto.subtle.deriveBits({ name: "ECDH", public: await crypto.subtle.importKey("raw", theirs, DH, false, []) }, pair.privateKey, 256);
  const ikm = await hkdf(shared, unb64(auth), join(utf8("WebPush: info\0"), theirs, ours), 32);
  const cek = await crypto.subtle.importKey("raw", await hkdf(ikm, salt, utf8("Content-Encoding: aes128gcm\0"), 16), "AES-GCM", false, ["encrypt"]);
  const nonce = await hkdf(ikm, salt, utf8("Content-Encoding: nonce\0"), 12);
  const body = await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, cek, join(utf8(text), [2]));
  return join(salt, [0, 0, 16, 0], [65], ours, body);
}

function message(items) {
  if (!items.length) return { title: "Bugün hepsi bitti", body: "Listende bugünden kalan iş yok." };
  const names = items.slice(0, 5).map((t) => (t.length > 60 ? t.slice(0, 59) + "…" : t));
  return { title: `Bugün ${items.length} iş kaldı`, body: names.join(", ") + (items.length > 5 ? ` ve ${items.length - 5} iş daha` : "") };
}

async function push(row, k) {
  const body = await encrypt(JSON.stringify(message(row.items)), row.p256dh, row.auth);
  for (let i = 0; i < 2; i++) {
    const r = await fetch(row.endpoint, { method: "POST", redirect: "manual", body, signal: AbortSignal.timeout(10000),
      headers: { Authorization: await vapid(row.endpoint, k), "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream", TTL: "14400", Urgency: "high" } }).catch(() => null);
    if (r && r.ok) return true;
    if (r && (r.status === 404 || r.status === 410)) { // cihaz aboneliği iptal etmiş
      await db("push_subs?endpoint=eq." + encodeURIComponent(row.endpoint), { method: "DELETE" });
      return false;
    }
    if (r) console.error("push", new URL(row.endpoint).host, r.status, (await r.text()).slice(0, 200));
    if (r && r.status < 500 && r.status !== 429) return false;
  }
  return false;
}

async function handle(req) {
  const reply = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...CORS, "Content-Type": "application/json" } });
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  try {
    const k = await keys();
    if (req.method === "GET") return reply({ key: k.public_key });
    const rows = await db("rpc/push_claim", { method: "POST", body: "{}" });
    const done = await Promise.allSettled(rows.filter((r) => r.test || r.items.length).map((r) => push(r, k)));
    return reply({ sent: done.filter((d) => d.value === true).length });
  } catch (e) {
    console.error(e);
    return reply({ error: "server" }, 500);
  }
}
if (globalThis.Deno) Deno.serve(handle);
export { handle, encrypt };
