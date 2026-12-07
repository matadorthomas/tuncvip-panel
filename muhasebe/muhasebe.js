/* Tunç VIP Transfer – muhasebe (yalnızca yönetici; bağımlılıksız, Supabase REST/Auth API'leri)
   Tek kaynak: iş satırları (muh_isler) + para hareketleri (muh_hareketler). Sekmeler bu ikisinden hesaplanır.
   Erişimi veritabanındaki RLS sınırlar (yalnızca etkin yönetici); bu sayfa yalnızca görünümdür. */
"use strict";
const C = PANEL_CONFIG;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const r2 = n => Math.round(n * 100) / 100;
const fmtN = (n, cur = "EUR") => { const v = r2(+n || 0); return new Intl.NumberFormat("tr-TR", { style: "currency", currency: cur, currencyDisplay: "narrowSymbol", minimumFractionDigits: Number.isInteger(v) ? 0 : 2, maximumFractionDigits: 2 }).format(v); };
const eur = n => fmtN(n, "EUR");
const sgn = n => `<span class="${r2(n) > 0 ? "pos" : r2(n) < 0 ? "neg" : ""}">${eur(n)}</span>`;
const dTR = d => d ? new Date(d + "T12:00").toLocaleDateString("tr-TR") : "";
const iso = d => new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
const fold = s => String(s || "").trim().toLocaleLowerCase("tr").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ı/g, "i").replace(/\s+/g, " ");
const sum = (a, f) => r2(a.reduce((s, x) => s + (+f(x) || 0), 0));
const CURS = ["EUR", "TRY", "USD"];
const amtStr = n => n == null ? "" : String(+n).replace(".", ",");
function parseMoney(v) {
  const s = String(v ?? "").replace(/[€₺$\s]/g, ""); if (!s) return null;
  return Number(/,\d{1,2}$/.test(s) ? s.replace(/\./g, "").replace(",", ".") : s.replace(/[.,](?=\d{3}$)/g, "").replace(",", "."));
}
function toast(msg, bad) { const t = $("#toast"); t.textContent = msg; t.className = "toast" + (bad ? " bad" : ""); t.hidden = false; clearTimeout(toast.h); toast.h = setTimeout(() => t.hidden = true, bad ? 6000 : 2500); }

/* ================= KUR (TCMB, sitedeki kur.json: 1 EUR / 1 USD kaç TL) ================= */
let KUR = null;
async function loadKur() { try { const r = await fetch(C.KUR_URL, { cache: "no-cache" }); KUR = r.ok ? await r.json() : null; } catch { KUR = null; } }
const toEur = (n, cur) => cur === "EUR" ? n : !KUR || !(KUR.EUR > 0) || (cur === "USD" && !(KUR.USD > 0)) ? NaN : cur === "TRY" ? n / KUR.EUR : n * KUR.USD / KUR.EUR;
// Tutar alanları: tutar + para birimi + euro karşılığı. Tutar ve birim değişmediyse kayıtlı karşılık korunur (eski kur).
function moneyBody(p, n, cur, row) {
  if (n === null) return { [p + "_tutar"]: null, [p + "_pb"]: null, [p + "_eur"]: null };
  if (!(n >= 0) || n > 1e7) throw new Error("Geçersiz tutar");
  if (row && row[p + "_tutar"] != null && +row[p + "_tutar"] === n && row[p + "_pb"] === cur) return {};
  const e = toEur(n, cur); if (!(e >= 0)) throw new Error("Kur yüklenemedi; TL/USD tutar şimdilik girilemiyor");
  return { [p + "_tutar"]: n, [p + "_pb"]: cur, [p + "_eur"]: r2(e) };
}

