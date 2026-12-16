// Yedek alma, internetsiz açılma ve günlük bildirim.
(function () {
  "use strict";
  const app = window.todoApp, cloud = window.todoSync;
  if (!app) return;
  const el = (tag, props, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
  const button = (textContent, onclick) => el("button", { type: "button", className: "plain", textContent, onclick });

  const box = el("div", { className: "sync tools" });
  const backupRow = el("div", { className: "sync-row" }), pushRow = el("div", { className: "sync-row" });
  box.append(pushRow, backupRow);
  document.head.append(el("style", { textContent: ".tools select { font: inherit; color: var(--fg); background: var(--surface); border: 1px solid var(--line); border-radius: 6px; padding: 4px 6px; }" }));
  const after = document.querySelector(".sync");
  after ? after.after(box) : document.querySelector(".wrap").append(box);

  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const ready = "serviceWorker" in navigator && /^http/.test(location.protocol)
    ? navigator.serviceWorker.register("sw.js").then(() => navigator.serviceWorker.ready).catch(() => null) : Promise.resolve(null);

  // ---------- Yedek ----------
  async function save() {
    const { todos, routines, settings } = app.state;
    const data = JSON.stringify({ uygulama: "yapilacaklar", tarih: new Date().toISOString(), todos, routines, settings }, null, 1);
    const d = new Date(), two = (n) => String(n).padStart(2, "0");
    const name = `yapilacaklar-yedek-${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}.json`;
    const file = new File([data], name, { type: "application/json" });
    if (ios && navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file] }); app.toast("Yedek hazır."); return; }
      catch (e) { if (e.name === "AbortError") return; }
    }
    const url = URL.createObjectURL(file), a = el("a", { href: url, download: name });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    app.toast("Yedek indirildi.");
  }

  // Dosyadan gelen her alan denetlenir: bozuk bir yedek listeyi bozmasın
  const day = (v) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !isNaN(new Date(v)) ? v : null);
  const text = (v) => (typeof v === "string" ? v.trim().slice(0, 200) : "");
  function cleanTodo(t) {
    if (!t || !text(t.text)) return null;
    const out = { id: app.uid(), text: text(t.text), done: t.done === true, due: day(t.due) };
    if (out.done && day(t.doneOn)) out.doneOn = t.doneOn;
    return out;
  }
  function cleanRoutine(r) {
    if (!r || !text(r.text) || !Array.isArray(r.days)) return null;
    const days = [1, 2, 3, 4, 5, 6, 0].filter((d) => r.days.includes(d));
    if (!days.length) return null;
    const log = {};
    for (const [d, n] of Object.entries(r.log || {})) if (day(d) && Number.isFinite(n) && n > 0) log[d] = n;
    const target = Number.isInteger(r.target) && r.target > 0 ? Math.min(99999, r.target) : null;
    return { id: app.uid(), text: text(r.text), days, start: day(r.start), target, unit: typeof r.unit === "string" ? r.unit.slice(0, 20) : "", log };
  }
  // Yalnızca listede olmayanlar eklenir; aynı yedeği iki kez yüklemek bir şeyi çoğaltmaz
  function addMissing(list, incoming, clean, same) {
    let n = 0;
    for (const raw of incoming) {
      const x = clean(raw);
      if (x && !list.some((y) => same(x, y))) { list.push(x); n++; }
    }
    return n;
  }
  // Yedekten sonra bitirilen bir görev, bitmemiş olarak geri gelmesin
  const sameTodo = (x, y) => x.text === y.text && x.due === (y.due || null) && (!x.done || x.doneOn === y.doneOn);
  async function load(file) {
    let j = null;
    try { j = JSON.parse(await file.text()); } catch (e) {}
    if (!j || !Array.isArray(j.todos) || !Array.isArray(j.routines)) { app.toast("Bu dosya bir yedek değil."); return; }
    const s = app.state;
    const n = addMissing(s.todos, j.todos, cleanTodo, sameTodo) +
      addMissing(s.routines, j.routines, cleanRoutine, (x, y) => x.text === y.text);
    if (n) { app.save(); app.refresh(); }
    app.toast(n ? `${n} kayıt geri yüklendi.` : "Yedekteki her şey zaten listende.");
  }
  const picker = el("input", { type: "file", accept: ".json,application/json", hidden: true });
  picker.onchange = () => { const f = picker.files[0]; picker.value = ""; if (f) load(f); };
  backupRow.append(button("Yedek indir", save), button("Yedekten geri yükle", () => picker.click()), picker);

  // ---------- Günlük bildirim ----------
  const KEY = "yapilacaklar.bildirim";
  const savedHour = () => { const n = parseInt(localStorage.getItem(KEY), 10); return n >= 0 && n < 24 ? n : null; };
  const installed = window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  const bytes = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
  const rpc = async (name, body) => cloud.request("/rest/v1/rpc/" + name, { method: "POST", token: await cloud.freshToken(), body });
  const FN = "/functions/v1/bildirim";
  const subscription = async () => { const reg = await ready; return reg && reg.pushManager ? reg.pushManager.getSubscription() : null; };
  const send = (sub, hour) => {
    const k = sub.toJSON();
    return rpc("push_save", { p_endpoint: k.endpoint, p_p256dh: k.keys.p256dh, p_auth: k.keys.auth, p_hour: hour,
      p_tz: Intl.DateTimeFormat().resolvedOptions().timeZone || "Europe/Istanbul" });
  };
  const why = (e) => e.status === 404 ? "Bildirim sunucusu henüz kurulmamış (README'deki Bildirim adımları)."
    : e.status ? `İşlem tamamlanamadı (${e.code || e.status}).` : "Bağlantı kurulamadı. Tekrar dene.";

  async function turnOn(hour) {
    if (await Notification.requestPermission() !== "granted") { app.toast("Bildirim izni kapalı. Cihazın ayarlarından izin ver."); return; }
    const reg = await ready;
    if (!reg || !reg.pushManager) { app.toast("Bu tarayıcı bildirim alamıyor."); return; }
    const { key } = await cloud.request(FN);
    let sub = await reg.pushManager.getSubscription();
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(key) });
    await send(sub, hour);
    localStorage.setItem(KEY, String(hour));
    app.toast("Bildirim açıldı.");
  }
  async function turnOff() {
    const sub = await subscription();
    if (sub) { await rpc("push_remove", { p_endpoint: sub.endpoint }); await sub.unsubscribe(); }
    localStorage.removeItem(KEY);
    app.toast("Bildirim kapatıldı.");
  }
  async function test() {
    const sub = await subscription();
    if (!sub) throw Object.assign(new Error("no subscription"), { status: 410, code: "bildirimi kapatıp yeniden aç" });
    await rpc("push_test", { p_endpoint: sub.endpoint });
    const r = await cloud.request(FN, { method: "POST", body: {} });
    app.toast(r && r.sent ? "Deneme bildirimi gönderildi." : "Gönderilemedi. Bildirimi kapatıp yeniden aç.");
  }

  function drawPush() {
    pushRow.replaceChildren();
    if (!cloud || !cloud.signedIn()) { pushRow.hidden = true; return; }
    pushRow.hidden = false;
    if (ios && !installed) { pushRow.append("Günlük bildirim için siteyi ana ekrana ekleyip oradan aç."); return; }
    if (!("PushManager" in window && "Notification" in window && "serviceWorker" in navigator)) { pushRow.hidden = true; return; }
    const on = savedHour() !== null;
    const hour = el("select", { id: "pushHour" });
    for (let h = 0; h < 24; h++) hour.append(el("option", { value: String(h), textContent: String(h).padStart(2, "0") + ":00" }));
    hour.value = String(on ? savedHour() : 18);
    const run = (fn) => async () => {
      pushRow.querySelectorAll("button, select").forEach((b) => { b.disabled = true; });
      try { await fn(); } catch (e) { app.toast(why(e)); }
      drawPush();
    };
    pushRow.append(el("label", { htmlFor: "pushHour", textContent: "Kalan işleri her gün bildir:" }), hour);
    if (on) {
      hour.onchange = run(async () => {
        const h = Number(hour.value), sub = await subscription();
        if (!sub) return turnOn(h);
        await send(sub, h); localStorage.setItem(KEY, String(h)); app.toast("Saat değişti.");
      });
      pushRow.append(button("Dene", run(test)), button("Kapat", run(turnOff)));
    } else pushRow.append(button("Aç", run(() => turnOn(Number(hour.value)))));
  }
  document.addEventListener("oturum-degisti", drawPush);
  // Çıkış yapınca bu cihaza artık liste gönderilmesin: iptal edilen aboneliği sunucu ilk denemede siler
  document.addEventListener("cikis-yapildi", async () => {
    localStorage.removeItem(KEY);
    const sub = await subscription(); if (sub) sub.unsubscribe().catch(() => {});
  });
  drawPush();
})();
