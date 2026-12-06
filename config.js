/* Panel ayarları. Publishable anahtar tarayıcıda görünecek şekilde tasarlanmıştır;
   veriye erişimi veritabanındaki RLS kuralları sınırlar. Gizli anahtar burada YOKTUR. */
const LOCAL = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
const PANEL_CONFIG = {
  SUPABASE_URL: "https://pvlodbjwuzfaudmicsvt.supabase.co",
  SUPABASE_KEY: "sb_publishable_erSxOqleRMdufY3oNAXaeA_UuXN0NU3",
  USER_DOMAIN: "panel.tuncviptransfer.com",           // kullanıcı adı → ad@panel.tuncviptransfer.com
  SITE: LOCAL ? "http://localhost:8765" : "https://tuncviptransfer.com", // veri.js ve eski fotoğraflar
  KUR_URL: "https://tuncviptransfer.com/kur.json",      // günlük TCMB kuru (GitHub Action günceller; CORS açık)
  WHATSAPP: "905306120694",
  // Sitedeki mesafe modeliyle aynı sabitler (index.html CONFIG.KISAYOL / MIN_KM)
  KISAYOL: { A: 0, B: -296, KM: 200 },
  MIN_KM: 5,
};