/* ================= OTURUM (panelle aynı anahtar: panelde açık oturum burada da geçerli) ================= */
const SES_KEY = "tvp_ses";
const readSes = () => { try { return JSON.parse(localStorage.getItem(SES_KEY) || sessionStorage.getItem(SES_KEY) || "null"); } catch { return null; } };
let ses = readSes(), me = null;
const saveSes = s => { ses = s; localStorage.removeItem(SES_KEY); sessionStorage.removeItem(SES_KEY); if (s) (s.remember === false ? sessionStorage : localStorage).setItem(SES_KEY, JSON.stringify(s)); };
const sesFrom = (d, remember = ses ? ses.remember !== false : true) => ({ access_token: d.access_token, refresh_token: d.refresh_token, expires_at: d.expires_at || Math.floor(Date.now() / 1000) + (d.expires_in || 3600), uid: d.user && d.user.id, remember });
addEventListener("storage", e => { if (e.key === SES_KEY && e.storageArea === localStorage) { const n = readSes(); if (n) ses = n; } });
async function authPost(path, body) {
  const r = await fetch(C.SUPABASE_URL + "/auth/v1/" + path, { method: "POST", headers: { apikey: C.SUPABASE_KEY, "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(d.error_description || d.msg || d.message || "Hata"), { status: r.status });
  return d;
}
const fresh = s => s && Date.now() / 1000 < s.expires_at - 60;
let refreshing = null;
async function refreshSes() {
  const cur = readSes(); if (cur && cur.uid === ses.uid && fresh(cur)) { ses = cur; return; }
  if (cur && cur.uid === ses.uid) ses = cur;
  try { saveSes(sesFrom(await authPost("token?grant_type=refresh_token", { refresh_token: ses.refresh_token }))); }
  catch (e) { const again = readSes(); if (again && fresh(again)) { ses = again; return; } throw e; }
}
async function token() {
  if (!ses) throw new Error("Oturum yok");
  if (!fresh(ses)) {
    refreshing = refreshing || (navigator.locks ? navigator.locks.request("tvp_refresh", refreshSes) : refreshSes()).finally(() => refreshing = null);
    try { await refreshing; } catch (e) { if (e.status) logout(true); throw e; }
  }
  return ses.access_token;
}
async function api(path, { method = "GET", body, headers = {} } = {}) {
  const r = await fetch(C.SUPABASE_URL + path, { method, headers: { apikey: C.SUPABASE_KEY, Authorization: "Bearer " + await token(), ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...headers }, body: body !== undefined ? JSON.stringify(body) : undefined });
  if (r.status === 401) { logout(true); throw new Error("Oturum süresi doldu"); }
  const txt = await r.text(); let d = null; try { d = txt ? JSON.parse(txt) : null; } catch { d = txt; }
  if (!r.ok) throw new Error((d && (d.message || d.error || d.msg)) || ("Hata " + r.status));
  return d;
}
const rest = (path, o) => api("/rest/v1/" + path, o);
const RET = { Prefer: "return=representation" };
async function all(path) { const out = []; for (let o = 0; ; o += 1000) { const d = await rest(`${path}&limit=1000&offset=${o}`); out.push(...d); if (d.length < 1000) return out; } }
async function logout(expired) {
  if (ses && !expired) { try { await fetch(C.SUPABASE_URL + "/auth/v1/logout", { method: "POST", headers: { apikey: C.SUPABASE_KEY, Authorization: "Bearer " + ses.access_token } }); } catch {} }
  saveSes(null); me = null; showLogin(expired ? "Oturum süresi doldu, yeniden giriş yapın." : "");
}

/* ================= VERİ ================= */
let IS = [], HR = [], AG = [];
async function loadAll() {
  [IS, HR, AG] = await Promise.all([
    all("muh_isler?select=*&order=tarih.desc,saat.desc.nullslast,id.desc"),
    all("muh_hareketler?select=*&order=tarih.desc,id.desc"),
    rest("profiles?select=id,username,company&role=eq.b2b&order=company"),
  ]);
}
const agName = id => { const a = AG.find(x => x.id === id); return a ? (a.company || a.username) : null; };
const agByName = s => { const f = fold(s); return f ? AG.find(a => fold(a.company) === f || fold(a.username) === f) : null; };
const live = () => IS.filter(r => !r.iptal);
function fillLists() {
  const uniq = a => [...new Map(a.filter(Boolean).map(s => [fold(s), s.trim()])).values()].sort((x, y) => x.localeCompare(y, "tr"));
  const opt = a => a.map(s => `<option value="${esc(s)}">`).join("");
  $("#dlMus").innerHTML = opt(uniq([...AG.map(a => a.company || a.username), ...IS.map(r => r.musteri), ...HR.filter(h => h.tur === "acente_tahsilat").map(h => h.taraf)]));
  $("#dlSof").innerHTML = opt(uniq([...IS.map(r => r.sofor), ...HR.filter(h => h.tur === "sofor_odeme").map(h => h.taraf)]));
  $("#dlFw").innerHTML = opt(uniq([...IS.map(r => r.forwarder), ...HR.filter(h => h.tur === "forwarder_tahsilat").map(h => h.taraf)]));
  $("#dlKat").innerHTML = opt(uniq(["Yakıt", "Bakım-onarım", "Maaş", "Kira", "Vergi", "Sigorta", "Otoyol-köprü", "Reklam", "Diğer", ...HR.filter(h => h.tur === "gelir" || h.tur === "gider").map(h => h.taraf)]));
}
const kar = r => r2((+r.alacak_eur || 0) + (+r.fw_eur || 0) - (+r.sofor_eur || 0) - (+r.gider_eur || 0));

/* ================= FİLTRE (tarih aralığı: İşler ve Genel gelir-gider) ================= */
const now = new Date();
const F = { from: iso(new Date(now.getFullYear(), now.getMonth(), 1)), to: iso(new Date(now.getFullYear(), now.getMonth() + 1, 0)), q: "", iptal: false, closed: false };
const inRange = d => (!F.from || d >= F.from) && (!F.to || d <= F.to);
const PRESETS = {
  "Bu ay": () => [new Date(now.getFullYear(), now.getMonth(), 1), new Date(now.getFullYear(), now.getMonth() + 1, 0)],
  "Geçen ay": () => [new Date(now.getFullYear(), now.getMonth() - 1, 1), new Date(now.getFullYear(), now.getMonth(), 0)],
  "Bu yıl": () => [new Date(now.getFullYear(), 0, 1), new Date(now.getFullYear(), 11, 31)],
  "Tümü": () => [null, null],
};
const filterBar = (extra = "") => `<div class="filters">
  <label>Başlangıç<input type="date" id="fFrom" value="${F.from || ""}"></label>
  <label>Bitiş<input type="date" id="fTo" value="${F.to || ""}"></label>
  ${Object.keys(PRESETS).map(k => `<button class="btn ghost sm" type="button" data-pre="${k}">${k}</button>`).join("")}
  ${extra}</div>`;
function bindFilter(p) {
  $("#fFrom", p).onchange = e => { F.from = e.target.value || null; render(); };
  $("#fTo", p).onchange = e => { F.to = e.target.value || null; render(); };
  $$("[data-pre]", p).forEach(b => b.onclick = () => { const [a, z] = PRESETS[b.dataset.pre](); F.from = a && iso(a); F.to = z && iso(z); render(); });
}
function xlsx(name, aoa) {
  if (window.XLSX) { const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), "Sayfa1"); XLSX.writeFile(wb, name); return; }
  const q = v => { const s = String(v ?? ""); return /[;"\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["﻿" + aoa.map(r => r.map(q).join(";")).join("\r\n")], { type: "text/csv;charset=utf-8" }));
  a.download = name.replace(/\.xlsx$/, ".csv"); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
const rangeTxt = () => F.from || F.to ? `${F.from ? dTR(F.from) : "…"} – ${F.to ? dTR(F.to) : "…"}` : "tüm zamanlar";
const fileTag = () => `${F.from || "bas"}_${F.to || "son"}`;

/* ================= DİYALOG ================= */
const dlg = $("#dlg");
function openDlg(html, onSubmit, big) {
  const f = $("#dlgF"); f.innerHTML = html; dlg.className = big ? "big" : "";
  f.onsubmit = async e => {
    e.preventDefault(); const b = $("button[type=submit]", f); if (b) b.disabled = true;
    try { if (await onSubmit(f) !== false) dlg.close(); } catch (er) { toast("Kaydedilemedi: " + er.message, true); }
    finally { if (b) b.disabled = false; }
  };
  $$("[data-close]", f).forEach(b => b.onclick = () => dlg.close());
  dlg.showModal();
  return f;
}
const curSel = (id, v) => `<select id="${id}">${CURS.map(c => `<option${c === (v || "EUR") ? " selected" : ""}>${c}</option>`).join("")}</select>`;
const moneyField = (label, id, row, p) => `<label>${label}<div class="mc"><input id="${id}" inputmode="decimal" value="${esc(row ? amtStr(row[p + "_tutar"]) : "")}" placeholder="0">${curSel(id + "Pb", row && row[p + "_pb"])}</div></label>`;

/* ================= SEKMELER ================= */
const TABS = [["isler", "İşler"], ["acente", "Acente alacakları"], ["sofor", "Şoför ödemeleri"], ["forwarder", "Forwarder gelirleri"], ["genel", "Genel gelir-gider"]];
let tab = "isler";
const VIEWS = {};

/* ---------- 1) İŞLER: tek giriş yeri ---------- */
const moneyCell = (r, p) => `<div class="mc"><input data-m="${p}" inputmode="decimal" value="${esc(amtStr(r[p + "_tutar"]))}" placeholder="–">${`<select data-mp="${p}">${CURS.map(c => `<option${c === (r[p + "_pb"] || "EUR") ? " selected" : ""}>${c}</option>`).join("")}</select>`}</div><span class="eq" data-eq="${p}">${eqTxt(r, p)}</span>`;
const eqTxt = (r, p) => r[p + "_pb"] && r[p + "_pb"] !== "EUR" && r[p + "_eur"] != null ? "≈ " + eur(r[p + "_eur"]) : "";
const jobCell = r => `<div class="job"><b>${esc(r.yolcu || "–")}${r.pax ? ` <span style="display:inline" class="mut">· ${r.pax} kişi</span>` : ""}</b><span>${esc(r.nereden || "")}${r.nereye ? " → " + esc(r.nereye) : ""}${r.gidis_donus ? " (gidiş-dönüş)" : ""}</span>${r.request_id ? `<span>Panel talebi #${r.request_id}</span>` : ""}${r.iptal ? `<span class="neg">İptal</span>` : ""}</div>`;
function jobRows() {
  const q = fold(F.q);
  return IS.filter(r => inRange(r.tarih) && (F.iptal || !r.iptal) && (!q || fold([r.yolcu, r.nereden, r.nereye, r.musteri, r.sofor, r.forwarder, r.plaka, r.notlar, r.request_id].join(" ")).includes(q)));
}
function totalsHtml(rows) {
  const L = rows.filter(r => !r.iptal);
  return `<div class="cards">
    <div class="card"><small>İş sayısı</small><b>${L.length}</b></div>
    <div class="card"><small>Alacak (ciro)</small><b>${eur(sum(L, r => r.alacak_eur))}</b></div>
    <div class="card"><small>Forwarder geliri</small><b>${eur(sum(L, r => r.fw_eur))}</b></div>
    <div class="card"><small>Şoför maliyeti</small><b>${eur(sum(L, r => r.sofor_eur))}</b></div>
    <div class="card"><small>Ekstra gider</small><b>${eur(sum(L, r => r.gider_eur))}</b></div>
    <div class="card"><small>İş kârı</small><b>${sgn(sum(L, kar))}</b></div></div>`;
}
VIEWS.isler = p => {
  const rows = jobRows();
  p.innerHTML = `${filterBar(`<label style="min-width:200px">Ara<input id="fQ" value="${esc(F.q)}" placeholder="yolcu, acente, şoför…"></label>
      <label class="chk"><input type="checkbox" id="fIpt"${F.iptal ? " checked" : ""}> İptalleri göster</label>
      <span class="spacer"></span><button class="btn ghost" id="xls" type="button">Excel</button><button class="btn" id="yeni" type="button">+ Yeni iş</button>`)}
    <div id="tot">${totalsHtml(rows)}</div>
    <p class="mut small" style="margin-bottom:8px">Tutarları doğrudan satıra yazın; kutudan çıkınca kaydedilir. TL/USD tutarlar bugünün TCMB kuruyla euroya çevrilir${KUR && KUR.EUR ? ` (1 € = ${KUR.EUR} ₺)` : " — kur yüklenemedi, şimdilik yalnızca € girilebilir"}. Onaylanan panel talepleri buraya kendiliğinden düşer.</p>
    <div class="card scroll"><table class="tbl is"><tr><th>Tarih</th><th>İş</th><th>Acente / müşteri</th><th>Alacak</th><th>Şoför</th><th>Şoför ücreti</th><th>Forwarder</th><th>Forwarder geliri</th><th>Ekstra gider</th><th class="num">Kâr</th><th></th></tr>
    ${rows.map(r => `<tr data-id="${r.id}" class="${r.iptal ? "ipt" : ""}">
      <td style="white-space:nowrap">${dTR(r.tarih)}${r.saat ? `<div class="mut small">${esc(r.saat)}</div>` : ""}</td>
      <td>${jobCell(r)}</td>
      <td><input class="nm" data-t="musteri" list="dlMus" value="${esc(r.musteri || "")}" maxlength="120"></td>
      <td>${moneyCell(r, "alacak")}</td>
      <td><input class="nm" data-t="sofor" list="dlSof" value="${esc(r.sofor || "")}" maxlength="80">${r.plaka ? `<span class="eq" style="text-align:left">${esc(r.plaka)}</span>` : ""}</td>
      <td>${moneyCell(r, "sofor")}</td>
      <td><input class="nm" data-t="forwarder" list="dlFw" value="${esc(r.forwarder || "")}" maxlength="120"></td>
      <td>${moneyCell(r, "fw")}</td>
      <td>${moneyCell(r, "gider")}</td>
      <td class="num" data-kar>${sgn(kar(r))}</td>
      <td><button class="btn ghost sm" type="button" data-ed="${r.id}" title="Tüm alanlar">Düzenle</button></td></tr>`).join("") || `<tr><td colspan="11" class="mut">Bu aralıkta iş yok.</td></tr>`}
    </table></div>`;
  bindFilter(p);
  $("#fQ").oninput = e => { F.q = e.target.value; clearTimeout(VIEWS.qh); VIEWS.qh = setTimeout(() => { const pos = e.target.selectionStart; render(); const i = $("#fQ"); i.focus(); i.setSelectionRange(pos, pos); }, 300); };
  $("#fIpt").onchange = e => { F.iptal = e.target.checked; render(); };
  $("#yeni").onclick = () => jobDlg(null);
  $("#xls").onclick = () => xlsx(`isler-${fileTag()}.xlsx`, [["No", "Tarih", "Saat", "Yolcu", "Kişi", "Nereden", "Nereye", "Gidiş-dönüş", "Acente / müşteri", "Alacak", "Alacak PB", "Alacak €", "Şoför", "Plaka", "Şoför ücreti", "Şoför PB", "Şoför €", "Forwarder", "Forwarder geliri", "Forwarder PB", "Forwarder €", "Ekstra gider", "Gider PB", "Gider €", "Gider açıklaması", "Kâr €", "Panel talebi", "İptal", "Not"],
    ...rows.map(r => [r.id, r.tarih, r.saat || "", r.yolcu || "", r.pax || "", r.nereden || "", r.nereye || "", r.gidis_donus ? "evet" : "", r.musteri || "", num(r.alacak_tutar), r.alacak_pb || "", num(r.alacak_eur), r.sofor || "", r.plaka || "", num(r.sofor_tutar), r.sofor_pb || "", num(r.sofor_eur), r.forwarder || "", num(r.fw_tutar), r.fw_pb || "", num(r.fw_eur), num(r.gider_tutar), r.gider_pb || "", num(r.gider_eur), r.gider_not || "", r.iptal ? 0 : kar(r), r.request_id || "", r.iptal ? "evet" : "", r.notlar || ""])]);
  p.onclick = e => { const b = e.target.closest("[data-ed]"); if (b) jobDlg(IS.find(r => r.id === +b.dataset.ed)); };
  p.onchange = async e => {
    const el = e.target, tr = el.closest("tr[data-id]"); if (!tr) return;
    const r = IS.find(x => x.id === +tr.dataset.id); if (!r) return;
    let body;
    try {
      if (el.dataset.t) {
        const v = el.value.trim() || null; body = { [el.dataset.t]: v };
        if (el.dataset.t === "musteri") { const a = agByName(v); body.agency_id = a ? a.id : null; if (a) body.musteri = a.company || a.username; }
      } else {
        const pfx = el.dataset.m || el.dataset.mp; if (!pfx) return;
        const inp = $(`[data-m="${pfx}"]`, tr), n = parseMoney(inp.value);
        if (n !== null && !(n >= 0)) { inp.value = amtStr(r[pfx + "_tutar"]); return toast("Tutar anlaşılamadı", true); }
        body = moneyBody(pfx, n, $(`[data-mp="${pfx}"]`, tr).value, r);
      }
      if (!Object.keys(body).length) return;
      const [d] = await rest(`muh_isler?id=eq.${r.id}`, { method: "PATCH", body, headers: RET });
      Object.assign(r, d); fillLists();
      ["alacak", "sofor", "fw", "gider"].forEach(k => { const i = $(`[data-m="${k}"]`, tr); if (i && i !== document.activeElement) i.value = amtStr(r[k + "_tutar"]); $(`[data-eq="${k}"]`, tr).textContent = eqTxt(r, k); });
      if (el.dataset.t === "musteri") el.value = r.musteri || "";
      $("[data-kar]", tr).innerHTML = sgn(kar(r)); $("#tot").innerHTML = totalsHtml(jobRows());
      toast("Kaydedildi");
    } catch (er) {
      toast("Kaydedilemedi: " + er.message, true);
      if (el.dataset.t) el.value = r[el.dataset.t] || ""; else { const pfx = el.dataset.m || el.dataset.mp; $(`[data-m="${pfx}"]`, tr).value = amtStr(r[pfx + "_tutar"]); $(`[data-mp="${pfx}"]`, tr).value = r[pfx + "_pb"] || "EUR"; }
    }
  };
};
const num = v => v == null ? "" : +v;
function jobDlg(r) {
  const v = k => esc(r ? r[k] ?? "" : "");
  openDlg(`<h2>${r ? `İş #${r.id}` : "Yeni iş"}</h2>
    ${r && r.request_id ? `<p class="note small">Panel talebi #${r.request_id} ile bağlı. Talepte tarih, güzergâh, yolcu, şoför ya da plaka değişirse bu satıra yansır; tutarlar ezilmez.</p>` : ""}
    <div class="grid g4"><label>Tarih<input type="date" id="jT" value="${v("tarih") || iso(new Date())}" required></label><label>Saat<input id="jS" value="${v("saat")}" placeholder="14:30" maxlength="5"></label>
      <label>Kişi<input id="jP" inputmode="numeric" value="${v("pax")}"></label><label class="chk" style="align-self:end"><input type="checkbox" id="jGD"${r && r.gidis_donus ? " checked" : ""}> Gidiş-dönüş</label></div>
    <div class="grid g3"><label>Yolcu<input id="jY" value="${v("yolcu")}" maxlength="120"></label><label>Nereden<input id="jN1" value="${v("nereden")}" maxlength="200"></label><label>Nereye<input id="jN2" value="${v("nereye")}" maxlength="200"></label></div>
    <div class="grid g2"><label>Acente / müşteri<input id="jM" list="dlMus" value="${v("musteri")}" maxlength="120"></label>${moneyField("Alacak (müşteriden)", "jA", r, "alacak")}</div>
    <div class="grid g3"><label>Şoför<input id="jSo" list="dlSof" value="${v("sofor")}" maxlength="80"></label><label>Plaka<input id="jPl" value="${v("plaka")}" maxlength="20"></label>${moneyField("Şoför ücreti", "jSu", r, "sofor")}</div>
    <div class="grid g2"><label>Forwarder<input id="jF" list="dlFw" value="${v("forwarder")}" maxlength="120"></label>${moneyField("Forwarder geliri", "jFu", r, "fw")}</div>
    <div class="grid g2">${moneyField("Ekstra gider", "jG", r, "gider")}<label>Gider açıklaması<input id="jGn" value="${v("gider_not")}" maxlength="200" placeholder="otopark, köprü…"></label></div>
    <label>Not<textarea id="jNo" maxlength="1000">${v("notlar")}</textarea></label>
    <label class="chk"><input type="checkbox" id="jI"${r && r.iptal ? " checked" : ""}> İptal (toplamlara ve bakiyelere girmez)</label>
    <div class="row">${r && !r.request_id ? `<button class="btn danger sm" type="button" id="jDel">Sil</button>` : ""}<span class="spacer"></span><button class="btn ghost" type="button" data-close>Vazgeç</button><button class="btn" type="submit">Kaydet</button></div>`,
  async f => {
    const s = id => $("#" + id, f).value.trim() || null;
    const saat = s("jS"); if (saat && !/^[0-2]\d:[0-5]\d$/.test(saat)) throw new Error("Saat SS:DD biçiminde olmalı");
    const pax = s("jP") ? +s("jP") : null; if (pax !== null && !(Number.isInteger(pax) && pax >= 1 && pax <= 60)) throw new Error("Kişi sayısı 1–60 olmalı");
    if (!s("jT")) throw new Error("Tarih gerekli");
    const a = agByName(s("jM"));
    const m = (id, p) => { const n = parseMoney($("#" + id, f).value); if (n !== null && !(n >= 0)) throw new Error("Tutar anlaşılamadı"); return moneyBody(p, n, $("#" + id + "Pb", f).value, r); };
    const body = { tarih: s("jT"), saat, pax, gidis_donus: $("#jGD", f).checked, yolcu: s("jY"), nereden: s("jN1"), nereye: s("jN2"),
      musteri: a ? (a.company || a.username) : s("jM"), agency_id: a ? a.id : null, sofor: s("jSo"), plaka: s("jPl"), forwarder: s("jF"),
      gider_not: s("jGn"), notlar: s("jNo"), iptal: $("#jI", f).checked,
      ...m("jA", "alacak"), ...m("jSu", "sofor"), ...m("jFu", "fw"), ...m("jG", "gider") };
    if (r) { const [d] = await rest(`muh_isler?id=eq.${r.id}`, { method: "PATCH", body, headers: RET }); Object.assign(r, d); }
    else { const [d] = await rest("muh_isler", { method: "POST", body, headers: RET }); IS.unshift(d); if (!inRange(d.tarih)) toast("Eklendi (tarih filtrenin dışında)"); }
    toast("Kaydedildi"); fillLists(); render();
  }, true);
  const del = $("#jDel"); if (del) del.onclick = async () => {
    if (!confirm(`İş #${r.id} silinsin mi? Bu işe bağlı ödemeler silinmez, yalnızca işle bağlantısı kalkar.`)) return;
    try { await rest(`muh_isler?id=eq.${r.id}`, { method: "DELETE" }); IS = IS.filter(x => x.id !== r.id); HR.forEach(h => { if (h.is_id === r.id) h.is_id = null; }); dlg.close(); toast("Silindi"); render(); }
    catch (er) { toast("Silinemedi: " + er.message, true); }
  };
}

/* ---------- 2–4) CARİ SEKMELER: acente / şoför / forwarder (hepsi iş satırlarından) ---------- */
const NONE = "(belirtilmemiş)";
const LEDGERS = {
  acente: { tur: "acente_tahsilat", who: "Acente / müşteri", list: "dlMus", amt: "alacak_eur", tot: "Toplam alacak", paid: "Tahsil edilen", act: "Tahsilat gir", actLbl: "Tahsilat",
    has: r => r.alacak_eur != null, key: r => r.agency_id ? "a:" + r.agency_id : "m:" + fold(r.musteri), name: r => (r.agency_id && agName(r.agency_id)) || r.musteri,
    hkey: h => h.agency_id ? "a:" + h.agency_id : "m:" + fold(h.taraf), note: "Acentenin/müşterinin size borcu. Kalan = iş satırlarındaki alacak − tahsilatlar." },
  sofor: { tur: "sofor_odeme", who: "Şoför", list: "dlSof", amt: "sofor_eur", tot: "Hak ediş", paid: "Ödenen", act: "Ödeme gir", actLbl: "Ödeme",
    has: r => r.sofor_eur != null, key: r => "s:" + fold(r.sofor), name: r => r.sofor, hkey: h => "s:" + fold(h.taraf), note: "Sizin şoföre borcunuz. Kalan = iş satırlarındaki şoför ücreti − yapılan ödemeler." },
  forwarder: { tur: "forwarder_tahsilat", who: "Forwarder", list: "dlFw", amt: "fw_eur", tot: "Toplam gelir", paid: "Tahsil edilen", act: "Tahsilat gir", actLbl: "Tahsilat",
    has: r => r.fw_eur != null, key: r => "f:" + fold(r.forwarder), name: r => r.forwarder, hkey: h => "f:" + fold(h.taraf), note: "Forwarder'ın size borcu. Kalan = iş satırlarındaki forwarder geliri − tahsilatlar." },
};
function balances(L) {
  const g = new Map(), get = (k, n) => { if (!g.has(k)) g.set(k, { key: k, name: n, jobs: [], pays: [] }); const x = g.get(k); if (!x.name && n) x.name = n; return x; };
  live().filter(L.has).forEach(r => get(L.key(r), L.name(r)).jobs.push(r));
  HR.filter(h => h.tur === L.tur).forEach(h => get(L.hkey(h), (h.agency_id && agName(h.agency_id)) || h.taraf).pays.push(h));
  return [...g.values()].map(x => ({ ...x, name: x.name || NONE, tot: sum(x.jobs, r => r[L.amt]), paid: sum(x.pays, h => h.eur),
    last: [...x.jobs.map(r => r.tarih), ...x.pays.map(h => h.tarih)].sort().pop() })).map(x => ({ ...x, kalan: r2(x.tot - x.paid) }))
    .sort((a, b) => Math.abs(b.kalan) - Math.abs(a.kalan) || a.name.localeCompare(b.name, "tr"));
}
const ledgerView = id => p => {
  const L = LEDGERS[id], B = balances(L), show = B.filter(b => F.closed || r2(b.kalan) !== 0);
  p.innerHTML = `<div class="filters"><label class="chk"><input type="checkbox" id="fAll"${F.closed ? " checked" : ""}> Kapanmış hesapları da göster</label><span class="spacer"></span>
      <button class="btn ghost" id="xls" type="button">Excel</button><button class="btn" id="pay" type="button">+ ${L.act}</button></div>
    <div class="cards"><div class="card"><small>${L.tot}</small><b>${eur(sum(B, b => b.tot))}</b></div><div class="card"><small>${L.paid}</small><b>${eur(sum(B, b => b.paid))}</b></div><div class="card"><small>Kalan</small><b>${sgn(sum(B, b => b.kalan))}</b></div></div>
    <p class="mut small" style="margin-bottom:8px">${L.note} Tüm zamanlar; iptal işler hariç. Tutarlar iş satırlarından (İşler sekmesi) gelir.</p>
    <div class="card scroll"><table class="tbl"><tr><th>${L.who}</th><th class="num">İş</th><th class="num">${L.tot}</th><th class="num">${L.paid}</th><th class="num">Kalan</th><th>Son hareket</th><th></th></tr>
    ${show.map(b => `<tr><td><b>${esc(b.name)}</b></td><td class="num">${b.jobs.length}</td><td class="num">${eur(b.tot)}</td><td class="num">${eur(b.paid)}</td><td class="num"><b>${sgn(b.kalan)}</b></td><td>${dTR(b.last)}</td>
      <td style="white-space:nowrap"><button class="btn ghost sm" type="button" data-ext="${esc(b.key)}">Ekstre</button> <button class="btn sm" type="button" data-pay="${esc(b.key)}">${L.act}</button></td></tr>`).join("")
      || `<tr><td colspan="7" class="mut">${B.length ? "Açık bakiye yok." : `Henüz kayıt yok. İşler sekmesinde satırlara ${id === "acente" ? "alacak" : id === "sofor" ? "şoför ve ücreti" : "forwarder ve geliri"} yazın.`}</td></tr>`}
    </table></div>`;
  $("#fAll").onchange = e => { F.closed = e.target.checked; render(); };
  $("#pay").onclick = () => payDlg(L, null);
  $("#xls").onclick = () => xlsx(`${id}-bakiyeler-${iso(new Date())}.xlsx`, [[L.who, "İş", L.tot + " €", L.paid + " €", "Kalan €", "Son hareket"], ...B.map(b => [b.name, b.jobs.length, b.tot, b.paid, b.kalan, b.last || ""])]);
  p.onclick = e => {
    const b = e.target.closest("button"); if (!b) return;
    const x = B.find(y => y.key === (b.dataset.ext || b.dataset.pay)); if (!x) return;
    if (b.dataset.ext) ekstre(L, x.key); else payDlg(L, x);
  };
};
VIEWS.acente = ledgerView("acente"); VIEWS.sofor = ledgerView("sofor"); VIEWS.forwarder = ledgerView("forwarder");
const YOL = { nakit: "Nakit", havale: "Havale / EFT", kart: "Kart", diger: "Diğer" };
function payDlg(L, x) {
  openDlg(`<h2>${L.act}</h2>
    <div class="grid g2"><label>${L.who}<input id="pT" list="${L.list}" value="${esc(x && x.name !== NONE ? x.name : "")}" maxlength="120" required></label><label>Tarih<input type="date" id="pD" value="${iso(new Date())}" required></label></div>
    ${x ? `<p class="mut small">Kalan bakiye: <b>${eur(x.kalan)}</b></p>` : ""}
    <div class="grid g2">${moneyField("Tutar", "pA", x && x.kalan > 0 ? { p_tutar: x.kalan, p_pb: "EUR" } : null, "p")}
      <label>Ödeme yolu<select id="pY">${Object.entries(YOL).map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}</select></label></div>
    <label>Açıklama<input id="pN" maxlength="500" placeholder="dekont no, dönem…"></label>
    <div class="row"><span class="spacer"></span><button class="btn ghost" type="button" data-close>Vazgeç</button><button class="btn" type="submit">Kaydet</button></div>`,
  async f => {
    const taraf = $("#pT", f).value.trim(); if (!taraf) throw new Error(L.who + " gerekli");
    const n = parseMoney($("#pA", f).value); if (!(n > 0)) throw new Error("Tutar girin");
    const cur = $("#pAPb", f).value, e = toEur(n, cur); if (!(e > 0)) throw new Error("Kur yüklenemedi; TL/USD tutar şimdilik girilemiyor");
    const a = L.tur === "acente_tahsilat" ? (x && x.key.startsWith("a:") && fold(taraf) === fold(x.name) ? AG.find(g => "a:" + g.id === x.key) : agByName(taraf)) : null;
    const body = { tur: L.tur, taraf: a ? (a.company || a.username) : taraf, agency_id: a ? a.id : null, tarih: $("#pD", f).value, tutar: n, pb: cur, eur: r2(e), odeme_yolu: $("#pY", f).value, aciklama: $("#pN", f).value.trim() || null };
    const [d] = await rest("muh_hareketler", { method: "POST", body, headers: RET }); HR.unshift(d); fillLists();
    toast(`${L.actLbl} kaydedildi`); render();
  });
}
function ekstre(L, key) {
  const x = balances(L).find(b => b.key === key); if (!x) return;
  const lines = [...x.jobs.map(r => ({ d: r.tarih, s: r.saat || "", t: `İş #${r.id}${r.request_id ? ` (talep #${r.request_id})` : ""}: ${r.yolcu || ""} · ${r.nereden || ""}${r.nereye ? " → " + r.nereye : ""}`, b: +r[L.amt], a: 0 })),
    ...x.pays.map(h => ({ d: h.tarih, s: "~", t: `${L.actLbl} · ${YOL[h.odeme_yolu] || ""}${h.pb !== "EUR" ? ` · ${fmtN(h.tutar, h.pb)}` : ""}${h.aciklama ? " · " + h.aciklama : ""}`, b: 0, a: +h.eur, h }))]
    .sort((p, q) => p.d.localeCompare(q.d) || p.s.localeCompare(q.s));
  let bal = 0; lines.forEach(l => l.bal = bal = r2(bal + l.b - l.a));
  const f = openDlg(`<div class="row"><h2 style="margin:0">Ekstre · ${esc(x.name)}</h2><span class="spacer"></span><button class="btn ghost sm" type="button" id="eX">Excel</button><button class="btn ghost sm" type="button" data-close>Kapat</button></div>
    <div class="cards"><div class="card"><small>${L.tot}</small><b>${eur(x.tot)}</b></div><div class="card"><small>${L.paid}</small><b>${eur(x.paid)}</b></div><div class="card"><small>Kalan</small><b>${sgn(x.kalan)}</b></div></div>
    <div class="scroll"><table class="tbl"><tr><th>Tarih</th><th>Açıklama</th><th class="num">${L.tot.replace("Toplam ", "")}</th><th class="num">${L.actLbl}</th><th class="num">Bakiye</th><th></th></tr>
    ${lines.map(l => `<tr><td>${dTR(l.d)}</td><td>${esc(l.t)}</td><td class="num">${l.b ? eur(l.b) : ""}</td><td class="num">${l.a ? eur(l.a) : ""}</td><td class="num">${eur(l.bal)}</td><td>${l.h ? `<button class="btn danger sm" type="button" data-delh="${l.h.id}">Sil</button>` : ""}</td></tr>`).join("") || `<tr><td colspan="6" class="mut">Kayıt yok.</td></tr>`}</table></div>`, () => {}, true);
  $("#eX", f).onclick = () => xlsx(`ekstre-${fold(x.name).replace(/[^a-z0-9]+/g, "-") || "kayit"}-${iso(new Date())}.xlsx`, [["Ekstre", x.name], [], ["Tarih", "Açıklama", L.tot.replace("Toplam ", "") + " €", L.actLbl + " €", "Bakiye €"], ...lines.map(l => [l.d, l.t, l.b || "", l.a || "", l.bal])]);
  $$("[data-delh]", f).forEach(b => b.onclick = async () => {
    if (!confirm("Bu hareket silinsin mi? Geri alınamaz.")) return;
    try { await rest(`muh_hareketler?id=eq.${b.dataset.delh}`, { method: "DELETE" }); HR = HR.filter(h => h.id !== +b.dataset.delh); toast("Silindi"); dlg.close(); render(); ekstre(L, key); }
    catch (er) { toast("Silinemedi: " + er.message, true); }
  });
}

/* ---------- 5) GENEL GELİR-GİDER + kâr-zarar ---------- */
function pl(isRows, hr) {
  const o = { ciro: sum(isRows, r => r.alacak_eur), fw: sum(isRows, r => r.fw_eur), gelir: sum(hr.filter(h => h.tur === "gelir"), h => h.eur),
    sofor: sum(isRows, r => r.sofor_eur), isg: sum(isRows, r => r.gider_eur), gider: sum(hr.filter(h => h.tur === "gider"), h => h.eur) };
  o.net = r2(o.ciro + o.fw + o.gelir - o.sofor - o.isg - o.gider); return o;
}
VIEWS.genel = p => {
  const isR = live().filter(r => inRange(r.tarih)), hrR = HR.filter(h => inRange(h.tarih)), gg = hrR.filter(h => h.tur === "gelir" || h.tur === "gider"), P = pl(isR, hrR);
  const months = [...new Set([...isR.map(r => r.tarih.slice(0, 7)), ...hrR.map(h => h.tarih.slice(0, 7))])].sort().reverse();
  const cash = { in: sum(hrR.filter(h => h.tur === "acente_tahsilat" || h.tur === "forwarder_tahsilat" || h.tur === "gelir"), h => h.eur), out: sum(hrR.filter(h => h.tur === "sofor_odeme" || h.tur === "gider"), h => h.eur) };
  const cats = [...gg.reduce((m, h) => m.set(h.tur + "|" + h.taraf, (m.get(h.tur + "|" + h.taraf) || 0) + +h.eur), new Map())].sort((a, b) => b[1] - a[1]);
  p.innerHTML = `${filterBar(`<span class="spacer"></span><button class="btn ghost" id="xls" type="button">Excel</button>`)}
    <div class="cards">
      <div class="card"><small>Transfer cirosu</small><b>${eur(P.ciro)}</b></div><div class="card"><small>Forwarder geliri</small><b>${eur(P.fw)}</b></div><div class="card"><small>Diğer gelir</small><b>${eur(P.gelir)}</b></div>
      <div class="card"><small>Şoför maliyeti</small><b>${eur(P.sofor)}</b></div><div class="card"><small>İş ekstra giderleri</small><b>${eur(P.isg)}</b></div><div class="card"><small>Genel gider</small><b>${eur(P.gider)}</b></div>
      <div class="card"><small>Net kâr (${esc(rangeTxt())})</small><b>${sgn(P.net)}</b></div></div>
    <p class="mut small" style="margin:-4px 0 14px">Kâr, iş tarihine göre (tahakkuk) hesaplanır; iptal işler hariç. Nakit akışı aynı dönemde: giren ${eur(cash.in)} · çıkan ${eur(cash.out)} · fark ${sgn(cash.in - cash.out)}.</p>
    <div class="grid g2" style="align-items:start">
    <div class="card"><h3>Gelir / gider ekle</h3><form id="gF" class="grid" novalidate>
      <div class="grid g2"><label>Tür<select id="gT"><option value="gider">Gider</option><option value="gelir">Gelir</option></select></label><label>Tarih<input type="date" id="gD" value="${iso(new Date())}"></label></div>
      <div class="grid g2"><label>Kategori<input id="gK" list="dlKat" maxlength="120" placeholder="Yakıt, kira, maaş…"></label>${moneyField("Tutar", "gA", null, "g")}</div>
      <div class="grid g2"><label>Ödeme yolu<select id="gY">${Object.entries(YOL).map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}</select></label><label>Açıklama<input id="gN" maxlength="500"></label></div>
      <div class="row"><span class="spacer"></span><button class="btn" type="submit">Ekle</button></div></form></div>
    <div class="card"><h3>Kategoriye göre (${esc(rangeTxt())})</h3><table class="tbl">${cats.map(([k, v]) => { const [t, n] = k.split("|"); return `<tr><td>${esc(n)}</td><td class="mut">${t === "gelir" ? "Gelir" : "Gider"}</td><td class="num">${eur(v)}</td></tr>`; }).join("") || `<tr><td class="mut">Bu aralıkta kayıt yok.</td></tr>`}</table></div></div>
    <div class="card scroll" style="margin-top:12px"><h3>Aylık kâr-zarar</h3><table class="tbl"><tr><th>Ay</th><th class="num">Ciro</th><th class="num">Forwarder</th><th class="num">Diğer gelir</th><th class="num">Şoför</th><th class="num">İş gideri</th><th class="num">Genel gider</th><th class="num">Net</th></tr>
      ${months.map(m => { const q = pl(isR.filter(r => r.tarih.startsWith(m)), hrR.filter(h => h.tarih.startsWith(m))); return `<tr><td>${new Date(m + "-15").toLocaleDateString("tr-TR", { month: "long", year: "numeric" })}</td><td class="num">${eur(q.ciro)}</td><td class="num">${eur(q.fw)}</td><td class="num">${eur(q.gelir)}</td><td class="num">${eur(q.sofor)}</td><td class="num">${eur(q.isg)}</td><td class="num">${eur(q.gider)}</td><td class="num"><b>${sgn(q.net)}</b></td></tr>`; }).join("") || `<tr><td colspan="8" class="mut">Bu aralıkta kayıt yok.</td></tr>`}
      ${months.length > 1 ? `<tr class="sum"><td>Toplam</td><td class="num">${eur(P.ciro)}</td><td class="num">${eur(P.fw)}</td><td class="num">${eur(P.gelir)}</td><td class="num">${eur(P.sofor)}</td><td class="num">${eur(P.isg)}</td><td class="num">${eur(P.gider)}</td><td class="num">${sgn(P.net)}</td></tr>` : ""}</table></div>
    <div class="card scroll" style="margin-top:12px"><h3>Genel gelir ve giderler (${esc(rangeTxt())})</h3><table class="tbl"><tr><th>Tarih</th><th>Tür</th><th>Kategori</th><th>Açıklama</th><th>Ödeme yolu</th><th class="num">Tutar</th><th class="num">€</th><th></th></tr>
      ${gg.map(h => `<tr><td>${dTR(h.tarih)}</td><td>${h.tur === "gelir" ? `<span class="pos">Gelir</span>` : `<span class="neg">Gider</span>`}</td><td>${esc(h.taraf)}</td><td>${esc(h.aciklama || "")}</td><td>${YOL[h.odeme_yolu] || ""}</td><td class="num">${fmtN(h.tutar, h.pb)}</td><td class="num">${eur(h.eur)}</td><td><button class="btn danger sm" type="button" data-delh="${h.id}">Sil</button></td></tr>`).join("") || `<tr><td colspan="8" class="mut">Bu aralıkta kayıt yok.</td></tr>`}</table></div>`;
  bindFilter(p);
  $("#gF").onsubmit = async e => {
    e.preventDefault(); const b = $("#gF button[type=submit]"); b.disabled = true;
    try {
      const k = $("#gK").value.trim(); if (!k) throw new Error("Kategori girin");
      const n = parseMoney($("#gA").value); if (!(n > 0)) throw new Error("Tutar girin");
      const cur = $("#gAPb").value, ev = toEur(n, cur); if (!(ev > 0)) throw new Error("Kur yüklenemedi; TL/USD tutar şimdilik girilemiyor");
      const [d] = await rest("muh_hareketler", { method: "POST", headers: RET, body: { tur: $("#gT").value, taraf: k, tarih: $("#gD").value || iso(new Date()), tutar: n, pb: cur, eur: r2(ev), odeme_yolu: $("#gY").value, aciklama: $("#gN").value.trim() || null } });
      HR.unshift(d); fillLists(); toast("Eklendi"); render();
    } catch (er) { toast("Kaydedilemedi: " + er.message, true); b.disabled = false; }
  };
  p.onclick = async e => {
    const b = e.target.closest("[data-delh]"); if (!b) return;
    if (!confirm("Bu kayıt silinsin mi? Geri alınamaz.")) return;
    try { await rest(`muh_hareketler?id=eq.${b.dataset.delh}`, { method: "DELETE" }); HR = HR.filter(h => h.id !== +b.dataset.delh); toast("Silindi"); render(); }
    catch (er) { toast("Silinemedi: " + er.message, true); }
  };
  $("#xls").onclick = () => xlsx(`gelir-gider-${fileTag()}.xlsx`, [["Kâr-zarar", rangeTxt()], ["Transfer cirosu €", P.ciro], ["Forwarder geliri €", P.fw], ["Diğer gelir €", P.gelir], ["Şoför maliyeti €", P.sofor], ["İş ekstra giderleri €", P.isg], ["Genel gider €", P.gider], ["Net kâr €", P.net], [],
    ["Tarih", "Tür", "Kategori", "Açıklama", "Ödeme yolu", "Tutar", "PB", "€"], ...gg.map(h => [h.tarih, h.tur === "gelir" ? "Gelir" : "Gider", h.taraf, h.aciklama || "", YOL[h.odeme_yolu] || "", +h.tutar, h.pb, +h.eur])]);
};

/* ================= ÇERÇEVE ================= */
async function render() {
  const p = $("#pane"); p.onclick = p.onchange = null;
  try { VIEWS[tab](p); } catch (e) { p.innerHTML = `<p class="err">Yüklenemedi: ${esc(e.message)}</p>`; console.error(e); }
}
function showLogin(msg) { $("#vLogin").hidden = false; $("#vApp").hidden = true; $("#who").hidden = true; $("#lgErr").textContent = msg || ""; setTimeout(() => $("#lgUser").focus(), 50); }
async function showApp() {
  $("#vLogin").hidden = true; $("#vApp").hidden = false; $("#who").hidden = false; $("#whoName").textContent = me.username;
  const want = location.hash.slice(1); tab = TABS.some(t => t[0] === want) ? want : "isler";
  $("#tabs").innerHTML = TABS.map(([k, l]) => `<button type="button" data-t="${k}" class="${k === tab ? "on" : ""}">${l}</button>`).join("") + `<span class="spacer"></span><button type="button" id="reload" title="Verileri yeniden yükle">↻ Yenile</button>`;
  $("#pane").innerHTML = `<p class="mut">Yükleniyor…</p>`;
  try { await Promise.all([loadAll(), loadKur()]); fillLists(); render(); }
  catch (e) { $("#pane").innerHTML = `<p class="err">Yüklenemedi: ${esc(e.message)}</p>`; }
}
$("#tabs").addEventListener("click", async e => {
  const b = e.target.closest("button"); if (!b) return;
  if (b.id === "reload") { b.disabled = true; try { await loadAll(); fillLists(); render(); toast("Güncellendi"); } catch (er) { toast(er.message, true); } b.disabled = false; return; }
  tab = b.dataset.t; history.replaceState(null, "", "#" + tab); $$("#tabs button[data-t]").forEach(x => x.classList.toggle("on", x === b)); render();
});
$("#fLogin").onsubmit = async e => {
  e.preventDefault(); const b = $("#fLogin button"); b.disabled = true; $("#lgErr").textContent = "";
  try {
    const u = $("#lgUser").value.trim().toLowerCase();
    saveSes(sesFrom(await authPost("token?grant_type=password", { email: u.includes("@") ? u : `${u}@${C.USER_DOMAIN}`, password: $("#lgPass").value }), true));
    $("#lgPass").value = ""; await boot();
  } catch (er) { $("#lgErr").textContent = er.status === 400 ? "Kullanıcı adı veya şifre hatalı." : er.message; }
  b.disabled = false;
};
$("#logout").onclick = () => logout();
async function boot() {
  if (!ses) return showLogin();
  try {
    await token();
    const [p] = await rest(`profiles?select=id,username,role,active&id=eq.${ses.uid}`);
    if (!p || !p.active || p.role !== "admin") return showLogin("Muhasebe yalnızca yönetici hesabıyla açılır.");   // paneldeki oturum kapatılmaz
    me = p; showApp();
  } catch (e) {
    if (e instanceof TypeError) return showLogin("Bağlantı kurulamadı. İnternetinizi kontrol edin.");
    saveSes(null); showLogin();
  }
}
boot();
