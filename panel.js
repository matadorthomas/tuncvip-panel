/* Tunç VIP Transfer – yönetici ve B2B paneli (bağımlılıksız, Supabase REST/Auth API'leri) */
"use strict";
const C = PANEL_CONFIG;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
/* ================= DİL (i18n.js) =================
   Acente ekranları TR/EN/RU/UK; yönetici ekranları Türkçe. Giriş yapmış acentede profildeki dil geçerlidir
   (e-postalar da o dilde gider); giriş öncesinde bu cihazdaki seçim, o da yoksa tarayıcı dili. */
const LANG_KEY = "tvp_lang";
const okLang = l => Object.prototype.hasOwnProperty.call(LANGS, l);
const deviceLang = () => {
  const saved = localStorage.getItem(LANG_KEY); if (okLang(saved)) return saved;
  for (const l of navigator.languages || [navigator.language || ""]) { const k = String(l).slice(0, 2).toLowerCase(); if (okLang(k)) return k; }
  return "en";
};
let LANG = "tr", LOC = "tr-TR", langPicked = false;
// t("anahtar", {ad: değer}): değerler olduğu gibi eklenir; HTML'e girecekse çağıran esc() ile verir
const t = (k, v) => { let s = (I18N[LANG] && I18N[LANG][k]) ?? I18N.tr[k] ?? k; if (v && typeof s === "string") s = s.replace(/\{(\w+)\}/g, (m, n) => v[n] ?? m); return s; };
const eur = n => new Intl.NumberFormat(LOC, { style: "currency", currency: "EUR", currencyDisplay: "narrowSymbol", maximumFractionDigits: 0 }).format(n || 0);
const money = (n, cur) => new Intl.NumberFormat(LOC, { style: "currency", currency: cur, currencyDisplay: "narrowSymbol", maximumFractionDigits: 0 }).format(n || 0);
const dateTR = d => d ? new Date(d + (d.length === 10 ? "T12:00" : "")).toLocaleDateString(LOC) : "";
const dtTR = d => d ? new Date(d).toLocaleString(LOC, { dateStyle: "short", timeStyle: "short" }) : "";
// Tunç'a giden WhatsApp mesajları her zaman Türkçe
// Teklif edilen fiyatın para birimi: tutar TCMB kuruyla (panelde gösterilen kur) euroya çevrilir
const CURS = ["EUR", "TRY", "USD"], CUR_SYM = { EUR: "€", TRY: "₺", USD: "$" };
const toEur = (amt, cur) => cur === "EUR" ? amt : !KUR || !(KUR.EUR > 0) || (cur === "USD" && !(KUR.USD > 0)) ? NaN : cur === "TRY" ? amt / KUR.EUR : amt * KUR.USD / KUR.EUR;
const foreign = r => r.offer_cur && r.offer_cur !== "EUR" && r.offer_amt != null;
const offerAg = r => foreign(r) ? money(r.offer_amt, r.offer_cur) : eur(r.offer_eur);                       // acente: yazdığı tutar
const offerAdm = r => foreign(r) ? `${money(r.offer_amt, r.offer_cur)} (≈ ${eur(r.offer_eur)})` : eur(r.offer_eur); // yönetici: yazılan + euro
const offerRaw = r => r.offer_amt != null ? `${r.offer_amt} ${r.offer_cur}` : (r.offer_eur ?? "");
const eurTr = n => new Intl.NumberFormat("tr-TR", { style: "currency", currency: "EUR", maximumFractionDigits: 0 }).format(n || 0);
const dateTr = d => d ? new Date(d + "T12:00").toLocaleDateString("tr-TR") : "";
const fold = s => String(s || "").toLocaleLowerCase("tr").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ı/g, "i");
function toast(msg, bad) { const t = $("#toast"); t.textContent = msg; t.className = "toast" + (bad ? " bad" : ""); t.hidden = false; clearTimeout(toast.h); toast.h = setTimeout(() => t.hidden = true, bad ? 6000 : 3000); }
const photoUrl = p => /^https?:/.test(p) ? p : C.SITE + "/" + p.replace(/^\//, "");

/* ================= OTURUM ================= */
// "Bu cihazda açık kalsın" seçiliyse oturum localStorage'da (tarayıcı kapansa da kalır), değilse sessionStorage'da durur.
const SES_KEY = "tvp_ses";
const readSes = () => { try { return JSON.parse(localStorage.getItem(SES_KEY) || sessionStorage.getItem(SES_KEY) || "null"); } catch { return null; } };
let ses = readSes(), me = null;
const saveSes = s => {
  ses = s; localStorage.removeItem(SES_KEY); sessionStorage.removeItem(SES_KEY);
  if (s) (s.remember === false ? sessionStorage : localStorage).setItem(SES_KEY, JSON.stringify(s));
};
const sesFrom = (d, remember = ses ? ses.remember !== false : true) => ({ access_token: d.access_token, refresh_token: d.refresh_token, expires_at: d.expires_at || Math.floor(Date.now() / 1000) + (d.expires_in || 3600), uid: d.user && d.user.id, remember });
// Başka sekme oturumu yenilediyse ya da çıkış yaptıysa bu sekme de onu kullanır.
addEventListener("storage", e => {
  if (e.key !== SES_KEY || e.storageArea !== localStorage) return;
  const n = readSes();
  if (n) ses = n; else if (ses && ses.remember !== false) { ses = null; me = null; show(); }
});

async function authPost(path, body) {
  const r = await fetch(C.SUPABASE_URL + "/auth/v1/" + path, { method: "POST", headers: { apikey: C.SUPABASE_KEY, "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(d.error_description || d.msg || d.message || "Hata"), { code: d.error_code || d.error, status: r.status });
  return d;
}
let refreshing = null;
const fresh = s => s && Date.now() / 1000 < s.expires_at - 60;
async function refreshSes() {
  const cur = readSes();                        // başka sekme az önce yenilemiş olabilir
  if (cur && cur.uid === ses.uid && fresh(cur)) { ses = cur; return; }
  if (cur && cur.uid === ses.uid) ses = cur;    // en güncel yenileme anahtarını kullan
  try { saveSes(sesFrom(await authPost("token?grant_type=refresh_token", { refresh_token: ses.refresh_token }))); }
  catch (e) {
    const again = readSes();                    // yarış: diğer sekme o sırada yenilediyse onunkini al
    if (again && fresh(again)) { ses = again; return; }
    throw e;
  }
}
async function token() {
  if (!ses) throw new Error("Oturum yok");
  if (!fresh(ses)) {
    // Sekmeler arasında aynı anda tek yenileme (destekleyen tarayıcılarda)
    refreshing = refreshing || (navigator.locks ? navigator.locks.request("tvp_refresh", refreshSes) : refreshSes()).finally(() => refreshing = null);
    try { await refreshing; }
    catch (e) { if (e.status) logout(true); throw e; }  // yalnızca sunucu oturumu reddederse çık; ağ hatasında oturum kalır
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

async function login(username, password, remember = true) {
  const u = username.trim().toLowerCase();
  const d = await authPost("token?grant_type=password", { email: u.includes("@") ? u : `${u}@${C.USER_DOMAIN}`, password });
  saveSes(sesFrom(d, remember));
}
async function logout(expired) {
  if (ses && !expired) { try { await fetch(C.SUPABASE_URL + "/auth/v1/logout", { method: "POST", headers: { apikey: C.SUPABASE_KEY, Authorization: "Bearer " + ses.access_token } }); } catch {} }
  saveSes(null); me = null; setLang(deviceLang()); show();
  if (expired) $("#lgErr").textContent = t("expired");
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
let ITEMS = [], BYID = {}, PL_TR = {};
function buildItems() {
  BYID = Object.fromEntries(PLACES.map(p => [p.id, p]));
  PL_TR = Object.fromEntries(PLACES.map(p => [p.n.tr || p.n.en, p]));
  // label: talebe kaydedilen (Türkçe) ad; ekranda itemLabel/itemSub seçili dilde gösterir. Arama her dildeki adla çalışır.
  ITEMS = PLACES.map(p => ({ key: p.id, label: p.n.tr || p.n.en, air: p.t === "air", place: p, w: 0 }));
  HOTELS.forEach(([h, r, la, lo, ru, inf], i) => BYID[r] && ITEMS.push({ key: "h:" + i, label: h, alt: ru, reg: r, inf, place: BYID[r], w: 1 }));
  RESTAURANTS.forEach(([h, r, la, lo, ru, inf], i) => BYID[r] && ITEMS.push({ key: "r:" + i, label: h, alt: ru, reg: r, inf, place: BYID[r], w: 2 }));
  POIS.forEach(([h, r, la, lo, ru, k, ex], i) => { const b = BYID[r]; if (b) ITEMS.push({ key: "p:" + i, label: h, alt: ru, reg: r, pk: k, place: ex ? { id: "p:" + i, pos: b.pos, spur: b.spur + ex } : b, w: 2 }); });
  ITEMS.forEach(it => it.f = fold([it.label, it.alt || "", ...(it.w === 0 ? Object.values(it.place.n || {}) : [])].join(" ")));
  return ITEMS;
}
const placeName = p => (p && p.n && (p.n[LANG] || p.n.en || p.n.tr)) || "";   // veri.js'te Ukraynaca ad yok → İngilizce
// Talepte kayıtlı (Türkçe) yer adı seçili dilde gösterilir; listede olmayan (otel, serbest metin) olduğu gibi kalır
const placeDisp = s => PL_TR[s] ? placeName(PL_TR[s]) : s;
const route = r => `${esc(placeDisp(r.pickup))} → ${esc(placeDisp(r.dropoff))}`;
const pct = n => LANG === "tr" ? "%" + (+n).toLocaleString(LOC) : (+n).toLocaleString(LOC) + "%";
const itemLabel = it => it.w === 0 ? placeName(it.place) : it.label;
const itemSub = it => it.w === 0 ? t(it.air ? "airport" : "region")
  : placeName(BYID[it.reg]) + (it.inf ? " · " + it.inf : "") + (it.pk ? " · " + ((POI_KIND[LANG] || POI_KIND.en || POI_KIND.tr || {})[it.pk] || it.pk) : "");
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

// EX_NAMES / STATUS / KINDS seçili dile göre setLang() ile doldurulur (yönetici ekranı Object.entries ile de kullanır)
const EX_NAMES = { champ: "Şampanya", wine: "Şarap", flower: "Çiçek buketi", ps5: "PS5", snack: "Snack sepeti", soft: "Soft içecek kovası" };
const EX_TR = { ...EX_NAMES };
const STATUS = { teklif_bekliyor: "Teklif bekliyor", teklif: "Teklif verildi", bekliyor: "Kabul edildi", onaylandi: "Onaylandı", tamamlandi: "Tamamlandı", iptal: "İptal" };
// B2B hesap türleri (acente / işletme): yetkileri aynı, yalnızca etiket ve süzme için (sql/003_hesap_turu.sql)
const KINDS = { acente: "Acente", isletme: "İşletme" };
const kindOf = u => (u && u.role === "admin") ? t("kind_admin") : KINDS[u && u.kind] || KINDS.acente;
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

// E-posta bildirimi: sunucu talebin gerçek durumuna bakıp kime ne gideceğine karar verir (supabase/functions/bildirim)
const notify = id => { if (id) fn("bildirim", { id }).catch(() => {}); };
const okEmail = s => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s) && s.length <= 120;

function csv(name, rows) {
  const q = v => { const s = String(v ?? ""); return /[;"\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const blob = new Blob(["﻿" + rows.map(r => r.map(q).join(";")).join("\r\n")], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/* ================= GÖRÜNÜM ================= */
const TABS = {
  admin: [["talepler", "Talepler"], ["fiyatlar", "Fiyatlar"], ["araclar", "Araçlar"], ["kullanicilar", "Kullanıcılar"], ["kur", "Kur"], ["site", "Site"], ["hesap", "Hesabım"]],
  b2b: [["yeni", "Yeni transfer"], ["taleplerim", "Taleplerim"], ["toplu", "Toplu talep"], ["kur", "Kur"], ["hesap", "Hesabım"]],
};
let tab = null;
async function show() {
  const logged = !!(ses && me);
  $("#vLogin").hidden = logged; $("#vSignup").hidden = true; $("#vApp").hidden = !logged; $("#who").hidden = !logged;
  $("#langSel").hidden = logged && me.role === "admin";
  if (!logged) { setTimeout(() => $("#lgUser").focus(), 50); return; }
  $("#whoName").textContent = me.company ? `${me.username} · ${me.company}` : me.username;
  $("#whoRole").textContent = kindOf(me);
  const tabs = TABS[me.role];
  const want = (location.hash || "").slice(1);
  tab = tabs.some(t => t[0] === want) ? want : tabs[0][0];
  $("#tabs").innerHTML = tabs.map(([k, l]) => `<button type="button" data-t="${k}" class="${k === tab ? "on" : ""}">${me.role === "b2b" ? t("tab_" + k) : l}</button>`).join("") + (me.role === "admin" ? `<a class="btn ghost" href="muhasebe/" style="text-decoration:none;align-self:center">Muhasebe ↗</a>` : "");
  render();
}
$("#tabs").addEventListener("click", e => { const b = e.target.closest("button[data-t]"); if (!b) return; tab = b.dataset.t; history.replaceState(null, "", "#" + tab); $$("#tabs button").forEach(x => x.classList.toggle("on", x === b)); render(); });
async function render() {
  const p = $("#pane"); p.onclick = p.onchange = null; p.innerHTML = `<p class="mut">${t("loading")}</p>`;
  try { await VIEWS[tab](p); } catch (e) { p.innerHTML = `<p class="err">${t("load_err", { e: esc(e.message) })}</p>`; }
}

async function boot() {
  if (ses) {
    try {
      await token();
      const [p] = await rest(`profiles?select=*&id=eq.${ses.uid}`);
      if (!p || !p.active) {
        await logout();
        $("#lgErr").textContent = t(!p ? "no_access" : p.approved === false ? "not_approved" : "frozen");
        return;
      }
      me = p;
      if (p.role !== "b2b") setLang("tr");                    // yönetici ekranları Türkçe
      else if (okLang(p.lang)) {
        // Giriş ekranında dil seçildiyse profile yazılır (e-postalar o dilde gider); yoksa profildeki dil kullanılır
        if (langPicked && p.lang !== LANG) rest("rpc/dil_ayarla", { method: "POST", body: { p_lang: LANG } }).then(() => p.lang = LANG).catch(() => {});
        else { setLang(p.lang); localStorage.setItem(LANG_KEY, p.lang); }
      }
    } catch (e) {
      if (e instanceof TypeError) { show(); $("#lgErr").textContent = t("offline"); return; }
      if (ses) saveSes(null);
    }
  }
  show();
}
$("#fLogin").addEventListener("submit", async e => {
  e.preventDefault(); const b = e.submitter || $("#fLogin button"); b.disabled = true; $("#lgErr").textContent = "";
  try { await login($("#lgUser").value, $("#lgPass").value, $("#lgRemember").checked); $("#lgPass").value = ""; await boot(); }
  catch (er) { $("#lgErr").textContent = er.status === 400 ? t("bad_login") : t("login_fail", { e: er.message }); }
  finally { b.disabled = false; }
});
$("#logout").onclick = () => logout();

function setLang(l) {
  LANG = okLang(l) ? l : "tr"; LOC = LOCALES[LANG]; document.documentElement.lang = LANG;
  Object.keys(STATUS).forEach(k => STATUS[k] = t("st_" + k));
  Object.keys(EX_NAMES).forEach(k => EX_NAMES[k] = t("ex_" + k));
  Object.keys(KINDS).forEach(k => KINDS[k] = t("kind_" + k));
  $$("[data-l]").forEach(e => e.textContent = t(e.dataset.l));
  $$("[data-lh]").forEach(e => e.innerHTML = t(e.dataset.lh));    // yalnızca i18n.js'teki sabit HTML
  const sel = $("#langSel"); if (sel) sel.value = LANG;
}
$("#langSel").innerHTML = Object.entries(LANGS).map(([k, l]) => `<option value="${k}">${l}</option>`).join("");
$("#langSel").onchange = async e => {
  const l = e.target.value; langPicked = true; localStorage.setItem(LANG_KEY, l); setLang(l);
  if (me && me.role === "b2b") {
    try { await rest("rpc/dil_ayarla", { method: "POST", body: { p_lang: l } }); me.lang = l; } catch {}
    show();
  }
};

/* ================= ÜYELİK BAŞVURUSU ================= */
const swap = signup => { $("#vLogin").hidden = signup; $("#vSignup").hidden = !signup; $("#lgErr").textContent = $("#suErr").textContent = ""; setTimeout(() => $(signup ? "#suCompany" : "#lgUser").focus(), 50); };
$("#toSignup").onclick = () => swap(true);
$("#toLogin").onclick = () => swap(false);
document.addEventListener("click", e => { if (!e.target.closest("#kvkkOpen")) return; e.preventDefault(); $("#kvkkText").hidden = !$("#kvkkText").hidden; });  // bağlantı dil değişince yeniden oluşur
// Sunucu (basvuru) Türkçe hata döndürür; bilinen iletiler seçili dile çevrilir
const SRV_ERR = { "Bu kullanıcı adı alınmış; başka bir ad seçin.": "srv_taken", "Şu an çok sayıda başvuru var; lütfen daha sonra tekrar deneyin veya bizi arayın.": "srv_busy", "Başvuru şu an alınamıyor.": "srv_closed" };
const srvErr = m => { if (!m) return t("su_fail"); const k = SRV_ERR[m] || Object.keys(I18N.tr).find(k => /^v_/.test(k) && I18N.tr[k] === m); return k ? t(k) : LANG === "tr" ? m : t("su_fail"); };
$("#fSignup").addEventListener("submit", async e => {
  e.preventDefault(); const b = e.submitter || $("#fSignup button[type=submit]"); $("#suErr").textContent = "";
  const v = id => $(id).value.trim();
  const body = { kind: $("#suKind").value, company: v("#suCompany"), contact: v("#suContact"), phone: v("#suPhone"), email: v("#suEmail").toLowerCase(), username: v("#suUser").toLowerCase(), password: $("#suPass").value, kvkk: $("#suKvkk").checked, website: $("#suWeb").value, lang: LANG };
  // Sunucu da aynı kuralları denetler; burada yalnızca hızlı uyarı
  if (body.company.length < 2) return $("#suErr").textContent = t("v_company");
  if (body.contact.length < 2) return $("#suErr").textContent = t("v_contact");
  if (!/^\+?[0-9 ()-]{7,20}$/.test(body.phone)) return $("#suErr").textContent = t("v_phone");
  if (!okEmail(body.email)) return $("#suErr").textContent = t("v_email");
  if (!/^[a-z0-9._-]{3,30}$/.test(body.username)) return $("#suErr").textContent = t("v_user");
  if (body.password.length < 10) return $("#suErr").textContent = t("v_pass");
  if (!body.kvkk) return $("#suErr").textContent = t("v_kvkk");
  b.disabled = true;
  try {
    const r = await fetch(C.SUPABASE_URL + "/functions/v1/basvuru", { method: "POST", headers: { apikey: C.SUPABASE_KEY, Authorization: "Bearer " + C.SUPABASE_KEY, "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(srvErr(d.error));
    $("#fSignup").reset(); $("#kvkkText").hidden = true; swap(false);
    $("#lgUser").value = body.username;
    $("#lgErr").innerHTML = `<span class="ok">${esc(t("su_ok"))}</span>`;
  } catch (er) { $("#suErr").textContent = er.message; }
  finally { b.disabled = false; }
});

/* ================= SEKMELER ================= */
const VIEWS = {};

/* ---------- Kur ---------- */
/* ---- Site yayın durumu (bakım): settings.data.bakim = { kapali, zaman, kim } ----
   Site her açılışta bu ayara bakar (kapalıysa /bakim.html). GitHub'daki "bakim" işi 10 dakikada bir
   aynı ayara bakıp sunucudaki sayfaları kaldırır ya da geri koyar; o işin durumu sitedeki durum.json'da. */
VIEWS.site = async p => {
  const S0 = await loadSettings();
  const b = (S0.data && S0.data.bakim) || { kapali: false };
  let dosya = null;
  try { const r = await fetch(C.SITE + "/durum.json?t=" + Date.now(), { cache: "no-store" }); dosya = r.ok ? await r.json() : null; } catch { dosya = null; }
  const kapali = b.kapali === true, esit = dosya && (dosya.kapali === true) === kapali;
  const dosyaTxt = !dosya ? '<span class="mut">okunamadı</span>'
    : esit ? (kapali ? '<span class="st st-iptal">Kaldırıldı</span> · sunucuda yalnızca bakım sayfası var' : '<span class="st st-onaylandi">Yayında</span>')
    : `<span class="st st-teklif_bekliyor">Güncelleniyor</span> · ${kapali ? "sayfalar sunucudan kaldırılıyor" : "sayfalar geri yükleniyor"} (genelde 10–30 dk)`;
  p.innerHTML = `<div class="grid g2">
    <div class="card"><h2>tuncviptransfer.com</h2><div class="kv">
      <b>Ziyaretçiler</b><span>${kapali ? '<span class="st st-iptal">Bakım ekranını görüyor</span>' : '<span class="st st-onaylandi">Siteyi görüyor</span>'}</span>
      <b>Sunucudaki sayfalar</b><span>${dosyaTxt}</span>
      <b>Son değişiklik</b><span>${b.zaman ? `${dtTR(b.zaman)} · ${esc(b.kim || "")}` : "–"}</span></div>
      <div class="row" style="margin-top:16px">${kapali
        ? '<button class="btn" id="stToggle" type="button">Siteyi yeniden yayına al</button>'
        : '<button class="btn danger" id="stToggle" type="button">Siteyi yayından kaldır</button>'}
        <button class="btn ghost" id="stRefresh" type="button">Durumu yenile</button></div>
      <p class="err" id="stErr"></p></div>
    <div class="card"><h2>Nasıl çalışır?</h2><p class="mut small">
      <b>Yayından kaldırınca:</b> sitenin tüm sayfaları (31 dil) ziyaretçiyi hemen bakım ekranına yönlendirir; fiyat, rezervasyon ve WhatsApp görünmez, arama motorlarına "dizine ekleme" denir.
      Ardından birkaç dakika içinde sayfalar sunucudan da kaldırılır ve yedeklenir.<br><br>
      <b>Yeniden yayına alınca:</b> ziyaretçiler hemen siteyi görür; sayfalar yedekten birkaç dakika içinde geri yüklenir.<br><br>
      Panel, kur ve araç fotoğrafları bu süreçten etkilenmez.</p></div></div>`;
  $("#stRefresh").onclick = () => render();
  $("#stToggle").onclick = async () => {
    const yeni = !kapali;
    if (!confirm(yeni
      ? "tuncviptransfer.com yayından kaldırılsın mı?\n\nZiyaretçiler hemen bakım ekranını görür; sayfalar birkaç dakika içinde sunucudan da kaldırılır."
      : "tuncviptransfer.com yeniden yayına alınsın mı?\n\nZiyaretçiler hemen siteyi görür.")) return;
    const btn = $("#stToggle"); btn.disabled = true; $("#stErr").textContent = "";
    try {
      const cur = await loadSettings();   // fiyatları ezmemek için en güncel ayarın üzerine yaz
      const data = { ...cur.data, bakim: { kapali: yeni, zaman: new Date().toISOString(), kim: me.username } };
      await rest("settings?id=eq.1", { method: "PATCH", body: { data } });
      toast(yeni ? "Site yayından kaldırıldı. Ziyaretçiler bakım ekranını görüyor." : "Site yeniden yayında.");
      render();
    } catch (e) { $("#stErr").textContent = "Kaydedilemedi: " + e.message; btn.disabled = false; }
  };
};

VIEWS.kur = async p => {
  await Promise.all([loadKur(), SETTINGS || loadSettings()]);
  if (!KUR) { p.innerHTML = `<p class="err">${t("kur_none")}</p>`; return; }
  const R = SETTINGS.data.TL_YUVARLA || 100;
  p.innerHTML = `<div class="grid g2">
    <div class="card"><h2>${t("kur_h")}</h2><div class="kv">
      <b>${t("kur_date")}</b><span>${esc(KUR.tarih)} (${esc(t("kur_bulletin", { b: KUR.bulten || "–" }))})</span>
      <b>1 €</b><span>${KUR.EUR.toLocaleString(LOC, { minimumFractionDigits: 4 })} ₺</span>
      <b>1 $</b><span>${KUR.USD.toLocaleString(LOC, { minimumFractionDigits: 4 })} ₺</span>
      <b>€ / $</b><span>${(KUR.EUR / KUR.USD).toLocaleString(LOC, { maximumFractionDigits: 4 })}</span>
      <b>${t("kur_source")}</b><span>${esc(KUR.kaynak || "TCMB")} · ${t("kur_auto")}</span></div></div>
    <div class="card"><h2>${t("conv_h")}</h2>
      <label>${t("conv_amount")}<input id="kvIn" type="number" min="0" step="1" value="100"></label>
      <p class="price" id="kvOut" style="margin:12px 0 4px"></p>
      <p class="mut small">${esc(t("conv_note", { r: R }))}</p></div></div>`;
  const f = () => { const v = +$("#kvIn").value || 0; $("#kvOut").innerHTML = `${money(conv(v, "TRY"), "TRY")} <small>· ${money(conv(v, "USD"), "USD")}</small>`; };
  $("#kvIn").oninput = f; f();
};

/* ---------- Hesabım ---------- */
VIEWS.hesap = async p => {
  p.innerHTML = `<div class="card narrow"><h2>${t("pw_h")}</h2>
    <p class="mut small">${t("acc_user")}: <b>${esc(me.username)}</b>${me.role === "b2b" ? ` · ${t("acc_disc")}: <b>${pct(me.discount_pct)}</b><br>${t("acc_email")}: <b>${esc(me.email || t("acc_noemail"))}</b> <span class="mut">${t("acc_email_hint")}</span>` : ""}</p>
    <label>${t("pw_new")}<input id="pw1" type="password" autocomplete="new-password" minlength="10"></label>
    <label>${t("pw_new2")}<input id="pw2" type="password" autocomplete="new-password"></label>
    <button class="btn" id="pwSave" type="button">${t("pw_btn")}</button><p class="err" id="pwErr"></p></div>`;
  $("#pwSave").onclick = async () => {
    const a = $("#pw1").value, b = $("#pw2").value; $("#pwErr").textContent = "";
    if (a.length < 10) return $("#pwErr").textContent = t("pw_short");
    if (a !== b) return $("#pwErr").textContent = t("pw_diff");
    try { await api("/auth/v1/user", { method: "PUT", body: { password: a } }); $("#pw1").value = $("#pw2").value = ""; toast(t("pw_ok")); }
    catch (e) { $("#pwErr").textContent = t("pw_fail", { e: e.message }); }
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
    try {
      const cur = await loadSettings();   // bu arada Site bölümünden yayın durumu değişmiş olabilir; onu koru
      if (cur && cur.data && cur.data.bakim) S.bakim = cur.data.bakim; else delete S.bakim;
      await rest("settings?id=eq.1", { method: "PATCH", body: { data: S, updated_at: new Date().toISOString(), updated_by: ses.uid } }); toast("Fiyatlar kaydedildi. Site birkaç saniye içinde yeni fiyatları gösterir."); render(); }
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
  p.innerHTML = `${pend.length ? `<div class="card sec" id="pendCard"><h2>Onay bekleyen başvurular (${pend.length})</h2><div class="scroll"><table class="tbl"><tr><th>Başvuru</th><th>Tür</th><th>Firma</th><th>Yetkili · telefon · e-posta</th><th>İndirim %</th><th></th></tr>
    ${pend.map((u, i) => `<tr><td><b>${esc(u.username)}</b><div class="mut small">${dtTR(u.created_at)}</div></td><td>${kindOf(u)}</td><td>${esc(u.company)}</td><td>${esc(u.contact)}${u.email ? `<div class="mut small">${esc(u.email)}</div>` : ""}</td>
     <td style="width:90px"><input data-pd="${i}" type="number" min="0" max="60" step="0.5" value="0"></td>
     <td><div class="row"><button class="btn sm" data-ok="${i}" type="button">Onayla</button><button class="btn danger sm" data-no="${i}" type="button">Reddet</button></div></td></tr>`).join("")}</table></div></div>` : ""}
   <div class="card sec"><h2>Yeni hesap</h2>
    <div class="grid g3"><label>Kullanıcı adı<input id="nU" placeholder="ornek.tur" autocapitalize="none" spellcheck="false" maxlength="30"></label>
     <label>Şifre (en az 10 karakter)<input id="nP" type="text" autocomplete="off" spellcheck="false"></label>
     <label>İndirim oranı (%)<input id="nD" type="number" min="0" max="60" step="0.5" value="10"></label>
     <label>Firma (acente / işletme)<input id="nC" maxlength="120"></label><label>Yetkili / telefon<input id="nT" maxlength="200"></label><label>E-posta (bildirimler)<input id="nE" type="email" maxlength="120" autocomplete="off"></label>
     <label>Tür<select id="nR">${kindOpts("acente")}<option value="admin">Yönetici</option></select></label></div>
    <div class="row" style="margin-top:12px"><button class="btn" id="nSave" type="button">Hesap aç</button><button class="btn ghost" id="nGen" type="button">Güçlü şifre üret</button>
     <span class="mut small">Kullanıcı adı ve şifreyi hesap sahibine güvenli bir yoldan iletin; şifre bir daha gösterilmez.</span></div><p class="err" id="nErr"></p></div>
   <div class="card"><div class="row sec"><h2 style="margin:0">Hesaplar</h2><span class="spacer"></span><select id="uKd" style="width:auto"><option value="">Tüm türler</option>${kindOpts("")}<option value="admin">Yönetici</option></select></div><div class="scroll"><table class="tbl" id="uTbl"><tr><th>Kullanıcı</th><th>Tür</th><th>Firma</th><th>Yetkili</th><th>E-posta</th><th>İndirim %</th><th>Durum</th><th></th></tr>
    ${us.map((u, i) => `<tr data-i="${i}" data-kind="${u.role === "admin" ? "admin" : esc(u.kind || "acente")}"><td><b>${esc(u.username)}</b><div class="mut small">${dateTR(u.created_at.slice(0, 10))}</div></td><td>${u.role === "admin" ? "Yönetici" : `<select data-c="kind" style="width:auto">${kindOpts(u.kind || "acente")}</select>`}</td>
     <td><input data-c="company" value="${esc(u.company)}"></td><td><input data-c="contact" value="${esc(u.contact)}"></td><td><input data-c="email" type="email" maxlength="120" value="${esc(u.email)}"></td>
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
    $("#nErr").textContent = ""; const em0 = $("#nE").value.trim();
    if (em0 && !okEmail(em0)) return $("#nErr").textContent = "E-posta adresi geçersiz.";
    const b = $("#nSave"); b.disabled = true;
    try {
      const t = $("#nR").value, role = t === "admin" ? "admin" : "b2b";
      const r = await fn("kullanici-yonet", { action: "create", username: $("#nU").value, password: $("#nP").value, discount_pct: +$("#nD").value, company: $("#nC").value, contact: $("#nT").value, role });
      // Tür ve e-posta, hesap açıldıktan sonra yönetici yetkisiyle yazılır (varsayılan: acente, e-posta yok)
      const extra = {}, em = $("#nE").value.trim().toLowerCase();
      if (role === "b2b" && t !== "acente") extra.kind = t;
      if (em) extra.email = em;
      if (Object.keys(extra).length && r && r.profile) {
        try { await rest(`profiles?id=eq.${r.profile.id}`, { method: "PATCH", body: extra }); }
        catch (er) { toast("Hesap açıldı ama tür/e-posta kaydedilemedi; listeden düzeltin: " + er.message, true); render(); return; }
      }
      toast("Hesap açıldı: " + $("#nU").value.trim().toLowerCase()); render();
    } catch (e) { $("#nErr").textContent = e.message; } finally { b.disabled = false; }
  };
  $("#uTbl").onclick = async e => {   // (#pendCard tablosu da olabilir; bu yüzden kimlikle seçilir)
    const b = e.target.closest("button"); if (!b) return; const d = b.dataset; const i = +(d.s ?? d.a ?? d.p ?? d.x); const u = us[i]; const tr = b.closest("tr");
    try {
      if (d.s != null) {
        const body = {}; $$("[data-c]", tr).forEach(x => body[x.dataset.c] = x.type === "number" ? +x.value : (x.value.trim() || null));
        if (body.email != null) { body.email = body.email.toLowerCase(); if (!okEmail(body.email)) return toast("E-posta adresi geçersiz.", true); }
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

/* ---------- Talep yardımcıları ---------- */
const OPEN = ["teklif_bekliyor", "teklif"];                       // toplu talebin teklif aşaması
const isOpenBatch = r => OPEN.includes(r.status);              // teklif aşamasındaki talepler (tek talep = tek satırlık grup)
const priceOf = r => r.final_eur != null ? +r.final_eur : r.net_eur != null ? +r.net_eur : null;
const priceCell = r => priceOf(r) == null ? "–" : r.final_eur != null ? `<b>${eur(r.final_eur)}</b><div class="mut small">${t("p_final")}</div>` : `<b>≈ ${eur(r.net_eur)}</b><div class="mut small">${t("p_approx")}</div>`;
const tripCell = r => `<b>${dateTR(r.trip_date)}</b> ${esc(r.trip_time || "")}<div class="mut small">${r.flight ? t("trip_flight", { f: esc(r.flight) }) + " · " : ""}${t("trip_pax", { n: r.pax })}${r.round_trip ? " · " + t("round_trip") : ""}</div>`;
// Telefonu wa.me biçimine çevir (TR numaraları için 90 ekler)
const waNum = s => { const d = String(s || "").replace(/\D/g, ""); if (d.length < 10) return ""; return d.length === 10 ? "90" + d : d.startsWith("0") ? "9" + d : d; };
const groupBatches = rq => { const g = {}; rq.filter(isOpenBatch).forEach(r => (g[r.batch_id] ||= []).push(r)); Object.values(g).forEach(a => a.sort((x, y) => x.trip_date.localeCompare(y.trip_date) || x.id - y.id)); return g; };
// Serbest yazılmış yer adını listedeki bir yere eşle (yalnızca fiyat önerisi için)
function matchPlace(text) {
  const q = fold(text).trim(); if (q.length < 3 || !ITEMS.length) return null;
  return ITEMS.find(i => fold(i.label) === q) || ITEMS.filter(i => i.f.includes(q)).sort((a, b) => a.w - b.w)[0] || null;
}
// Toplu talepte yalnızca listedeki bir adla birebir eşleşen yer fiyatlanır (yanlış eşleşmeyle otomatik kabul olmasın)
function exactPlace(text) {
  const q = fold(text).trim(); if (!q || !ITEMS.length) return null;
  return ITEMS.find(i => fold(i.label) === q || (i.alt && fold(i.alt) === q) || (i.w === 0 && Object.values(i.place.n || {}).some(n => fold(n) === q))) || null;
}
// Talebin site fiyatı (indirimsiz, ek hizmetler dahil); yer bulunamazsa null
function siteFor(r, S, exact) {
  const f = exact ? exactPlace : matchPlace, a = f(r.pickup), b = f(r.dropoff), d = km(a, b); if (d == null) return null;
  return { km: d * (r.round_trip ? 2 : 1), total: quote(d, r.round_trip ? 2 : 1, r.pax, (r.extras || []).map(x => x.k), S).total };
}
function suggestNet(r, S, disc) {
  const d = km(matchPlace(r.pickup), matchPlace(r.dropoff)); if (d == null) return null;
  return Math.round(quote(d, r.round_trip ? 2 : 1, r.pax, [], S).total * (1 - disc / 100));
}

/* ---------- Talepler (yönetici) ---------- */
VIEWS.talepler = async p => {
  const [rq, us] = await Promise.all([rest("requests?select=*&order=trip_date.desc,id.desc&limit=1000"), rest("profiles?select=id,username,company,contact,email,role,kind,discount_pct")]);
  const U = Object.fromEntries(us.map(u => [u.id, u]));
  const BN = {}; rq.forEach(r => r.batch_id && (BN[r.batch_id] = (BN[r.batch_id] || 0) + 1));
  const nameOf = id => (U[id] || {}).company || (U[id] || {}).username || "–";
  const groups = groupBatches(rq), G = Object.entries(groups), single = rq.filter(r => !isOpenBatch(r));
  p.innerHTML = `${G.length ? `<h2>Teklif bekleyen talepler</h2><div class="grid sec" id="bWrap"><p class="mut">Yükleniyor…</p></div>` : ""}
   <div class="row sec"><h2 style="margin:0">Transfer talepleri</h2><span class="spacer"></span>
    <select id="tSt" style="width:auto"><option value="">Tüm durumlar</option>${Object.entries(STATUS).filter(([k]) => !OPEN.includes(k)).map(([k, l]) => `<option value="${k}">${l}</option>`).join("")}</select>
    <select id="tKd" style="width:auto"><option value="">Tüm türler</option>${kindOpts("")}</select>
    <select id="tAg" style="width:auto"><option value="">Tüm hesaplar</option>${us.filter(u => single.some(r => r.agency_id === u.id)).map(u => `<option value="${u.id}">${esc(u.company || u.username)}</option>`).join("")}</select>
    <input id="tMo" type="month" style="width:auto"><button class="btn ghost" id="tCsv" type="button">Excel'e aktar</button></div>
   <div class="card scroll"><table class="tbl" id="tTbl"></table></div>
   <p class="mut small" style="margin-top:10px">Akış: talep → teklif (yukarıdaki kartlar) → acente kabul eder ("Kabul edildi") ya da reddeder ("İptal") → siz plaka, şoför ve telefonu yazıp "Onaylandı" yaparsınız. Araç ve şoför bilgisi acenteye yalnızca "Onaylandı" veya "Tamamlandı" iken gösterilir.</p>`;

  /* Toplu talepler: satır satır teklif */
  if (G.length) {
    await Promise.all([loadSettings(), loadVeri().catch(() => null)]);
    const S = SETTINGS.data;
    $("#bWrap").innerHTML = G.map(([bid, rows]) => {
      const u = U[rows[0].agency_id] || {}, sent = rows.every(r => r.status === "teklif");
      return `<div class="card" data-b="${bid}"><div class="row sec"><div><b>${esc(nameOf(rows[0].agency_id))}</b> <span class="mut small">${kindOf(u)} · ${rows.length > 1 ? rows.length + " transfer (toplu)" : "Talep #" + rows[0].id} · ${dtTR(rows[0].created_at)}${u.contact ? " · " + esc(u.contact) : ""}</span></div><span class="spacer"></span>${stBadge(sent ? "teklif" : "teklif_bekliyor")}</div>
       <div class="scroll"><table class="tbl"><tr><th>#</th><th>Transfer</th><th>Misafir</th><th>Güzergâh</th><th>Acente önerisi</th><th>Sistem önerisi</th><th style="width:120px">Teklif €</th>${rows.length > 1 ? "<th></th>" : ""}</tr>
       ${rows.map(r => { const sg = r.net_eur != null ? Math.round(+r.net_eur) : suggestNet(r, S, +u.discount_pct || 0); return `<tr><td class="mut">${r.id}${r.status === "teklif" ? '<div class="small">teklif verildi</div>' : ""}</td><td>${tripCell(r)}</td><td>${esc(r.guest_name)}${r.note ? `<div class="mut small">${esc(r.note)}</div>` : ""}</td>
         <td>${esc(r.pickup)} → ${esc(r.dropoff)}${(r.extras || []).length ? `<div class="mut small">${r.extras.map(x => esc(EX_NAMES[x.k] || x.k)).join(", ")}</div>` : ""}</td><td>${r.offer_eur != null ? `<b>${offerAdm(r)}</b>` : '<span class="mut">–</span>'}</td><td class="mut">${sg != null ? eur(sg) : "–"}</td><td><input type="number" min="0" step="1" data-of="${r.id}" value="${r.final_eur ?? (r.offer_eur != null ? Math.round(+r.offer_eur) : null) ?? sg ?? ""}"></td>${rows.length > 1 ? `<td><button class="btn ghost sm" data-split="${r.id}" type="button" title="Bu satırı ayrı bir talep yap">Ayır</button></td>` : ""}</tr>`; }).join("")}</table></div>
       <div class="row" style="margin-top:10px"><b data-sum="${bid}"></b><span class="mut small">${rows.length > 1 ? "Bir satırı &quot;Ayır&quot; ile ayrı talebe çevirip ayrıca teklif verebilir, kabul edebilir ya da iptal edebilirsiniz; kalanlar toplu olarak işlenir. " : ""}Teklif kutusu acentenin önerisiyle, öneri yoksa sistem önerisiyle dolar. Sistem önerisi: acentenin indirimli yaklaşık fiyatı (toplu satırda yer adı listede bulunursa hesaplanır).</span><span class="spacer"></span>
        <button class="btn danger sm" data-bx="${bid}" type="button">${rows.length > 1 ? "Tümünü iptal et" : "İptal et"}</button>${rows.some(r => r.offer_eur != null) ? `<button class="btn ghost" data-ba="${bid}" type="button">${rows.length > 1 ? "Acente fiyatlarını kabul et" : "Acente fiyatını kabul et"}</button>` : ""}<button class="btn" data-bs="${bid}" type="button">${sent ? "Teklifi güncelle" : "Teklifi gönder"}</button></div></div>`;
    }).join("");
    const sum = bid => { $(`[data-sum="${bid}"]`).textContent = "Toplam: " + eur($$(`[data-b="${bid}"] input[data-of]`).reduce((a, i) => a + (+i.value || 0), 0)); };
    G.forEach(([bid]) => sum(bid));
    $("#bWrap").oninput = e => { const c = e.target.closest("[data-b]"); if (c) sum(c.dataset.b); };
    $("#bWrap").onclick = async e => {
      const b = e.target.closest("button"); if (!b) return;
      if (b.dataset.split) {   // satırı toplu talepten ayır: kendi talep grubuna (yeni batch_id) taşınır
        const r = Object.values(groups).flat().find(x => String(x.id) === b.dataset.split); if (!r) return;
        if (!confirm(`Talep #${r.id} (${r.guest_name}) toplu talepten ayrılsın mı?\nAyrı bir talep olarak teklif verebilir, kabul edebilir ya da iptal edebilirsiniz; acente de ayrı yanıtlar.`)) return;
        b.disabled = true;
        try { await rest(`requests?id=eq.${r.id}&status=in.(teklif_bekliyor,teklif)`, { method: "PATCH", body: { batch_id: crypto.randomUUID() } }); toast(`Talep #${r.id} toplu talepten ayrıldı.`); render(); }
        catch (er) { toast("Kaydedilemedi: " + er.message, true); b.disabled = false; }
        return;
      }
      const bid = b.dataset.bs || b.dataset.bx || b.dataset.ba; if (!bid) return;
      const rows = groups[bid], u = U[rows[0].agency_id] || {};
      try {
        if (b.dataset.bx) {
          if (!confirm(rows.length > 1 ? `${rows.length} transferlik toplu talep iptal edilsin mi?` : `Talep #${rows[0].id} iptal edilsin mi?`)) return;
          await rest(`requests?batch_id=eq.${bid}&status=in.(teklif_bekliyor,teklif)`, { method: "PATCH", body: { status: "iptal" } }); notify(rows[0].id); toast("İptal edildi."); return render();
        }
        if (b.dataset.ba) {
          // Acentenin teklif ettiği fiyatı karşı teklif göndermeden kabul et: satır "Kabul edildi" olur, kesin fiyat = acentenin fiyatı
          const ok = rows.filter(r => r.offer_eur != null), rest_ = rows.length - ok.length, tot = ok.reduce((a, r) => a + +r.offer_eur, 0);
          if (!confirm(`${ok.length > 1 ? ok.length + " transferde acentenin fiyatı" : "Acentenin fiyatı"} (${eur(tot)}) kabul edilsin mi?` + (rest_ ? `\n${rest_} transferde acente fiyat yazmamış; onlar için teklif vermeye devam edebilirsiniz.` : "") + `\nSonra araç ve şoför atayıp "Onaylandı" yaparsınız.`)) return;
          b.disabled = true;
          await Promise.all(ok.map(r => rest(`requests?id=eq.${r.id}&status=in.(teklif_bekliyor,teklif)`, { method: "PATCH", body: { final_eur: +r.offer_eur, status: "bekliyor" } })));
          const n = waNum(u.contact);
          toast(`Acentenin fiyatı kabul edildi (${ok.length} transfer). Araç ve şoför atayıp "Onaylandı" yapın.` + (n ? " WhatsApp mesajı hazırlandı." : ""));
          if (n) window.open(`https://wa.me/${n}?text=${encodeURIComponent(`Merhaba, ${ok.length > 1 ? ok.length + " transferlik talebiniz" : "#" + ok[0].id + " numaralı talebiniz (" + ok[0].guest_name + ", " + dateTR(ok[0].trip_date) + ")"} için teklif ettiğiniz fiyat kabul edildi: ${eur(tot)}.\nAraç ve şoför bilgisi atandığında panelde görünecek: https://panel.tuncviptransfer.com/#taleplerim\n\nTunç VIP Transfer`)}`, "_blank", "noopener");
          return render();
        }
        const ins = $$(`[data-b="${bid}"] input[data-of]`);
        if (ins.some(i => i.value === "" || !(+i.value >= 0))) return toast("Her satıra bir teklif fiyatı girin.", true);
        b.disabled = true;
        await Promise.all(ins.map(i => rest(`requests?id=eq.${i.dataset.of}`, { method: "PATCH", body: { final_eur: +i.value, status: "teklif" } })));
        notify(rows[0].id);
        const total = ins.reduce((a, i) => a + +i.value, 0), n = waNum(u.contact);
        toast((u.email ? "Teklif kaydedildi; acenteye e-posta gönderiliyor." : "Teklif kaydedildi; acentenin e-postası kayıtlı değil.") + (n ? " WhatsApp mesajı da hazırlandı." : ""));
        if (n) window.open(`https://wa.me/${n}?text=${encodeURIComponent(`Merhaba, ${rows.length > 1 ? rows.length + " transferlik toplu talebiniz" : "#" + rows[0].id + " numaralı talebiniz (" + rows[0].guest_name + ", " + dateTR(rows[0].trip_date) + ")"} için teklifimiz hazır: ${eur(total)}.\nAyrıntıları görüp onaylamak için: https://panel.tuncviptransfer.com/#taleplerim\n\nTunç VIP Transfer`)}`, "_blank", "noopener");
        render();
      } catch (er) { toast("Kaydedilemedi: " + er.message, true); b.disabled = false; }
    };
  }

  /* Tek tek talepler */
  if (single.some(r => r.oto_kabul)) await Promise.all([loadSettings(), loadVeri().catch(() => null)]);
  const autoCell = r => {
    if (!r.oto_kabul) return "";
    const sp = SETTINGS && ITEMS.length ? siteFor(r, SETTINGS.data) : null;
    return `<div class="small"><span class="st st-onaylandi">otomatik kabul</span></div>` + (sp == null ? '<div class="mut small">site fiyatı yeniden hesaplanamadı; kontrol edin</div>'
      : +r.offer_eur < sp.total ? `<div class="err small">Uyarı: güzergâha göre site fiyatı ${eur(sp.total)}, öneri bunun altında. Onaylamadan önce kontrol edin.</div>` : "");
  };
  const list = () => single.filter(r => (!$("#tSt").value || r.status === $("#tSt").value) && (!$("#tAg").value || r.agency_id === $("#tAg").value) && (!$("#tKd").value || ((U[r.agency_id] || {}).kind || "acente") === $("#tKd").value) && (!$("#tMo").value || r.trip_date.startsWith($("#tMo").value)));
  const inp = (r, k, ph, extra = "") => `<input data-k="${k}" value="${esc(r[k] ?? "")}" placeholder="${ph}" ${extra}>`;
  const draw = () => {
    const L = list();
    $("#tTbl").innerHTML = `<tr><th>#</th><th>Transfer</th><th>Misafir</th><th>Güzergâh</th><th>Hesap</th><th>Fiyat</th><th>Durum</th><th>Kesin fiyat · araç · şoför</th></tr>` + (L.length ? L.map(r => `<tr>
      <td class="mut">${r.id}<div class="small">${dtTR(r.created_at)}</div>${(BN[r.batch_id] || 0) > 1 ? '<div class="small">toplu</div>' : ""}</td>
      <td>${tripCell(r)}</td>
      <td>${esc(r.guest_name)}${r.note ? `<div class="mut small">${esc(r.note)}</div>` : ""}</td>
      <td>${esc(r.pickup)} → ${esc(r.dropoff)}<div class="mut small">${r.km ? r.km + " km" : ""}${(r.extras || []).length ? " · " + r.extras.map(x => esc(EX_NAMES[x.k] || x.k)).join(", ") : ""}</div></td>
      <td>${esc(nameOf(r.agency_id))}${U[r.agency_id] ? `<div class="mut small">${kindOf(U[r.agency_id])}</div>` : ""}</td>
      <td>${priceCell(r)}${r.price_eur != null ? `<div class="mut small">site ${eur(r.price_eur)}</div>` : ""}${r.offer_eur != null ? `<div class="mut small">acente önerisi ${offerAdm(r)}</div>` : ""}${autoCell(r)}</td>
      <td><select data-st="${r.id}" style="width:auto">${Object.entries(STATUS).filter(([k]) => !OPEN.includes(k) || k === r.status).map(([k, l]) => `<option value="${k}" ${k === r.status ? "selected" : ""}>${l}</option>`).join("")}</select></td>
      <td><div class="ob" data-r="${r.id}">${inp(r, "final_eur", r.net_eur != null ? "Kesin € (≈" + Math.round(r.net_eur) + ")" : "Kesin €", 'type="number" min="0" step="1"')}${inp(r, "plate", "Plaka", 'maxlength="20"')}
        ${inp(r, "driver_name", "Şoför adı", 'maxlength="80"')}${inp(r, "driver_phone", "Şoför telefonu", 'maxlength="30" type="tel"')}
        ${inp(r, "admin_note", "Not (acente görür)", 'class="wide"')}<button class="btn ghost sm wide" data-sv="${r.id}" type="button">Kaydet</button></div></td></tr>`).join("") : '<tr><td colspan="8" class="mut">Talep yok.</td></tr>');
  };
  ["#tSt", "#tKd", "#tAg", "#tMo"].forEach(s => $(s).onchange = draw); draw();
  $("#tTbl").onchange = async e => {
    const s = e.target.closest("select[data-st]"); if (!s) return; const r = rq.find(x => x.id == s.dataset.st);
    try {
      await rest(`requests?id=eq.${r.id}`, { method: "PATCH", body: { status: s.value } }); r.status = s.value;
      if (s.value === "iptal" || (s.value === "onaylandi" && (r.plate || r.driver_name || r.driver_phone))) notify(r.id);
      toast(s.value === "onaylandi" && !(r.plate || r.driver_name) ? `Talep #${r.id} onaylandı. Plaka ve şoför bilgisini yazıp "Kaydet"e basın.` : `Talep #${r.id}: ${STATUS[s.value]}`);
    } catch (er) { toast("Kaydedilemedi: " + er.message, true); }
  };
  $("#tTbl").onclick = async e => {
    const b = e.target.closest("button[data-sv]"); if (!b) return; const id = b.dataset.sv, body = {};
    $$(`[data-r="${id}"] [data-k]`).forEach(i => body[i.dataset.k] = i.dataset.k === "final_eur" ? (i.value === "" ? null : +i.value) : (i.value.trim() || null));
    if (body.final_eur != null && !(body.final_eur >= 0)) return toast("Kesin fiyat geçersiz.", true);
    try { await rest(`requests?id=eq.${id}`, { method: "PATCH", body }); const rr = rq.find(r => r.id == id); Object.assign(rr, body); if (rr.status === "onaylandi") notify(rr.id); toast(`Talep #${id} kaydedildi.`); draw(); }
    catch (er) { toast("Kaydedilemedi: " + er.message, true); }
  };
  $("#tCsv").onclick = () => csv(`talepler-${new Date().toISOString().slice(0, 10)}.csv`, [["No", "Oluşturma", "Tarih", "Saat", "Uçuş", "Misafir", "Nereden", "Nereye", "Kişi", "Gidiş-dönüş", "Km", "Ek hizmetler", "Hesap", "Tür", "Site fiyatı €", "Yaklaşık net €", "Acente önerisi €", "Acente önerisi (yazılan)", "Kesin €", "Durum", "Plaka", "Şoför", "Şoför tel.", "Not", "Yönetici notu", "Toplu"],
    ...list().map(r => [r.id, dtTR(r.created_at), dateTR(r.trip_date), r.trip_time, r.flight, r.guest_name, r.pickup, r.dropoff, r.pax, r.round_trip ? "Evet" : "Hayır", r.km, (r.extras || []).map(x => EX_NAMES[x.k] || x.k).join(", "),
      nameOf(r.agency_id), U[r.agency_id] ? kindOf(U[r.agency_id]) : "", r.price_eur, r.net_eur, r.offer_eur, offerRaw(r), r.final_eur, STATUS[r.status], r.plate, r.driver_name, r.driver_phone, r.note, r.admin_note, (BN[r.batch_id] || 0) > 1 ? "Evet" : ""])]);
};

/* ---------- Taleplerim (acente) ---------- */
const DRIVER_OK = ["onaylandi", "tamamlandi"];
const driverCell = r => {
  if (!DRIVER_OK.includes(r.status)) return r.status === "bekliyor" ? `<span class="mut small">${t("drv_wait")}</span>` : "";
  const n = waNum(r.driver_phone);
  return `${r.plate ? `<b>${esc(r.plate)}</b>` : ""}${r.driver_name ? `<div>${esc(r.driver_name)}</div>` : ""}${r.driver_phone ? `<div><a href="tel:${esc(r.driver_phone.replace(/[^\d+]/g, ""))}">${esc(r.driver_phone)}</a>${n ? ` · <a href="https://wa.me/${n}" target="_blank" rel="noopener">WhatsApp</a>` : ""}</div>` : ""}${r.admin_note ? `<div class="mut small">${esc(r.admin_note)}</div>` : ""}` || `<span class="mut small">${t("drv_soon")}</span>`;
};
VIEWS.taleplerim = async p => {
  const [rq] = await Promise.all([rest("requests?select=*&order=trip_date.desc,id.desc&limit=1000"), loadVeri().catch(() => null)]);
  const groups = groupBatches(rq), G = Object.entries(groups), single = rq.filter(r => !isOpenBatch(r));
  p.innerHTML = `${G.map(([bid, rows]) => {
      const off = rows.filter(r => r.status === "teklif"), sent = off.length > 0, wait = rows.length - off.length, tot = off.reduce((a, r) => a + (+r.final_eur || 0), 0);
      return `<div class="card sec"><div class="row sec"><h3 style="margin:0">${rows.length > 1 ? t("tl_batch", { n: rows.length }) : t("tl_single", { id: rows[0].id })}</h3><span class="mut small">${dtTR(rows[0].created_at)}</span><span class="spacer"></span>${stBadge(sent ? "teklif" : "teklif_bekliyor")}</div>
       ${sent ? `<div class="scroll"><table class="tbl"><tr><th>${t("th_transfer")}</th><th>${t("th_guest")}</th><th>${t("th_route")}</th><th>${t("th_offer")}</th></tr>${off.map(r => `<tr><td>${tripCell(r)}</td><td>${esc(r.guest_name)}</td><td>${route(r)}</td><td><b>${eur(r.final_eur)}</b></td></tr>`).join("")}</table></div>
         ${wait ? `<p class="mut small" style="margin:8px 0 0">${esc(t("partial_wait", { n: wait }))}</p>` : ""}
         <div class="row" style="margin-top:10px"><b>${t(off.length > 1 ? "total" : "our_offer", { p: eur(tot) })}</b><span class="spacer"></span><button class="btn danger sm" data-no="${bid}" type="button">${t("reject")}</button><button class="btn" data-ok="${bid}" type="button">${t("accept")}</button></div>`
       : `${rows.length === 1 ? `<div style="margin:0 0 6px">${tripCell(rows[0])}<div>${esc(rows[0].guest_name)} · ${route(rows[0])}</div>${rows[0].net_eur != null ? `<div class="mut small">${t("approx_price", { p: eur(rows[0].net_eur) })}</div>` : ""}${rows[0].offer_eur != null ? `<div class="mut small">${t("your_offer", { p: offerAg(rows[0]) })}</div>` : ""}</div>` : ""}<p class="mut" style="margin:0">${t("wait_offer")}</p>`}</div>`;
    }).join("")}
   <div class="row sec"><h2 style="margin:0">${t("h_mine")}</h2><span class="spacer"></span><input id="mMo" type="month" style="width:auto"><button class="btn ghost" id="mCsv" type="button">${t("export")}</button></div>
   <div class="card scroll"><table class="tbl" id="mTbl"></table></div><p class="mut small" id="mSum" style="margin-top:10px"></p>`;
  p.onclick = async e => {
    const b = e.target.closest("button[data-ok],button[data-no]"); if (!b) return; const ok = !!b.dataset.ok, bid = b.dataset.ok || b.dataset.no;
    if (!ok && !confirm(t("confirm_reject"))) return;
    b.disabled = true;
    try { const n = await rest("rpc/teklif_yanitla", { method: "POST", body: { p_batch: bid, p_kabul: ok } }); notify(groups[bid][0].id); toast(ok ? t("ok_accept", { n }) : t("ok_reject")); render(); }
    catch (er) { toast(t("act_fail", { e: er.message }), true); b.disabled = false; }
  };
  const list = () => single.filter(r => !$("#mMo").value || r.trip_date.startsWith($("#mMo").value));
  const draw = () => {
    const L = list();
    $("#mTbl").innerHTML = `<tr><th>#</th><th>${t("th_transfer")}</th><th>${t("th_guest")}</th><th>${t("th_route")}</th><th>${t("th_price")}</th><th>${t("th_status")}</th><th>${t("th_driver")}</th></tr>` + (L.length ? L.map(r => `<tr>
      <td class="mut">${r.id}</td><td>${tripCell(r)}</td><td>${esc(r.guest_name)}</td><td>${route(r)}</td><td>${priceCell(r)}${r.offer_eur != null && r.final_eur == null ? `<div class="mut small">${t("your_offer", { p: offerAg(r) })}</div>` : ""}</td><td>${stBadge(r.status)}</td><td>${driverCell(r)}</td></tr>`).join("") : `<tr><td colspan="7" class="mut">${esc(t("none_yet"))}</td></tr>`);
    const ok = L.filter(r => r.status !== "iptal");
    $("#mSum").textContent = L.length ? t("sum", { n: L.length, p: eur(ok.reduce((a, r) => a + (priceOf(r) || 0), 0)) }) : "";
  };
  $("#mMo").onchange = draw; draw();
  $("#mCsv").onclick = () => csv(`${t("csv_mine")}-${$("#mMo").value || t("csv_all")}.csv`, [t("csv_cols"),
    ...list().map(r => { const d = DRIVER_OK.includes(r.status); return [r.id, dateTR(r.trip_date), r.trip_time, r.flight, r.guest_name, placeDisp(r.pickup), placeDisp(r.dropoff), r.pax, r.round_trip ? t("yes") : t("no"), priceOf(r), r.final_eur != null ? t("p_final") : t("p_approx"), STATUS[r.status], d ? r.plate : "", d ? r.driver_name : "", d ? r.driver_phone : "", d ? r.admin_note : "", offerRaw(r)]; })]);
};

/* ---------- Toplu talep (acente): Excel şablonu → yükle → teklif ---------- */
const MAX_ROWS = 200;
let XLSX_P = null;
const loadXlsx = () => XLSX_P ||= new Promise((ok, no) => {
  if (window.XLSX) return ok(window.XLSX);
  const s = document.createElement("script"); s.src = "vendor/xlsx.mini.min.js";
  s.onload = () => ok(window.XLSX); s.onerror = () => { XLSX_P = null; no(new Error(t("xlsx_fail"))); }; document.head.appendChild(s);
});
const pad2 = n => String(n).padStart(2, "0");
function cellDate(v) {
  if (v instanceof Date && !isNaN(v)) { const x = new Date(v.getTime() + 12 * 3600e3); return `${x.getFullYear()}-${pad2(x.getMonth() + 1)}-${pad2(x.getDate())}`; }
  const s = String(v ?? "").trim(); let m = s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
  const iso = m ? `${m[3]}-${pad2(m[2])}-${pad2(m[1])}` : (/^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null);
  if (!iso) return null; const d = new Date(iso + "T12:00"); return d.getDate() === +iso.slice(8) ? iso : null;
}
function cellTime(v) {                                   // null = boş, undefined = hatalı
  if (v === "" || v == null) return null;
  let mins = null;
  if (v instanceof Date && !isNaN(v)) mins = Math.round((v.getHours() * 3600 + v.getMinutes() * 60 + v.getSeconds()) / 60) % 1440;
  else if (typeof v === "number" && v >= 0 && v < 1) mins = Math.round(v * 1440) % 1440;
  else { const m = String(v).trim().match(/^(\d{1,2})[:.](\d{2})$/); if (m && +m[1] < 24 && +m[2] < 60) mins = +m[1] * 60 + +m[2]; }
  return mins == null ? undefined : `${pad2(Math.floor(mins / 60))}:${pad2(mins % 60)}`;
}
// Tutar yazımı: "85", "85,50", "85.5", "€ 1.200", "1,200" → sayı; boşsa null, okunamazsa NaN
function parseMoney(v) {
  if (typeof v === "number") return v;
  const of = String(v ?? "").replace(/[€\s]/g, ""); if (!of) return null;
  return Number(/,\d{1,2}$/.test(of) ? of.replace(/\./g, "").replace(",", ".") : of.replace(/[.,](?=\d{3}$)/g, ""));
}
function parseBulk(aoa, today) {
  const out = [];
  aoa.slice(1).forEach((row, i) => {
    const c = k => row[k] == null ? "" : row[k], s = k => String(c(k)).trim();
    if (!row.some(v => String(v ?? "").trim())) return;          // boş satır
    if (/^(örnek|ornek|example|пример|приклад)/i.test(s(0))) return; // şablondaki örnek satır (her dilde)
    const e = [], r = { line: i + 2, guest_name: s(0), trip_date: cellDate(c(1)), trip_time: cellTime(c(2)), flight: s(3).toUpperCase() || null, pickup: s(4), dropoff: s(5), pax: Number(s(6)), note: s(8) || null, offer_eur: null, offer_amt: null, offer_cur: null };
    // Fiyat öneriniz (isteğe bağlı): "85", "85,50", "€ 1.200" gibi yazımlar
    const n = c(9) === "" ? null : parseMoney(c(9)); let ofBad = false;
    if (n !== null) { if (Number.isFinite(n) && n >= 0 && n <= 10000000) r.offer_amt = Math.round(n * 100) / 100; else ofBad = true; }
    const cf = fold(s(10)).replace(/[\s.]/g, "");
    const cur = !cf || ["eur", "euro", "€", "avro", "евро", "євро"].includes(cf) ? "EUR" : ["try", "tl", "₺", "ytl", "lira", "лира", "ліра"].includes(cf) ? "TRY"
      : ["usd", "$", "dolar", "dollar", "доллар", "долар"].includes(cf) ? "USD" : null;
    const rt = fold(s(7));
    // E/H (TR), Y/N (EN), Д/Н (RU), Т/Н (UK) ve tam yazılışları
    r.round_trip = /^(e|evet|y|yes|x|1|gd|gidis-donus|gidis donus|д|да|т|так)$/.test(rt) ? true : /^(|h|hayir|n|no|0|tek|tek yon|н|нет|ні|ни)$/.test(rt) ? false : null;
    if (r.guest_name.length < 2 || r.guest_name.length > 120) e.push(t("e_guest"));
    if (!r.trip_date) e.push(t("e_date")); else if (r.trip_date < today) e.push(t("e_past"));
    if (r.trip_time === undefined) e.push(t("e_time"));
    if (r.flight && r.flight.length > 20) e.push(t("e_flight"));
    if (r.pickup.length < 2 || r.pickup.length > 200) e.push(t("e_from"));
    if (r.dropoff.length < 2 || r.dropoff.length > 200) e.push(t("e_to"));
    if (!Number.isInteger(r.pax) || r.pax < 1 || r.pax > 30) e.push(t("e_pax"));
    if (r.round_trip === null) e.push(t("e_rt"));
    if (r.note && r.note.length > 1000) e.push(t("e_note"));
    if (ofBad) e.push(t("e_offer"));
    if (r.offer_amt != null) { if (cur) r.offer_cur = cur; else e.push(t("e_cur")); }
    r.err = e; out.push(r);
  });
  return out;
}
VIEWS.toplu = async p => {
  const today = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  p.innerHTML = `<div class="card sec"><h2>${t("bulk_h")}</h2>
    <p class="mut">${t("bulk_intro_html")}</p>
    <ol class="mut small" style="margin:8px 0 14px;padding-left:18px"><li>${esc(t("bulk_s1"))}</li><li>${esc(t("bulk_s2", { n: MAX_ROWS }))}</li><li>${esc(t("bulk_s4"))} <b>${esc(t("offer_warn"))}</b></li><li>${esc(t("bulk_s3"))}</li></ol>
    <div class="row"><button class="btn ghost" id="xTpl" type="button">${t("bulk_tpl")}</button><label class="btn">${t("bulk_upload")}<input type="file" id="xFile" accept=".xlsx,.xls,.csv" hidden></label></div>
    <p class="err" id="xErr"></p></div><div id="xPrev"></div>`;
  let rows = [];
  loadKur();                                                                          // TRY/USD teklifleri euroya çevirmek için
  const priceData = Promise.all([loadSettings(), loadVeri()]).catch(() => null);   // site fiyatı için (yüklenemezse otomatik kabul olmaz)
  $("#xTpl").onclick = async () => {
    try {
      const X = await loadXlsx(), d = new Date(Date.now() + 30 * 864e5);
      const x = t("tpl_example");
      const ws = X.utils.aoa_to_sheet([t("tpl_cols"), [x[0], `${pad2(d.getDate())}.${pad2(d.getMonth() + 1)}.${d.getFullYear()}`, "14:30", "TK 2412", x[1], x[2], 2, x[3], x[4], +x[5], x[6]]]);
      ws["!cols"] = [26, 18, 12, 11, 30, 30, 14, 20, 30, 18, 16].map(wch => ({ wch }));
      const wb = X.utils.book_new(); X.utils.book_append_sheet(wb, ws, t("tpl_sheet")); X.writeFile(wb, t("tpl_file"));
    } catch (er) { $("#xErr").textContent = er.message; }
  };
  const drawPrev = () => {
    const bad = rows.filter(r => r.err.length), ok = rows.length - bad.length;
    $("#xPrev").innerHTML = !rows.length ? `<p class="err">${t("bulk_norows")}</p>` : `<div class="card"><div class="row sec"><h3 style="margin:0">${t("bulk_prev")}</h3><span class="mut small">${t("bulk_valid", { n: ok })}${bad.length ? ` · <b style="color:var(--bad)">${t("bulk_bad", { n: bad.length })}</b>` : ""}</span><span class="spacer"></span>
      <button class="btn" id="xSend" type="button" ${bad.length || rows.length > MAX_ROWS ? "disabled" : ""}>${t("bulk_send", { n: rows.length })}</button></div>
      ${bad.length ? `<p class="err">${esc(t("bulk_fix"))}</p>` : ""}${rows.length > MAX_ROWS ? `<p class="err">${t("bulk_max", { n: MAX_ROWS })}</p>` : ""}
      <div class="scroll"><table class="tbl"><tr><th>${t("th_line")}</th><th>${t("th_guest")}</th><th>${t("th_date")}</th><th>${t("th_flight")}</th><th>${t("th_route")}</th><th>${t("th_pax")}</th><th>${t("th_rt")}</th><th>${t("th_note")}</th><th>${t("th_youroffer")}</th></tr>
      ${rows.map(r => `<tr class="${r.err.length ? "bad" : ""}"><td class="mut">${r.line}</td><td>${esc(r.guest_name)}${r.err.length ? `<div class="err small">${esc(t("bulk_check", { e: r.err.join(", ") }))}</div>` : ""}</td><td>${r.trip_date ? dateTR(r.trip_date) : "–"} ${esc(r.trip_time || "")}</td><td>${esc(r.flight || "")}</td>
        <td>${esc(r.pickup)} → ${esc(r.dropoff)}</td><td>${Number.isFinite(r.pax) ? r.pax : "–"}</td><td>${r.round_trip ? t("yes") : r.round_trip === false ? t("no") : "?"}</td><td class="mut small">${esc(r.note || "")}</td><td>${r.offer_amt != null ? (foreign(r) && r.offer_eur != null ? offerAdm(r) : r.offer_cur ? money(r.offer_amt, r.offer_cur) : r.offer_amt) : "–"}</td></tr>`).join("")}</table></div></div>`;
    const sb = $("#xSend"); if (!sb) return;
    sb.onclick = async () => {
      sb.disabled = true; $("#xErr").textContent = "";
      const batch = crypto.randomUUID();
      const body = rows.map(r => ({ guest_name: r.guest_name, pickup: r.pickup, dropoff: r.dropoff, trip_date: r.trip_date, trip_time: r.trip_time, flight: r.flight, pax: r.pax, round_trip: r.round_trip, note: r.note, offer_eur: r.offer_eur, offer_amt: r.offer_eur != null ? r.offer_amt : null, offer_cur: r.offer_eur != null ? r.offer_cur : null, price_eur: r.price_eur, km: r.km, batch_id: batch }));
      try {
        const ins = await rest("requests", { method: "POST", body, headers: { Prefer: "return=representation" } });
        notify(ins && ins[0] && ins[0].id);
        const na = (ins || []).filter(x => x.oto_kabul).length;
        toast(na ? t("bulk_ok_auto", { n: body.length, a: na }) : t("bulk_ok", { n: body.length }));
        window.open(`https://wa.me/${C.WHATSAPP}?text=${encodeURIComponent(`Merhaba, ${me.company || me.username} adına ${body.length} transferlik toplu talep panele yüklendi.${(() => { const o = body.filter(b => b.offer_eur != null); return o.length ? ` Fiyat önerimiz: ${eurTr(o.reduce((a, b) => a + b.offer_eur, 0))} (${o.length} satır).` : ""; })()} Teklifinizi bekliyoruz.`)}`, "_blank", "noopener");
        tab = "taleplerim"; history.replaceState(null, "", "#taleplerim"); show();
      } catch (er) { $("#xErr").textContent = t("send_fail", { e: er.message }); sb.disabled = false; }
    };
  };
  $("#xFile").onchange = async e => {
    const f = e.target.files[0]; e.target.value = ""; $("#xErr").textContent = ""; if (!f) return;
    if (f.size > 2e6) return $("#xErr").textContent = t("file_big");
    try {
      const X = await loadXlsx(), wb = X.read(await f.arrayBuffer(), { cellDates: true });
      const aoa = X.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: "" });
      rows = parseBulk(aoa, today);
      await loadKur();
      rows.forEach(r => { if (r.offer_amt == null || !r.offer_cur) return; const e = toEur(r.offer_amt, r.offer_cur);
        if (!Number.isFinite(e)) r.err.push(t("e_kur")); else if (e > 100000) r.err.push(t("e_offer")); else r.offer_eur = Math.round(e * 100) / 100; });
      const pd = await priceData;
      if (pd) rows.forEach(r => { if (r.err.length) return; const sp = siteFor(r, SETTINGS.data, true);
        if (sp) { r.price_eur = sp.total; r.km = sp.km; } });
      drawPrev();
    } catch (er) { $("#xErr").textContent = t("file_bad", { e: er.message }); }
  };
};

/* ---------- Yeni transfer (acente) ---------- */
function combo(root, onPick) {
  const inp = $("input", root), box = $(".list", root); let res = [], hi = -1;
  const draw = () => { box.innerHTML = res.map((it, i) => `<div data-i="${i}" class="${i === hi ? "on" : ""}">${esc(itemLabel(it))}<small>${esc(itemSub(it))}</small></div>`).join(""); box.hidden = !res.length; };
  const search = () => {
    const q = fold(inp.value.trim()); onPick(null);
    if (q.length < 2) { res = ITEMS.filter(i => i.w === 0).slice(0, 30); hi = -1; draw(); return; }
    const words = q.split(/\s+/);
    res = ITEMS.filter(i => words.every(w => i.f.includes(w))).sort((a, b) => (a.w - b.w) || (!a.f.startsWith(q)) - (!b.f.startsWith(q))).slice(0, 40); hi = res.length ? 0 : -1; draw();
  };
  const pick = it => { inp.value = itemLabel(it); box.hidden = true; onPick(it); };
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
  p.innerHTML = `<div class="grid newreq">
   <div class="card"><h2>${t("new_h")}</h2>
    <div class="grid g2 sec"><label>${t("from")}<div class="combo" id="cFrom"><input placeholder="${esc(t("place_ph"))}" autocomplete="off"><div class="list" hidden></div></div></label>
     <label>${t("to")}<div class="combo" id="cTo"><input placeholder="${esc(t("place_ph"))}" autocomplete="off"><div class="list" hidden></div></div></label></div>
    <div class="grid g4 sec"><label>${t("date")}<input id="rDate" type="date" min="${today}" required></label><label>${t("time")}<input id="rTime" type="time" step="300"></label>
     <label>${t("flight_no")}<input id="rFlight" maxlength="20" placeholder="TK 2412" autocapitalize="characters"></label>
     <label>${t("pax")}<select id="rPax">${Array.from({ length: 14 }, (_, i) => `<option ${i === 1 ? "selected" : ""}>${i + 1}</option>`).join("")}</select></label></div>
    <div class="row sec"><label class="chip"><input type="radio" name="trip" value="1" checked> ${t("one_way")}</label><label class="chip"><input type="radio" name="trip" value="2"> ${t("round_trip")}</label></div>
    <h3>${t("extras")}</h3><div class="chips sec">${exKeys.map(k => `<label class="chip"><input type="checkbox" data-ex="${k}"> ${esc(EX_NAMES[k] || k)} <span class="mut small">+${eur(S.EKSTRA_KISI && S.EKSTRA_KISI[k] != null ? S.EKSTRA_KISI[k] : S.EKSTRA[k])}${S.EKSTRA_KISI && S.EKSTRA_KISI[k] != null ? t("per_person") : ""}</span></label>`).join("")}</div>
    <div class="grid g2 sec"><label>${t("guest")}<input id="rGuest" maxlength="120" autocomplete="off"></label><label>${t("note_opt")}<input id="rNote" maxlength="1000" placeholder="${esc(t("note_ph"))}"></label></div>
    <div class="note">${t("guest_note")}</div></div>
   <div class="card pricecard"><h2>${t("price_h")}</h2><div id="rQuote" class="mut">${t("pick_route")}</div>
    <label style="margin-top:14px">${t("offer_lbl")}<div class="row" style="flex-wrap:nowrap;gap:6px"><input id="rOffer" type="text" inputmode="decimal" autocomplete="off" maxlength="14" style="flex:1;min-width:0"><select id="rOfferCur" style="width:auto">${CURS.map(c => `<option value="${c}"${c !== "EUR" && !KUR ? " disabled" : ""}>${CUR_SYM[c]} ${c}</option>`).join("")}</select></div><span class="mut small" id="rOfferEq" style="font-weight:400"></span></label>
    <p class="mut small" style="margin:4px 0 0">${esc(t("offer_hint"))}</p>
    <div class="note" style="margin-top:8px">${esc(t("offer_warn"))}</div>
    <button class="btn" id="rSend" type="button" style="width:100%;margin-top:14px" disabled>${t("send_req")}</button><p class="err" id="rErr"></p>
    <p class="mut small">${esc(t("wa_hint"))}</p></div></div>`;
  let from = null, to = null, q = null;
  const upd = () => {
    const d = km(from, to); const pax = +$("#rPax").value, legs = +$("input[name=trip]:checked").value, ex = $$("input[data-ex]:checked").map(i => i.dataset.ex);
    if (d == null) { q = null; $("#rQuote").textContent = t("pick_route"); $("#rSend").disabled = true; return; }
    q = quote(d, legs, pax, ex, S); q.km = d * legs; q.net = Math.round(q.total * (1 - disc / 100) * 100) / 100;
    $("#rQuote").innerHTML = `<div class="kv sec"><b>${t("distance")}</b><span>${q.km} km</span><b>${t("transfer")}</b><span>${eur(q.base)}</span>${q.extras.map(e => `<b>${esc(EX_NAMES[e.k] || e.k)}</b><span>+${eur(e.eur)}${e.pp ? ` <span class="mut small">(${pax} × ${eur(e.pp)})</span>` : ""}</span>`).join("")}
      <b>${t("site_price")}</b><span>${eur(q.total)}</span><b>${t("your_disc")}</b><span>${pct(disc)}</span></div>
      <div class="mut small">${t("your_price")}</div><div class="price">${triple(q.net)}</div><div class="mut small">${t("final_note")}</div>${KUR ? `<div class="mut small">${t("kur_src", { d: esc(KUR.tarih) })}</div>` : ""}`;
    $("#rSend").disabled = false;
  };
  combo($("#cFrom"), it => { from = it; upd(); }).set(ITEMS.find(i => i.key === "AYT"));
  combo($("#cTo"), it => { to = it; upd(); });
  p.onchange = e => { if (e.target.matches("#rPax,input[name=trip],input[data-ex]")) upd(); };
  const offerVal = () => {   // { amt, cur, eur } — boşsa null, okunamazsa eur: NaN
    const n = parseMoney($("#rOffer").value), cur = $("#rOfferCur").value; if (n === null) return null;
    const amt = Math.round(n * 100) / 100; return { amt, cur, eur: Number.isFinite(n) && n >= 0 ? Math.round(toEur(amt, cur) * 100) / 100 : NaN };
  };
  $("#rOffer").oninput = $("#rOfferCur").onchange = () => { const o = offerVal(); $("#rOfferEq").textContent = o && o.cur !== "EUR" && Number.isFinite(o.eur) ? "≈ " + eur(o.eur) : ""; };
  $("#rSend").onclick = async () => {
    const g = $("#rGuest").value.trim(), dt = $("#rDate").value; $("#rErr").textContent = "";
    if (!q) return; if (!dt) return $("#rErr").textContent = t("v_date"); if (dt < today) return $("#rErr").textContent = t("v_past");
    if (g.length < 2) return $("#rErr").textContent = t("v_guest");
    const ov = offerVal(), offer = ov ? ov.eur : null;
    if (ov && !(offer >= 0 && offer <= 100000)) return $("#rErr").textContent = t("v_offer");
    const body = { guest_name: g, pickup: from.label, dropoff: to.label, trip_date: dt, trip_time: $("#rTime").value || null, flight: $("#rFlight").value.trim().toUpperCase() || null,
      pax: +$("#rPax").value, round_trip: $("input[name=trip]:checked").value === "2", extras: q.extras.map(e => ({ k: e.k, eur: e.eur })), km: q.km, price_eur: q.total, offer_eur: offer, offer_amt: ov ? ov.amt : null, offer_cur: ov ? ov.cur : null, note: $("#rNote").value.trim() || null };
    const b = $("#rSend"); b.disabled = true;
    try {
      const [r] = await rest("requests", { method: "POST", body, headers: { Prefer: "return=representation" } });
      const msg = [`Merhaba, ${me.company || me.username} adına yeni transfer talebi (#${r.id}):`, "", `Misafir: ${r.guest_name}`, `Nereden: ${r.pickup}`, `Nereye: ${r.dropoff}`,
        `Tarih: ${dateTr(r.trip_date)}${r.trip_time ? " " + r.trip_time : ""}`, r.flight ? `Uçuş: ${r.flight}` : null, `Kişi: ${r.pax}${r.round_trip ? " · Gidiş-dönüş" : ""}`,
        r.extras.length ? `Ek hizmetler: ${r.extras.map(x => EX_TR[x.k] || x.k).join(", ")}` : null, `Yaklaşık fiyat: ${eurTr(r.net_eur)}`, r.offer_eur != null ? `Fiyat önerimiz: ${foreign(r) ? `${new Intl.NumberFormat("tr-TR", { style: "currency", currency: r.offer_cur, maximumFractionDigits: 0 }).format(r.offer_amt)} (≈ ${eurTr(r.offer_eur)})` : eurTr(r.offer_eur)}` : null, r.note ? `Not: ${r.note}` : null].filter(Boolean).join("\n");
      toast(r.oto_kabul ? t("req_ok_auto", { id: r.id }) : t("req_ok", { id: r.id })); notify(r.id);
      window.open(`https://wa.me/${C.WHATSAPP}?text=${encodeURIComponent(msg)}`, "_blank", "noopener");
      tab = "taleplerim"; history.replaceState(null, "", "#taleplerim"); show();
    } catch (er) { $("#rErr").textContent = t("send_fail", { e: er.message }); b.disabled = false; }
  };
};

setLang(deviceLang());
boot();
