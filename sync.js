// Cihazlar arası eşitleme (Supabase).
// Her görev ve rutin veritabanında ayrı bir satırdır. Her cihaz, en son gördüğü ortak hali
// (state.sync.base) saklar; böylece iki cihazda ayrı ayrı yapılan değişiklikler birleştirilebilir.
(function () {
  "use strict";
  // Bu iki değer herkese açıktır. Listeyi koruyan, giriş ve veritabanındaki erişim kurallarıdır (supabase.sql).
  const URL_BASE = "https://fgznmpebtxgoglruzufx.supabase.co";
  const API_KEY = "sb_publishable_uyVsjyqs_P5bxk2zgIGnUg_ZT2QV98c";
  const SESSION_KEY = "yapilacaklar.oturum";
  const PAGE = 1000;

  const app = window.todoApp;
  if (!app) return;

  // ---------- Birleştirme ----------
  const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
  // Anahtar sırasından bağımsız metin (veritabanı sırayı değiştirebiliyor)
  function canon(v) {
    if (Array.isArray(v)) return "[" + v.map(canon).join(",") + "]";
    if (isObj(v)) return "{" + Object.keys(v).filter((k) => v[k] !== undefined).sort().map((k) => JSON.stringify(k) + ":" + canon(v[k])).join(",") + "}";
    return v === undefined ? "null" : JSON.stringify(v);
  }
  const same = (a, b) => (a === undefined || b === undefined ? a === b : canon(a) === canon(b));

  // Üç yönlü birleştirme: yalnızca bir tarafta değişen alan korunur
  function merge3(base, local, remote) {
    const out = {}, b = base || {};
    const counted = local.target || remote.target;
    for (const k of new Set([...Object.keys(local), ...Object.keys(remote)])) {
      const v = k === "log"
        ? mergeLog(b.log || {}, local.log || {}, remote.log || {}, counted)
        : pick(b[k], local[k], remote[k], !!base);
      if (v !== undefined) out[k] = v;
    }
    return out;
  }
  function pick(b, l, r, hasBase) {
    if (same(l, r) || same(l, b)) return r;
    if (same(r, b)) return l;
    return hasBase ? l : r;
  }
  function mergeLog(b, l, r, counted) {
    const out = {};
    for (const d of new Set([...Object.keys(l), ...Object.keys(r)])) {
      const bv = b[d] || 0, lv = l[d] || 0, rv = r[d] || 0;
      let v;
      if (lv === rv || lv === bv) v = rv;
      else if (rv === bv) v = lv;
      else v = counted && b[d] !== undefined ? lv + rv - bv : Math.max(lv, rv); // iki cihazda da sayılmışsa topla
      if (v > 0) out[d] = v;
    }
    return out;
  }

  // Ortak hal, ekrandaki canlı nesnelerle aynı nesneyi paylaşmamalı
  const clone = (v) => JSON.parse(JSON.stringify(v));

  // Uygulamanın listesi <-> tek tek kayıtlar
  function toItems(state) {
    const items = new Map();
    const add = (kind) => (x, pos) => items.set(x.id, { kind, data: { ...x, pos } });
    state.todos.forEach(add("todo"));
    state.routines.forEach(add("routine"));
    items.set("settings", { kind: "settings", data: { dayStart: state.settings.dayStart } });
    return items;
  }
  function fromItems(items, state) {
    const arrays = { todo: [], routine: [] };
    for (const [id, it] of items) {
      if (it.kind === "settings") { if (Number.isInteger(it.data.dayStart)) state.settings.dayStart = it.data.dayStart; }
      else if (arrays[it.kind]) arrays[it.kind].push({ ...it.data, id });
    }
    const order = (a, b) => (a.pos || 0) - (b.pos || 0) || (a.id < b.id ? -1 : 1);
    const strip = ({ pos, ...x }) => x;
    state.todos = arrays.todo.sort(order).map(strip);
    state.routines = arrays.routine.sort(order).map((r) => ({ ...strip(r), log: r.log || {}, days: r.days || [] }));
  }
  const untouchedSample = (it) => it.kind !== "settings" && /^Örnek: /.test(it.data.text || "") &&
    !it.data.done && !Object.keys(it.data.log || {}).length;

  // Uzaktaki satırları yerel listeyle birleştirir, gönderilmesi gerekenleri döndürür
  function reconcile(state, rows) {
    const base = state.sync.base, local = toItems(state), merged = new Map(local);
    const first = !Object.keys(base).length;
    const newBase = {};
    if (first && rows.some((r) => !r.deleted && r.kind !== "settings")) {
      for (const [id, it] of local) if (untouchedSample(it)) merged.delete(id);
    }
    for (const r of rows) {
      const l = local.get(r.id), b = base[r.id];
      if (r.deleted) {
        // Başka cihazda silinmiş: burada sonradan değiştirilmediyse burada da sil
        // (yalnızca sırası kaymışsa değişmiş sayılmaz)
        if (l && b && !same({ ...l.data, pos: 0 }, { ...b, pos: 0 })) continue;
        merged.delete(r.id);
        continue;
      }
      newBase[r.id] = clone(r.data);
      if (l) merged.set(r.id, { kind: r.kind, data: merge3(b, l.data, r.data) });
      else if (!b) merged.set(r.id, { kind: r.kind, data: r.data });
      // l yok ama b var: burada silinmiş, aşağıda silindi olarak gönderilir
    }
    fromItems(merged, state);
    state.sync.base = newBase;
    app.tidy(state);
    return pending(state);
  }
  function pending(state) {
    const base = state.sync.base, now = toItems(state), out = [];
    for (const [id, it] of now) if (!same(it.data, base[id])) out.push({ id, kind: it.kind, data: clone(it.data), deleted: false });
    for (const id in base) if (!now.has(id)) out.push({ id, kind: "todo", data: {}, deleted: true });
    return out;
  }

  // ---------- Oturum ----------
  let session = null;
  const readSession = () => { try { return JSON.parse(localStorage.getItem(SESSION_KEY)); } catch (e) { return null; } };
  function writeSession(s) {
    session = s;
    try { s ? localStorage.setItem(SESSION_KEY, JSON.stringify(s)) : localStorage.removeItem(SESSION_KEY); } catch (e) {}
  }
  const toSession = (j) => ({
    access: j.access_token, refresh: j.refresh_token, expires: Date.now() + (j.expires_in || 3600) * 1000,
    user: j.user.id, email: j.user.email,
  });

  async function request(path, { method = "GET", body, token, headers = {} } = {}) {
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 15000);
    try {
      const res = await fetch(URL_BASE + path, {
        method, signal: ctl.signal, cache: "no-store",
        headers: { apikey: API_KEY, "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}), ...headers },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const text = await res.text();
      let json = null; try { json = text ? JSON.parse(text) : null; } catch (e) {}
      if (!res.ok) throw Object.assign(new Error("HTTP " + res.status), { status: res.status, code: json && (json.error_code || json.code) });
      return json;
    } finally { clearTimeout(timer); }
  }

  // Aynı anda açık iki sekme aynı yenileme anahtarını harcamasın
  const locked = (fn) => (navigator.locks ? navigator.locks.request("yapilacaklar-oturum", fn) : fn());
  const freshToken = () => locked(async () => {
    session = readSession();
    if (!session) return null;
    if (session.expires - Date.now() > 60000) return session.access;
    try {
      writeSession(toSession(await request("/auth/v1/token?grant_type=refresh_token", { method: "POST", body: { refresh_token: session.refresh } })));
    } catch (e) {
      if (e.status >= 400 && e.status < 500 && e.status !== 429) { writeSession(null); throw Object.assign(e, { signedOut: true }); }
      throw e;
    }
    return session.access;
  });

  // ---------- Eşitleme ----------
  let running = false, again = false, timer = 0;
  const schedule = (ms) => { clearTimeout(timer); timer = setTimeout(sync, ms); };

  async function pull(token) {
    const rows = [];
    for (let from = 0; ; from += PAGE) {
      const part = await request(`/rest/v1/items?select=id,kind,data,deleted&order=id&limit=${PAGE}&offset=${from}`, { token });
      rows.push(...part);
      if (part.length < PAGE) return rows;
    }
  }

  async function sync() {
    clearTimeout(timer);
    if (running) { again = true; return; }
    if (!readSession()) return;
    if (app.busy()) { schedule(3000); return; }
    running = true;
    try {
      const token = await freshToken();
      if (!token) return;
      const rows = await pull(token);
      if (!session) return; // bu sırada çıkış yapıldı
      // Kullanıcı yazarken ya da sürüklerken listeyi altından değiştirme
      if (app.busy()) { again = true; return; }

      const state = app.state;
      if (!state.sync || state.sync.user !== session.user) state.sync = { user: session.user, base: {} };
      // Birleştirmeyi bir kopyada yap. Ekrandaki düğmeler listedeki nesnelere bağlıdır:
      // nesneler ancak ekran da yeniden çizilecekse değiştirilebilir, yoksa dokunuşlar kaybolur.
      const next = { todos: state.todos, routines: state.routines, settings: { ...state.settings }, sync: state.sync };
      const out = reconcile(next, rows);
      const changed = canon([next.todos, next.routines, next.settings]) !== canon([state.todos, state.routines, state.settings]);
      if (changed) Object.assign(state, next);
      app.store();
      if (changed) app.refresh();

      if (out.length) {
        await request("/rest/v1/items?on_conflict=user_id,id", {
          method: "POST", token, body: out, headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
        });
        for (const o of out) { if (o.deleted) delete state.sync.base[o.id]; else state.sync.base[o.id] = o.data; }
        app.store();
      }
      setStatus("ok");
    } catch (e) {
      if (e.signedOut) { drawPanel("Oturumun sona erdi. Eşitleme için yeniden giriş yap."); }
      else setStatus(e.status ? "error" : "offline", e);
    } finally {
      running = false;
      if (again) { again = false; schedule(1500); }
    }
  }

  // ---------- Arayüz ----------
  const panel = document.createElement("section");
  panel.className = "sync"; panel.setAttribute("aria-label", "Cihazlar arası eşitleme");
  const css = document.createElement("style");
  css.textContent = `
.sync { font-size: 0.85rem; color: var(--muted); display: flex; flex-direction: column; gap: 10px; align-items: center; text-align: center; }
.sync-row { display: flex; gap: 6px 12px; flex-wrap: wrap; justify-content: center; align-items: center; }
.sync-row span { min-width: 0; overflow-wrap: anywhere; }
.sync form { width: 100%; max-width: 360px; display: flex; flex-direction: column; gap: 10px; text-align: left;
  background: var(--surface); border: 1px solid var(--line); border-radius: 12px; padding: 16px; color: var(--fg); }
.sync label { display: flex; flex-direction: column; gap: 4px; }
.sync input { font: inherit; font-size: 16px; color: var(--fg); background: var(--bg); border: 1px solid var(--line); border-radius: 8px; padding: 9px 12px; width: 100%; }
.sync form .btn-primary { min-height: 42px; }
.sync .plain { background: none; border: 0; color: var(--accent); font-weight: 600; padding: 6px; }
.sync [role="alert"] { color: var(--danger); }`;
  document.head.appendChild(css);
  document.querySelector(".day-start").before(panel);

  const el = (tag, props, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
  let statusEl = null;

  function setStatus(kind, err) {
    if (!statusEl) return;
    const time = new Intl.DateTimeFormat("tr-TR", { hour: "2-digit", minute: "2-digit" }).format(new Date());
    statusEl.textContent =
      kind === "ok" ? `Eşitlendi, ${time}` :
      kind === "offline" ? "Bağlantı yok. Değişikliklerin bu cihazda duruyor, bağlanınca gönderilecek." :
      kind === "error" ? `Eşitlenemedi (${(err && (err.code || err.status)) || "hata"}). Değişikliklerin bu cihazda duruyor.` :
      "Eşitleniyor…";
  }

  function drawPanel(message) {
    session = readSession(); statusEl = null; panel.replaceChildren();
    document.dispatchEvent(new Event("oturum-degisti"));
    if (session) {
      statusEl = el("span", {}); statusEl.setAttribute("role", "status");
      panel.append(
        el("div", { className: "sync-row" }, statusEl),
        el("div", { className: "sync-row" },
          el("span", { textContent: session.email }),
          el("button", { type: "button", className: "plain", textContent: "Şimdi eşitle", onclick: () => { setStatus("busy"); sync(); } }),
          el("button", { type: "button", className: "plain", textContent: "Widget bağla", onclick: drawWidgetForm }),
          el("button", { type: "button", className: "plain", textContent: "Şifre değiştir", onclick: () => drawPasswordForm() }),
          el("button", { type: "button", className: "plain", textContent: "Çıkış yap", onclick: signOut })));
      setStatus("busy");
    } else {
      panel.append(el("div", { className: "sync-row" },
        el("span", { textContent: message || "Listeni telefonunda ve bilgisayarında aynı tut." }),
        el("button", { type: "button", className: "plain", textContent: "Giriş yap veya hesap oluştur", onclick: drawForm })));
    }
  }

  const ERRORS = {
    invalid_credentials: "E-posta veya şifre yanlış. Hesabın yoksa önce \"Hesap oluştur\"a bas.",
    email_not_confirmed: "Önce e-postana gelen onay bağlantısını aç, sonra giriş yap.",
    user_already_exists: "Bu e-postayla bir hesap var. \"Giriş yap\"a bas.",
    weak_password: "Şifre çok zayıf. Daha uzun bir şifre seç.",
    over_email_send_rate_limit: "Çok fazla e-posta istendi. Bir saat kadar sonra tekrar dene.",
    email_address_invalid: "Bu e-posta adresi kabul edilmedi. Yazımını kontrol et.",
    signup_disabled: "Yeni hesap açma kapalı.",
    same_password: "Yeni şifre eskisiyle aynı olamaz.",
    reauthentication_needed: "Önce çıkış yap, sonra \"Şifremi unuttum\"u kullan.",
    current_password_required: "Önce çıkış yap, sonra \"Şifremi unuttum\"u kullan.",
    email_address_not_authorized: "Bu adrese e-posta gönderilemiyor. Hesabı, uygulamanın sahibi eklemeli.",
  };

  function drawForm() {
    const email = el("input", { type: "email", id: "syncEmail", name: "email", autocomplete: "username", required: true });
    const pass = el("input", { type: "password", id: "syncPass", name: "password", autocomplete: "current-password", required: true, minLength: 8 });
    const note = el("div", { id: "syncNote" });
    const say = (text, isError) => { note.setAttribute("role", isError ? "alert" : "status"); note.textContent = text; };
    const login = el("button", { type: "submit", className: "btn-primary", textContent: "Giriş yap" });
    const create = el("button", { type: "button", className: "plain", textContent: "Hesap oluştur" });
    const forgot = el("button", { type: "button", className: "plain", textContent: "Şifremi unuttum" });
    const form = el("form", {}, el("label", {}, "E-posta", email), el("label", {}, "Şifre (en az 8 karakter)", pass), login, create, forgot, note);
    forgot.onclick = async () => {
      if (!email.reportValidity()) return;
      forgot.disabled = true; say("Gönderiliyor…");
      try {
        await request("/auth/v1/recover?redirect_to=" + encodeURIComponent(location.origin + location.pathname), { method: "POST", body: { email: email.value.trim() } });
        say("Bu adresle bir hesap varsa şifre yenileme bağlantısı gönderildi. Bağlantıyı açıp yeni şifreni yaz.");
      } catch (e) { say(!e.status ? "Bağlantı kurulamadı. İnternetini kontrol edip tekrar dene." : ERRORS[e.code] || `İşlem tamamlanamadı (${e.code || e.status}).`, true); }
      forgot.disabled = false;
    };

    const run = async (signup) => {
      if (!form.reportValidity()) return;
      login.disabled = create.disabled = true; say(signup ? "Hesap oluşturuluyor…" : "Giriş yapılıyor…");
      try {
        const back = encodeURIComponent(location.origin + location.pathname);
        const j = await request(signup ? "/auth/v1/signup?redirect_to=" + back : "/auth/v1/token?grant_type=password",
          { method: "POST", body: { email: email.value.trim(), password: pass.value } });
        if (j && j.access_token) { writeSession(toSession(j)); drawPanel(); sync(); return; }
        pass.value = "";
        say("E-postana bir onay bağlantısı gönderildi. Onu açtıktan sonra buradan giriş yap. Gelmediyse spam klasörüne bak.");
      } catch (e) {
        say(!e.status ? "Bağlantı kurulamadı. İnternetini kontrol edip tekrar dene." : ERRORS[e.code] || `İşlem tamamlanamadı (${e.code || e.status}).`, true);
      }
      login.disabled = create.disabled = false;
    };
    form.onsubmit = (e) => { e.preventDefault(); run(false); };
    create.onclick = () => run(true);
    panel.replaceChildren(form); email.focus();
  }

  // Yeni şifre: giriş yapmışken ya da e-postadaki yenileme bağlantısıyla (recovery = bağlantının anahtarı)
  function drawPasswordForm(recovery) {
    const pass = el("input", { type: "password", id: "newPass", autocomplete: "new-password", required: true, minLength: 8 });
    const note = el("div", { id: "passNote" });
    const say = (text, isError) => { note.setAttribute("role", isError ? "alert" : "status"); note.textContent = text; };
    const ok = el("button", { type: "submit", className: "btn-primary", textContent: "Şifreyi kaydet" });
    const close = el("button", { type: "button", className: "plain", textContent: "Vazgeç", onclick: () => { drawPanel(); sync(); } });
    const form = el("form", {}, el("label", {}, "Yeni şifre (en az 8 karakter)", pass), ok, close, note);
    form.onsubmit = async (e) => {
      e.preventDefault(); ok.disabled = true; say("Kaydediliyor…");
      try {
        await request("/auth/v1/user", { method: "PUT", token: recovery || await freshToken(), body: { password: pass.value } });
        if (recovery) { drawPanel("Şifren değişti. Yeni şifrenle giriş yap."); sync(); }
        else { pass.value = ""; say("Şifren değişti."); close.textContent = "Kapat"; }
      } catch (err) {
        say(!err.status ? "Bağlantı kurulamadı. İnternetini kontrol edip tekrar dene." : recovery && err.status < 404 && !ERRORS[err.code] ? "Bağlantının süresi dolmuş. \"Şifremi unuttum\"dan yenisini iste." :
          ERRORS[err.code] || `İşlem tamamlanamadı (${err.code || err.status}).`, true);
      }
      ok.disabled = false;
    };
    statusEl = null; panel.replaceChildren(form); pass.focus();
  }

  // Widget'ta görünen kodu onaylama (widget.sql)
  function drawWidgetForm() {
    const code = el("input", { type: "text", id: "widgetCode", autocomplete: "off", required: true, maxLength: 9, placeholder: "ABC 234" });
    code.setAttribute("autocapitalize", "characters"); code.spellcheck = false;
    const note = el("div", { id: "widgetNote" });
    const say = (text, isError) => { note.setAttribute("role", isError ? "alert" : "status"); note.textContent = text; };
    const add = el("button", { type: "submit", className: "btn-primary", textContent: "Bağla" });
    const remove = el("button", { type: "button", className: "plain", hidden: true });
    const close = el("button", { type: "button", className: "plain", textContent: "Kapat", onclick: () => { drawPanel(); sync(); } });
    const form = el("form", {}, el("label", {}, "Widget'ta yazan kod", code), add, note, remove, close);
    const fail = (e) => say(!e.status && !e.signedOut ? "Bağlantı kurulamadı. İnternetini kontrol edip tekrar dene." :
      e.signedOut || e.status === 401 ? "Oturumun sona erdi. Yeniden giriş yap." :
      e.status === 404 ? "Widget desteği veritabanında kurulu değil. widget.sql dosyasını Supabase'de çalıştır." :
      `İşlem tamamlanamadı (${e.code || e.status}).`, true);
    const call = async (path, options = {}) => request(path, { ...options, token: await freshToken() });
    const count = async () => {
      const n = (await call("/rest/v1/widget_links?select=id")).length;
      remove.hidden = !n; remove.textContent = `Bağlı widget'ları kaldır (${n})`;
    };
    form.onsubmit = async (e) => {
      e.preventDefault(); add.disabled = true; say("Bağlanıyor…");
      try {
        if (await call("/rest/v1/rpc/widget_approve", { method: "POST", body: { p_code: code.value } })) {
          code.value = ""; say("Bağlandı. Liste birazdan widget'ta görünür."); await count();
        } else say("Kod yanlış ya da süresi dolmuş. Widget'ta şu an yazan kodu gir.", true);
      } catch (err) { fail(err); }
      add.disabled = false;
    };
    remove.onclick = async () => {
      if (!confirm("Bütün widget'ların listeye erişimi kaldırılsın mı? Sonra yeniden bağlayabilirsin.")) return;
      try { await call("/rest/v1/widget_links?id=not.is.null", { method: "DELETE" }); await count(); say("Widget'lar kaldırıldı."); } catch (err) { fail(err); }
    };
    statusEl = null; panel.replaceChildren(form); code.focus(); count().catch(fail);
  }

  async function signOut() {
    const s = readSession();
    writeSession(null); clearTimeout(timer);
    document.dispatchEvent(new Event("cikis-yapildi"));
    drawPanel("Çıkış yapıldı. Listen bu cihazda duruyor.");
    if (s) request("/auth/v1/logout?scope=local", { method: "POST", token: s.access }).catch(() => {});
  }

  // Onay e-postasından dönüş: adres çubuğundaki anahtarları hemen temizle
  let welcome = "", recovery = null;
  if (/access_token=|error_description=/.test(location.hash)) {
    welcome = /access_token=/.test(location.hash) ? "E-postan onaylandı. Şimdi giriş yapabilirsin." : "Onay bağlantısı geçersiz ya da süresi dolmuş.";
    const hash = new URLSearchParams(location.hash.slice(1));
    if (hash.get("type") === "recovery") recovery = hash.get("access_token");
    history.replaceState(null, "", location.pathname + location.search);
  }

  // araclar.js bunları kullanır
  window.todoSync = { request, freshToken, signedIn: () => !!readSession() };

  drawPanel(welcome);
  if (recovery) drawPasswordForm(recovery);
  sync();
  document.addEventListener("liste-kaydedildi", () => { if (session) schedule(800); });
  document.addEventListener("visibilitychange", () => { if (readSession()) document.hidden ? sync() : schedule(100); });
  window.addEventListener("online", () => schedule(100));
  setInterval(() => { if (!document.hidden) sync(); }, 30000);
})();
