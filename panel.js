/* Tunç VIP Transfer – yönetici ve B2B paneli (bağımlılıksız, Supabase REST/Auth API'leri) */
"use strict";
const C = PANEL_CONFIG;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const eur = n => new Intl.NumberFormat("tr-TR", { style: "currency", currency: "EUR", maximumFractionDigits: 0 }).format(n || 0);
const money = (n, cur) => new Intl.NumberFormat("tr-TR", { style: "currency", currency: cur, maximumFractionDigits: 0 }).format(n || 0);
const dateTR = d => d ? new Date(d + (d.length === 10 ? "T12:00" : "")).toLocaleDateString("tr-TR") : "";
const dtTR = d => d ? new Date(d).toLocaleString("tr-TR", { dateStyle: "short", timeStyle: "short" }) : "";
const fold = s => String(s || "").toLocaleLowerCase("tr").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ı/g, "i");
function toast(msg, bad) { const t = $("#toast"); t.textContent = msg; t.className = "toast" + (bad ? " bad" : ""); t.hidden = false; clearTimeout(toast.h); toast.h = setTimeout(() => t.hidden = true, bad ? 6000 : 3000); }
const photoUrl = p => /^https?:/.test(p) ? p : C.SITE + "/" + p.replace(/^\//, "");

/* ================= OTURUM ================= */
const SES_KEY = "tvp_ses";
let ses = null, me = null;
try { ses = JSON.parse(localStorage.getItem(SES_KEY) || "null"); } catch { ses = null; }
const saveSes = s => { ses = s; s ? localStorage.setItem(SES_KEY, JSON.stringify(s)) : localStorage.removeItem(SES_KEY); };
const sesFrom = d => ({ access_token: d.access_token, refresh_token: d.refresh_token, expires_at: d.expires_at || Math.floor(Date.now() / 1000) + (d.expires_in || 3600), uid: d.user && d.user.id });

async function authPost(path, body) {
  const r = await fetch(C.SUPABASE_URL + "/auth/v1/" + path, { method: "POST", headers: { apikey: C.SUPABASE_KEY, "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(d.error_description || d.msg || d.message || "Hata"), { code: d.error_code || d.error, status: r.status });
  return d;
}
let refreshing = null;
async function token() {
  if (!ses) throw new Error("Oturum yok");
  if (Date.now() / 1000 > ses.expires_at - 60) {
    refreshing = refreshing || authPost("token?grant_type=refresh_token", { refresh_token: ses.refresh_token })
      .then(d => saveSes(sesFrom(d))).finally(() => refreshing = null);
    try { await refreshing; } catch (e) { logout(true); throw e; }
  }
  return ses.access_token;
}
async function api(path, { method = "GET", body, headers = {}, raw } = {}) {
  const r = await fetch(C.SUPABASE_URL + path, {
    method,
    headers: { apikey: C.SUPABASE_KEY, Authorization: "Bearer " + await token(), ...(raw || body === undefined ? {} : { "Content-Type": "application/json" }), ...headers }, // gövdesiz istekte JSON başlığı yok (Storage DELETE 400 verir)
    body: raw ? body : body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (r.status === 401) { logout(true); throw new Error("Oturum süresi doldu"); }
  const txt = await r.text(); let d = null; try { d = txt ? JSON.parse(txt) : null; } catch { d = txt; }
  if (!r.ok) throw new Error((d && (d.error || d.message || d.msg)) || ("Hata " + r.status));
  return d;
}
const rest = (path, o) => api("/rest/v1/" + path, o);
const fn = (name, body) => api("/functions/v1/" + name, { method: "POST", body });

async function login(username, password) {
  const u = username.trim().toLowerCase();
  const d = await authPost("token?grant_type=password", { email: u.includes("@") ? u : `${u}@${C.USER_DOMAIN}`, password });
  saveSes(sesFrom(d));
}
async function logout(expired) {
  if (ses && !expired) { try { await fetch(C.SUPABASE_URL + "/auth/v1/logout", { method: "POST", headers: { apikey: C.SUPABASE_KEY, Authorization: "Bearer " + ses.access_token } }); } catch {} }
  saveSes(null); me = null; show();
  if (expired) $("#lgErr").textContent = "Oturum süresi doldu, lütfen tekrar giriş yapın.";
}

/* ================= ORTAK VERİ ================= */
let SETTINGS = null, KUR = null, VERI = null;
const loadSettings = async () => (SETTINGS = (await rest("settings?select=data,updated_at&id=eq.1"))[0]);
async function loadKur() {
  if (KUR) return KUR;
  try { const r = await fetch(C.KUR_URL,{ cache: "no-cache" }); KUR = r.ok ? await r.json() : null; } catch { KUR = null; }
  return KUR;
}
function loadVeri() {
  if (VERI) return VERI;
  return (VERI = new Promise((ok, no) => {
    const s = document.createElement("script"); s.src = C.SITE + "/veri.js"; s.onload = () => ok(buildItems()); s.onerror = () => no(new Error("Yer listesi yüklenemedi")); document.head.appendChild(s);
  }));
}
/* Sitedeki mesafe modeliyle aynı (index.html: items(), km()) */
let ITEMS = [], BYID = {};
function buildItems() {
  BYID = Object.fromEntries(PLACES.map(p => [p.id, p]));
  const R = id => (BYID[id] && BYID[id].n.tr) || id;
  ITEMS = PLACES.map(p => ({ key: p.id, label: p.n.tr || p.n.en, sub: p.t === "air" ? "Havalimanı" : "Bölge", place: p, w: 0 }));
  HOTELS.forEach(([h, r, la, lo, ru, inf], i) => BYID[r] && ITEMS.push({ key: "h:" + i, label: h, alt: ru, sub: R(r) + (inf ? " · " + inf : ""), place: BYID[r], w: 1 }));
  RESTAURANTS.forEach(([h, r, la, lo, ru, inf], i) => BYID[r] && ITEMS.push({ key: "r:" + i, label: h, alt: ru, sub: R(r) + (inf ? " · " + inf : ""), place: BYID[r], w: 2 }));
  POIS.forEach(([h, r, la, lo, ru, k, ex], i) => { const b = BYID[r]; if (b) ITEMS.push({ key: "p:" + i, label: h, alt: ru, sub: R(r) + " · " + ((POI_KIND.tr || {})[k] || k), place: ex ? { id: "p:" + i, pos: b.pos, spur: b.spur + ex } : b, w: 2 }); });
  ITEMS.forEach(it => it.f = fold(it.label + " " + (it.alt || "")));
  return ITEMS;
}
function km(a, b) {
  if (!a || !b) return null;
  const pa = a.place.pos, pb = b.place.pos, S = C.KISAYOL;
  const via = Math.min(Math.abs(pa - S.A) + S.KM + Math.abs(pb - S.B), Math.abs(pa - S.B) + S.KM + Math.abs(pb - S.A));
  const d = Math.min(Math.abs(pa - pb), via) + (a.place.id === b.place.id ? 0 : a.place.spur + b.place.spur);
  return Math.max(C.MIN_KM, Math.round(d));
}
/* Sitedeki fiyat hesabıyla aynı (index.html: priceFor + kalabalık + ek hizmetler) */
function quote(d, legs, pax, extras, S) {
  const F = S.FORMULA, K = S.KALABALIK, R = F.YUVARLA;
  let p = Math.max(F.EN_AZ, Math.round((F.SABIT + d * F.KM_BASI) / R) * R) * legs;
  if (K && pax > K.KISI_UST) p = Math.round(p * K.KAT / R) * R;
  const ex = extras.map(k => S.EKSTRA_KISI && S.EKSTRA_KISI[k] != null ? { k, eur: S.EKSTRA_KISI[k] * pax, pp: S.EKSTRA_KISI[k] } : { k, eur: (S.EKSTRA || {})[k] || 0 });
  return { base: p, extras: ex, total: p + ex.reduce((a, e) => a + e.eur, 0) };
}
function conv(e, cur) {
  if (!KUR || cur === "EUR") return e;
  if (cur === "TRY") { const R = +(SETTINGS && SETTINGS.data.TL_YUVARLA) || 100; return Math.ceil(e * KUR.EUR / R - 1e-9) * R; }
  return Math.round(e * KUR.EUR / KUR.USD);
}
const triple = e => KUR ? `${eur(e)} <small>· ${money(conv(e, "TRY"), "TRY")} · ${money(conv(e, "USD"), "USD")}</small>` : eur(e);

const EX_NAMES = { champ: "Şampanya", wine: "Şarap", flower: "Çiçek buketi", ps5: "PS5", snack: "Snack sepeti", soft: "Soft içecek kovası" };
const STATUS = { bekliyor: "Bekliyor", onaylandi: "Onaylandı", tamamlandi: "Tamamlandı", iptal: "İptal" };
// B2B hesap türleri (acente / işletme): yetkileri aynı, yalnızca etiket ve süzme için (sql/003_hesap_turu.sql)
const KINDS = { acente: "Acente", isletme: "İşletme" };
const kindOf = u => (u && u.role === "admin") ? "Yönetici" : KINDS[u && u.kind] || "Acente";
const kindOpts = sel => Object.entries(KINDS).map(([k, l]) => `<option value="${k}" ${k === sel ? "selected" : ""}>${l}</option>`).join("");
const stBadge = s => `<span class="st st-${esc(s)}">${esc(STATUS[s] || s)}</span>`;
const TYPES = { fo_sedan: "Sedan", fo_van: "VIP minivan", fo_bus: "VIP minibüs" };
const FEATS = {
  ff_leather: "Deri koltuklar", ff_quiet: "Sessiz ve konforlu sürüş", ff_business: "İş seyahatleri ve çiftler için ideal",
  ff_maybach: "Maybach tasarım iç mekân", ff_star: "Yıldızlı tavan", ff_massage: "Masajlı kaptan koltukları", ff_tv: "TV",
  ff_captain: "Kaptan koltukları", ff_ambient: "Ambiyans aydınlatma", ff_screen: "Büyük ekran", ff_lounge: "Gruplar için lounge konforu",
  ff_table: "Masa", ff_luggage: "Geniş bagaj alanı", ff_groups: "Kalabalık gruplar için", ff_driver: "Profesyonel şoför",
  v1d: "Yıldızlı tavan ve ambiyans aydınlatma", v2d: "Açık renk deri, konforlu tekli koltuklar", v3d: "Eğlence için büyük ekran",
  v4d: "Orta konsolda kontrol paneli", v5d: "Araçta serinletici içecekler", v6d: "Koyu camlar ve perdeler",
};

function csv(name, rows) {
  const q = v => { const s = String(v ?? ""); return /[;"\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const blob = new Blob(["﻿" + rows.map(r => r.map(q).join(";")).join("\r\n")], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/* ================= GÖRÜNÜM ================= */
const TABS = {
  admin: [["talepler", "Talepler"], ["fiyatlar", "Fiyatlar"], ["araclar", "Araçlar"], ["kullanicilar", "Kullanıcılar"], ["kur", "Kur"], ["hesap", "Hesabım"]],
  b2b: [["yeni", "Yeni transfer"], ["taleplerim", "Taleplerim"], ["kur", "Kur"], ["hesap", "Hesabım"]],
};
let tab = null;
async function show() {
  const logged = !!(ses && me);
  $("#vLogin").hidden = logged; $("#vSignup").hidden = true; $("#vApp").hidden = !logged; $("#who").hidden = !logged;
  if (!logged) { setTimeout(() => $("#lgUser").focus(), 50); return; }
  $("#whoName").textContent = me.company ? `${me.username} · ${me.company}` : me.username;
  $("#whoRole").textContent = kindOf(me);
  const tabs = TABS[me.role];
  const want = (location.hash || "").slice(1);
  tab = tabs.some(t => t[0] === want) ? want : tabs[0][0];
  $("#tabs").innerHTML = tabs.map(([k, l]) => `<button type="button" data-t="${k}" class="${k === tab ? "on" : ""}">${l}</button>`).join("");
  render();
}
$("#tabs").addEventListener("click", e => { const b = e.target.closest("button[data-t]"); if (!b) return; tab = b.dataset.t; history.replaceState(null, "", "#" + tab); $$("#tabs button").forEach(x => x.classList.toggle("on", x === b)); render(); });
async function render() {
  const p = $("#pane"); p.onclick = p.onchange = null; p.innerHTML = '<p class="mut">Yükleniyor…</p>';
  try { await VIEWS[tab](p); } catch (e) { p.innerHTML = `<p class="err">Yüklenemedi: ${esc(e.message)}</p>`; }
}

async function boot() {
  if (ses) {
    try {
      await token();
      const [p] = await rest(`profiles?select=*&id=eq.${ses.uid}`);
      if (!p || !p.active) {
        await logout();
        $("#lgErr").textContent = !p ? "Bu hesabın panel yetkisi yok." : p.approved === false ? "Başvurunuz henüz onaylanmadı. Onaylandığında bu bilgilerle giriş yapabilirsiniz." : "Hesabınız dondurulmuş. Lütfen bizimle iletişime geçin.";
        return;
      }
      me = p;
    } catch { saveSes(null); }
  }
  show();
}
$("#fLogin").addEventListener("submit", async e => {
  e.preventDefault(); const b = e.submitter || $("#fLogin button"); b.disabled = true; $("#lgErr").textContent = "";
  try { await login($("#lgUser").value, $("#lgPass").value); $("#lgPass").value = ""; await boot(); }
  catch (er) { $("#lgErr").textContent = er.status === 400 ? "Kullanıcı adı veya şifre hatalı." : "Giriş yapılamadı: " + er.message; }
  finally { b.disabled = false; }
});
$("#logout").onclick = () => logout();

/* ================= ÜYELİK BAŞVURUSU ================= */
const swap = signup => { $("#vLogin").hidden = signup; $("#vSignup").hidden = !signup; $("#lgErr").textContent = $("#suErr").textContent = ""; setTimeout(() => $(signup ? "#suCompany" : "#lgUser").focus(), 50); };
$("#toSignup").onclick = () => swap(true);
$("#toLogin").onclick = () => swap(false);
$("#kvkkOpen").onclick = e => { e.preventDefault(); $("#kvkkText").hidden = !$("#kvkkText").hidden; };
$("#fSignup").addEventListener("submit", async e => {
  e.preventDefault(); const b = e.submitter || $("#fSignup button[type=submit]"); $("#suErr").textContent = "";
  const v = id => $(id).value.trim();
  const body = { kind: $("#suKind").value, company: v("#suCompany"), contact: v("#suContact"), phone: v("#suPhone"), username: v("#suUser").toLowerCase(), password: $("#suPass").value, kvkk: $("#suKvkk").checked, website: $("#suWeb").value };
  // Sunucu da aynı kuralları denetler; burada yalnızca hızlı uyarı
  if (body.company.length < 2) return $("#suErr").textContent = "Firma adını yazın.";
  if (body.contact.length < 2) return $("#suErr").textContent = "Yetkili adını yazın.";
  if (!/^\+?[0-9 ()-]{7,20}$/.test(body.phone)) return $("#suErr").textContent = "Geçerli bir telefon numarası yazın.";
  if (!/^[a-z0-9._-]{3,30}$/.test(body.username)) return $("#suErr").textContent = "Kullanıcı adı 3–30 karakter olmalı: küçük harf, rakam, nokta, tire, alt çizgi.";
  if (body.password.length < 10) return $("#suErr").textContent = "Şifre en az 10 karakter olmalı.";
  if (!body.kvkk) return $("#suErr").textContent = "Aydınlatma metnini onaylayın.";
  b.disabled = true;
  try {
    const r = await fetch(C.SUPABASE_URL + "/functions/v1/basvuru", { method: "POST", headers: { apikey: C.SUPABASE_KEY, Authorization: "Bearer " + C.SUPABASE_KEY, "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || "Başvuru gönderilemedi.");
    $("#fSignup").reset(); $("#kvkkText").hidden = true; swap(false);
    $("#lgUser").value = body.username;
    $("#lgErr").innerHTML = '<span class="ok">Başvurunuz alındı. Onaylandığında bu kullanıcı adı ve şifreyle giriş yapabilirsiniz.</span>';
  } catch (er) { $("#suErr").textContent = er.message; }
  finally { b.disabled = false; }
});

/* ================= SEKMELER ================= */
const VIEWS = {};

/* ---------- Kur ---------- */
VIEWS.kur = async p => {
  await Promise.all([loadKur(), SETTINGS || loadSettings()]);
  if (!KUR) { p.innerHTML = '<p class="err">Kur bilgisi okunamadı.</p>'; return; }
  const R = SETTINGS.data.TL_YUVARLA || 100;
  p.innerHTML = `<div class="grid g2">
    <div class="card"><h2>TCMB kuru</h2><div class="kv">
      <b>Tarih</b><span>${esc(KUR.tarih)} (bülten ${esc(KUR.bulten || "–")})</span>
      <b>1 €</b><span>${KUR.EUR.toLocaleString("tr-TR", { minimumFractionDigits: 4 })} ₺</span>
      <b>1 $</b><span>${KUR.USD.toLocaleString("tr-TR", { minimumFractionDigits: 4 })} ₺</span>
      <b>€ / $</b><span>${(KUR.EUR / KUR.USD).toLocaleString("tr-TR", { maximumFractionDigits: 4 })}</span>
      <b>Kaynak</b><span>${esc(KUR.kaynak || "TCMB")} · her gün otomatik güncellenir</span></div></div>
    <div class="card"><h2>Çevirici</h2>
      <label>Tutar (€)<input id="kvIn" type="number" min="0" step="1" value="100"></label>
      <p class="price" id="kvOut" style="margin:12px 0 4px"></p>
      <p class="mut small">TL tutarlar bir üst ${R} ₺'ye yuvarlanır; $ en yakın 1 $'a.</p></div></div>`;
  const f = () => { const v = +$("#kvIn").value || 0; $("#kvOut").innerHTML = `${money(conv(v, "TRY"), "TRY")} <small>· ${money(conv(v, "USD"), "USD")}</small>`; };
  $("#kvIn").oninput = f; f();
};

/* ---------- Hesabım ---------- */
VIEWS.hesap = async p => {
  p.innerHTML = `<div class="card narrow"><h2>Şifre değiştir</h2>
    <p class="mut small">Kullanıcı adı: <b>${esc(me.username)}</b>${me.role === "b2b" ? ` · İndirim oranınız: <b>%${(+me.discount_pct).toLocaleString("tr-TR")}</b>` : ""}</p>
    <label>Yeni şifre<input id="pw1" type="password" autocomplete="new-password" minlength="10"></label>
    <label>Yeni şifre (tekrar)<input id="pw2" type="password" autocomplete="new-password"></label>
    <button class="btn" id="pwSave" type="button">Şifreyi değiştir</button><p class="err" id="pwErr"></p></div>`;
  $("#pwSave").onclick = async () => {
    const a = $("#pw1").value, b = $("#pw2").value; $("#pwErr").textContent = "";
    if (a.length < 10) return $("#pwErr").textContent = "Şifre en az 10 karakter olmalı.";
    if (a !== b) return $("#pwErr").textContent = "Şifreler aynı değil.";
    try { await api("/auth/v1/user", { method: "PUT", body: { password: a } }); $("#pw1").value = $("#pw2").value = ""; toast("Şifre değiştirildi."); }
    catch (e) { $("#pwErr").textContent = "Değiştirilemedi: " + e.message; }
  };
};

/* ---------- Fiyatlar (yönetici) ---------- */
VIEWS.fiyatlar = async p => {
  await Promise.all([loadSettings(), loadVeri().catch(() => null)]);
  const D = SETTINGS.data;
  const F = [["FORMULA", "SABIT", "Sabit ücret (€)", 1], ["FORMULA", "KM_BASI", "Km başı (€)", 0.01], ["FORMULA", "EN_AZ", "En az ücret (€)", 1], ["FORMULA", "YUVARLA", "Yuvarlama (€)", 1],
    ["KALABALIK", "KISI_UST", "Kalabalık grup: kişi sayısı üstü", 1], ["KALABALIK", "KAT", "Kalabalık grup çarpanı", 0.05],
    ["EKSTRA", "champ", "Şampanya (€)", 1], ["EKSTRA", "wine", "Şarap (€)", 1], ["EKSTRA", "flower", "Çiçek buketi (€)", 1], ["EKSTRA", "ps5", "PS5 (€)", 1],
    ["EKSTRA_KISI", "snack", "Snack sepeti (€ / kişi)", 1], ["EKSTRA_KISI", "soft", "Soft içecek kovası (€ / kişi)", 1], [null, "TL_YUVARLA", "TL yuvarlama (₺, yukarı)", 10]];
  const val = (g, k) => g ? (D[g] || {})[k] : D[k];
  const inp = ([g, k, l, st]) => `<label>${l}<input type="number" min="0" step="${st}" data-g="${g || ""}" data-k="${k}" value="${esc(val(g, k))}"></label>`;
  p.innerHTML = `<div class="grid" style="grid-template-columns:minmax(0,1.3fr) minmax(0,1fr)">
   <div class="card"><h2>Fiyat formülü</h2><p class="mut small sec">Tek yön, araç başı: <b>sabit + km × km başı</b>, en az ücretin altına inmez, yuvarlama tutarının katına yuvarlanır. Gidiş-dönüşte iki katı.</p>
    <div class="grid g4 sec">${F.slice(0, 4).map(inp).join("")}</div>
    <h3>Kalabalık grup</h3><div class="grid g2 sec">${F.slice(4, 6).map(inp).join("")}</div>
    <h3>Ek hizmetler</h3><div class="grid g3 sec">${F.slice(6, 12).map(inp).join("")}</div>
    <h3>Kur</h3><div class="grid g3 sec">${inp(F[12])}</div>
    <div class="row"><button class="btn" id="fSave" type="button">Kaydet</button><span class="mut small">Son güncelleme: ${dtTR(SETTINGS.updated_at)}</span></div>
    <p class="err" id="fErr"></p></div>
   <div class="card"><h2>Önizleme · Antalya Havalimanı'ndan</h2><p class="mut small sec">Tek yön, 2 kişi, ek hizmetsiz. Değerleri değiştirdikçe güncellenir.</p><div class="scroll"><table class="tbl" id="fPrev"></table></div></div></div>`;
  const read = () => { const d = JSON.parse(JSON.stringify(D)); $$("input[data-k]", p).forEach(i => { const v = Number(i.value); if (i.dataset.g) (d[i.dataset.g] = d[i.dataset.g] || {})[i.dataset.k] = v; else d[i.dataset.k] = v; }); return d; };
  const prev = () => {
    if (!ITEMS.length) { $("#fPrev").innerHTML = '<tr><td class="mut">Yer listesi yüklenemedi.</td></tr>'; return; }
    const S = read(), air = ITEMS.find(i => i.key === "AYT");
    $("#fPrev").innerHTML = "<tr><th>Bölge</th><th>Km</th><th>Önce</th><th>Yeni</th></tr>" + ["lara", "kundu", "belek", "side", "alanya", "kemer", "kas", "fethiye"].map(id => {
      const it = ITEMS.find(i => i.key === id); if (!it) return ""; const d = km(air, it);
      return `<tr><td>${esc(it.label)}</td><td>${d}</td><td class="mut">${eur(quote(d, 1, 2, [], D).total)}</td><td><b>${eur(quote(d, 1, 2, [], S).total)}</b></td></tr>`;
    }).join("");
  };
  $$("input[data-k]", p).forEach(i => i.oninput = prev); prev();
  $("#fSave").onclick = async () => {
    const S = read(); $("#fErr").textContent = "";
    const bad = $$("input[data-k]", p).find(i => !(Number(i.value) >= 0) || i.value === "");
    if (bad) return $("#fErr").textContent = "Tüm alanlara 0 veya daha büyük bir sayı girin.";
    if (!(S.FORMULA.YUVARLA > 0) || !(S.TL_YUVARLA > 0) || !(S.KALABALIK.KAT >= 1)) return $("#fErr").textContent = "Yuvarlama tutarları 0'dan büyük, kalabalık çarpanı en az 1 olmalı.";
    try { await rest("settings?id=eq.1", { method: "PATCH", body: { data: S, updated_at: new Date().toISOString(), updated_by: ses.uid } }); toast("Fiyatlar kaydedildi. Site birkaç saniye içinde yeni fiyatları gösterir."); render(); }
    catch (e) { $("#fErr").textContent = "Kaydedilemedi: " + e.message; }
  };
};

/* ---------- Araçlar (yönetici) ---------- */
VIEWS.araclar = async p => {
  const vs = await rest("vehicles?select=*&order=sort");
  p.innerHTML = `<div class="row sec"><h2 style="margin:0">Araçlar</h2><span class="spacer"></span><button class="btn" id="vNew" type="button">+ Araç ekle</button></div>
   <div class="grid">${vs.map((v, i) => `<div class="card veh">
     <img class="${v.visible ? "" : "off"}" src="${esc(v.photos[0] ? photoUrl(v.photos[0]) : "")}" alt="">
     <div class="${v.visible ? "" : "off"}"><b>${esc(v.model)}</b><div class="mut small">${esc(TYPES[v.type_key] || v.type_key)} · ${v.capacity} yolcu · ${v.photos.length} fotoğraf${v.separate_tariff ? " · Ayrı tarife" : ""}${v.visible ? "" : " · <b>Gizli</b>"}</div></div>
     <div class="row acts"><button class="btn ghost sm" data-up="${i}" ${i ? "" : "disabled"} title="Yukarı">↑</button><button class="btn ghost sm" data-down="${i}" ${i < vs.length - 1 ? "" : "disabled"} title="Aşağı">↓</button>
       <button class="btn ghost sm" data-vis="${i}">${v.visible ? "Gizle" : "Göster"}</button><button class="btn sm" data-edit="${i}">Düzenle</button></div></div>`).join("")}</div>`;
  const move = async (i, j) => { await Promise.all([rest(`vehicles?id=eq.${vs[i].id}`, { method: "PATCH", body: { sort: vs[j].sort } }), rest(`vehicles?id=eq.${vs[j].id}`, { method: "PATCH", body: { sort: vs[i].sort } })]); render(); };
  p.onclick = async e => {
    const b = e.target.closest("button"); if (!b) return; const d = b.dataset;
    try {
      if (d.up) await move(+d.up, +d.up - 1);
      else if (d.down) await move(+d.down, +d.down + 1);
      else if (d.vis) { await rest(`vehicles?id=eq.${vs[d.vis].id}`, { method: "PATCH", body: { visible: !vs[d.vis].visible, updated_at: new Date().toISOString() } }); render(); }
      else if (d.edit) vehEditor(p, vs[d.edit], vs);
      else if (b.id === "vNew") vehEditor(p, { id: null, model: "", type_key: "fo_van", capacity: 4, separate_tariff: false, visible: true, features: ["ff_driver"], photos: [], sort: (vs.at(-1)?.sort || 0) + 1 }, vs);
    } catch (er) { toast("İşlem yapılamadı: " + er.message, true); }
  };
};
function vehEditor(p, v0, all) {
  const v = JSON.parse(JSON.stringify(v0)); const uploaded = [];
  p.onclick = null;
  const draw = () => {
    p.innerHTML = `<div class="card"><div class="row sec"><h2 style="margin:0">${v.id ? "Aracı düzenle" : "Yeni araç"}</h2><span class="spacer"></span><button class="btn ghost" id="vBack" type="button">← Listeye dön</button></div>
     <div class="grid g4 sec"><label style="grid-column:span 2">Model<input id="vModel" value="${esc(v.model)}" maxlength="80"></label>
      <label>Tür<select id="vType">${Object.entries(TYPES).map(([k, l]) => `<option value="${k}" ${k === v.type_key ? "selected" : ""}>${l}</option>`).join("")}</select></label>
      <label>Kapasite (yolcu)<input id="vCap" type="number" min="1" max="30" value="${v.capacity}"></label></div>
     <div class="row sec"><label class="chip"><input type="checkbox" id="vSep" ${v.separate_tariff ? "checked" : ""}> "Ayrı tarife" rozeti</label><label class="chip"><input type="checkbox" id="vVis" ${v.visible ? "checked" : ""}> Sitede göster</label></div>
     <h3>Özellikler</h3><p class="mut small">Bu listedeki özellikler sitenin 22 dilinde çevrili gösterilir. Yeni bir özellik gerekirse çevirisiyle birlikte eklenmesi için bize yazın.</p>
     <div class="feats sec">${Object.entries(FEATS).map(([k, l]) => `<label class="chip"><input type="checkbox" data-f="${k}" ${v.features.includes(k) ? "checked" : ""}> ${esc(l)}</label>`).join("")}</div>
     <h3>Fotoğraflar</h3><p class="mut small">İlk fotoğraf ana görseldir. Yüklenen fotoğraflar en fazla 1600 px'e küçültülür.</p>
     <div class="photos sec">${v.photos.map((ph, i) => `<div class="ph ${i ? "" : "main"}"><img src="${esc(photoUrl(ph))}" alt=""><div class="pa">
        <button class="btn ghost sm" type="button" data-pl="${i}" ${i ? "" : "disabled"} title="Sola al">←</button><button class="btn ghost sm" type="button" data-pm="${i}" ${i ? "" : "disabled"} title="Ana görsel yap">★</button><button class="btn danger sm" type="button" data-px="${i}" title="Kaldır">✕</button></div></div>`).join("")}
       <label class="drop">+ Fotoğraf ekle<input type="file" id="vFile" accept="image/jpeg,image/png,image/webp" multiple hidden></label></div>
     <div class="row"><button class="btn" id="vSave" type="button">Kaydet</button>${v.id ? '<span class="spacer"></span><button class="btn danger" id="vDel" type="button">Aracı sil</button>' : ""}</div><p class="err" id="vErr"></p></div>`;
    const keep = () => { v.model = $("#vModel").value; v.type_key = $("#vType").value; v.capacity = +$("#vCap").value; v.separate_tariff = $("#vSep").checked; v.visible = $("#vVis").checked; v.features = Object.keys(FEATS).filter(k => $(`input[data-f="${k}"]`).checked); };
    $("#vBack").onclick = () => { cleanup(); render(); };
    $$("[data-pl],[data-pm],[data-px]", p).forEach(b => b.onclick = () => {
      keep(); const d = b.dataset;
      if (d.pl) { const i = +d.pl; [v.photos[i - 1], v.photos[i]] = [v.photos[i], v.photos[i - 1]]; }
      if (d.pm) { const i = +d.pm; v.photos.unshift(v.photos.splice(i, 1)[0]); }
      if (d.px) v.photos.splice(+d.px, 1);
      draw();
    });
    $("#vFile").onchange = async e => {
      keep(); const files = [...e.target.files]; $("#vErr").textContent = "";
      for (const f of files) {
        try { toast(`Yükleniyor: ${f.name}`); const url = await uploadPhoto(f); uploaded.push(url); v.photos.push(url); }
        catch (er) { $("#vErr").textContent = `${f.name} yüklenemedi: ${er.message}`; }
      }
      draw();
    };
    $("#vSave").onclick = async () => {
      keep(); $("#vErr").textContent = "";
      if (!v.model.trim()) return $("#vErr").textContent = "Model adı yazın.";
      if (!(v.capacity >= 1 && v.capacity <= 30)) return $("#vErr").textContent = "Kapasite 1–30 arası olmalı.";
      if (!v.photos.length) return $("#vErr").textContent = "En az bir fotoğraf ekleyin.";
      const body = { model: v.model.trim(), type_key: v.type_key, capacity: v.capacity, separate_tariff: v.separate_tariff, visible: v.visible, features: v.features, photos: v.photos, sort: v.sort, updated_at: new Date().toISOString() };
      try {
        if (v.id) await rest(`vehicles?id=eq.${v.id}`, { method: "PATCH", body }); else await rest("vehicles", { method: "POST", body });
        // Artık kullanılmayan, panelden yüklenmiş fotoğrafları depodan sil
        const gone = [...(v0.photos || []), ...uploaded].filter(u => !v.photos.includes(u));
        await Promise.all(gone.map(delPhoto)); uploaded.length = 0;
        toast("Araç kaydedildi."); render();
      } catch (er) { $("#vErr").textContent = "Kaydedilemedi: " + er.message; }
    };
    if (v.id) $("#vDel").onclick = async () => {
      if (!confirm(`"${v0.model}" silinsin mi? Bu işlem geri alınamaz. Sadece sitede görünmesin istiyorsanız "Sitede göster" işaretini kaldırın.`)) return;
      try { await rest(`vehicles?id=eq.${v.id}`, { method: "DELETE" }); await Promise.all([...v0.photos, ...uploaded].map(delPhoto)); toast("Araç silindi."); render(); }
      catch (er) { $("#vErr").textContent = "Silinemedi: " + er.message; }
    };
  };
  const cleanup = () => uploaded.forEach(delPhoto); // kaydetmeden çıkılırsa yeni yüklenenleri sil
  draw();
}
const STORE = () => C.SUPABASE_URL + "/storage/v1/object/public/arac/";
async function uploadPhoto(file) {
  const bmp = await createImageBitmap(file);
  const s = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas"); c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
  c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
  const blob = await new Promise(ok => c.toBlob(ok, "image/jpeg", 0.85));
  if (!blob) throw new Error("Görsel işlenemedi");
  const name = `${new Date().toISOString().slice(0, 10)}-${crypto.randomUUID().slice(0, 8)}.jpg`;
  await api("/storage/v1/object/arac/" + name, { method: "POST", body: blob, raw: true, headers: { "Content-Type": "image/jpeg", "x-upsert": "false" } });
  return STORE() + name;
}
async function delPhoto(url) {
  if (!url.startsWith(STORE())) return; // sitedeki eski (assets/...) fotoğraflara dokunma
  try { await api("/storage/v1/object/arac/" + url.slice(STORE().length), { method: "DELETE" }); } catch {}
}

/* ---------- Kullanıcılar (yönetici) ---------- */
VIEWS.kullanicilar = async p => {
  const all = await rest("profiles?select=*&order=role.asc,username.asc");
  const us = all.filter(u => u.approved !== false), pend = all.filter(u => u.approved === false).sort((a, b) => a.created_at.localeCompare(b.created_at));
  p.innerHTML = `${pend.length ? `<div class="card sec" id="pendCard"><h2>Onay bekleyen başvurular (${pend.length})</h2><div class="scroll"><table class="tbl"><tr><th>Başvuru</th><th>Tür</th><th>Firma</th><th>Yetkili · telefon</th><th>İndirim %</th><th></th></tr>
    ${pend.map((u, i) => `<tr><td><b>${esc(u.username)}</b><div class="mut small">${dtTR(u.created_at)}</div></td><td>${kindOf(u)}</td><td>${esc(u.company)}</td><td>${esc(u.contact)}</td>
     <td style="width:90px"><input data-pd="${i}" type="number" min="0" max="60" step="0.5" value="0"></td>
     <td><div class="row"><button class="btn sm" data-ok="${i}" type="button">Onayla</button><button class="btn danger sm" data-no="${i}" type="button">Reddet</button></div></td></tr>`).join("")}</table></div></div>` : ""}
   <div class="card sec"><h2>Yeni hesap</h2>
    <div class="grid g3"><label>Kullanıcı adı<input id="nU" placeholder="ornek.tur" autocapitalize="none" spellcheck="false" maxlength="30"></label>
     <label>Şifre (en az 10 karakter)<input id="nP" type="text" autocomplete="off" spellcheck="false"></label>
     <label>İndirim oranı (%)<input id="nD" type="number" min="0" max="60" step="0.5" value="10"></label>
     <label>Firma (acente / işletme)<input id="nC" maxlength="120"></label><label>Yetkili / telefon<input id="nT" maxlength="200"></label>
     <label>Tür<select id="nR">${kindOpts("acente")}<option value="admin">Yönetici</option></select></label></div>
    <div class="row" style="margin-top:12px"><button class="btn" id="nSave" type="button">Hesap aç</button><button class="btn ghost" id="nGen" type="button">Güçlü şifre üret</button>
     <span class="mut small">Kullanıcı adı ve şifreyi hesap sahibine güvenli bir yoldan iletin; şifre bir daha gösterilmez.</span></div><p class="err" id="nErr"></p></div>
   <div class="card"><div class="row sec"><h2 style="margin:0">Hesaplar</h2><span class="spacer"></span><select id="uKd" style="width:auto"><option value="">Tüm türler</option>${kindOpts("")}<option value="admin">Yönetici</option></select></div><div class="scroll"><table class="tbl"><tr><th>Kullanıcı</th><th>Tür</th><th>Firma</th><th>Yetkili</th><th>İndirim %</th><th>Durum</th><th></th></tr>
    ${us.map((u, i) => `<tr data-i="${i}" data-kind="${u.role === "admin" ? "admin" : esc(u.kind || "acente")}"><td><b>${esc(u.username)}</b><div class="mut small">${dateTR(u.created_at.slice(0, 10))}</div></td><td>${u.role === "admin" ? "Yönetici" : `<select data-c="kind" style="width:auto">${kindOpts(u.kind || "acente")}</select>`}</td>
     <td><input data-c="company" value="${esc(u.company)}"></td><td><input data-c="contact" value="${esc(u.contact)}"></td>
     <td style="width:90px"><input data-c="discount_pct" type="number" min="0" max="60" step="0.5" value="${u.discount_pct}" ${u.role === "admin" ? "disabled" : ""}></td>
     <td>${u.active ? '<span class="st st-onaylandi">Aktif</span>' : '<span class="st st-iptal">Dondurulmuş</span>'}</td>
     <td><div class="row"><button class="btn sm" data-s="${i}" type="button">Kaydet</button>${u.id === me.id ? "" : `<button class="btn ghost sm" data-a="${i}" type="button">${u.active ? "Dondur" : "Etkinleştir"}</button>
       <button class="btn ghost sm" data-p="${i}" type="button">Şifre</button><button class="btn danger sm" data-x="${i}" type="button">Sil</button>`}</div></td></tr>`).join("")}</table></div></div>`;
  const gen = () => { const a = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789"; const r = crypto.getRandomValues(new Uint32Array(14)); return [...r].map(x => a[x % a.length]).join(""); };
  $("#nGen").onclick = () => $("#nP").value = gen();
  if (pend.length) $("#pendCard").onclick = async e => {
    const b = e.target.closest("button"); if (!b) return; const ok = b.dataset.ok != null, i = +(b.dataset.ok ?? b.dataset.no), u = pend[i];
    try {
      if (ok) {
        const disc = +$(`input[data-pd="${i}"]`).value;
        if (!(disc >= 0 && disc <= 60)) return toast("İndirim %0–60 arası olmalı.", true);
        await rest(`profiles?id=eq.${u.id}`, { method: "PATCH", body: { approved: true, active: true, discount_pct: disc } });
        toast(`${u.username} onaylandı; artık giriş yapabilir.`);
      } else {
        if (!confirm(`${u.username} başvurusu reddedilsin mi? Hesap kalıcı olarak silinir.`)) return;
        await fn("kullanici-yonet", { action: "delete", id: u.id }); toast("Başvuru reddedildi ve silindi.");
      }
      render();
    } catch (er) { toast(er.message, true); }
  };
  $("#uKd").onchange = () => $$("tr[data-kind]", p).forEach(tr => tr.hidden = !!$("#uKd").value && tr.dataset.kind !== $("#uKd").value);
  $("#nSave").onclick = async () => {
    $("#nErr").textContent = ""; const b = $("#nSave"); b.disabled = true;
    try {
      const t = $("#nR").value, role = t === "admin" ? "admin" : "b2b";
      const r = await fn("kullanici-yonet", { action: "create", username: $("#nU").value, password: $("#nP").value, discount_pct: +$("#nD").value, company: $("#nC").value, contact: $("#nT").value, role });
      // Tür, hesap açıldıktan sonra yönetici yetkisiyle yazılır (varsayılan: acente)
      if (role === "b2b" && t !== "acente" && r && r.profile) {
        try { await rest(`profiles?id=eq.${r.profile.id}`, { method: "PATCH", body: { kind: t } }); }
        catch (er) { toast("Hesap açıldı ama tür kaydedilemedi; listeden düzeltin: " + er.message, true); render(); return; }
      }
      toast("Hesap açıldı: " + $("#nU").value.trim().toLowerCase()); render();
    } catch (e) { $("#nErr").textContent = e.message; } finally { b.disabled = false; }
  };
  p.querySelector("table").onclick = async e => {
    const b = e.target.closest("button"); if (!b) return; const d = b.dataset; const i = +(d.s ?? d.a ?? d.p ?? d.x); const u = us[i]; const tr = b.closest("tr");
    try {
      if (d.s != null) {
        const body = {}; $$("[data-c]", tr).forEach(x => body[x.dataset.c] = x.type === "number" ? +x.value : (x.value.trim() || null));
        if (u.role === "admin") delete body.discount_pct; else if (!(body.discount_pct >= 0 && body.discount_pct <= 60)) return toast("İndirim %0–60 arası olmalı.", true);
        await rest(`profiles?id=eq.${u.id}`, { method: "PATCH", body }); toast("Kaydedildi.");
      } else if (d.a != null) { await rest(`profiles?id=eq.${u.id}`, { method: "PATCH", body: { active: !u.active } }); toast(u.active ? "Hesap donduruldu; artık giriş yapamaz ve talep açamaz." : "Hesap etkinleştirildi."); render(); }
      else if (d.p != null) {
        const pw = prompt(`${u.username} için yeni şifre (en az 10 karakter). Boş bırakırsanız güçlü bir şifre üretilir:`); if (pw === null) return;
        const np = pw.trim() || gen(); await fn("kullanici-yonet", { action: "password", id: u.id, password: np });
        alert(`${u.username} kullanıcısının yeni şifresi:\n\n${np}\n\nBu şifreyi acenteye güvenli bir yoldan iletin; bir daha gösterilmeyecek.`);
      } else if (d.x != null) {
        if (!confirm(`${u.username} hesabı kalıcı olarak silinsin mi? Bu işlem geri alınamaz.\nTalepleri olan hesaplar silinemez; onları dondurabilirsiniz.`)) return;
        await fn("kullanici-yonet", { action: "delete", id: u.id }); toast("Hesap silindi."); render();
      }
    } catch (er) { toast(er.message, true); }
  };
};

/* ---------- Talepler (yönetici) ---------- */
VIEWS.talepler = async p => {
  const [rq, us] = await Promise.all([rest("requests?select=*&order=trip_date.desc,id.desc&limit=500"), rest("profiles?select=id,username,company,role,kind")]);
  const U = Object.fromEntries(us.map(u => [u.id, u]));
  p.innerHTML = `<div class="row sec"><h2 style="margin:0">Transfer talepleri</h2><span class="spacer"></span>
    <select id="tSt" style="width:auto"><option value="">Tüm durumlar</option>${Object.entries(STATUS).map(([k, l]) => `<option value="${k}">${l}</option>`).join("")}</select>
    <select id="tKd" style="width:auto"><option value="">Tüm türler</option>${kindOpts("")}</select>
    <select id="tAg" style="width:auto"><option value="">Tüm hesaplar</option>${us.filter(u => rq.some(r => r.agency_id === u.id)).map(u => `<option value="${u.id}">${esc(u.company || u.username)}</option>`).join("")}</select>
    <input id="tMo" type="month" style="width:auto"><button class="btn ghost" id="tCsv" type="button">Excel'e aktar</button></div>
   <div class="card scroll"><table class="tbl" id="tTbl"></table></div>
   <p class="mut small" style="margin-top:10px">Site fiyatı, acentenin talep anında gördüğü indirim öncesi tutardır; onaylamadan önce kontrol edin. Net fiyat, acentenin kayıtlı indirimiyle sunucuda hesaplanır.</p>`;
  const list = () => rq.filter(r => (!$("#tSt").value || r.status === $("#tSt").value) && (!$("#tAg").value || r.agency_id === $("#tAg").value) && (!$("#tKd").value || ((U[r.agency_id] || {}).kind || "acente") === $("#tKd").value) && (!$("#tMo").value || r.trip_date.startsWith($("#tMo").value)));
  const draw = () => {
    const L = list();
    $("#tTbl").innerHTML = `<tr><th>#</th><th>Transfer</th><th>Misafir</th><th>Güzergâh</th><th>Hesap</th><th>Fiyat</th><th>Durum</th><th>Not</th></tr>` + (L.length ? L.map(r => `<tr>
      <td class="mut">${r.id}<div class="small">${dtTR(r.created_at)}</div></td>
      <td><b>${dateTR(r.trip_date)}</b> ${esc(r.trip_time || "")}<div class="mut small">${r.flight ? "Uçuş " + esc(r.flight) + " · " : ""}${r.pax} kişi${r.round_trip ? " · Gidiş-dönüş" : ""}</div></td>
      <td>${esc(r.guest_name)}${r.note ? `<div class="mut small">${esc(r.note)}</div>` : ""}</td>
      <td>${esc(r.pickup)} → ${esc(r.dropoff)}<div class="mut small">${r.km ? r.km + " km" : ""}${(r.extras || []).length ? " · " + r.extras.map(x => esc(EX_NAMES[x.k] || x.k)).join(", ") : ""}</div></td>
      <td>${esc((U[r.agency_id] || {}).company || (U[r.agency_id] || {}).username || "–")}${U[r.agency_id] ? `<div class="mut small">${kindOf(U[r.agency_id])}</div>` : ""}</td>
      <td>${r.net_eur != null ? `<b>${eur(r.net_eur)}</b>` : "–"}<div class="mut small">site ${r.price_eur != null ? eur(r.price_eur) : "–"}</div></td>
      <td><select data-st="${r.id}" style="width:auto">${Object.entries(STATUS).map(([k, l]) => `<option value="${k}" ${k === r.status ? "selected" : ""}>${l}</option>`).join("")}</select></td>
      <td style="min-width:170px"><div class="row" style="flex-wrap:nowrap"><input data-n="${r.id}" value="${esc(r.admin_note)}" placeholder="Şoför, plaka…"><button class="btn ghost sm" data-ns="${r.id}" type="button">✓</button></div></td></tr>`).join("") : '<tr><td colspan="8" class="mut">Talep yok.</td></tr>');
  };
  ["#tSt", "#tKd", "#tAg", "#tMo"].forEach(s => $(s).onchange = draw); draw();
  $("#tTbl").onchange = async e => {
    const s = e.target.closest("select[data-st]"); if (!s) return;
    try { await rest(`requests?id=eq.${s.dataset.st}`, { method: "PATCH", body: { status: s.value } }); rq.find(r => r.id == s.dataset.st).status = s.value; toast(`Talep #${s.dataset.st}: ${STATUS[s.value]}`); }
    catch (er) { toast("Kaydedilemedi: " + er.message, true); }
  };
  $("#tTbl").onclick = async e => {
    const b = e.target.closest("button[data-ns]"); if (!b) return; const v = $(`input[data-n="${b.dataset.ns}"]`).value.trim();
    try { await rest(`requests?id=eq.${b.dataset.ns}`, { method: "PATCH", body: { admin_note: v || null } }); rq.find(r => r.id == b.dataset.ns).admin_note = v; toast("Not kaydedildi."); }
    catch (er) { toast("Kaydedilemedi: " + er.message, true); }
  };
  $("#tCsv").onclick = () => csv(`talepler-${new Date().toISOString().slice(0, 10)}.csv`, [["No", "Oluşturma", "Tarih", "Saat", "Uçuş", "Misafir", "Nereden", "Nereye", "Kişi", "Gidiş-dönüş", "Km", "Ek hizmetler", "Hesap", "Tür", "Site fiyatı €", "Net €", "Durum", "Not", "Yönetici notu"],
    ...list().map(r => [r.id, dtTR(r.created_at), dateTR(r.trip_date), r.trip_time, r.flight, r.guest_name, r.pickup, r.dropoff, r.pax, r.round_trip ? "Evet" : "Hayır", r.km, (r.extras || []).map(x => EX_NAMES[x.k] || x.k).join(", "),
      (U[r.agency_id] || {}).company || (U[r.agency_id] || {}).username, U[r.agency_id] ? kindOf(U[r.agency_id]) : "", r.price_eur, r.net_eur, STATUS[r.status], r.note, r.admin_note])]);
};

/* ---------- Taleplerim (acente) ---------- */
VIEWS.taleplerim = async p => {
  const rq = await rest("requests?select=*&order=trip_date.desc,id.desc&limit=500");
  p.innerHTML = `<div class="row sec"><h2 style="margin:0">Taleplerim</h2><span class="spacer"></span><input id="mMo" type="month" style="width:auto"><button class="btn ghost" id="mCsv" type="button">Excel'e aktar</button></div>
   <div class="card scroll"><table class="tbl" id="mTbl"></table></div><p class="mut small" id="mSum" style="margin-top:10px"></p>`;
  const list = () => rq.filter(r => !$("#mMo").value || r.trip_date.startsWith($("#mMo").value));
  const draw = () => {
    const L = list();
    $("#mTbl").innerHTML = `<tr><th>#</th><th>Transfer</th><th>Misafir</th><th>Güzergâh</th><th>Net fiyat</th><th>Durum</th><th>Bilgi</th></tr>` + (L.length ? L.map(r => `<tr>
      <td class="mut">${r.id}</td><td><b>${dateTR(r.trip_date)}</b> ${esc(r.trip_time || "")}<div class="mut small">${r.flight ? "Uçuş " + esc(r.flight) + " · " : ""}${r.pax} kişi${r.round_trip ? " · Gidiş-dönüş" : ""}</div></td>
      <td>${esc(r.guest_name)}</td><td>${esc(r.pickup)} → ${esc(r.dropoff)}</td><td><b>${r.net_eur != null ? eur(r.net_eur) : "–"}</b></td><td>${stBadge(r.status)}</td><td class="mut small">${esc(r.admin_note || "")}</td></tr>`).join("") : '<tr><td colspan="7" class="mut">Henüz talep yok. "Yeni transfer" sekmesinden oluşturabilirsiniz.</td></tr>');
    const ok = L.filter(r => r.status !== "iptal");
    $("#mSum").textContent = L.length ? `${L.length} talep · iptal hariç toplam net: ${eur(ok.reduce((a, r) => a + (+r.net_eur || 0), 0))}` : "";
  };
  $("#mMo").onchange = draw; draw();
  $("#mCsv").onclick = () => csv(`taleplerim-${$("#mMo").value || "tumu"}.csv`, [["No", "Tarih", "Saat", "Uçuş", "Misafir", "Nereden", "Nereye", "Kişi", "Gidiş-dönüş", "Net €", "Durum", "Bilgi"],
    ...list().map(r => [r.id, dateTR(r.trip_date), r.trip_time, r.flight, r.guest_name, r.pickup, r.dropoff, r.pax, r.round_trip ? "Evet" : "Hayır", r.net_eur, STATUS[r.status], r.admin_note])]);
};

/* ---------- Yeni transfer (acente) ---------- */
function combo(root, onPick) {
  const inp = $("input", root), box = $(".list", root); let res = [], hi = -1;
  const draw = () => { box.innerHTML = res.map((it, i) => `<div data-i="${i}" class="${i === hi ? "on" : ""}">${esc(it.label)}<small>${esc(it.sub || "")}</small></div>`).join(""); box.hidden = !res.length; };
  const search = () => {
    const q = fold(inp.value.trim()); onPick(null);
    if (q.length < 2) { res = ITEMS.filter(i => i.w === 0).slice(0, 30); hi = -1; draw(); return; }
    const words = q.split(/\s+/);
    res = ITEMS.filter(i => words.every(w => i.f.includes(w))).sort((a, b) => (a.w - b.w) || (!a.f.startsWith(q)) - (!b.f.startsWith(q))).slice(0, 40); hi = res.length ? 0 : -1; draw();
  };
  const pick = it => { inp.value = it.label; box.hidden = true; onPick(it); };
  inp.addEventListener("input", search); inp.addEventListener("focus", () => { if (!inp.value) search(); });
  inp.addEventListener("keydown", e => {
    if (box.hidden) return;
    if (e.key === "ArrowDown") { hi = Math.min(res.length - 1, hi + 1); draw(); e.preventDefault(); }
    else if (e.key === "ArrowUp") { hi = Math.max(0, hi - 1); draw(); e.preventDefault(); }
    else if (e.key === "Enter" && hi >= 0) { pick(res[hi]); e.preventDefault(); }
    else if (e.key === "Escape") box.hidden = true;
  });
  box.addEventListener("mousedown", e => { const d = e.target.closest("[data-i]"); if (d) { e.preventDefault(); pick(res[+d.dataset.i]); } });
  inp.addEventListener("blur", () => setTimeout(() => box.hidden = true, 150));
  return { set: it => { if (it) pick(it); } };
}
VIEWS.yeni = async p => {
  await Promise.all([loadSettings(), loadVeri(), loadKur()]);
  const S = SETTINGS.data, disc = +me.discount_pct || 0;
  const exKeys = [...Object.keys(S.EKSTRA || {}), ...Object.keys(S.EKSTRA_KISI || {})];
  const today = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  p.innerHTML = `<div class="grid" style="grid-template-columns:minmax(0,1.5fr) minmax(0,1fr)">
   <div class="card"><h2>Yeni transfer talebi</h2>
    <div class="grid g2 sec"><label>Nereden<div class="combo" id="cFrom"><input placeholder="Otel, bölge veya havalimanı yazın…" autocomplete="off"><div class="list" hidden></div></div></label>
     <label>Nereye<div class="combo" id="cTo"><input placeholder="Otel, bölge veya havalimanı yazın…" autocomplete="off"><div class="list" hidden></div></div></label></div>
    <div class="grid g4 sec"><label>Tarih<input id="rDate" type="date" min="${today}" required></label><label>Saat<input id="rTime" type="time" step="300"></label>
     <label>Uçuş no<input id="rFlight" maxlength="20" placeholder="TK 2412" autocapitalize="characters"></label>
     <label>Kişi<select id="rPax">${Array.from({ length: 14 }, (_, i) => `<option ${i === 1 ? "selected" : ""}>${i + 1}</option>`).join("")}</select></label></div>
    <div class="row sec"><label class="chip"><input type="radio" name="trip" value="1" checked> Tek yön</label><label class="chip"><input type="radio" name="trip" value="2"> Gidiş-dönüş</label></div>
    <h3>Ek hizmetler</h3><div class="chips sec">${exKeys.map(k => `<label class="chip"><input type="checkbox" data-ex="${k}"> ${esc(EX_NAMES[k] || k)} <span class="mut small">+${eur(S.EKSTRA_KISI && S.EKSTRA_KISI[k] != null ? S.EKSTRA_KISI[k] : S.EKSTRA[k])}${S.EKSTRA_KISI && S.EKSTRA_KISI[k] != null ? "/kişi" : ""}</span></label>`).join("")}</div>
    <div class="grid g2 sec"><label>Misafir adı soyadı<input id="rGuest" maxlength="120" autocomplete="off"></label><label>Not (isteğe bağlı)<input id="rNote" maxlength="1000" placeholder="Bebek koltuğu, oda no…"></label></div>
    <div class="note">Misafir bilgileri yalnızca bu transferin organizasyonu için kaydedilir ve Tunç VIP Transfer dışında kimseyle paylaşılmaz.</div></div>
   <div class="card" style="align-self:start;position:sticky;top:80px"><h2>Fiyat</h2><div id="rQuote" class="mut">Nereden ve nereye seçin.</div>
    <button class="btn" id="rSend" type="button" style="width:100%;margin-top:14px" disabled>Talebi gönder</button><p class="err" id="rErr"></p>
    <p class="mut small">Talep panele kaydedilir; ardından size WhatsApp mesajı hazırlanır, göndermek için WhatsApp'ta gönder tuşuna basmanız yeterlidir.</p></div></div>`;
  let from = null, to = null, q = null;
  const upd = () => {
    const d = km(from, to); const pax = +$("#rPax").value, legs = +$("input[name=trip]:checked").value, ex = $$("input[data-ex]:checked").map(i => i.dataset.ex);
    if (d == null) { q = null; $("#rQuote").innerHTML = "Nereden ve nereye seçin."; $("#rSend").disabled = true; return; }
    q = quote(d, legs, pax, ex, S); q.km = d * legs; q.net = Math.round(q.total * (1 - disc / 100) * 100) / 100;
    $("#rQuote").innerHTML = `<div class="kv sec"><b>Mesafe</b><span>${q.km} km</span><b>Transfer</b><span>${eur(q.base)}</span>${q.extras.map(e => `<b>${esc(EX_NAMES[e.k] || e.k)}</b><span>+${eur(e.eur)}${e.pp ? ` <span class="mut small">(${pax} × ${eur(e.pp)})</span>` : ""}</span>`).join("")}
      <b>Site fiyatı</b><span>${eur(q.total)}</span><b>İndiriminiz</b><span>%${disc.toLocaleString("tr-TR")}</span></div>
      <div class="mut small">Net fiyatınız</div><div class="price">${triple(q.net)}</div>${KUR ? `<div class="mut small">TCMB kuru, ${esc(KUR.tarih)}</div>` : ""}`;
    $("#rSend").disabled = false;
  };
  combo($("#cFrom"), it => { from = it; upd(); }).set(ITEMS.find(i => i.key === "AYT"));
  combo($("#cTo"), it => { to = it; upd(); });
  p.onchange = e => { if (e.target.matches("#rPax,input[name=trip],input[data-ex]")) upd(); };
  $("#rSend").onclick = async () => {
    const g = $("#rGuest").value.trim(), dt = $("#rDate").value; $("#rErr").textContent = "";
    if (!q) return; if (!dt) return $("#rErr").textContent = "Tarih seçin."; if (dt < today) return $("#rErr").textContent = "Geçmiş bir tarih seçilemez.";
    if (g.length < 2) return $("#rErr").textContent = "Misafir adını yazın.";
    const body = { guest_name: g, pickup: from.label, dropoff: to.label, trip_date: dt, trip_time: $("#rTime").value || null, flight: $("#rFlight").value.trim().toUpperCase() || null,
      pax: +$("#rPax").value, round_trip: $("input[name=trip]:checked").value === "2", extras: q.extras.map(e => ({ k: e.k, eur: e.eur })), km: q.km, price_eur: q.total, note: $("#rNote").value.trim() || null };
    const b = $("#rSend"); b.disabled = true;
    try {
      const [r] = await rest("requests", { method: "POST", body, headers: { Prefer: "return=representation" } });
      const msg = [`Merhaba, ${me.company || me.username} adına yeni transfer talebi (#${r.id}):`, "", `Misafir: ${r.guest_name}`, `Nereden: ${r.pickup}`, `Nereye: ${r.dropoff}`,
        `Tarih: ${dateTR(r.trip_date)}${r.trip_time ? " " + r.trip_time : ""}`, r.flight ? `Uçuş: ${r.flight}` : null, `Kişi: ${r.pax}${r.round_trip ? " · Gidiş-dönüş" : ""}`,
        r.extras.length ? `Ek hizmetler: ${r.extras.map(x => EX_NAMES[x.k] || x.k).join(", ")}` : null, `Net fiyat: ${eur(r.net_eur)}`, r.note ? `Not: ${r.note}` : null].filter(Boolean).join("\n");
      toast(`Talep #${r.id} kaydedildi.`);
      window.open(`https://wa.me/${C.WHATSAPP}?text=${encodeURIComponent(msg)}`, "_blank", "noopener");
      tab = "taleplerim"; history.replaceState(null, "", "#taleplerim"); show();
    } catch (er) { $("#rErr").textContent = "Gönderilemedi: " + er.message; b.disabled = false; }
  };
};

boot();
