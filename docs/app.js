"use strict";
/* Türk Futbol Arşivi — statik arayüz. Veri: data/*.json (web_aktar.py üretir). */

const $ = (s, k = document) => k.querySelector(s);
const icerik = $("#icerik");
// yana taşan tablolar klavyeyle kaydırılabilsin (WCAG 2.1.1): taşan .tablo-kap odak alır ve adlandırılır
function kaydirmaIsaretle() {
  const adlar = new Set([...icerik.querySelectorAll(".tablo-kap[data-kaydir]")].map(k => k.getAttribute("aria-label")));
  for (const k of icerik.querySelectorAll(".tablo-kap")) {
    const tasar = k.scrollWidth > k.clientWidth + 1;
    if (tasar && !k.hasAttribute("tabindex")) {
      const kok = `${k.querySelector("th")?.textContent.trim() || "Tablo"} tablosu, yana kaydırılabilir`;
      let ad = kok; for (let i = 2; adlar.has(ad); i++) ad = `${kok} (${i})`;
      adlar.add(ad); k.tabIndex = 0; k.setAttribute("role", "region"); k.setAttribute("aria-label", ad); k.dataset.kaydir = "1";
    }
    else if (!tasar && k.dataset.kaydir) { k.removeAttribute("tabindex"); k.removeAttribute("role"); k.removeAttribute("aria-label"); delete k.dataset.kaydir; }
  }
}
let kaydirmaZaman;
const kaydirmaPlanla = () => { clearTimeout(kaydirmaZaman); kaydirmaZaman = setTimeout(kaydirmaIsaretle, 150); };
new MutationObserver(kaydirmaPlanla).observe(icerik, { childList: true, subtree: true });
// forma renkleri: kulübün logodan gelen iki rengi (web_aktar: renk) çizildikten sonra işlenir — tek kulüplü tablo satırlarına
// iki renkli forma işareti, maç ve karşılaştırma başlığına iki kulübün renk bandı, ana sayfada şampiyonların renk barkodu
function formaRenkleri() {
  const renk = id => { const k = KULUP.get(+id); if (!k?.renk?.length) return null; const [a, b] = k.renk; return [a, b || a]; };
  const kulupNo = a => (a?.getAttribute("href") || "").match(/kulup\/(\d+)/)?.[1];
  for (const tr of icerik.querySelectorAll(".tablo tbody tr:not([data-forma])")) {
    tr.dataset.forma = "";
    const ab = tr.querySelectorAll('a[href*="kulup/"]');
    if (ab.length !== 1) continue;   // maç satırlarında iki kulüp var: işaret yanıltır
    const r = renk(kulupNo(ab[0])); if (!r) continue;
    tr.classList.add("renkli"); tr.style.setProperty("--f1", r[0]); tr.style.setProperty("--f2", r[1]);
  }
  for (const kar of icerik.querySelectorAll(".karsilasma:not([data-forma])")) {
    kar.dataset.forma = "";
    const t = [...kar.querySelectorAll(".taraf")].map(x => renk(kulupNo(x)) || ["#9aa1ab", "#c5cad2"]);
    if (t.length !== 2) continue;
    const kap = kar.closest(".mac-bas") || kar;
    [["--e1", t[0][0]], ["--e2", t[0][1]], ["--d1", t[1][0]], ["--d2", t[1][1]]].forEach(([k, v]) => kap.style.setProperty(k, v));
    kap.classList.add("renk-bant");
  }
  const kah = icerik.querySelector(".kahraman:not([data-forma])"), yil = icerik.querySelectorAll(".serit-yil");
  if (kah && yil.length) {
    kah.dataset.forma = "";
    const s = document.createElement("div"); s.className = "sampiyon-barkod"; s.setAttribute("aria-hidden", "true");
    s.innerHTML = [...yil].map(y => `<i style="background:${y.style.getPropertyValue("--tr")}"></i>`).join("");
    kah.prepend(s);
  }
}
let formaZaman = 0;
new MutationObserver(() => { if (!formaZaman) formaZaman = requestAnimationFrame(() => { formaZaman = 0; formaRenkleri(); }); }).observe(icerik, { childList: true, subtree: true });
addEventListener("resize", kaydirmaPlanla);
const onbellek = new Map();
let KULUPLER = [], KULUP = new Map(), OZET = null, SON_HERO = null;

// ---------------------------------------------------------------- yardımcılar
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const TRMAP = { "ç": "c", "ğ": "g", "ı": "i", "i̇": "i", "ö": "o", "ş": "s", "ü": "u", "â": "a", "î": "i", "û": "u" };
const norm = s => String(s || "").toLocaleLowerCase("tr").replace(/[çğıöşüâîû]|i̇/g, c => TRMAP[c] || c)
  .replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
const tarihYaz = t => { if (!t) return "—"; const [y, a, g] = t.split("-"); return `${g}.${a}.${y}`; };
const YAR_AD = { L: "Lig", K: "Türkiye Kupası", O: "Diğer kupalar", A: "Avrupa", T: "Terfi", E: "1959 öncesi" };
let KADEME_AD = { 1: "Süper Lig", 2: "1. Lig", 3: "TFF 2. Lig", 4: "TFF 3. Lig", 5: "Profesyonelliğe Geçiş Ligi" };   // bugünkü adlar, seviyeye göre
// PGL'nin altındaki il amatör ligleri (amator.js, #/amator/<düzey>): 6.-8. kademe
const AMATOR_KADEME = { 6: ["sal", "Süper Amatör Lig"], 7: ["1a", "1. Amatör Lig"], 8: ["2a", "2. Amatör Lig"] };
const kademeAd = k => KADEME_AD[k] || AMATOR_KADEME[k]?.[1] || `${k}. kademe`;

// Bölüm: erkek (varsayılan) ya da kadın. Kulüp, maç ve oyuncu sayfaları iki bölümde aynı kodla çizilir; bölüm değişince
// OZET/KULUP/KADEME_AD ve önbellekler o bölümünkiyle değişir, bağlantılar K ("" | "kadin/"), veri yolları V ön ekini alır.
let K = "", V = "data/", BOLUM = "erkek";
const BOLUMLER = {}, BOLUM_YUKLE = {}, BOLUM_UST = {};   // BOLUM_UST.kadin(sekme): bölüm sayfalarının başlığı ve sekmeleri   // kadin.js BOLUM_YUKLE.kadin'i tanımlar: {OZET, KULUP, KADEME_AD}
async function bolumSec(ad) {
  if (ad === BOLUM) return;
  BOLUMLER[BOLUM] = { OZET, KULUP, KADEME_AD, DETAYLI, TFF_DIZIN };
  if (!BOLUMLER[ad]) BOLUMLER[ad] = { DETAYLI: null, TFF_DIZIN: null, ...(await BOLUM_YUKLE[ad]()) };
  ({ OZET, KULUP, KADEME_AD, DETAYLI, TFF_DIZIN } = BOLUMLER[ad]);
  BOLUM = ad; K = ad === "erkek" ? "" : ad + "/"; V = ad === "erkek" ? "data/" : `data/${ad}/`;
}
async function al(yol, secenek) {
  if (onbellek.has(yol)) return onbellek.get(yol);
  const p = fetch(yol, secenek).then(r => { if (!r.ok) throw new Error(yol + " " + r.status); return r.json(); });
  onbellek.set(yol, p);
  try { return await p; } catch (e) { onbellek.delete(yol); throw e; }
}
const kulupAd = id => KULUP.get(id)?.ad ?? "?";
// puan durumunda kısa ad: o sezonun resmi adı kulübün bugünkü adını içeriyorsa onu ("Rams Başakşehir Futbol Kulübü" ->
// "Başakşehir", "Galatasaray A.Ş." -> "Galatasaray"); içermiyorsa (eski adla oynadığı dönem) resmi addan şirket ekleri atılır
const KISA_EK = /\s+(A\.?\s?Ş\.?|Futbol\s+A\.?\s?Ş\.?|Kulübü|(Spor|Sportif)\s+Faaliyetler(i)?(\s+A\.?\s?Ş\.?)?)$/i;
// kulübün sitede görünen adı: şirket ekleri ve web adresi önekli sponsor atılır ("Göztepe A.Ş." -> "Göztepe",
// "Mısırlı.Com.Tr Fatih Karagümrük" -> "Fatih Karagümrük"); tam ad k.tamAd'da (aramada eski adlarla birlikte)
// "Futbol Kulübü" FK olur (Çorum FK, Bodrum FK gibi adın parçası; atılırsa şehir adı kalır), "A.Ş." ve "Kulübü" atılır
function adTemiz(s) {
  let a = String(s || "").replace(/^\S+\.(com|net|org)(\.tr)?\s+/i, "").replace(/\s+Futbol\s+Kulübü(\s+A\.?\s?Ş\.?|\s+SK)?$/i, " FK").replace(/\s+(Futbol\s+Spor|Gençlik\s+ve\s+Spor|Spor)\s+Kulübü$/i, " SK").trim(), once;
  do { once = a; a = a.replace(KISA_EK, "").trim(); } while (a !== once && a);
  return a || s;
}
function adSadele(k) {
  if (k.tamAd) return k;
  k.tamAd = k.ad;
  k.ad = adTemiz(k.ad);
  return k;
}
function kisaAd(id, resmi) {
  const k = KULUP.get(id);
  if (!resmi) return k?.ad ?? "?";
  const r = adTemiz(resmi);
  return k && norm(r).includes(norm(k.ad)) ? k.ad : r;
}
// logo: kulübün o maçtaki (dönem) adının ayrı logosu varsa o (adlogo, ör. Alibeyköyspor'un "Adalet" adı), yoksa kulüp logosu
const kulupLogo = (id, ad) => { const k = KULUP.get(id); return (ad != null && k?.adlogo?.[ad]) || k?.logo; };
// logosu olmayan (ya da logo dosyası yüklenemeyen) kulüpte ortak kalkan: sitede logosuz kulüp gösterilmez
const KALKAN = "logo/af/kalkan.svg";
const KALKAN_HATA = `onerror="this.onerror=null;this.src='${KALKAN}'"`;
const logoYol = l => l ? `logo/${l}.png` : KALKAN;
const logoEtiket = (l, cls = "logo-k") => `<img class="${cls}" src="${logoYol(l)}" alt="" loading="lazy" ${KALKAN_HATA}>`;
const logoImg = (id, cls = "logo-k", ad) => logoEtiket(kulupLogo(id, ad), cls);
const rakipBag = m => m.rakipId == null && m.rh ? `<a class="bag" href="${m.rh}"><img class="logo-k" src="${m.ri || KALKAN}" alt="" loading="lazy" ${KALKAN_HATA}>${esc(m.rakip)}</a>`
  : m.rakipId == null ? `${logoEtiket(m.rlogo)}${esc(m.rakip)}` : kulupBag(m.rakipId, m.rakip);
const kulupBag = (id, ad) => id != null && KULUP.has(id) ? `<a class="bag" href="#/${K}kulup/${id}">${logoImg(id, "logo-k", ad)}${esc(ad ?? kulupAd(id))}</a>` : esc(ad ?? "?");
function sonuc(a, y) { if (a == null || y == null) return "N"; return a > y ? "G" : a < y ? "M" : "B"; }
function skorYaz(a, y, pa, py, durum) {
  if (a == null && durum === "Çifte H") return `0-3 / 3-0 <small class="soluk" title="İki takım da hükmen yenik">(çifte H)</small>`;
  if (a == null && pa != null && py != null) return `<span title="Normal süre berabere; skoru kaynakta yok">?-?</span> <small class="soluk">(pen ${pa}-${py})</small>`;
  if (a == null) return `<span class="soluk">${esc(durum === "Cancelled" ? "iptal" : "oynanmadı")}</span>`;
  let s = `${a}-${y}`;
  if (pa != null && py != null) s += ` <small class="soluk">(pen ${pa}-${py})</small>`;
  if (durum === "UZ") s += ` <small class="soluk">uz.</small>`;
  if (durum === "Hük.") s += ` <small class="soluk" title="Hükmen">(H)</small>`;
  if (durum === "Çifte H") s = `0-3 / 3-0 <small class="soluk" title="İki takım da hükmen yenik">(çifte H)</small>`;
  return s;
}
const yuzde = (a, b) => b ? Math.round(100 * a / b) : 0;

// ---------------------------------------------------------------- takım renkleri (logodan, web_aktar: renk)
const hexRgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const rgbHex = c => "#" + c.map(v => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("");
const parlaklik = h => { const [r, g, b] = hexRgb(h).map(v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; };
const kontrast = (a, b) => { const x = parlaklik(a), y = parlaklik(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
const karistir = (h, hedef, t) => rgbHex(hexRgb(h).map((v, i) => v + (hexRgb(hedef)[i] - v) * t));
function yeterliKontrast(h, zemin, hedef, oran = 4.5) {   // h'yi hedefe (siyah/beyaz) doğru kaydırarak zeminle okunur yap
  for (let t = 0; t <= 1; t += .05) { const c = karistir(h, hedef, t); if (kontrast(c, zemin) >= oran) return c; }
  return hedef;
}
function takimTema(k) {
  if (!k?.renk?.length) return null;
  let [a, b] = k.renk;
  if (b && parlaklik(a) > .35 && parlaklik(b) < parlaklik(a)) [a, b] = [b, a];   // açık renk (sarı) zemin olmasın
  return {
    "--t1k": yeterliKontrast(a, "#ffffff", "#000000", 4.8),
    "--t2": b || karistir(a, "#ffffff", .35),
    "--tv-acik": yeterliKontrast(a, "#ffffff", "#000000"),
    "--tv-koyu": yeterliKontrast(a, "#14171c", "#ffffff"),
  };
}
function temaUygula(k) {
  const tema = takimTema(k);
  icerik.classList.toggle("tema-kulup", !!tema);
  icerik.removeAttribute("style");
  if (tema) for (const [ad, v] of Object.entries(tema)) icerik.style.setProperty(ad, v);
}
const sayiYaz = n => n.toLocaleString("tr-TR");

// ---------------------------------------------------------------- tema
(function tema() {
  const kayit = (() => { try { return localStorage.getItem("tema"); } catch { return null; } })();
  if (kayit) document.documentElement.dataset.theme = kayit;
  $("#tema").addEventListener("click", () => {
    const koyu = matchMedia("(prefers-color-scheme: dark)").matches;
    const simdi = document.documentElement.dataset.theme || (koyu ? "dark" : "light");
    const yeni = simdi === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = yeni;
    try { localStorage.setItem("tema", yeni); } catch { }
  });
})();

// ---------------------------------------------------------------- telefonda menü (≤720 px): düğme paneli açar/kapar
(function menuKur() {
  const ust = document.querySelector(".ust"), d = $("#menuDugme");
  if (!ust || !d) return;
  const ayarla = acik => { ust.classList.toggle("acik", acik); d.setAttribute("aria-expanded", acik); d.setAttribute("aria-label", acik ? "Menüyü kapat" : "Menüyü aç"); };
  d.addEventListener("click", () => ayarla(!ust.classList.contains("acik")));
  $("#ustMenu").addEventListener("click", e => { if (e.target.closest("a")) ayarla(false); });
  window.addEventListener("hashchange", () => ayarla(false));
  document.addEventListener("click", e => { if (!ust.contains(e.target)) ayarla(false); });
  document.addEventListener("keydown", e => { if (e.key === "Escape" && ust.classList.contains("acik")) { ayarla(false); d.focus(); } });
})();

// ---------------------------------------------------------------- kulüp arama
function aramaIndeksi() {
  for (const k of KULUPLER) {
    const adlar = new Set([k.ad, ...k.adlar.map(a => a[0])]);
    k._n = [...adlar].map(norm);
    k._nn = k._n.map(s => s.replace(/spor\b/g, "").replace(/\s+/g, " ").trim());
  }
}
function kulupAra(q, adet = 12) {
  const n = norm(q); if (!n) return [];
  const nn = n.replace(/spor\b/g, "").trim() || n;
  const sonuc = [];
  for (const k of KULUPLER) {
    let p = 0;
    for (let i = 0; i < k._n.length; i++) {
      const a = k._n[i], b = k._nn[i];
      let x = 0;
      if (a === n || b === nn) x = 100;
      else if (a.startsWith(n) || b.startsWith(nn)) x = 80;
      else if ((" " + a).includes(" " + n) || (" " + b).includes(" " + nn)) x = 60;
      else if (a.includes(n)) x = 40;
      if (x && i === 0) x += 5;
      p = Math.max(p, x);
    }
    if (p) sonuc.push([p + (k.yerli ? 10 : 0) + Math.min(k.mac / 400, 9), k]);
  }
  return sonuc.sort((a, b) => b[0] - a[0]).slice(0, adet).map(x => x[1]);
}
// kadın kulüpleri de aramada (ana sayfa arama kutusu): data/kadin/ozet.json'daki yerli kulüpler, gerektiğinde bir kez yüklenir
let KADIN_ARA = null;
async function kadinAraAl() {
  if (KADIN_ARA) return KADIN_ARA;
  const z = await al("data/kadin/ozet.json", { cache: "no-cache" }).catch(() => ({ kulupler: [] }));
  KADIN_ARA = z.kulupler.filter(k => k.yerli !== false).map(adSadele);
  for (const k of KADIN_ARA) k._n = [...new Set([k.ad, ...k.adlar.map(a => a[0])])].map(norm);
  return KADIN_ARA;
}
function kadinKulupAra(q, adet = 4) {
  const n = norm(q); if (!n || !KADIN_ARA) return [];
  return KADIN_ARA.map(k => [Math.max(...k._n.map(a => a === n ? 100 : a.startsWith(n) ? 80 : (" " + a).includes(" " + n) ? 60 : a.includes(n) ? 40 : 0)), k])
    .filter(x => x[0]).sort((a, b) => b[0] - a[0] || b[1].mac - a[1].mac).slice(0, adet).map(x => x[1]);
}
// amatör kulüpler de aramada: data/amator/ozet.json kulupler [kimlik, ad, il, maç, ilk sezon, son sezon], gerektiğinde bir kez yüklenir
let AMATOR_ARA = null;
async function amatorAraAl() {
  if (AMATOR_ARA) return AMATOR_ARA;
  const z = await al("data/amator/ozet.json", { cache: "no-cache" }).catch(() => ({ kulupler: [] }));
  AMATOR_ARA = z.kulupler.filter(k => !(k[7] || []).some(p => KULUP.has(p)))   // profesyonel kulübe katılanlar o kulüple çıkar
    .map(([id, ad, il, mac, ilk, son]) => ({ id, ad, il, mac: mac || 0, ilk, son, _n: norm(ad) }));
  return AMATOR_ARA;
}
function amatorKulupAra(q, adet = 5) {
  const n = norm(q); if (!n || !AMATOR_ARA) return [];
  return AMATOR_ARA.map(k => [k._n === n ? 100 : k._n.startsWith(n) ? 80 : (" " + k._n).includes(" " + n) ? 60 : k._n.includes(n) ? 40 : 0, k])
    .filter(x => x[0]).sort((a, b) => b[0] - a[0] || b[1].mac - a[1].mac).slice(0, adet).map(x => x[1]);
}
let HAKEM_ARA = null;   // hakem arama dizini (data/tff/hakemler.json + kadın): [{kisi, ad, ilk, son, orta, mac, _n}]
async function hakemAraAl() {
  if (HAKEM_ARA) return HAKEM_ARA;
  const l = await Promise.all(["data/tff/hakemler.json", "data/kadin/tff/hakemler.json"].map(y => al(`${y}?s=${OZET.surum || ""}`).catch(() => ({ hakem: [] }))));
  const m = new Map();
  for (const d of l) for (const [kisi, ad, ilk, son, orta, mac] of d.hakem) {
    const x = m.get(kisi);
    if (x) { x.ilk = x.ilk < ilk ? x.ilk : ilk; x.son = x.son > son ? x.son : son; x.orta += orta; x.mac += mac; }
    else m.set(kisi, { kisi, ad, ilk, son, orta, mac, _n: norm(ad) });
  }
  return HAKEM_ARA = [...m.values()];
}
function hakemAra(q, adet = 4) {
  const n = norm(q); if (!HAKEM_ARA || n.length < 3) return [];
  return HAKEM_ARA.map(k => [k._n === n ? 100 : k._n.startsWith(n) ? 80 : (" " + k._n).includes(" " + n) ? 60 : 0, k])
    .filter(x => x[0]).sort((a, b) => b[0] - a[0] || b[1].mac - a[1].mac).slice(0, adet).map(x => x[1]);
}
function kulupAltYazi(k) {
  const yil = `${k.ilk.slice(0, 4)}–${k.son.slice(0, 4)}`;
  if (!k.yerli) return `Avrupa rakibi · ${k.mac} maç`;
  return `${yil} · ${sayiYaz(k.mac)} maç${k.enust === 1 ? " · Süper Lig" : ""}`;
}
function oneriKutusu(input, kutu, secince) {
  let secili = -1, liste = [];
  const oyuncuVar = !input.dataset.yalnizKulup;
  const ciz = () => {
    liste = kulupAra(input.value, 10);
    const oy = oyuncuVar ? oyuncuAra(input.value) : [];
    const kd = oyuncuVar && BOLUM === "erkek" ? kadinKulupAra(input.value) : [];
    const am = oyuncuVar && BOLUM === "erkek" ? amatorKulupAra(input.value) : [];
    const hk = oyuncuVar ? hakemAra(input.value) : [];
    const st = oyuncuVar ? stadAra(input.value, 3) : [];
    if (!liste.length && !oy.length && !kd.length && !am.length && !hk.length && !st.length) { kutu.hidden = true; return; }
    kutu.innerHTML = liste.map((k, i) => `<a href="#/${K}kulup/${k.id}" data-i="${i}" class="${i === secili ? "sec" : ""}">
      <span>${logoImg(k.id)}${esc(k.ad)}${eskiAdIpucu(k, input.value)}</span><small>${esc(kulupAltYazi(k))}</small></a>`).join("") +
      (oy.length ? `<div class="oneri-baslik">Oyuncular</div>` + oy.map(o => `<a href="#/${K}oyuncu/k${o.kisi}" class="oyuncu-oneri">
        <span>${esc(o.ad)}</span><small>${o.ilk.slice(0, 4)}–${o.son.slice(5)} · ${o.mac} maç${o.gol ? ` · ${o.gol} gol` : ""}${KULUP.get(o.kulup) ? ` · ${esc(KULUP.get(o.kulup).ad)}` : ""}</small></a>`).join("") : "") +
      (kd.length ? `<div class="oneri-baslik">Kadın takımları</div>` + kd.map(k => `<a href="#/kadin/kulup/${k.id}">
        <span>${logoEtiket(k.logo)}${esc(k.ad)}</span><small>${k.ilk.slice(0, 4)}–${k.son.slice(0, 4)} · ${sayiYaz(k.mac)} maç${k.enust === 1 ? " · Kadın Süper Ligi" : ""}</small></a>`).join("") : "") +
      (am.length ? `<div class="oneri-baslik">Amatör kulüpler</div>` + am.map(k => `<a href="#/amator/kulup/${k.id}">
        <span>${esc(k.ad)}</span><small>${k.il ? esc(k.il) + " · " : ""}${k.ilk ? `${k.ilk.slice(0, 4)}–${k.son.slice(5)} · ` : ""}${sayiYaz(k.mac)} maç</small></a>`).join("") : "") +
      (hk.length ? `<div class="oneri-baslik">Hakemler</div>` + hk.map(k => `<a href="#/hakem/${k.kisi}">
        <span>${esc(k.ad)}</span><small>${k.ilk.slice(0, 4)}–${k.son.slice(5)} · ${k.orta ? `${sayiYaz(k.orta)} maç orta hakem` : `${sayiYaz(k.mac)} görev`}</small></a>`).join("") : "") +
      (st.length ? `<div class="oneri-baslik">Stadyumlar</div>` + st.map(k => `<a href="#/stad/${k.no}">
        <span>${esc(k.ad)}</span><small>${k.sehir ? esc(k.sehir) + " · " : ""}${sayiYaz(k.mac)} maç${k.kap ? ` · ${sayiYaz(k.kap)} kişilik` : ""}</small></a>`).join("") : "");
    kutu.hidden = false;
  };
  input.addEventListener("input", () => { secili = -1; if (oyuncuVar && norm(input.value).length >= 3 && !OYUNCULAR) oyuncuDiziniAl().then(ciz);
    if (oyuncuVar && BOLUM === "erkek" && !KADIN_ARA) kadinAraAl().then(ciz);
    if (oyuncuVar && BOLUM === "erkek" && !AMATOR_ARA) amatorAraAl().then(ciz);
    if (oyuncuVar && norm(input.value).length >= 3 && !HAKEM_ARA) hakemAraAl().then(ciz);
    if (oyuncuVar && norm(input.value).length >= 3 && !STAD_ARA) stadAraAl().then(ciz); ciz(); });
  input.addEventListener("focus", () => input.value && ciz());
  input.addEventListener("keydown", e => {
    if (kutu.hidden) return;
    if (e.key === "ArrowDown") { secili = Math.min(secili + 1, liste.length - 1); ciz(); e.preventDefault(); }
    else if (e.key === "ArrowUp") { secili = Math.max(secili - 1, 0); ciz(); e.preventDefault(); }
    else if (e.key === "Enter") { const k = liste[Math.max(secili, 0)]; if (k) { secince(k); kutu.hidden = true; } e.preventDefault(); }
    else if (e.key === "Escape") kutu.hidden = true;
  });
  kutu.addEventListener("mousedown", e => {
    const a = e.target.closest("a[data-i]"); if (!a) return;
    e.preventDefault(); secince(liste[+a.dataset.i]); kutu.hidden = true;
  });
  document.addEventListener("click", e => { if (!kutu.contains(e.target) && e.target !== input) kutu.hidden = true; });
}
function eskiAdIpucu(k, q) {
  const n = norm(q); if (!n || k._n[0].includes(n)) return "";
  const a = k.adlar.find(a => norm(a[0]).includes(n));
  return a ? ` <small class="soluk">(${esc(a[0])})</small>` : "";
}

// ---------------------------------------------------------------- yönlendirme
const yollar = [
  [/^#?\/?$/, anaSayfa],
  [/^#\/kulup\/(\d+)(?:\/(\w+))?$/, (id, s) => kulupSayfa(+id, s || "ozet")],
  [/^#\/h2h\/(\d+)\/(\d+)$/, (a, b) => ikiliSayfa(+a, +b)],
  [/^#\/sezonlar$/, sezonlarSayfa],
  [/^#\/sezon\/([\d-]+)$/, s => sezonSayfa(s)],
  [/^#\/rekorlar(?:\/(\w+))?$/, k => rekorlarSayfa(k || "tum")],
  // (13.11.2026'daki eski Avrupa numaralarına yönlendirme 17.11'de kaldırıldı: lig maçlarının numaraları o aralığa ulaştı)
  [/^#\/mac\/(\d+)$/, id => macSayfa(+id)],
  [/^#\/oyuncu\/u(\d+)$/, id => oyuncuSayfa(id)],
  [/^#\/oyuncu\/k(\d+)$/, id => tffOyuncuSayfa(+id)],
  [/^#\/oyuncu\/t(\d+)$/, id => oyuncuSayfa(null, id)],
  [/^#\/oyuncu\/(a\d+)$/, id => oyuncuSayfa(null, id)],
  [/^#\/karsilastir$/, karsilastirSayfa],
  [/^#\/oyuncular(?:\/(\w+))?(?:\/(\w+))?$/, (s, k) => oyuncularSayfa(s || "gol", k || "tum")],
  [/^#\/hakem\/(\d+)$/, id => hakemSayfa(+id)],
  [/^#\/stad\/(\d+)$/, id => stadSayfa(+id)],
  [/^#\/stadlar$/, stadlarSayfa],
  [/^#\/hakkinda$/, hakkindaSayfa],
];
async function yonlendir() {
  const h = location.hash || "#/";
  const hn = h.startsWith("#/kadin/milli") ? "#/milli" : h.startsWith("#/amator") ? "#/sezonlar" : h;   // amatör ligler sezonların 6.-8. kademesi   // kadın milli takımı Milli Takım bölümünde (erkek / kadın sekmesi)
  document.querySelectorAll(".ust nav a").forEach(a => a.classList.toggle("aktif", hn.startsWith(a.getAttribute("href"))));
  temaUygula(null);
  const bolum = h.startsWith("#/kadin") ? "kadin" : "erkek";
  try { await bolumSec(bolum); } catch (e) { icerik.innerHTML = `<div class="bos">Veri yüklenemedi (${esc(e.message)}).</div>`; return; }
  const h0 = bolum === "erkek" ? h : h.replace(/^#\/kadin\/(?=(kulup|mac|oyuncu|h2h)\/|(rekorlar|sayilar|milli)(\/|$))/, "#/");
  for (const [re, f] of yollar) {
    const m = h.match(re) || (h0 !== h && /^\^#\\\/(kulup|mac|oyuncu|h2h|rekorlar|sayilar|milli)/.test(re.source) ? h0.match(re) : null);
    if (m) {
      try { await f(...m.slice(1).map(x => x && decodeURIComponent(x))); }
      catch (e) { console.error(e); icerik.innerHTML = `<div class="bos">Bir hata oluştu: ${esc(e.message)}</div>`; }
      return;
    }
  }
  icerik.innerHTML = `<div class="bos">Sayfa bulunamadı. <a class="bag" href="#/">Ana sayfa</a></div>`;
}
// sayfa geçişi: tarayıcının görünüm geçişiyle (View Transitions; yoksa ya da hareket azaltmada doğrudan) — içerik kısa bir
// solma ve kaymayla değişir, tıklanan kulüp logosu yeni sayfadaki büyük logoya kayar. Veri geç gelirse eski görüntü en çok
// 350 ms bekletilir, sonra yeni sayfa (yükleniyor yazısıyla) gelir.
function sayfaGecisi() {
  const yap = () => { window.scrollTo(0, 0); return yonlendir(); };
  if (!document.startViewTransition || matchMedia("(prefers-reduced-motion: reduce)").matches) { yap(); return; }
  const g = document.startViewTransition(() => Promise.race([yap(), new Promise(r => setTimeout(r, 350))]));
  g.ready.catch(() => {}); g.updateCallbackDone?.catch(() => {});   // sekme gizliyken geçiş atlanır; sayfa yine çizilir
  g.finished.catch(() => {}).finally(() => document.querySelectorAll("[data-vt]").forEach(e => { e.style.viewTransitionName = ""; delete e.dataset.vt; }));
}
window.addEventListener("hashchange", sayfaGecisi);
document.addEventListener("click", e => {   // kulüp bağlantısındaki logo yeni sayfadaki büyük logoya kaysın
  const a = e.target.closest?.('a[href*="kulup/"]'), img = a?.querySelector("img.logo-k, .buyuk-logo img, .serit-yil img");
  if (img && document.startViewTransition && !location.hash.startsWith(a.getAttribute("href"))) {
    const h = document.querySelector(".hero-logo img"); if (h) { h.style.viewTransitionName = "none"; h.dataset.vt = ""; }   // aynı ad iki öğede olmasın
    img.style.viewTransitionName = "kulup-logo"; img.dataset.vt = "";
  }
}, true);

// ---------------------------------------------------------------- ana sayfa
function anaSayfa() {
  document.title = "Türk Futbol Arşivi";
  const y = OZET.yarisma;
  const ornek = ["Göztepe", "Sarıyer", "Kayserispor", "Zonguldakspor", "Bursaspor", "Pendikspor", "Altay", "Sivasspor"];
  const ilkYil = 1959, sonYil = +(OZET.son_tarih || "").slice(0, 4) || new Date().getFullYear();
  const sayi = (n, ad) => `<div class="sayi"><b data-say="${n}">${sayiYaz(n)}</b><span>${ad}</span></div>`;
  const kapi = (href, baslik, metin, ek = "") => `<a class="kapi belir" href="${href}"><span class="kapi-ust">${ek}</span><h3>${baslik}</h3><p>${metin}</p><span class="kapi-ok" aria-hidden="true">→</span></a>`;
  icerik.innerHTML = `
  <section class="kahraman">
    <span class="kahraman-ust">${ilkYil} – ${sonYil} · ${OZET.sezonlar.length} sezon</span>
    <h1>Türk futbolunun<br><em>maç arşivi</em></h1>
    <p>Profesyonel ligler, Türkiye Kupası, Avrupa kupaları ve milli takım: ${sayiYaz(OZET.mac)} maç, kadrolar, goller ve oyuncular. Bir kulüp ya da oyuncu ara.</p>
    <div class="buyuk-ara"><input id="anaAra" type="search" placeholder="Kulüp ya da oyuncu adı yaz…" autocomplete="off" autofocus><div id="anaOneri" class="oneri" hidden></div></div>
    <div class="cipler" style="justify-content:center;margin-top:16px">${ornek.map(a => { const k = kulupAra(a, 1)[0]; return k ? `<a class="cip" href="#/${K}kulup/${k.id}">${esc(a)}</a>` : ""; }).join("")}</div>
    <div class="sayilar">${sayi(OZET.mac, "maç")}${sayi(OZET.kulup, "kulüp")}${sayi(y.lig || 0, "lig maçı")}${sayi(y.kupa || 0, "kupa maçı")}${sayi(y.avrupa || 0, "Avrupa maçı")}${sayi(OZET.sezonlar.length, "sezon")}</div>
  </section>
  <section class="bolum sampiyon-serit belir" id="sampiyonlar" hidden></section>
  <section class="bolum bugun belir" id="bugun" aria-live="polite"></section>
  <section class="bolum">
    <h2 class="kapi-bas">Keşfet</h2>
    <div class="kapilar">
      ${kapi("#/sezonlar", "Sezonlar", "Her sezonun puan tabloları, play-off'lar, kupa turları ve Avrupa maçları; PGL'nin altında il amatör ligleri (6.-8. kademe).", "1959'dan bugüne")}
      ${kapi("#/oyuncular", "Oyuncular", "Tüm zamanların golcüleri, en çok maça çıkanlar, sezon sezon gol kralları ve oyuncu karşılaştırma.", "Golcüler · krallar")}
      ${kapi("#/milli", "Milli Takım", "Erkek ve kadın A milli takımlarının bütün maçları, rakipler ve oyuncular.", "1923'ten bugüne")}
      ${kapi("#/kadin", "Kadın futbolu", "Kadın ligleri, kulüpler, oyuncular, gol kralları ve Avrupa maçları.", "2007'den bugüne")}
      ${kapi("#/elo", "Elo puanı", "Bütün maçlardan hesaplanan güç sıralaması, tüm zamanların zirveleri ve sürprizler.", "Güç sıralaması")}
      ${kapi("#/sayilar", "Sayılarla", "Dönemlere göre gol ortalaması, skorlar, derbiler ve kırmızı kartlar.", "İstatistik")}
      ${kapi("#/rekorlar", "Rekorlar", "En farklı skorlar, en uzun seriler ve tüm zamanlar puan tabloları.", "Tüm zamanlar")}
      ${kapi("#/karsilastir", "Karşılaştır", "İki kulübün aralarındaki bütün maçlar ve genel denge.", "Kulüp kulübe")}
    </div>
    <p class="soluk not" style="margin-top:14px"><a class="bag" href="#/hakkinda">Veri hakkında →</a> Kaynaklar, kapsam ve bilinen sınırlar.</p>
  </section>`;
  oneriKutusu($("#anaAra"), $("#anaOneri"), k => location.hash = `#/kulup/${k.id}`);
  sampiyonSeridi($("#sampiyonlar")).catch(() => {});
  bugunTarihte($("#bugun")).catch(() => $("#bugun")?.remove());
  sayilariSay(icerik);
  belirKur(icerik);
}
// sayılar 0'dan değerine yükselir (bir kez; hareket azaltma tercihinde hemen son değer)
function sayilariSay(kap) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  for (const b of kap.querySelectorAll("[data-say]")) {
    const n = +b.dataset.say, t0 = performance.now(), sure = 900;
    const adim = t => { const p = Math.min(1, (t - t0) / sure), e = 1 - (1 - p) ** 3; b.textContent = sayiYaz(Math.round(n * e)); if (p < 1 && b.isConnected) requestAnimationFrame(adim); };
    requestAnimationFrame(adim);
  }
}
// .belir: görünür olunca yumuşakça belirir (IntersectionObserver; hareket azaltmada hemen görünür)
function belirKur(kap) {
  const l = kap.querySelectorAll(".belir");
  if (matchMedia("(prefers-reduced-motion: reduce)").matches || !("IntersectionObserver" in window)) { l.forEach(e => e.classList.add("gorundu")); return; }
  const io = new IntersectionObserver(es => es.forEach(x => { if (x.isIntersecting) { x.target.classList.add("gorundu"); io.unobserve(x.target); } }), { rootMargin: "0px 0px -8% 0px" });
  l.forEach((e, i) => { e.style.setProperty("--gecikme", `${(i % 4) * 60}ms`); io.observe(e); });
}
// Süper Lig şampiyonları şeridi (docs/sampiyonlar.json; elle tutulur): yıl yıl logolar, en yenisi sağda; altında unvan sayıları
async function sampiyonSeridi(kap) {
  if (!kap || BOLUM !== "erkek") return;
  const d = await al(`sampiyonlar.json?s=${OZET.surum || ""}`);
  const l = Object.entries(d.sampiyon).sort();
  if (!l.length || !kap.isConnected) return;
  const say = new Map();
  for (const [, k] of l) say.set(k, (say.get(k) || 0) + 1);
  const kul = id => KULUP.get(id);
  const logo = id => `<img src="${logoYol(kul(id)?.logo)}" alt="" loading="lazy" ${KALKAN_HATA}>`;
  let onceki = "";
  kap.hidden = false;
  kap.innerHTML = `<div class="serit-bas"><h2>Şampiyonlar</h2><p class="soluk">Süper Lig, ${l[0][0].slice(0, 4)}'dan bugüne${d.eski ? " (1956-58 Federasyon Kupası dahil)" : ""}. Bir yıla tıkla, o sezona git.</p>
      <div class="serit-dugme"><button type="button" data-y="-1" aria-label="Geriye kaydır">←</button><button type="button" data-y="1" aria-label="İleriye kaydır">→</button></div></div>
    <div class="serit" tabindex="0" aria-label="Süper Lig şampiyonları, yıllara göre">${l.map(([s, k]) => {
      const on = s.slice(0, 3) + "0", ayrac = on !== onceki ? `<span class="serit-on">${on}'lar</span>` : ""; onceki = on;
      return `${ayrac}<a class="serit-yil" href="#/${d.eski?.[s] || `sezon/${s}`}" title="${s}: ${esc(kul(k)?.ad || "")}${d.eski?.[s] ? " (Federasyon Kupası)" : ""}" style="--tr:${takimTema(kul(k))?.["--tv-acik"] || "var(--vurgu)"}">${logo(k)}<b>${s.length > 4 ? `${s.slice(2, 4)}/${s.slice(7)}` : s}</b></a>`; }).join("")}</div>
    <div class="unvanlar">${[...say].sort((a, b) => b[1] - a[1]).map(([k, n]) => `<a class="cip" href="#/kulup/${k}">${logo(k)}${esc(kul(k)?.ad || "")} <b>${n}</b></a>`).join("")}</div>`;
  const s = $(".serit", kap);
  s.scrollLeft = s.scrollWidth;   // en yeni sezonlar görünür
  kap.querySelectorAll(".serit-dugme button").forEach(b => b.addEventListener("click", () => s.scrollBy({ left: +b.dataset.y * s.clientWidth * 0.8, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" })));
}

// ana sayfa "Tarihte bugün": bu gün-ayda oynanmış dikkat çekici maçlar. Lig ve kupa: data/bugun.json (web_aktar.py,
// gün başına seçilmiş derbi, final, farklı skor); Avrupa: avrupa.json; Milli Takım: milli.json. Sayfa çizildikten sonra yüklenir.
const AY_AD = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
async function bugunTarihte(kap) {
  if (!kap || BOLUM !== "erkek") return;
  const s = `?s=${OZET.surum || ""}`;
  const [bg, av, mi] = await Promise.all([al(`data/bugun.json${s}`).catch(() => null), al(`data/avrupa.json${s}`).catch(() => null), al(`data/milli.json${s}`).catch(() => null)]);
  const bugun = new Date(), deneme = new URLSearchParams(location.search).get("gun");   // ?gun=AA-GG: başka günü denemek için
  const gunAl = d => `${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const turk = id => KULUP.get(id)?.yerli;
  const NEDEN = { final: ["Türkiye Kupası finali", 100], yari: ["Türkiye Kupası yarı finali", 45], derbi: ["Derbi", 60], fark: ["Farklı skor", 35], gol: ["Gol yağmuru", 30] };
  const adaylar = gun => {
    const l = [];
    for (const r of bg?.gun?.[gun] || []) {
      const [id, tarih, yar, kademe, tur, ev, dep, eg, dg, ep, dp, durum, neden] = r, [ad, p] = NEDEN[neden] || ["", 20];
      l.push({ tur: "lig", tarih, p, etiket: neden === "derbi" ? `${yar === "K" ? "Türkiye Kupası" : esc(KADEME_AD[kademe] || "Lig")} derbisi` : yar === "L" ? `${esc(KADEME_AD[kademe] || "Lig")} · ${ad}` : ad,
        mac: `${kulupBag(ev)} ${skorBag(id, `<b>${skorYaz(eg, dg, ep, dp, durum)}</b>`)} ${kulupBag(dep)}` });
    }
    for (const r of av?.maclar || []) {
      if (r[1]?.slice(5, 10) !== gun || r[7] == null) continue;
      const [id, tarih, sezon, lig, tr, ev, dep, eg, dg, ep, dp, durum, evAd, depAd] = r;
      if (!!turk(ev) === !!turk(dep)) continue;
      const tk = turk(ev) ? eg : dg, rk = turk(ev) ? dg : eg;
      const p = /Final/i.test(tr) && !/(Yarı|Çeyrek|Son 16)/i.test(tr) ? 100 : /Yarı/i.test(tr) ? 60 : /Çeyrek/i.test(tr) ? 45 : 22 + (tk > rk ? 8 : 0) + Math.min(Math.abs(tk - rk), 4) * 2;
      l.push({ tur: "avrupa", tarih, p, etiket: `Avrupa · ${esc(lig)}${tr ? ` · ${esc(tr)}` : ""}`, mac: `${kulupBag(ev, evAd)} ${skorBag(id, `<b>${skorYaz(eg, dg, ep, dp, durum)}</b>`)} ${kulupBag(dep, depAd)}` });
    }
    for (const r of mi?.maclar || []) {
      if (r[1]?.slice(5, 10) !== gun || r[5] == null) continue;
      const [tff, tarih, rakip, rkod, saha, a, y, kat, org, ayr] = r;
      const bay = k => k ? `<img class="logo-k bayrak-k" src="bayrak/${k}.svg" alt="" loading="lazy" onerror="this.remove()">` : "";
      const tr = `<a class="bag" href="#/milli">${bay("tr")}Türkiye</a>`, rk = `${bay(mi.ulke?.[rkod]?.[2])}${esc(rakip)}`;
      const p = /^(Dünya Kupası|Avrupa Şampiyonası)$/.test(kat) ? 80 : /elemeleri|Uluslar/.test(kat) ? 40 : 18;
      const sk = saha === "E" ? `${a}-${y}` : `${y}-${a}`, skH = ayr ? `<a class="skor bagli" href="#/milli/mac/${tff}"><b>${sk}</b></a>` : `<b>${sk}</b>`;
      l.push({ tur: "milli", tarih, p: p + (a > y ? 8 : 0), etiket: `Milli Takım · ${esc(org || kat)}`,
        mac: saha === "E" ? `${tr} ${skH} ${rk}` : `${rk} ${skH} ${tr}` });
    }
    return l;
  };
  // bugün yoksa en yakın gün (±3)
  let gun = deneme || gunAl(bugun), l = adaylar(gun), yakin = false;
  for (let i = 1; !l.length && i <= 3; i++) for (const yon of [1, -1]) {
    const d = new Date(2000, +gun.slice(0, 2) - 1, +gun.slice(3) + yon * i); const g = gunAl(d);
    const x = adaylar(g); if (x.length) { gun = g; l = x; yakin = true; break; }
  }
  if (!l.length) { kap.remove(); return; }
  // her türden en çok 3, toplam 8; önem sırasıyla seçilip yıla göre (yeniden eskiye) dizilir
  l.sort((a, b) => b.p - a.p || b.tarih.localeCompare(a.tarih));
  const say = {}, sec = [];
  for (const x of l) { if ((say[x.tur] = (say[x.tur] || 0) + 1) > 3) continue; sec.push(x); if (sec.length >= 8) break; }
  sec.sort((a, b) => b.tarih.localeCompare(a.tarih));
  const yil = bugun.getFullYear(), gunAd = `${+gun.slice(3)} ${AY_AD[+gun.slice(0, 2) - 1]}`;
  kap.innerHTML = `<div class="bugun-bas"><h2>Tarihte bugün <span class="soluk">· ${gunAd}</span></h2>
    ${yakin ? `<p class="soluk">Bugün oynanmış kayıtlı maç yok; en yakın gün ${gunAd}.</p>` : ""}</div>
    <ol class="bugun-liste">${sec.map(x => { const y = +x.tarih.slice(0, 4), fark = yil - y;
      return `<li class="t-${x.tur}"><span class="yil">${y}</span><div class="bugun-mac"><span class="etiket">${x.etiket}</span>
      <span class="maclar">${x.mac}</span></div><span class="once soluk">${fark > 0 ? `${fark} yıl önce` : "bu yıl"}</span></li>`; }).join("")}</ol>`;
}

// ---------------------------------------------------------------- kulüp verisi
async function kulupMaclari(id) {
  const d = await al(`${V}kulup/${id}.json?s=${OZET.surum || ""}`);
  return d.maclar.map(r => ({
    id: r[0], tarih: r[1], sezon: r[2], yar: r[3], lig: r[4], kademe: r[5], tur: r[6], po: r[7] === "p", saha: r[8],
    takim: r[9], rakipId: r[10], rakip: r[11], a: r[12], y: r[13], pa: r[14], py: r[15], durum: r[16], not: r[17], kulup: id,
    iptal: r[7] === "x", s: r[7] === "x" ? "N" : sonuc(r[12], r[13]),   // geçersiz maç istatistiğe girmez
  }))   // tarihsiz maçlar (sonradan eklenen hükmenler) kendi sezonlarının sonuna
    .map((m, i) => ({ m, i, k: m.tarih || `${m.sezon.slice(-4)}-07-01` }))
    .sort((a, b) => a.k.localeCompare(b.k) || a.i - b.i).map(x => x.m);
}
function oncul(id, gor = new Set()) {   // öncül kulüpler (kulup_ardil), özyinelemeli
  if (gor.has(id)) return []; gor.add(id);
  const k = KULUP.get(id); if (!k) return [];
  return k.ardil.filter(a => a.yon === "onceki").flatMap(a => [a.kulup, ...oncul(a.kulup, gor)]);
}
function toplam(ms) {
  const t = { O: 0, G: 0, B: 0, M: 0, AG: 0, YG: 0, GY: 0 };
  for (const m of ms) { if (m.s === "N") continue; t.O++; t[m.s]++; t.AG += m.a; t.YG += m.y; if (m.y === 0) t.GY++; }
  return t;
}
const HUKMEN_DURUM = new Set(["Hük.", "Çifte H"]);
function seriler(ms) {
  const tanim = [
    ["galibiyet", "Galibiyet serisi", m => m.s === "G"],
    ["yenilmezlik", "Yenilmezlik serisi", m => m.s !== "M"],
    ["golyemeden", "Gol yemeden", m => m.y === 0],
    ["golatarak", "Gol atarak", m => m.a > 0],
    ["maglubiyet", "Mağlubiyet serisi", m => m.s === "M"],
    ["galibiyetsiz", "Galibiyetsiz seri", m => m.s !== "G"],
    ["golsuz", "Gol atamadan", m => m.a === 0],
  ];
  // hükmen sonuçlar seriye girmez (atlanır, seriyi bozmaz); tarihsiz maçlar sıralanamaz
  const oynanan = ms.filter(m => m.s !== "N" && m.tarih && !HUKMEN_DURUM.has(m.durum));
  const sira = new Map([...ESKI_SIRA, ...(OZET.sezonlar || [])].map((s, i) => [s, i]));
  return tanim.map(([k, ad, f]) => {
    let en = { n: 0 }, cur = { n: 0 };
    const hepsi = [];   // 2+ maçlık bütün seriler
    const kapat = i => { if (cur.n > 1) hepsi.push({ n: cur.n, bas: cur.bas, son: i - 1 }); cur = { n: 0 }; };
    for (let i = 0; i < oynanan.length; i++) {
      // seçili maçlarda kulübün bulunmadığı sezon(lar) varsa seri kesilir (ör. ligden düşüp yıllar sonra dönmek)
      if (i && sira.get(oynanan[i].sezon) - sira.get(oynanan[i - 1].sezon) > 1) kapat(i);
      if (f(oynanan[i])) { if (!cur.n) cur.bas = i; cur.n++; if (cur.n > en.n) en = { n: cur.n, bas: cur.bas, son: i }; }
      else kapat(i);
    }
    const devam = cur.n ? { n: cur.n, bas: cur.bas, son: oynanan.length - 1, devam: true } : null;
    if (devam && devam.n > 1) hepsi.push(devam);
    const enUzun = hepsi.sort((a, b) => b.n - a.n || a.bas - b.bas).slice(0, 10);
    return { k, ad, en, devam, enUzun, liste: oynanan };
  });
}

const FILTRE_VARSAYILAN = { yar: "L", saha: "", sezon: "", sonuc: "", rakip: "", sira: "yeni", oncul: false };
// 1959 öncesi maçları (data/eski.json) kulüp maçı biçiminde: yar "E", tarihsizler sezonun başına; m.eh maç sayfası, m.szh sezon sayfası
let ESKI_VERI = null, ESKI_SIRA = [];
async function eskiKulupMaclari(id) {
  if (BOLUM !== "erkek") return [];
  const d = ESKI_VERI ||= await al(`data/eski.json?s=${OZET.surum || ""}`).catch(() => ({ kulupler: [], sezonlar: [] }));
  ESKI_SIRA = [...new Set(d.sezonlar.map(s => s.sezon))].sort((a, b) => a.slice(0, 4).localeCompare(b.slice(0, 4)) || a.localeCompare(b));
  const benim = new Set(d.kulupler.map((k, i) => k.kulup === id ? i : -1).filter(i => i >= 0));
  if (!benim.size) return [];
  const yAd = Object.fromEntries((d.yarismalar || []).map(y => [y[0], y[1]]));
  const out = [];
  for (const s of d.sezonlar) s.maclar.forEach((r, i) => {
    const ev = benim.has(r[0]), dep = benim.has(r[1]);
    if (ev === dep || r[14]) return;   // r[14]: lig maçının kopyası olan ünlü maç (iki kez sayılmaz)
    const [biz, onlar, a, y] = ev ? [r[0], r[1], r[2], r[3]] : [r[1], r[0], r[3], r[2]];
    const rk = d.kulupler[onlar];
    out.push({ id: null, tarih: r[5], sezon: s.sezon, yar: "E", lig: yAd[s.yarisma] || s.yarisma, kademe: null, tur: r[4], po: false, saha: ev ? "E" : "D",
      takim: d.kulupler[biz].ad, rakipId: rk?.kulup ?? null, rakip: rk?.ad || "?", rlogo: rk?.kulup == null ? rk?.logo : null, a, y, pa: null, py: null, durum: r[6] || "MS", not: r[7], kulup: id,
      iptal: false, s: a == null ? "N" : sonuc(a, y), eh: r[11]?.length || r[13] ? `#/eski/mac/${s.yarisma}/${s.sezon}/${i}` : null, szh: `#/eski/${s.yarisma}/${s.sezon}`,
      k: r[5] || `${s.sezon.slice(0, 4)}-${s.sezon.length > 4 ? "08" : "01"}-01` });
  });
  return out.sort((a, b) => a.k.localeCompare(b.k));
}
const kulupDurum = new Map();   // kulüp başına filtre durumu (sayfa içinde)

// TFF kulüp künyesi (data/kunye/<TFF no % 20>.json; tff_kulup.py): şehir, bölge, başkan, web, iç saha stadı, bu sezonun formaları.
// Kulübün birden çok TFF numarası varsa forması olan (yoksa en çok bilgisi olan) kayıt.
async function kunyeCiz(alan, k) {
  if (!alan || !k.tff?.length) return;
  const kay = (await Promise.all(k.tff.map(async n => [n, (await al(`data/kunye/${n % 20}.json?s=${OZET.surum || ""}`).catch(() => ({})))[n]])))
    .filter(r => r[1]).sort((a, b) => !!b[1].forma - !!a[1].forma || Object.keys(b[1]).length - Object.keys(a[1]).length);
  const [no, x] = kay[0] || [];
  if (!x || !alan.isConnected) return;
  const sz = Object.keys(x.forma || {}).sort().at(-1);
  const TAKIM = { I: "İç saha", D: "Dış saha", Y: "Üçüncü" };
  const forma = sz ? x.forma[sz].map(t => `<figure class="forma" title="${TAKIM[t]} forması, 20${sz}-${+sz + 1}">
      ${["F", "S", "K"].map(p => `<img src="forma/${sz}/${x.kod}_${t}_1_${p}.webp" alt="" loading="lazy" onerror="this.remove()">`).join("")}
      <figcaption>${TAKIM[t]}</figcaption></figure>`).join("") : "";
  const web = x.web ? x.web.replace(/^https?:\/\//, "").replace(/\/$/, "") : "";
  const bilgi = [
    x.sehir && ["Şehir", esc(okunurYer(x.sehir))], x.bolge && ["TFF bölgesi", esc(okunurYer(x.bolge))],
    x.stad && ["İç saha", x.stad_no ? `<a class="bag" href="#/stad/${x.stad_no}">${esc(okunurYer(x.stad))}</a>` : esc(okunurYer(x.stad))],
    x.baskan && ["Başkan", esc(okunurYer(x.baskan))],
    web && ["Web", `<a class="bag" href="${esc(/^https?:/.test(x.web) ? x.web : "http://" + x.web)}" target="_blank" rel="noopener nofollow">${esc(web)}</a>`],
    x.kod && ["TFF kulüp kodu", esc(x.kod)]].filter(Boolean);
  alan.innerHTML = `<div class="kart bolum kunye${forma ? " formali" : ""}"><dl>${bilgi.map(([a, b]) => `<div><dt>${a}</dt><dd>${b}</dd></div>`).join("")}</dl>
    ${forma ? `<div class="formalar">${forma}</div>` : ""}
    <p class="soluk not">Kaynak: <a class="bag" href="https://www.tff.org/Default.aspx?pageId=28&kulupId=${no}" target="_blank" rel="noopener">TFF kulüp sayfası</a> (bugünkü kayıt${sz ? `; formalar 20${sz}-${+sz + 1} sezonu` : ""}).</p></div>`;
}
// amatör liglerdeki kaydı (amator_site.py -> data/amator/pro.json {k: kulüp -> amatör kayıtlar, y: kulüp -> [[sezon, kademe 6-8, sıra, takım, amatör kimlik]]}; eşleme amator_esle.py)
let AMATOR_PRO = null;
const amatorProAl = () => AMATOR_PRO ||= al("data/amator/pro.json", { cache: "no-cache" }).catch(() => ({ k: {}, y: {} }));
// lig yolculuğuna amatör sezonlar (yolculukta zaten bir profesyonel lig noktası olan sezon atlanır)
async function amatorYol(id, proSezon) {
  const y = (await amatorProAl()).y?.[id] || [];
  return y.filter(x => !proSezon.has(x[0]));
}
async function kulupSayfa(id, sekme) {
  const k = KULUP.get(id);
  if (!k) { icerik.innerHTML = `<div class="bos">Kulüp bulunamadı.</div>`; return; }
  document.title = `${k.ad} · Türk Futbol Arşivi`;
  icerik.innerHTML = `<div class="yukleniyor">${esc(k.ad)} yükleniyor…</div>`;
  const durum = kulupDurum.get(id) || { ...FILTRE_VARSAYILAN, yar: k.yerli ? "L" : "" };
  kulupDurum.set(id, durum);
  // Rekorlar ve seriler ilk açılışta bütün maçlarla (öteki sekmelerin varsayılanı lig); sonra seçilen süzgeç korunur
  if (sekme === "rekorlar" && !durum.rekorAcildi) { durum.rekorAcildi = true; if (durum.yar === "L") durum.yar = ""; }
  const kendi = await kulupMaclari(id);
  const onculler = oncul(id);
  let tum = kendi;
  if (durum.oncul && onculler.length) {
    const ek = (await Promise.all(onculler.map(kulupMaclari))).flat();
    const gor = new Set(kendi.map(m => m.id));
    tum = [...kendi, ...ek.filter(m => !gor.has(m.id) && !onculler.includes(m.rakipId) && m.rakipId !== id)]
      .sort((a, b) => (a.tarih || "").localeCompare(b.tarih || "") || a.id - b.id);
  }
  // aynı kulübün amatör liglerdeki maçları (6.-8. kademe; amator_esle.py eşlemesi: bir kulüp bir sezonda tek ligde oynar,
  // o yüzden eşlenen kulübün amatör sezonları profesyonel lig sezonlarıyla çakışmaz; çakışan aday eşlenmez)
  let amBilgi = null;
  if (BOLUM === "erkek" && typeof amatorProMaclari === "function") {
    const am = ((await amatorProAl()).k?.[id] || []).map(x => x[0]);
    if (am.length) {
      const ek = await amatorProMaclari(id, am);
      const anah = m => m.tarih || `${m.sezon.slice(-4)}-07-01`;
      tum = [...tum, ...ek.ms].sort((a, b) => anah(a).localeCompare(anah(b)));
      amBilgi = ek;
    }
  }
  const eskiMs = k.yerli && (k.ilk || "9999") <= "1966" ? await eskiKulupMaclari(id) : [];
  const ardilHtml = k.ardil.map(a => `<div class="uyari">${a.yon === "onceki" ? "Öncülü" : "Ardılı"}: ${kulupBag(a.kulup)} · ${esc(a.sezon || "")} ${esc(a.tur || "")}${a.aciklama ? ` — <span class="soluk">${esc(a.aciklama)}</span>` : ""}</div>`).join("");
  const adlar = k.adlar.filter(a => a[3] >= 3);
  temaUygula(k);
  icerik.innerHTML = `
  <section class="kulup-hero${SON_HERO !== `${BOLUM}:${id}` ? " ilk" : ""}">
    ${k.logo ? `<img class="hero-filigran" src="logo/${k.logo}.png" alt="">` : ""}
    <div class="hero-ic">
      <div class="hero-logo"><img src="${logoYol(k.logo)}" alt="" ${KALKAN_HATA}></div>
      <div class="hero-metin">
        <h1>${esc(k.ad)}</h1>
        <div class="hero-meta"><span><b>${esc([k.ilk, ...(amBilgi?.ms.map(m => m.sezon) || [])].sort()[0].slice(0, 4))}–${esc([k.son, ...(amBilgi?.ms.map(m => m.sezon) || [])].sort().at(-1).slice(-4))}</b></span><span><b>${sayiYaz(k.mac + (amBilgi?.ms.length || 0))}</b> resmi maç</span>
          ${k.tff.length ? `<span>TFF ${k.tff.map(esc).join(", ")}</span>` : ""}${!k.yerli ? `<span>Avrupa rakibi</span>` : ""}</div>
        ${adlar.length > 1 ? `<div class="adlar">${adlar.slice(-4).reverse().map(a => `<span>${esc(a[0])}<em>${a[1].slice(0, 4)}–${a[2].slice(-4)}</em></span>`).join("")}
          ${adlar.length > 4 ? `<span title="${esc(adlar.slice(0, -4).map(a => `${a[0]} (${a[1].slice(0, 4)}–${a[2].slice(-4)})`).join("\n"))}">+${adlar.length - 4} eski ad</span>` : ""}</div>` : ""}
      </div>
      ${BOLUM === "erkek" ? `<a class="dugme" href="#/karsilastir" data-a="${id}" id="karsBtn">Karşılaştır</a>` : k.erkek != null ? `<a class="dugme" href="#/kulup/${k.erkek}">Erkek takımı</a>` : ""}
    </div>
  </section>
  ${ardilHtml}
  <div id="amatorBag"></div>
  <div id="kunyeAlan"></div>
  <div class="kulup-sekme"><nav class="sekmeler">
    ${[["ozet", "Özet"], ["rekorlar", "Rekorlar ve seriler"], ["oyuncular", "Oyuncu rekorları"], ["maclar", "Maçlar"], ["rakipler", "Rakipler"], ...(BOLUM === "erkek" && tum.some(m => m.yar === "A") ? [["ulkeler", "Ülkelere göre"]] : []), ["sezonlar", "Sezon sezon"]]
      .map(([s, ad]) => `<a href="#/${K}kulup/${id}/${s}" class="${s === sekme ? "aktif" : ""}">${ad}</a>`).join("")}
  </nav></div>
  <div id="filtreAlan"></div>
  <div id="sekmeIcerik"></div>`;
  $("#karsBtn")?.addEventListener("click", () => { karsilastirSecim.a = id; });
  kunyeCiz($("#kunyeAlan"), k);
  if (amBilgi?.ms.length) {
    const ss = [...new Set(amBilgi.ms.map(m => m.sezon))].sort();
    $("#amatorBag").innerHTML = `<p class="soluk not">Amatör liglerdeki ${ss.length} sezonu (${ss[0].slice(0, 4)}–${ss.at(-1).slice(-4)}, ${sayiYaz(amBilgi.ms.length)} maç) maçlara, rekorlara ve lig yolculuğuna katıldı.</p>`;
  }
  SON_HERO = `${BOLUM}:${id}`;   // başlığın giriş hareketi yalnız kulübe ilk girişte (sekme değişiminde değil)

  const ciz = () => {
    // "İç sahada / Deplasmanda en farklı galibiyet" bağlantısının değiştirdiği saha süzgeci rekorlara dönünce eski hâline gelir
    if (sekme === "rekorlar" && "sahaOnce" in durum) { durum.saha = durum.sahaOnce; delete durum.sahaOnce; }
    // 1959 öncesi maçlar (yarışma "E") rekorlar / maçlar / rakipler sekmelerinde; "Tüm maçlar", "Lig ve 1959 öncesi", "1959 öncesi" sekmeleriyle
    const eskiVar = eskiMs.length && ["rekorlar", "maclar", "rakipler"].includes(sekme);
    const kay = eskiVar ? [...eskiMs, ...tum].sort((a, b) => (a.k || a.tarih || "").localeCompare(b.k || b.tarih || "")) : tum;
    $("#filtreAlan").innerHTML = filtreHtml(durum, kay, sekme, onculler);
    filtreBagla(durum, () => { kulupSayfa(id, sekme); }, ciz);
    const ms = filtrele(kay, durum, sekme);
    const hedef = $("#sekmeIcerik");
    if (sekme === "ozet") {
      hedef.innerHTML = ozetHtml(tum, durum);
      if (BOLUM === "erkek") { if (typeof yolculukCiz === "function") yolculukCiz(hedef, id); if (typeof eloCiz === "function") eloCiz(hedef, id); if (typeof avrupaCiz === "function") avrupaCiz(hedef, tum); }
    }
    else if (sekme === "rekorlar") {
      hedef.innerHTML = rekorHtml(ms);
      donusCiz($("#donusAlan"), id, ms);
      // rekor başlığı -> Maçlar sekmesi, o rekora göre sıralı (sezon, sonuç ve rakip süzgeci sıfırlanır; yarışma ve saha korunur)
      hedef.querySelectorAll("[data-git]").forEach(a => a.addEventListener("click", () => {
        const git = JSON.parse(a.dataset.git);
        if ("saha" in git && git.saha !== durum.saha) durum.sahaOnce = durum.saha;
        Object.assign(durum, { sezon: "", sonuc: "", rakip: "" }, git);
      }));
    }
    else if (sekme === "oyuncular") {   // oyuncularla ilgili her şey: golcüler ve maç listeleri (lig, kupa, Avrupa), kart, maç ve yaş rekorları
      hedef.innerHTML = "";
      tffOyunculari(hedef, id); if (BOLUM === "erkek" && tum.some(m => m.yar === "A")) avrupaOyunculari(hedef, id);
      const r = document.createElement("div"); r.id = "oyuncuRekor"; hedef.appendChild(r);
      tffOyuncuRekorlari(r, id);
    }
    else if (sekme === "maclar") macTablosu(hedef, ms, durum);
    else if (sekme === "rakipler") rakipTablosu(hedef, ms, id);
    else if (sekme === "sezonlar") hedef.innerHTML = sezonSezonHtml(tum);
    else if (sekme === "ulkeler") avrupaUlkeler(hedef, id);
  };
  ciz();
}

function filtrele(ms, d, sekme) {
  return ms.filter(m => (!d.yar || m.yar === d.yar || (d.yar === "LE" && (m.yar === "L" || m.yar === "E"))) && (!d.saha || m.saha === d.saha)
    && (sekme === "rekorlar" || sekme === "rakipler" ? true : (!d.sezon || m.sezon === d.sezon))
    && (sekme !== "maclar" || ((!d.sonuc || (d.sonuc === "GY" ? m.y === 0 && m.s !== "N" : m.s === d.sonuc)) && (!d.rakip || norm(m.rakip).includes(norm(d.rakip))))));
}
function filtreHtml(d, ms, sekme, onculler) {
  if (sekme === "oyuncular" || sekme === "ulkeler") return "";   // oyuncu rekorları kulübün bütün maçlarından (filtre yok)
  if (sekme === "ozet" || sekme === "sezonlar") {
    return onculler.length ? `<div class="filtre"><label><input type="checkbox" id="fOncul" ${d.oncul ? "checked" : ""}> Öncül kulüplerin maçlarını da kat (${onculler.map(kulupAd).map(esc).join(", ")})</label></div>` : "";
  }
  const yarlar = [...new Set(ms.map(m => m.yar))];
  const cip = (ad, deger, alan) => `<button class="cip ${d[alan] === deger ? "aktif" : ""}" data-alan="${alan}" data-deger="${deger}">${ad}</button>`;
  const sezonlar = [...new Set(ms.map(m => m.sezon))].sort().reverse();
  return `<div class="filtre">
    <div class="cipler">${cip("Tüm maçlar", "", "yar")}${["L", ...(yarlar.includes("E") ? ["LE"] : []), "K", "O", "A", "T", "E"].filter(y => y === "LE" || yarlar.includes(y)).map(y => cip(y === "LE" ? "Lig ve 1959 öncesi" : YAR_AD[y], y, "yar")).join("")}</div>
    <div class="cipler">${cip("İç + dış", "", "saha")}${cip("İç saha", "E", "saha")}${cip("Deplasman", "D", "saha")}</div>
    ${sekme === "maclar" ? `
      <div class="cipler">${cip("Her sonuç", "", "sonuc")}${cip("G", "G", "sonuc")}${cip("B", "B", "sonuc")}${cip("M", "M", "sonuc")}${cip("Gol yemedi", "GY", "sonuc")}</div>
      <select id="fSezon"><option value="">Bütün sezonlar</option>${sezonlar.map(s => `<option ${s === d.sezon ? "selected" : ""}>${s}</option>`).join("")}</select>
      <input type="search" id="fRakip" placeholder="Rakip ara…" value="${esc(d.rakip)}">
      <select id="fSira">${[["yeni", "En yeni"], ["eski", "En eski"], ["fark", "En farklı galibiyet"], ["farkm", "En farklı mağlubiyet"], ["gol", "En gollü"]]
        .map(([v, a]) => `<option value="${v}" ${d.sira === v ? "selected" : ""}>${a}</option>`).join("")}</select>` : ""}
    ${onculler.length ? `<label><input type="checkbox" id="fOncul" ${d.oncul ? "checked" : ""}> Öncülleri kat</label>` : ""}
  </div>`;
}
function filtreBagla(d, yenidenYukle, ciz) {
  document.querySelectorAll("#filtreAlan .cip").forEach(b => b.addEventListener("click", () => { d[b.dataset.alan] = b.dataset.deger; ciz(); }));
  $("#fSezon")?.addEventListener("change", e => { d.sezon = e.target.value; ciz(); });
  $("#fSira")?.addEventListener("change", e => { d.sira = e.target.value; ciz(); });
  const r = $("#fRakip");
  if (r) { r.addEventListener("input", e => { d.rakip = e.target.value; clearTimeout(r._t); r._t = setTimeout(() => { ciz(); const n = $("#fRakip"); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 250); }); }
  $("#fOncul")?.addEventListener("change", e => { d.oncul = e.target.checked; yenidenYukle(); });
}

// öne çıkan özet kartı (kulüp ve milli takım): t = { O, G, B, M, AG, YG, GY }
function anaOzet(t, baslik) {
  const say = (b, ad, ek = "") => `<div${ek}><b>${b}</b><span>${ad}</span></div>`;
  return `<div class="kart ozet-ana"><h2>${baslik}</h2>
    <div class="ana-sayilar">${say(sayiYaz(t.O), "Maç", ' class="ilk"')}${say(sayiYaz(t.G), "Galibiyet")}${say(sayiYaz(t.B), "Beraberlik")}${say(sayiYaz(t.M), "Mağlubiyet")}
      ${say(sayiYaz(t.AG), "Attığı gol")}${say(sayiYaz(t.YG), "Yediği gol")}${say(sayiYaz(t.GY), "Gol yemediği maç")}</div>
    <div class="cubuk" aria-hidden="true"><i class="g" style="width:${yuzde(t.G, t.O)}%"></i><i class="b" style="width:${yuzde(t.B, t.O)}%"></i><i class="m" style="width:${yuzde(t.M, t.O)}%"></i></div>
    <p class="soluk ana-oran">Galibiyet oranı <b>%${yuzde(t.G, t.O)}</b> · Kalesini gole kapattığı maç <b>%${yuzde(t.GY, t.O)}</b> · Maç başı <b>${(t.AG / Math.max(t.O, 1)).toFixed(2)} – ${(t.YG / Math.max(t.O, 1)).toFixed(2)}</b> gol</p></div>`;
}
function ozetHtml(ms) {
  // bütün resmi maçlar öne çıkan kartta; yarışmalar (lig, kupalar…) altında tek tabloda, toplam satırı en altta
  const T = toplam(ms);
  const bolumler = [["L", "Lig"], ["K", "Türkiye Kupası"], ["A", "Avrupa kupaları"],
    ["O", "Diğer kupalar", "Cumhurbaşkanlığı, Başbakanlık, Atatürk Kupası, TFF Süper Kupa"], ["T", "Terfi maçları"]]
    .map(([y, ad, acik]) => { const alt = ms.filter(m => m.yar === y); return alt.length ? [ad, acik, toplam(alt)] : null; }).filter(Boolean);
  const hucre = t => `<td class="s"><b>${sayiYaz(t.O)}</b></td><td class="s">${sayiYaz(t.G)}</td><td class="s">${sayiYaz(t.B)}</td><td class="s">${sayiYaz(t.M)}</td>
    <td class="s">${sayiYaz(t.AG)}</td><td class="s">${sayiYaz(t.YG)}</td><td class="s">${sayiYaz(t.GY)}</td><td class="s">${yuzde(t.G, t.O)}</td>`;
  const kartlar = `${anaOzet(T, "Bütün resmi maçlar")}
  ${bolumler.length > 1 ? `<div class="tablo-kap bolum"><table class="tablo"><thead><tr><th>Yarışma</th><th class="s">Maç</th><th class="s" title="Galibiyet">G</th><th class="s" title="Beraberlik">B</th><th class="s" title="Mağlubiyet">M</th>
    <th class="s">Attığı</th><th class="s">Yediği</th><th class="s" title="Gol yemediği maç">Gol yemeden</th><th class="s" title="Maçların yüzde kaçını kazandı">Galibiyet (%)</th></tr></thead><tbody>
    ${bolumler.map(([ad, acik, t]) => `<tr><td${acik ? ` title="${acik}"` : ""}>${ad}${acik ? `<small class="soluk"> *</small>` : ""}</td>${hucre(t)}</tr>`).join("")}
    <tr class="toplam"><td>Toplam</td>${hucre(T)}</tr></tbody></table></div>
    ${bolumler.some(x => x[1]) ? `<p class="soluk not">* Diğer kupalar: ${bolumler.find(x => x[1])[1]}.</p>` : ""}` : ""}`;
  const son = ms.filter(m => m.s !== "N" && m.tarih).slice(-10).reverse();
  const ligBas = {}, eskiAd = {};
  for (const m of ms) if (m.yar === "L" && m.kademe) {
    (ligBas[m.kademe] ||= new Set()).add(m.sezon);
    if (m.lig) (eskiAd[m.kademe] ||= new Set()).add(m.lig.replace(/\.(?=\S)/g, ". ").replace(/\s+/g, " ").trim());
  }
  const ligSatiri = kd => {
    const ss = [...ligBas[kd]].sort();
    const eski = kd > 5 ? [] : [...(eskiAd[kd] || [])].filter(a => norm(a) !== norm(KADEME_AD[kd]) && norm("TFF " + a) !== norm(KADEME_AD[kd]));
    return `<p style="margin:6px 0"><b>${esc(kademeAd(kd))}</b>: ${ss.length} sezon <span class="soluk">(${ss[0].slice(0, 4)}–${ss.at(-1).slice(-4)})</span>
      ${eski.length ? `<br><small class="soluk">Dönemin adıyla: ${eski.map(esc).join(", ")}</small>` : ""}</p>`;
  };
  return `${kartlar}
  <div class="kart viz" id="yolculuk" hidden></div>
  <div class="kart viz" id="elo" hidden></div>
  <div class="kart viz" id="avrupaG" hidden></div>
  <div class="bolum izgara k2">
    <div class="kart" id="ligSezon"><h3>Liglerde geçirdiği sezonlar</h3>
      ${Object.keys(ligBas).sort((a, b) => a - b).map(ligSatiri).join("") || `<p class="soluk lig-yok">Lig maçı yok.</p>`}
      <p class="soluk lig-not" style="font-size:12px;margin-top:10px">Ligler bugünkü adlarıyla, seviyeye göre gösterilir (Süper Lig = en üst lig; PGL'nin altında il amatör ligleri: 6. kademe Süper Amatör, 7. kademe 1. Amatör, 8. kademe 2. Amatör).</p>
    </div>
    <div class="kart"><h3>Son maçlar</h3>
      ${son.map(m => `<div class="son-satir"><span class="son ${m.s}">${m.s}</span>
        <span class="tarih">${tarihYaz(m.tarih)}</span><span class="rakip">${rakipBag(m)}${m.saha === "E" ? "" : ` <small class="soluk" title="Deplasman">(D)</small>`}</span>
        <b class="skor">${m.eh ? `<a class="skor bagli" href="${m.eh}">${skorYaz(m.a, m.y, m.pa, m.py, m.durum)}</a>` : skorBag(m.id, skorYaz(m.a, m.y, m.pa, m.py, m.durum))}</b></div>`).join("")}
    </div>
  </div>`;
}

function macSatir(m, gosterTakim) {
  return `<tr><td class="o"><span class="son ${m.s}">${m.s === "N" ? "–" : m.s}</span></td>
    <td>${tarihYaz(m.tarih)}</td><td><a class="bag" href="${m.szh || `#/${K}sezon/${m.sezon}`}">${esc(m.sezon)}</a></td>
    <td class="gizle-mobil">${esc(m.lig || YAR_AD[m.yar])}${m.tur ? ` <span class="soluk">· ${esc(m.tur)}</span>` : ""}${m.po ? ` <span class="rozet">play-off</span>` : ""}${m.iptal ? ` <span class="rozet" title="${esc(m.not || "")}">sayılmadı</span>` : ""}</td>
    ${gosterTakim ? `<td class="ad">${logoImg(m.kulup)}${esc(m.takim)}</td>` : ""}
    <td class="o">${m.saha === "E" ? "İç" : "Dış"}</td>
    <td class="ad">${rakipBag(m)}</td>
    <td class="s skor">${m.eh ? `<a class="skor bagli" href="${m.eh}">${skorYaz(m.a, m.y, m.pa, m.py, m.durum)}</a>` : detayVar(m.id) ? `<a class="skor bagli" href="#/${K}mac/${m.id}">${skorYaz(m.a, m.y, m.pa, m.py, m.durum)}</a>` : skorYaz(m.a, m.y, m.pa, m.py, m.durum)}</td></tr>`;
}
function macTablosu(hedef, ms, d) {
  const siralar = {
    yeni: (a, b) => (b.tarih || b.k || "").localeCompare(a.tarih || a.k || "") || b.id - a.id,   // k: tarihsiz 1959 öncesi maçın sezon başı
    eski: (a, b) => (a.tarih || a.k || "").localeCompare(b.tarih || b.k || "") || a.id - b.id,
    fark: (a, b) => ((b.a ?? -99) - (b.y ?? 0)) - ((a.a ?? -99) - (a.y ?? 0)) || (b.a - a.a),
    farkm: (a, b) => ((b.y ?? -99) - (b.a ?? 0)) - ((a.y ?? -99) - (a.a ?? 0)) || (b.y - a.y),
    gol: (a, b) => ((b.a ?? -1) + (b.y ?? 0)) - ((a.a ?? -1) + (a.y ?? 0)),
  };
  const liste = [...ms].sort(siralar[d.sira] || siralar.yeni);
  const t = toplam(liste);
  let n = 200;
  const ciz = () => {
    hedef.innerHTML = `<p class="soluk">${sayiYaz(liste.length)} maç · ${t.G}G ${t.B}B ${t.M}M · ${t.AG}-${t.YG} · ${t.GY} maçta gol yemedi</p>
      ${liste.length ? `<div class="tablo-kap"><table class="tablo"><thead><tr><th class="o">S</th><th>Tarih</th><th>Sezon</th><th class="gizle-mobil">Yarışma</th><th class="o">Saha</th><th>Rakip</th><th class="s">Skor</th></tr></thead>
      <tbody>${liste.slice(0, n).map(m => macSatir(m)).join("")}</tbody></table></div>` : `<div class="bos">Bu filtreye uyan maç yok.</div>`}
      ${liste.length > n ? `<button class="dugme daha" id="daha">${sayiYaz(liste.length - n)} maç daha göster</button>` : ""}`;
    $("#daha")?.addEventListener("click", () => { n += 500; ciz(); });
  };
  ciz();
}

// skor tabelası satırı: [G/B/M] · tarih · ev logosu + adı · skor · deplasman adı + logosu (sayfadaki kulübün adı bağlantısız)
function tabelaSatir(m, sonucGoster = false) {
  const ad = (id, ad) => id !== m.kulup && id != null && KULUP.has(id) ? `<a class="bag" href="#/${K}kulup/${id}">${esc(ad)}</a>` : `<span>${esc(ad)}</span>`;
  const [evId, evAd, depId, depAd, eg, dg, ep, dp] = m.saha === "E" ? [m.kulup, m.takim, m.rakipId, m.rakip, m.a, m.y, m.pa, m.py] : [m.rakipId, m.rakip, m.kulup, m.takim, m.y, m.a, m.py, m.pa];
  const skor = m.durum === "Çifte H" ? "0-3 / 3-0" : eg == null ? "–" : `${eg} - ${dg}`;
  const ek = ep != null && dp != null ? ` <small class="soluk">(pen ${ep}-${dp})</small>` : m.durum === "Hük." ? ` <small class="soluk">(H)</small>` : "";
  return `<div class="tabela${sonucGoster ? " sonuclu" : ""}" title="${esc(m.lig || YAR_AD[m.yar])}${m.tur ? " · " + esc(m.tur) : ""}">
    ${sonucGoster ? `<span class="son ${m.s}">${m.s === "N" ? "–" : m.s}</span>` : ""}
    <span class="tarih">${tarihYaz(m.tarih)}</span>
    <span class="ev">${(evId == null && m.rlogo ? logoEtiket(m.rlogo) : logoImg(evId, "logo-k", evAd))}${ad(evId, evAd)}</span>
    ${m.eh ? `<a class="skor bagli" href="${m.eh}" title="Maç ayrıntısı">${skor}${ek}</a>` : m.id != null && detayVar(m.id) ? `<a class="skor bagli" href="#/${K}mac/${m.id}" title="Maç ayrıntısı">${skor}${ek}</a>` : `<b class="skor">${skor}${ek}</b>`}
    <span class="dep">${ad(depId, depAd)}${(depId == null && m.rlogo ? logoEtiket(m.rlogo) : logoImg(depId, "logo-k", depAd))}</span></div>`;
}
// rekor kartı başlığı: Maçlar sekmesine, o rekora göre sıralı ve süzülmüş listeye götürür (git: filtre durumuna yazılacaklar)
function rekorBas(baslik, git) {
  return git ? `<a class="baslik rekor-git" href="${location.hash.replace(/\/rekorlar$/, "")}/maclar" data-git='${esc(JSON.stringify(git))}' title="Bütün listeyi aç">${baslik} <span aria-hidden="true">→</span></a>`
    : `<span class="baslik">${baslik}</span>`;
}
function rekorKart(baslik, l, git) {
  const m = l?.[0];
  if (!m) return `<div class="kart rekor"><span class="baslik">${baslik}</span><span class="soluk">—</span></div>`;
  return `<div class="kart rekor">${rekorBas(baslik, git)}
    <span class="deger">${Math.abs(m.a - m.y) ? `${Math.max(m.a, m.y)}-${Math.min(m.a, m.y)}` : `${m.a}-${m.y}`}</span>
    <div class="tabelalar">${l.slice(0, 4).map(m => tabelaSatir(m)).join("")}</div>
    ${l.length > 4 ? `<span class="detay">ve aynı skorla ${l.length - 4} maç daha</span>` : ""}</div>`;
}
function enIyi(ms, f, esit) {   // rekor + aynı değerdeki bütün maçlar (en eskiden yeniye)
  let en = null, l = [];
  for (const m of ms) {
    if (m.s === "N") continue;
    const k = !en ? 1 : f(m) - f(en) || (esit ? esit(m) - esit(en) : 0);
    if (k > 0) { en = m; l = [m]; } else if (k === 0) l.push(m);
  }
  return l;
}
// sıralı liste (eşit değerler aynı sırada): l = [{ kim, alt, n }]
function siraliListe(l) {
  let r = 0;
  return `<ol class="sirali">${l.map((x, i) => { if (!i || x.n !== l[i - 1].n) r = i + 1;
    return `<li><span class="sira">${r}</span><span class="kim">${x.kim}<small>${x.alt}</small></span><b class="n">${x.n}</b></li>`; }).join("") || `<li class="soluk">—</li>`}</ol>`;
}
// kulübün sezon rekorları (seçili maçlardan): en iyi ve en kötü sezonlar
function sezonRekorHtml(ms) {
  const sz = new Map();
  for (const m of ms) {
    if (m.s === "N") continue;
    const x = sz.get(m.sezon) || { sezon: m.sezon, h: m.szh || `#/${K}sezon/${m.sezon}`, O: 0, G: 0, B: 0, M: 0, AG: 0, YG: 0 };
    x.O++; x[m.s]++; x.AG += m.a; x.YG += m.y; sz.set(m.sezon, x);
  }
  const l = [...sz.values()], dolu = l.filter(x => x.O >= 10);   // oran ve ortalamalarda en az 10 maç
  if (l.length < 2) return "";
  const alt = x => `${x.O} maç · ${x.G}G ${x.B}B ${x.M}M · ${x.AG}-${x.YG}`;
  const kart = (baslik, aciklama, liste, deger) => `<div class="kart rekor-kart"><h3>${baslik}</h3><p class="soluk aciklama">${aciklama}</p>
    ${siraliListe(liste.slice(0, 5).map(x => ({ kim: `<a class="bag" href="${x.h}">${esc(x.sezon)}</a>`, alt: alt(x), n: deger(x) })))}</div>`;
  const s = (f, g) => [...l].sort((a, b) => f(b) - f(a) || (g ? g(b) - g(a) : 0) || a.O - b.O);
  const sd = (f) => [...dolu].sort((a, b) => f(b) - f(a) || b.O - a.O);
  return `<h2 class="bolum">Sezon rekorları <small class="soluk" style="font-weight:400;font-size:14px">— seçili maçlarda</small></h2>
  <div class="izgara iki ust-hiza">
    ${kart("En çok galibiyet", "Bir sezonda kazandığı maç", s(x => x.G, x => x.G / x.O), x => x.G)}
    ${dolu.length > 1 ? kart("En yüksek galibiyet oranı", "En az 10 maçlık sezonlar", sd(x => x.G / x.O), x => `%${yuzde(x.G, x.O)}`) : ""}
    ${kart("En çok gol attığı", "Bir sezonda attığı gol", s(x => x.AG, x => x.AG - x.YG), x => x.AG)}
    ${dolu.length > 1 ? kart("En az gol yediği", "Maç başına yediği gol, en az 10 maçlık sezonlar", sd(x => -x.YG / x.O), x => (x.YG / x.O).toFixed(2)) : ""}
    ${kart("En çok mağlubiyet", "Bir sezonda kaybettiği maç", s(x => x.M, x => x.M / x.O), x => x.M)}
    ${dolu.length > 1 ? kart("En çok gol yediği", "Maç başına yediği gol, en az 10 maçlık sezonlar", sd(x => x.YG / x.O), x => (x.YG / x.O).toFixed(2)) : ""}
  </div>`;
}
// en çok yendiği ve yenildiği rakipler (seçili maçlardan); ayrıntısı Rakipler sekmesinde ve iki kulübün maçları sayfasında
function rakipRekorHtml(ms, o = {}) {
  const r = new Map();
  for (const m of ms) {
    if (m.s === "N") continue;
    const k = m.rakipId ?? m.rid ?? "ad:" + m.rakip;
    const x = r.get(k) || { id: m.rakipId, rid: m.rid, ad: m.rakip, rlogo: m.rlogo, rh: m.rh, ri: m.ri, kulup: m.kulup, O: 0, G: 0, B: 0, M: 0, AG: 0, YG: 0 };
    x.O++; x[m.s]++; x.AG += m.a; x.YG += m.y; r.set(k, x);
  }
  const l = [...r.values()];
  if (l.length < 2) return "";
  // o.kulupHref: rakip kulüp sayfası (amatör bölümü gibi kendi kulüp kimlikleri olan bölümler; m.rid); o.git === false: sekme bağlantısı yok
  const kim = x => o.kulupHref && x.rid != null ? `<a class="bag" href="${o.kulupHref(x.rid)}">${esc(x.ad)}</a>` : x.id != null ? `${kulupBag(x.id)}` : rakipBag({ rakipId: null, rakip: x.ad, rlogo: x.rlogo, rh: x.rh, ri: x.ri });
  const alt = x => `${x.O} maç · ${x.G}G ${x.B}B ${x.M}M · ${x.AG}-${x.YG}${x.id != null ? ` · <a class="bag" href="#/${K}h2h/${x.kulup}/${x.id}">maçlar</a>` : ""}`;
  const kart = (baslik, aciklama, f) => `<div class="kart rekor-kart"><h3>${o.git === false ? baslik : `<a class="rekor-git" href="${location.hash.replace(/\/rekorlar$/, "")}/rakipler" title="Bütün rakipler">${baslik} <span aria-hidden="true">→</span></a>`}</h3><p class="soluk aciklama">${aciklama}</p>
    ${siraliListe([...l].sort((a, b) => f(b) - f(a) || a.O - b.O).filter(x => f(x) > 0).slice(0, 5).map(x => ({ kim: kim(x), alt: alt(x), n: f(x) })))}</div>`;
  return `<h2 class="bolum">Rakipler</h2>
  <div class="izgara iki ust-hiza">${kart("En çok yendiği rakipler", "Galibiyet sayısı", x => x.G)}${kart("En çok yenildiği rakipler", "Mağlubiyet sayısı", x => x.M)}</div>`;
}
// geri dönüşler: TFF maç sayfalarındaki gol dakikalarından (data/tff/kulup/<id>.json: donus, kacan); seçili maçlarla süzülür
async function donusCiz(kap, kid, ms) {
  if (!kap) return;
  let d;
  try { d = await al(`${V}tff/kulup/${kid}.json?s=${OZET.surum || ""}`); } catch { return; }
  if (!d.donus || !kap.isConnected) return;
  const mac = new Map(ms.filter(m => m.id != null && !HUKMEN_DURUM.has(m.durum)).map(m => [m.id, m]));
  const kart = (baslik, aciklama, l, yazi) => {
    l = l.filter(x => mac.has(x[0]));
    const satir = x => `${tabelaSatir(mac.get(x[0]))}<span class="detay donus-not">${yazi(x)}</span>`;
    return `<div class="kart rekor">${`<span class="baslik">${baslik}</span>`}
      ${l.length ? `<span class="deger">${l[0][1]} <small>gol ${baslik.startsWith("Geriden") ? "geriden" : "öndeyken"}</small></span>
        <div class="tabelalar">${l.slice(0, 5).map(satir).join("")}</div>
        ${l.length > 5 ? `<details class="donus-hepsi"><summary>${l.length - 5} maç daha</summary><div class="seri-maclar tabelalar">${l.slice(5).map(satir).join("")}</div></details>` : ""}`
        : `<span class="soluk">—</span>`}
      ${aciklama ? `<span class="detay">${aciklama}</span>` : ""}</div>`;
  };
  kap.innerHTML = `<h2 class="bolum">Geri dönüşler <small class="soluk" style="font-weight:400;font-size:14px">— gol dakikası bilinen maçlarda</small></h2>
  <div class="izgara iki ust-hiza">
    ${kart("Geriden gelip kazandığı maçlar", "", d.donus, x => `${x[4]}. dakikada ${x[2]}-${x[3]} gerideydi`)}
    ${kart("Öndeyken kaybettiği maçlar", "", d.kacan, x => `${x[4]}. dakikada ${x[2]}-${x[3]} öndeydi`)}
  </div>
  <p class="soluk" style="font-size:13px">Gollerin dakikası TFF maç sayfalarından (lig 1991-92'den, Türkiye Kupası 1991-2007) ve Maçkolik arşivinden; gol listesi skorla tutmayan maçlar hesaba girmez.</p>`;
}
// o.git === false: kart başlıkları Maçlar/Rakipler sekmesine götürmez; o.kulupHref: rakip kulüp bağlantısı; o.not: alttaki açıklama
function rekorHtml(ms0, o = {}) {
  const G = x => o.git === false ? null : x;
  if (!ms0.filter(m => m.s !== "N").length) return `<div class="bos">Bu filtreye uyan maç yok.</div>`;
  const hukmenSay = ms0.filter(m => m.s !== "N" && HUKMEN_DURUM.has(m.durum)).length;
  const ms = ms0.filter(m => !HUKMEN_DURUM.has(m.durum));   // hükmen sonuçlar maç rekorlarına ve gol sayımlarına girmez
  const gal = enIyi(ms, m => m.a - m.y, m => m.a), mag = enIyi(ms, m => m.y - m.a, m => m.y), gol = enIyi(ms, m => m.a + m.y, m => m.a - m.y);
  const evG = enIyi(ms.filter(m => m.saha === "E"), m => m.a - m.y, m => m.a), depG = enIyi(ms.filter(m => m.saha === "D"), m => m.a - m.y, m => m.a);
  const sr = seriler(ms);
  const seriKart = s => {
    const r = s.en.n ? `<span class="deger">${s.en.n} maç</span><span class="detay">${tarihYaz(s.liste[s.en.bas].tarih)} – ${tarihYaz(s.liste[s.en.son].tarih)}</span>
      <span class="detay">${esc(s.liste[s.en.bas].sezon)}${s.liste[s.en.son].sezon !== s.liste[s.en.bas].sezon ? " → " + esc(s.liste[s.en.son].sezon) : ""}</span>` : `<span class="soluk">—</span>`;
    const dv = s.devam && s.devam.n > 1 ? `<span class="detay"><b>Süren seri:</b> ${s.devam.n} maç</span>` : "";
    // açılınca en uzun 10 seri; her satır açılınca o serinin maçları
    const sezonAralik = x => { const a = s.liste[x.bas].sezon, b = s.liste[x.son].sezon; return esc(a) + (a !== b ? " → " + esc(b) : ""); };
    let sira = 0;
    const satirlar = s.enUzun.map((x, i) => {
      if (!i || x.n !== s.enUzun[i - 1].n) sira = i + 1;
      return `<li><details class="seri-alt"${i ? "" : " open"}><summary><span class="sira">${sira}</span>
        <span class="kim"><span>${tarihYaz(s.liste[x.bas].tarih)} – ${x.devam ? "<b>sürüyor</b>" : tarihYaz(s.liste[x.son].tarih)}</span><small>${sezonAralik(x)}</small></span>
        <b class="n">${x.n}</b></summary>
        <div class="seri-maclar tabelalar">${s.liste.slice(x.bas, x.son + 1).map(m => tabelaSatir(m, true)).join("")}</div></details></li>`;
    }).join("");
    return `<details class="kart rekor seri-kart"><summary><span class="baslik">${s.ad}</span>${r}${dv}</summary>
      ${s.enUzun.length ? `<ol class="sirali seri-liste">${satirlar}</ol>` : ""}</details>`;
  };
  // kalesini gole kapattığı maçlar: toplam, iç/dış, en iyi sezonlar
  const oy = ms.filter(m => m.s !== "N"), gy = oy.filter(m => m.y === 0);
  const sz = new Map();
  for (const m of oy) { const x = sz.get(m.sezon) || { sezon: m.sezon, h: m.szh || `#/${K}sezon/${m.sezon}`, O: 0, GY: 0 }; x.O++; if (m.y === 0) x.GY++; sz.set(m.sezon, x); }
  const enSezon = [...sz.values()].filter(x => x.O >= 5).sort((a, b) => b.GY - a.GY || b.GY / b.O - a.GY / a.O).slice(0, 5);
  const gyKart = `<div class="kart rekor">${rekorBas("Kalesini gole kapattığı maç", G({ sonuc: "GY", sira: "yeni" }))}
      <span class="deger">${sayiYaz(gy.length)} <small class="soluk" style="font-size:1rem">/ ${sayiYaz(oy.length)} (%${yuzde(gy.length, oy.length)})</small></span>
      <span class="detay">İç sahada ${gy.filter(m => m.saha === "E").length}, deplasmanda ${gy.filter(m => m.saha === "D").length}</span></div>
    <div class="kart rekor"><span class="baslik">En çok gol yemediği sezonlar</span>
      ${enSezon.map(x => `<span class="detay"><a class="bag" href="${x.h}">${x.sezon}</a>: <b>${x.GY}</b> / ${x.O} maç</span>`).join("") || `<span class="soluk">—</span>`}</div>`;
  return `
  <h2>Kalesini gole kapattığı maçlar</h2>
  <div class="izgara iki ust-hiza">${gyKart}${seriKart(sr.find(s => s.k === "golyemeden"))}</div>
  <h2 class="bolum">En farklı sonuçlar</h2>
  <div class="izgara iki ust-hiza">${rekorKart("En farklı galibiyet", gal, G({ sira: "fark" }))}${rekorKart("En farklı mağlubiyet", mag, G({ sira: "farkm" }))}${rekorKart("En gollü maç", gol, G({ sira: "gol" }))}
  ${rekorKart("İç sahada en farklı galibiyet", evG, G({ sira: "fark", saha: "E" }))}${rekorKart("Deplasmanda en farklı galibiyet", depG, G({ sira: "fark", saha: "D" }))}</div>
  ${sezonRekorHtml(ms)}
  ${rakipRekorHtml(ms, o)}
  <div id="donusAlan"></div>
  <h2 class="bolum">Seriler <small class="soluk" style="font-weight:400;font-size:14px">— seçili maçlar art arda, sezonlar arası; en uzun 10 seri ve maçları için karta tıkla</small></h2>
  <div class="izgara iki ust-hiza">${sr.map(seriKart).join("")}</div>
  <p class="soluk" style="font-size:13px;margin-top:16px">${o.not ?? `Seriler seçili filtredeki maçların tarih sırasıyla hesaplanır; kulüp seçili yarışmada bir sezon ya da daha uzun süre yoksa seri kesilir. Penaltıyla biten kupa maçları beraberlik sayılır.`} Hükmen sonuçlar${hukmenSay ? ` (${hukmenSay} maç)` : ""} rekorlara, serilere ve gol sayımlarına girmez.${o.not == null ? ` "İç saha" seçilirse ev sahibi yenilmezlik serisi gibi kayıtlar çıkar.` : ""}</p>
`;
}

function rakipTablosu(hedef, ms, id) {
  const r = new Map();
  for (const m of ms) {
    if (m.s === "N") continue;
    const k = m.rakipId ?? m.rh ?? "ad:" + m.rakip;
    const x = r.get(k) || { id: m.rakipId, ad: m.rakipId != null ? kulupAd(m.rakipId) : m.rakip, rlogo: m.rlogo, rh: m.rh, ri: m.ri, O: 0, G: 0, B: 0, M: 0, AG: 0, YG: 0, son: "" };
    x.O++; x[m.s]++; x.AG += m.a; x.YG += m.y; x.son = m.tarih > x.son ? m.tarih : x.son; r.set(k, x);
  }
  let liste = [...r.values()], sira = "O", ters = true, ara = "";
  const ciz = () => {
    const g = liste.filter(x => !ara || norm(x.ad).includes(norm(ara)))
      .sort((a, b) => { const va = sira === "Av" ? a.AG - a.YG : sira === "ad" ? a.ad : a[sira], vb = sira === "Av" ? b.AG - b.YG : sira === "ad" ? b.ad : b[sira]; return (typeof va === "string" ? va.localeCompare(vb, "tr") : va - vb) * (ters ? -1 : 1); });
    hedef.innerHTML = `<div class="filtre"><input type="search" id="rAra" placeholder="Rakip ara…" value="${esc(ara)}"><span class="soluk">${liste.length} farklı rakip</span></div>
    <div class="tablo-kap"><table class="tablo"><thead><tr>
      ${[["ad", "Rakip"], ["O", "O"], ["G", "G"], ["B", "B"], ["M", "M"], ["AG", "AG"], ["YG", "YG"], ["Av", "Av"]].map(([k, a]) => `<th class="sirala ${k === "ad" ? "" : "s"}" data-k="${k}">${a}${sira === k ? (ters ? " ↓" : " ↑") : ""}</th>`).join("")}<th class="gizle-mobil">Son maç</th><th></th></tr></thead>
    <tbody>${g.slice(0, 400).map(x => `<tr><td class="ad">${x.id != null ? kulupBag(x.id) : rakipBag({ rakipId: null, rakip: x.ad, rlogo: x.rlogo, rh: x.rh, ri: x.ri })}</td><td class="s">${x.O}</td><td class="s">${x.G}</td><td class="s">${x.B}</td><td class="s">${x.M}</td>
      <td class="s">${x.AG}</td><td class="s">${x.YG}</td><td class="s">${x.AG - x.YG > 0 ? "+" : ""}${x.AG - x.YG}</td><td class="gizle-mobil">${tarihYaz(x.son)}</td>
      <td>${x.id != null ? `<a class="bag" href="#/${K}h2h/${id}/${x.id}">maçlar →</a>` : ""}</td></tr>`).join("")}</tbody></table></div>`;
    hedef.querySelectorAll("th.sirala").forEach(th => th.addEventListener("click", () => { if (sira === th.dataset.k) ters = !ters; else { sira = th.dataset.k; ters = sira !== "ad"; } ciz(); }));
    const i = $("#rAra"); i.addEventListener("input", e => { ara = e.target.value; clearTimeout(i._t); i._t = setTimeout(() => { ciz(); const n = $("#rAra"); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 200); });
  };
  ciz();
}

function sezonSezonHtml(ms) {
  const s = new Map();
  for (const m of ms) {
    const x = s.get(m.sezon) || { sezon: m.sezon, ligler: new Map(), kupa: [], ozel: [], avrupa: [] };
    if (m.yar === "L" || m.yar === "T") {
      const key = `${m.lig}|${m.tur}|${m.yar}`;
      const l = x.ligler.get(key) || { lig: m.lig, grup: m.yar === "T" ? m.tur || "Terfi" : m.tur, kademe: m.kademe, yar: m.yar, ms: [] };
      if (!m.po) l.ms.push(m); x.ligler.set(key, l);
    } else if (m.yar === "K") x.kupa.push(m); else if (m.yar === "O") x.ozel.push(m); else if (m.yar === "A") x.avrupa.push(m);
    s.set(m.sezon, x);
  }
  const satirlar = [...s.values()].sort((a, b) => b.sezon.localeCompare(a.sezon)).map(x => {
    const ligler = [...x.ligler.values()].filter(l => l.ms.length).map(l => {
      const t = toplam(l.ms), p = puan(x.sezon);
      return `<div>${esc(l.lig)}${l.grup ? ` <span class="soluk">· ${esc(l.grup)}</span>` : ""}: <b>${t.O}</b> maç ${t.G}-${t.B}-${t.M}, ${t.AG}:${t.YG}${l.yar === "L" ? `, <b>${t.G * p + t.B}</b> puan` : ""}</div>`;
    }).join("");
    const kupaSon = x.kupa.filter(m => m.s !== "N").at(-1);
    return `<tr><td><a class="bag" href="#/${K}sezon/${x.sezon}">${x.sezon}</a></td><td class="ad">${ligler || `<span class="soluk">—</span>`}</td>
      <td class="ad gizle-mobil">${kupaSon ? `${esc(kupaSon.tur || "")} <span class="soluk">(${x.kupa.length} maç)</span>` : ""}${x.ozel.map(m => `<div>${esc(m.lig)} <span class="soluk">${m.a}-${m.y}${m.s === "G" ? ", kazandı" : m.s === "M" ? ", kaybetti" : ""}</span></div>`).join("")}</td>
      <td class="ad gizle-mobil">${x.avrupa.length ? `${esc(x.avrupa[0].lig)} <span class="soluk">(${x.avrupa.length} maç)</span>` : ""}</td></tr>`;
  }).join("");
  return `<p class="soluk" style="font-size:13px">Puanlar maç sonuçlarından hesaplanmıştır (1987-88 öncesi galibiyet 2 puan). Puan silme cezaları dahil değildir. Sezona tıklayınca o sezonun puan tablosu açılır.</p>
  <div class="tablo-kap"><table class="tablo"><thead><tr><th>Sezon</th><th>Lig</th><th class="gizle-mobil">Kupalar</th><th class="gizle-mobil">Avrupa</th></tr></thead><tbody>${satirlar}</tbody></table></div>`;
}
const puan = sezon => +sezon.slice(0, 4) >= 1987 ? 3 : 2;

// ---------------------------------------------------------------- iki kulüp
async function ikiliSayfa(a, b) {
  const ka = KULUP.get(a), kb = KULUP.get(b);
  if (!ka || !kb) { icerik.innerHTML = `<div class="bos">Kulüp bulunamadı.</div>`; return; }
  document.title = `${ka.ad} – ${kb.ad} · Türk Futbol Arşivi`;
  icerik.innerHTML = `<div class="yukleniyor">Yükleniyor…</div>`;
  // 1959 öncesi maçlar da (yarışma "E"; tarihsizler sezonun başına sıralanır)
  const ms = [...(await eskiKulupMaclari(a)), ...(await kulupMaclari(a))].filter(m => m.rakipId === b)
    .sort((x, y) => (x.tarih || x.k || "").localeCompare(y.tarih || y.k || ""));
  const d = { yar: "", saha: "", sezon: "", sonuc: "", rakip: "", sira: "yeni" };
  const ciz = () => {
    const f = ms.filter(m => (!d.yar || m.yar === d.yar || (d.yar === "LE" && (m.yar === "L" || m.yar === "E"))) && (!d.saha || m.saha === d.saha));
    const t = toplam(f);
    icerik.innerHTML = `
    <div class="karsilasma">
      ${[a, b].map((id, i) => { const k = KULUP.get(id), tema = takimTema(k);
        return `${i ? `<span class="vs">vs</span>` : ""}<a class="taraf ${i ? "sag" : ""}" href="#/${K}kulup/${id}" style="--tr:${tema ? tema["--tv-acik"] : "var(--yazi)"};--trk:${tema ? tema["--tv-koyu"] : "var(--yazi)"}">
          <span class="buyuk-logo"><img src="${logoYol(k.logo)}" alt="" ${KALKAN_HATA}></span>
          <span class="ad">${esc(k.ad)}</span></a>`; }).join("")}
    </div>
    <p class="soluk">${ms.length ? `${ms[0].tarih ? tarihYaz(ms[0].tarih) : ms[0].sezon.slice(0, 4)} ile ${tarihYaz(ms.at(-1).tarih)} arasında ${ms.length} maç${ms.some(m => m.yar === "E") ? ` (1959 öncesi: ${ms.filter(m => m.yar === "E").length})` : ""}` : "Aralarında kayıtlı maç yok."}</p>
    <div class="filtre"><div class="cipler">${[["", "Tüm maçlar"], ["L", "Lig"], ["LE", "Lig ve 1959 öncesi"], ["K", "Kupa"], ["O", "Diğer kupalar"], ["A", "Avrupa"], ["E", "1959 öncesi"]].filter(([v]) => !v || (v === "LE" ? ms.some(m => m.yar === "E") : ms.some(m => m.yar === v))).map(([v, ad]) => `<button class="cip ${d.yar === v ? "aktif" : ""}" data-y="${v}">${ad}</button>`).join("")}</div>
    <div class="cipler">${[["", "İç + dış"], ["E", `${esc(ka.ad)} evinde`], ["D", `${esc(kb.ad)} evinde`]].map(([v, ad]) => `<button class="cip ${d.saha === v ? "aktif" : ""}" data-s="${v}">${ad}</button>`).join("")}</div></div>
    <div class="kart"><div class="ozet-sat">
      <div><b>${t.O}</b><span>Maç</span></div><div><b style="color:var(--g)">${t.G}</b><span>${esc(ka.ad)} kazandı</span></div>
      <div><b>${t.B}</b><span>Berabere</span></div><div><b style="color:var(--m)">${t.M}</b><span>${esc(kb.ad)} kazandı</span></div>
      <div><b>${t.AG}–${t.YG}</b><span>Gol</span></div></div>
      <div class="cubuk"><i class="g" style="width:${yuzde(t.G, t.O)}%"></i><i class="b" style="width:${yuzde(t.B, t.O)}%"></i><i class="m" style="width:${yuzde(t.M, t.O)}%"></i></div></div>
    <div id="ikiliEk" class="bolum"></div>
    <h2 class="bolum">Bütün maçlar</h2>
    <div class="tablo-kap"><table class="tablo"><thead><tr><th class="o">S</th><th>Tarih</th><th>Sezon</th><th class="gizle-mobil">Yarışma</th><th>Ev sahibi</th><th class="s">Skor</th><th>Deplasman</th></tr></thead>
    <tbody>${[...f].reverse().map(m => {
      const biz = logoImg(m.kulup, "logo-k", m.takim) + esc(m.takim), onlar = logoImg(m.rakipId, "logo-k", m.rakip) + esc(m.rakip);
      const ev = m.saha === "E" ? biz : onlar, dep = m.saha === "E" ? onlar : biz;
      const sk = m.saha === "E" ? skorYaz(m.a, m.y, m.pa, m.py, m.durum) : skorYaz(m.y, m.a, m.py, m.pa, m.durum);
      return `<tr><td class="o"><span class="son ${m.s}">${m.s === "N" ? "–" : m.s}</span></td><td>${tarihYaz(m.tarih)}</td><td><a class="bag" href="${m.szh || `#/${K}sezon/${m.sezon}`}">${m.sezon}</a></td>
        <td class="gizle-mobil">${esc(m.lig || "")}${m.tur ? ` <span class="soluk">· ${esc(m.tur)}</span>` : ""}</td><td class="ad">${ev}</td><td class="s skor">${m.eh ? `<a class="skor bagli" href="${m.eh}">${sk}</a>` : skorBag(m.id, sk)}</td><td class="ad">${dep}</td></tr>`;
    }).join("")}</tbody></table></div>
    <div id="resmiOlmayan" class="bolum"></div>`;
    if (!K) resmiOlmayan($("#resmiOlmayan"), a, b);
    icerik.querySelectorAll("[data-y]").forEach(x => x.addEventListener("click", () => { d.yar = x.dataset.y; ciz(); }));
    icerik.querySelectorAll("[data-s]").forEach(x => x.addEventListener("click", () => { d.saha = x.dataset.s; ciz(); }));
    EK.ikili($("#ikiliEk"), f.filter(m => m.tarih), a, b);   // grafik ve seriler tarih sırasıyla: tarihsiz eski maçlar dışarıda
  };
  ciz();
}

// derbilerin resmî olmayan maçları (data/resmi_olmayan.json, derbi_resmi_olmayan.py): yalnız burada görünür;
// toplam, Elo, rekor ve istatistiklere girmez
async function resmiOlmayan(kap, a, b) {
  const R = await al(`data/resmi_olmayan.json?s=${OZET.surum || ""}`).catch(() => null);
  const ms = (R?.maclar || []).filter(m => (m[2] === a && m[3] === b) || (m[2] === b && m[3] === a)).reverse();
  if (!ms.length || !kap.isConnected) return;
  const kAd = id => esc(KULUP.get(id)?.ad || ""), tk = id => logoImg(id, "logo-k", KULUP.get(id)?.ad) + kAd(id);
  const dk = g => g[1] != null ? ` ${g[1]}'` : "", tip = g => g[2] === "pen" ? " (pen.)" : g[2] === "kk" ? " (k.k.)" : "";
  const taraf = (m, t) => [...m[8].filter(g => g[3] === t).map(g => `${esc(g[0] || "?")}${dk(g)}${tip(g)}`),
    ...m[9].filter(k => k[2] === t).map(k => `<span title="Kırmızı kart">🟥</span> ${esc(k[0] || "?")}${k[1] != null ? ` ${k[1]}'` : ""}`)].join(", ");
  const say = { G: 0, B: 0, M: 0 };
  for (const m of ms) if (m[4] != null) say[m[4] === m[5] ? "B" : (m[4] > m[5]) === (m[2] === a) ? "G" : "M"]++;
  kap.innerHTML = `<h2>Resmî olmayan maçlar</h2>
    <p class="aciklama soluk">Özel (hazırlık) maçları, TSYD Kupası, Donanma Kupası, İstanbul Şildi ve benzeri turnuvalar: ${ms.length} maç
      (${kAd(a)} ${say.G} galibiyet, ${say.B} beraberlik, ${kAd(b)} ${say.M} galibiyet). Yukarıdaki toplamlara, Elo'ya, rekorlara ve istatistiklere dahil değildir.
      Kaynak: Vikipedi'deki derbi maç listeleri. Satıra tıkla: gol atanlar ve notlar.</p>
    <div class="tablo-kap"><table class="tablo ro-tablo"><thead><tr><th>Tarih</th><th class="gizle-mobil">Organizasyon</th><th>Ev sahibi</th><th class="s">Skor</th><th>Deplasman</th></tr></thead>
    <tbody>${ms.map((m, i) => {
      const ayr = [m[7] ? `Saha: ${esc(m[7])}` : "", m[6] ? "" : "Kaynakta ev sahibi belirtilmemiş; takımlar listedeki sırayla.", m[10] ? "Hükmen." : "",
        m[11] ? esc(m[11]) : "", `Kaynak: Vikipedi, ${esc(m[12])}`].filter(Boolean);
      const g1 = taraf(m, 1), g2 = taraf(m, 2);
      return `<tr class="ro-sat" data-i="${i}" tabindex="0"><td>${tarihYaz(m[0])}</td><td class="gizle-mobil">${esc(m[1])}</td><td class="ad">${tk(m[2])}</td>
        <td class="s skor">${m[4] == null ? "–" : `${m[4]}-${m[5]}`}</td><td class="ad">${tk(m[3])}</td></tr>
        <tr class="ro-ayr" data-i="${i}" hidden><td colspan="5"><div class="soluk"><span class="gizle-masa">${esc(m[1])} · </span>${g1 || g2 ? `${kAd(m[2])}: ${g1 || "—"}<br>${kAd(m[3])}: ${g2 || "—"}<br>` : ""}${ayr.join(" ")}</div></td></tr>`;
    }).join("")}</tbody></table></div>`;
  kap.querySelectorAll(".ro-sat").forEach(r => {
    const ac = () => { const d = kap.querySelector(`.ro-ayr[data-i="${r.dataset.i}"]`); d.hidden = !d.hidden; };
    r.addEventListener("click", ac); r.addEventListener("keydown", e => { if (e.key === "Enter") ac(); });
  });
}

const karsilastirSecim = { a: null, b: null };
function karsilastirSayfa() {
  document.title = "Karşılaştır · Türk Futbol Arşivi";
  icerik.innerHTML = `<h1>İki kulübü karşılaştır</h1><p class="soluk">İki kulüp seç; aralarındaki bütün resmi maçları gör.</p>
  <div class="izgara k2" style="max-width:820px">
    <div class="kart"><h2 class="h3"><label for="kA">1. kulüp</label></h2><div style="position:relative"><input id="kA" data-yalniz-kulup="1" type="search" placeholder="Kulüp ara…" autocomplete="off"><div id="oA" class="oneri" hidden></div></div><p id="sA" class="soluk"></p></div>
    <div class="kart"><h2 class="h3"><label for="kB">2. kulüp</label></h2><div style="position:relative"><input id="kB" data-yalniz-kulup="1" type="search" placeholder="Kulüp ara…" autocomplete="off"><div id="oB" class="oneri" hidden></div></div><p id="sB" class="soluk"></p></div>
  </div><div id="derbiler"></div>`;
  EK.derbiler($("#derbiler"));
  const yaz = () => {
    $("#sA").innerHTML = karsilastirSecim.a ? `<span class="secili-kulup">${logoImg(karsilastirSecim.a)}<b>${esc(kulupAd(karsilastirSecim.a))}</b></span>` : "";
    $("#sB").innerHTML = karsilastirSecim.b ? `<span class="secili-kulup">${logoImg(karsilastirSecim.b)}<b>${esc(kulupAd(karsilastirSecim.b))}</b></span>` : "";
    if (karsilastirSecim.a && karsilastirSecim.b) location.hash = `#/h2h/${karsilastirSecim.a}/${karsilastirSecim.b}`;
  };
  oneriKutusu($("#kA"), $("#oA"), k => { karsilastirSecim.a = k.id; $("#kA").value = k.ad; yaz(); if (!karsilastirSecim.b) $("#kB").focus(); });
  oneriKutusu($("#kB"), $("#oB"), k => { karsilastirSecim.b = k.id; $("#kB").value = k.ad; yaz(); });
  if (karsilastirSecim.a) { $("#kA").value = kulupAd(karsilastirSecim.a); karsilastirSecim.b = null; $("#kB").focus(); } else $("#kA").focus();
  yaz();
  avrupaUlkeler();
}

// ---------------------------------------------------------------- maç sayfası
let DETAYLI = null;
// UEFA ayrıntıları: OZET.detayli (maç no listesi); TFF ayrıntıları: OZET.detayli_aralik ([başlangıç, uzunluk] aralıkları)
const detayVar = id => {
  if ((DETAYLI ||= new Set(OZET.detayli || [])).has(id)) return true;
  const a = OZET.detayli_aralik || []; let lo = 0, hi = a.length - 1;
  while (lo <= hi) { const o = (lo + hi) >> 1; if (id < a[o][0]) hi = o - 1; else if (id >= a[o][0] + a[o][1]) lo = o + 1; else return true; }
  return false;
};
// TFF maç ayrıntısı: futbol.db maç no -> TFF maç no (data/tff/dizin.json), sonra data/tff/m/<no/250>.json
let TFF_DIZIN = null;
async function tffMacAl(id) {
  if (!TFF_DIZIN) {
    const d = await al(`${V}tff/dizin.json?s=${OZET.surum || ""}`), m = new Map();
    let f = 0, t = 0;
    d.f.forEach((x, i) => { f += x; t += d.t[i]; m.set(f, t); });
    TFF_DIZIN = m;
  }
  const t = TFF_DIZIN.get(id);
  if (t == null) return null;
  const b = await al(`${V}tff/m/${Math.floor(t / 250)}.json?s=${OZET.surum || ""}`), r = b.mac[t];
  if (!r) return null;
  const ad = k => b.ad[k] || "";
  const TUR = { Y: "YELLOW_CARD", R: "RED_CARD", YR: "YELLOW_CARD_SECOND", S: "SUBSTITUTION", G: "GOAL" };
  const [tarih, saat, sezon, lig, tur, ev, dep, skor] = r.m;
  const ilkGorev = r.h.find(h => h[1] === "Hakem");
  return {
    id, tarih, saat, sezon, lig, tur, ev, dep, skor, stad: r.s, stadNo: r.sn, kaynak: r.q || "TFF", olayKaynak: r.oq, tff: t, uyum: r.u, oyuncuOnek: "k",
    hakem: ilkGorev ? ilkGorev[0] : null, hakemNo: ilkGorev?.[2], hakemler: r.h,
    kadro: r.k.map(l => l.map(([forma, k, ilk11]) => [forma, ad(k), ilk11, 0, k])),
    teknik: r.t.map(l => l.map(([k, a]) => BOLUM === "erkek" ? [a, "a" + k] : a)),   // kadın bölümünde teknik direktör sayfası yok
    olay: r.o.map(([taraf, tur, dk, ek, k1, k2, tip]) => [taraf, TUR[tur], dk, ek || null, ad(k1), k2 ? ad(k2) : null,
      tip === "P" ? "PENALTY" : tip === "K" ? "OWN" : tip === "H" ? "HEADER" : null, k1, k2]),
  };
}
// ayrıntısı olan maçın skoru maç sayfasına bağlanır (ayrıntılı maçlar arttıkça kendiliğinden yayılır)
const skorBag = (id, html) => id != null && detayVar(id) ? `<a class="skor bagli" href="#/${K}mac/${id}" title="Maç ayrıntısı">${html}</a>` : html;
const OLAY = {
  GOAL: ["⚽", "Gol"], PENALTY: ["✖", "Kaçan penaltı"], YELLOW_CARD: ["🟨", "Sarı kart"], YELLOW_CARD_SECOND: ["🟨🟥", "İkinci sarı"],
  RED_YELLOW_CARD: ["🟨🟥", "İkinci sarıdan kırmızı"], RED_CARD: ["🟥", "Kırmızı kart"], SUBSTITUTION: ["⇄", "Oyuncu değişikliği"],
};
// Maçkolik maç olayları (Süper Lig 1959-1991, 1. Lig 1990-91): data/mk/dizin.json (futbol.db no -> Maçkolik no), data/mk/m/<no[:2]>.json
let MK_DIZIN = null;
// Maçkolik arşiv kadrolarıyla eklenen Süper Lig dönemi (ozet.json mk_kadro: en eski sezon)
const MK_NOT = () => BOLUM === "erkek" && OZET?.mk_kadro ? `; Süper Lig ${OZET.mk_kadro.slice(0, 4)}-${OZET.mk_kadro.slice(7, 9)} ile 1989-90 arası${OZET.mk_alt ? `, 2. ve 3. Lig ${OZET.mk_alt[0].slice(0, 4)}-${OZET.mk_alt[1].slice(7, 9)} arası maçların bir kısmı` : ""} Maçkolik arşivinin kadrolarından` : "";
async function mkMacAl(id) {
  if (BOLUM !== "erkek") return null;
  MK_DIZIN ||= await al(`data/mk/dizin.json?s=${OZET.surum || ""}`).catch(() => ({}));
  const no = MK_DIZIN[id];
  if (!no) return null;
  const r = (await al(`data/mk/m/${no.slice(0, 2)}.json?s=${OZET.surum || ""}`).catch(() => ({})))[no];
  if (!r) return null;
  const [tarih, saat, sezon, lig, tur, ev, dep, skor] = r.m;
  return { id, tarih, saat, sezon, lig, tur, ev, dep, skor, kaynak: "Maçkolik", olayLehine: true, kadro: [[], []], teknik: [[], []],
    olay: r.o.map(([taraf, tur, dk, ek, a1, a2, ay]) => [taraf, tur, dk, ek, a1, a2, ay, null, null]) };
}
// Vikipedi'deki tek maç maddelerinin golcüleri (kupa finalleri, Cumhurbaşkanlığı / Başbakanlık kupaları): data/wk.json
let WK = null;
async function wkMacAl(id) {
  if (BOLUM !== "erkek") return null;
  WK ||= await al(`data/wk.json?s=${OZET.surum || ""}`).catch(() => ({}));
  const r = WK[id];
  if (!r) return null;
  const [tarih, saat, sezon, lig, tur, ev, dep, skor] = r.m;
  return { id, tarih, saat, sezon, lig, tur, ev, dep, skor, stad: r.s, hakem: r.h, kaynak: "Vikipedi", olayLehine: true, madde: r.q,
    kadro: r.k ? r.k.map(l => l.map(([forma, ad, ilk11]) => [forma, ad, ilk11, 0, null])) : [[], []], teknik: r.t || [[], []],
    olay: r.o.map(([taraf, tur, dk, ek, a1, a2, ay]) => [taraf, tur, dk, ek, a1, a2, ay, null, null]) };
}
async function macSayfa(id) {
  icerik.innerHTML = `<div class="yukleniyor">Maç yükleniyor…</div>`;
  let d = (DETAYLI ||= new Set(OZET.detayli || [])).has(id) ? await al(`${V}mac/${id}.json?s=${OZET.surum || ""}`) : await tffMacAl(id);
  if (!d || (d.kaynak === "TFF" && !d.olay.some(o => o[1] === "GOAL") && (d.skor[0] || d.skor[1]))) {
    const mk = await mkMacAl(id);   // 1990-91: TFF'nin kadrosu + Maçkolik'in golleri, kartları, değişiklikleri
    if (mk && d) { d.olay = mk.olay; d.olayLehine = true; d.uyum = null; d.olayKaynak = "Maçkolik"; }
    else if (mk) d = mk;
  }
  if (!d || (!d.olay.some(o => o[1] === "GOAL") && (d.skor[0] || d.skor[1]))) {
    const wk = await wkMacAl(id);   // TFF'de / Maçkolik'te golü olmayan kupa maçları: Vikipedi maddesinin golcüleri
    if (wk && d) { d.olay = wk.olay; d.olayLehine = true; d.uyum = null; if (!d.kadro[0].length && !d.kadro[1].length) { d.kadro = wk.kadro; d.teknik = wk.teknik; } d.olayKaynak = `Vikipedi (${wk.madde})`; }
    else if (wk) d = wk;
  }
  if (!d) { icerik.innerHTML = `<div class="bos">Bu maçın ayrıntısı yok.</div>`; return; }
  macCiz(d);
}
function macCiz(d) {
  const onek = d.oyuncuOnek || "u";
  // kendi kalesine gol akışta golün yazıldığı takımın (rakibin) tarafında: TFF ve UEFA verisi oyuncunun takımını tutuyor,
  // Maçkolik ve Vikipedi olayları (olayLehine) zaten golün yazıldığı takımı
  if (!d.olayLehine)
    d = { ...d, olay: d.olay.map(o => o[1] === "GOAL" && o[6] === "OWN" ? [3 - o[0], ...o.slice(1)] : o) };
  const [eg, dg, ep, dp, durum] = d.skor;
  document.title = `${d.ev[1]} ${eg}-${dg} ${d.dep[1]} · Türk Futbol Arşivi`;
  const href = d.kulupHref || (kid => kid != null && KULUP.has(kid) ? `#/${K}kulup/${kid}` : null);   // kadın bölümü kendi kulüp bağlantısını verir
  const ad = ([kid, a]) => href(kid) ? `<a href="${href(kid)}">${esc(a)}</a>` : esc(a);
  const buyuk = ([kid, a], i) => { const k = d.kulupBilgi ? d.kulupBilgi(kid) : KULUP.get(kid), tema = takimTema(k);
    return `<a class="taraf ${i ? "sag" : ""}" ${href(kid) ? `href="${href(kid)}"` : ""} style="--tr:${tema ? tema["--tv-acik"] : "var(--yazi)"};--trk:${tema ? tema["--tv-koyu"] : "var(--yazi)"}">
      <span class="buyuk-logo">${(k?.adlogo?.[a] || k?.logo) ? `<img src="logo/${k?.adlogo?.[a] || k.logo}${/\.\w+$/.test(k?.adlogo?.[a] || k.logo) ? "" : ".png"}" alt="">` : d.bayrak?.[i] ? d.bayrak[i] : esc(a.slice(0, 2).toLocaleUpperCase("tr"))}</span><span class="ad" title="${esc(a)}">${esc(d.kulupBilgi ? a : kisaAd(kid, a))}</span></a>`; };
  const dakika = o => o[2] == null ? "" : `${o[2]}${o[3] ? "+" + o[3] : ""}'`;
  // oyuncuya göre olay simgeleri (kadroda göstermek için)
  const simge = new Map(), ekle = (no, s) => no && simge.set(no, (simge.get(no) || "") + s);
  for (const o of d.olay) {
    const [taraf, tur, , , a1, a2, ay, n1, n2] = o, no = n1 || (a1 ? "ad:" + a1 : null), no2 = n2 || (a2 ? "ad:" + a2 : null);   // numarasız oyuncu: ada göre
    if (tur === "GOAL") ekle(no, `<span title="${ay === "OWN" ? "Kendi kalesine" : "Gol"} ${dakika(o)}">${ay === "OWN" ? "⚽<small>(k.k.)</small>" : "⚽"}</span>`);
    else if (tur === "SUBSTITUTION") { ekle(no, `<span class="cik" title="Çıktı ${dakika(o)}">↓${dakika(o)}</span>`); ekle(no2, `<span class="gir" title="Girdi ${dakika(o)}">↑${dakika(o)}</span>`); }
    else if (OLAY[tur] && tur !== "PENALTY") ekle(no, `<span title="${OLAY[tur][1]} ${dakika(o)}">${OLAY[tur][0]}</span>`);
  }
  const oy = (no, ad) => no ? `<a class="oyuncu-bag" href="#/${K}oyuncu/${onek}${no}">${esc(ad || "")}</a>` : esc(ad || "");
  const kadroHtml = (l, teknik) => `
    <div class="kadro-bolum">İlk 11</div>${l.filter(p => p[2]).map(p => `<div class="oyuncu"><span class="forma">${esc(p[0])}</span><span class="oad">${oy(p[4], p[1])}${p[3] ? ` <small class="soluk">(K)</small>` : ""}</span><span class="osimge">${simge.get(p[4] || "ad:" + p[1]) || ""}</span></div>`).join("") || `<div class="soluk">—</div>`}
    ${l.some(p => !p[2]) ? `<div class="kadro-bolum">Yedekler</div>${l.filter(p => !p[2]).map(p => `<div class="oyuncu yedek"><span class="forma">${esc(p[0])}</span><span class="oad">${oy(p[4], p[1])}</span><span class="osimge">${simge.get(p[4] || "ad:" + p[1]) || ""}</span></div>`).join("")}` : ""}
    ${teknik.length ? `<div class="kadro-bolum">Teknik direktör</div><div class="oyuncu"><span class="forma"></span><span class="oad">${teknik.map(t => Array.isArray(t) ? `<a class="oyuncu-bag" href="#/${K}oyuncu/${String(t[1]).startsWith("a") ? t[1] : "t" + t[1]}">${esc(t[0])}</a>` : esc(t)).join(", ")}</span></div>` : ""}`;
  const akis = d.olay.filter(o => o[1] !== "SUBSTITUTION" || true).map(o => {
    const [taraf, tur, , , a1, a2, ay, n1, n2] = o, [s, adi] = OLAY[tur] || ["•", tur];
    const metin = tur === "SUBSTITUTION" ? `<span class="gir">↑ ${oy(n2, a2)}</span> <span class="cik">↓ ${oy(n1, a1)}</span>`
      : `<b>${oy(n1, a1)}</b>${tur === "GOAL" && ay === "PENALTY" ? ` <small class="soluk">(penaltı)</small>` : ""}${tur === "GOAL" && ay === "HEADER" ? ` <small class="soluk">(kafa)</small>` : ""}${ay === "OWN" ? ` <small class="soluk">(kendi kalesine)</small>` : ""}${tur === "PENALTY" ? ` <small class="soluk">penaltı kaçırdı</small>` : ""}`;
    return `<div class="akis-satir ${taraf === 1 ? "ev" : "dep"} ${tur === "GOAL" ? "gol" : ""}${tur === "SUBSTITUTION" ? " degisiklik" : ""}"><span class="akis-ic">${taraf === 1 ? `${metin} <span class="s" title="${adi}">${s}</span>` : `<span class="s" title="${adi}">${s}</span> ${metin}`}</span><span class="akis-dk">${dakika(o)}</span></div>`;
  }).join("");
  icerik.innerHTML = `
  <div class="mac-bas">
    <h1 class="gorunmez">${esc(d.ev[1])} ${eg ?? "–"}-${dg ?? "–"} ${esc(d.dep[1])}</h1>
    <div class="mac-ust soluk">${d.ustHtml || `<a class="bag" href="#/${K}sezon/${d.sezon}">${esc(d.sezon)}</a> · ${esc(d.lig)}${d.tur ? ` · ${esc(d.tur)}` : ""}`}</div>
    <div class="karsilasma mac">${buyuk(d.ev, 0)}<div class="mac-skor"><b>${eg ?? "–"} - ${dg ?? "–"}</b>${ep != null ? `<small>pen ${ep}-${dp}</small>` : durum === "UZ" ? `<small>uzatmada</small>` : ""}</div>${buyuk(d.dep, 1)}</div>
    <div class="mac-bilgi">
      <span><i aria-hidden="true">📅</i>${tarihYaz(d.tarih)}${d.saat ? ` · ${esc(d.saat)}` : ""}</span>
      ${d.stad ? `<span><i aria-hidden="true">🏟</i>${stadBag(d.stad, d.stadNo)}${d.sehir ? `, ${esc(d.sehir)}` : ""}</span>` : ""}
      ${d.seyirci ? `<span><i aria-hidden="true">👥</i>${sayiYaz(d.seyirci)} seyirci</span>` : ""}
      ${d.hakem ? `<span><i aria-hidden="true">🧑‍⚖️</i>${hakemBag(d.hakem, d.hakemNo)}${d.hakem_ulke && ULKE[d.hakem_ulke] ? ` <small class="soluk">(${ULKE[d.hakem_ulke][0]})</small>` : ""}</span>` : ""}
    </div>
    ${d.hakemler && d.hakemler.length > 1 ? `<div class="mac-hakemler soluk">${d.hakemler.filter(h => h[1] !== "Hakem").map(h => `${esc(h[1])}: ${hakemBag(h[0], h[2])}`).join(" · ")}</div>` : ""}
  </div>
  ${d.uyum === "uyumsuz" ? `<p class="uyari bolum">TFF'nin bu maç için verdiği gol listesi skorla uyuşmuyor; kaynakta bir yazım hatası var. Goller TFF'de yazıldığı gibi gösteriliyor.</p>` : ""}
  ${d.uyum === "yok" ? `<p class="soluk not bolum">TFF bu maçın gollerini kaydetmemiş.</p>` : ""}
  ${d.hikaye ? `<div class="kart bolum"><h2 class="h3">Maçın hikâyesi</h2><p>${esc(d.hikaye)}</p></div>` : ""}
  ${istatHtml(d)}
  ${d.olay.length ? (() => { const nD = d.olay.filter(o => o[1] === "SUBSTITUTION").length, nO = d.olay.length - nD;
    return `<div class="kart bolum"><div class="akis-bas"><h2 class="h3">Maçın akışı</h2>
      ${nD && nO ? `<div class="cipler gorunum" role="group" aria-label="Akışta gösterilenler"><button type="button" class="cip aktif" data-a="onemli" aria-pressed="true">Önemli anlar <small>${nO}</small></button><button type="button" class="cip" data-a="tum" aria-pressed="false">Bütün olaylar <small>${d.olay.length}</small></button></div>` : ""}</div>
      <div class="akis${nD && nO ? " onemli" : ""}" id="akis">${akis}</div></div>`; })() : ""}
  ${d.kadro[0].length || d.kadro[1].length ? `<div class="izgara iki bolum ust-hiza">
    <div class="kart"><h2 class="h3">${ad(d.ev)}</h2>${kadroHtml(d.kadro[0], d.teknik[0])}</div>
    <div class="kart"><h2 class="h3">${ad(d.dep)}</h2>${kadroHtml(d.kadro[1], d.teknik[1])}</div>
  </div>` : ""}
  <p class="soluk not bolum">${d.olayKaynak && !d.tff ? `Goller: ${esc(d.olayKaynak)}` : d.olayKaynak ? `Kadro: <a class="bag" href="https://www.tff.org/Default.aspx?pageID=29&macId=${d.tff}" target="_blank" rel="noopener">TFF maç sayfası</a>; goller, kartlar ve değişiklikler: ${esc(d.olayKaynak)}`
    : d.kaynak === "Maçkolik" ? (d.kadro[0].length ? "Kadro, goller, kartlar ve oyuncu değişiklikleri: Maçkolik arşivi" : "Goller, kartlar ve oyuncu değişiklikleri: Maçkolik. Bu dönemin kadroları henüz yok")
    : d.kaynak === "Vikipedi" ? `Goller: <a class="bag" href="https://tr.wikipedia.org/wiki/${encodeURIComponent(d.madde.replace(/ /g, "_"))}" target="_blank" rel="noopener">Vikipedi</a>${d.kadro[0].length ? " (kadrolar da)" : ". Kadro bilgisi yok"}`
    : `Kadro ve olaylar: ${d.tff ? `<a class="bag" href="${d.kaynakUrl || `https://www.tff.org/Default.aspx?pageID=29&macId=${d.tff}`}" target="_blank" rel="noopener">TFF maç sayfası</a>` : esc(d.kaynak)}`}.${d.ekNot ? " " + d.ekNot : ""} Oyuncu adları kaynakta yazıldığı gibidir.</p>`;
  icerik.querySelectorAll(".akis-bas .cip").forEach(b => b.addEventListener("click", () => {
    icerik.querySelectorAll(".akis-bas .cip").forEach(x => { x.classList.toggle("aktif", x === b); x.setAttribute("aria-pressed", x === b); });
    $("#akis").classList.toggle("onemli", b.dataset.a === "onemli");
  }));
}

const ISTAT = [   // [anahtar, ad, yüzde mi]
  ["ball_possession", "Topla oynama", true], ["attempts", "Şut"], ["attempts_on_target", "İsabetli şut"], ["attempts_off_target", "İsabetsiz şut"],
  ["attempts_blocked", "Engellenen şut"], ["big_chance", "Net gol fırsatı"], ["woodwork", "Direk"], ["attempts_on_post", "Direk"], ["corners", "Korner"],
  ["offsides", "Ofsayt"], ["saves", "Kurtarış"], ["passes_attempted", "Pas"], ["passes_completed", "İsabetli pas"], ["passes_accuracy", "Pas isabeti", true],
  ["cross_completed", "İsabetli orta"], ["tackles", "Top kapma"], ["recovered_ball", "Top kazanma"], ["fouls_committed", "Faul"],
  ["yellow_cards", "Sarı kart"], ["red_cards", "Kırmızı kart"], ["distance_covered", "Koşu mesafesi (km)"],
];
function istatHtml(d) {
  if (!d.istat) return "";
  const [a, b] = d.istat, gor = new Set();
  const satir = ISTAT.filter(([k, ad]) => (a[k] != null || b[k] != null) && !gor.has(ad) && gor.add(ad)).map(([k, ad, yuzdeMi]) => {
    const x = parseFloat(a[k] ?? 0) || 0, y = parseFloat(b[k] ?? 0) || 0, t = x + y || 1;
    const fmt = v => yuzdeMi ? `%${Math.round(v)}` : Number.isInteger(v) ? v : v.toFixed(1);
    if (!x && !y) return "";
    return `<div class="istat"><span class="isd ${x > y ? "fazla" : ""}">${fmt(x)}</span><span class="isad">${ad}</span><span class="isd ${y > x ? "fazla" : ""}">${fmt(y)}</span>
      <div class="iscubuklar"><div class="iscubuk"><i style="width:${100 * x / t}%"></i></div><div class="iscubuk sag"><i style="width:${100 * y / t}%"></i></div></div></div>`;
  });
  if (satir.filter(Boolean).length < 2) return "";
  const [ta, tb] = [takimTema(KULUP.get(d.ev[0])), takimTema(KULUP.get(d.dep[0]))];
  return `<div class="kart bolum istatlar" style="--ia:${ta ? ta["--tv-acik"] : "var(--yazi2)"};--ib:${tb ? tb["--tv-acik"] : "var(--soluk)"}"><h2 class="h3">İstatistikler</h2>${satir.join("")}</div>`;
}

// kulüp özeti: Avrupa'da en çok gol atan ve en çok maça çıkan oyuncular (UEFA)
async function avrupaOyunculari(hedef, kid) {
  const kap = document.createElement("section");
  kap.className = "bolum";
  hedef.appendChild(kap);
  const d = await al(`data/oyuncu_uefa.json?s=${OZET.surum || ""}`);
  const t = new Map();
  for (const k of d.katilim) if (k[2] === kid) {
    const x = t.get(k[0]) || { no: k[0], mac: 0, ilk: 0, gol: 0, asist: 0, dk: 0 };
    x.mac++; x.ilk += k[3]; x.gol += k[4]; x.asist += k[10] || 0; x.dk += k[9] || 0; t.set(k[0], x);
  }
  if (!t.size) { kap.remove(); return; }
  const l = [...t.values()];
  const satir = (x, deger) => `<li><span class="kim"><a class="bag" href="#/${K}oyuncu/u${x.no}">${esc(d.oyuncu[x.no][0])}</a>
    <small class="soluk">${x.mac} maç${x.gol ? ` · ${x.gol} gol` : ""}${x.asist ? ` · ${x.asist} asist` : ""}</small></span><b class="n">${deger}</b></li>`;
  const sira = (l, f) => { let r = 0, onc; return l.map((x, i) => { const v = f(x); if (v !== onc) { r = i + 1; onc = v; } return [r, x]; }); };
  const liste = (l, f, g) => `<ol class="sirali">${sira(l, f).map(([r, x]) => satir(x, g(x)).replace("<li>", `<li><span class="sira">${r}</span>`)).join("")}</ol>`;
  const gol = l.filter(x => x.gol).sort((a, b) => b.gol - a.gol || b.asist - a.asist || a.mac - b.mac).slice(0, 15);
  const asist = l.filter(x => x.asist).sort((a, b) => b.asist - a.asist || b.gol - a.gol).slice(0, 10);
  const mac = [...l].sort((a, b) => b.mac - a.mac || b.gol - a.gol).slice(0, 15);
  kap.innerHTML = `<h2>Avrupa'da oyuncular</h2>
    <div class="izgara k3 ust-hiza">
      <div class="kart rekor-kart"><h3>En çok gol atanlar</h3><p class="soluk aciklama">Kendi kalesine goller hariç</p>${liste(gol, x => x.gol, x => x.gol) || `<p class="soluk">—</p>`}</div>
      ${asist.length ? `<div class="kart rekor-kart"><h3>En çok asist yapanlar</h3><p class="soluk aciklama">Yalnız UEFA'nın asist kaydettiği maçlar; eski maçlarda asist bilgisi yok</p>${liste(asist, x => x.asist, x => x.asist)}</div>` : ""}
      <div class="kart rekor-kart"><h3>En çok maça çıkanlar</h3><p class="soluk aciklama">İlk 11 ya da oyuna sonradan girerek</p>${liste(mac, x => x.mac, x => x.mac)}</div>
    </div>
    <p class="soluk not">Kaynak: UEFA. Fuar Şehirleri Kupası ve Intertoto maçları dahil değil.</p>`;
}

// ---------------------------------------------------------------- TFF oyuncu sayfası (lig ve kupa: TFF maç sayfalarından)
const KADIN_KAYNAK = "TFF maç sayfaları (kadın ligleri; kadro ve goller 2008-09'dan bugüne)";
// doğum yeri: "GARÇA-SAO PAULO-BREZİLYA" -> "Garça-Sao Paulo-Brezilya" (tire ve boşluktan sonra büyük harf)
// yabancı (uyruğu TC değil): Türkçe ı kuralı yok ("CAIRU/BA" -> "Cairu/Ba")
const okunurYer = (s, yabanci) => String(s || "").split(/([ \-\/])/).map(w => w.length > 1 && /\p{L}/u.test(w[0]) ? (yabanci ? w[0].replace("İ", "I") : w[0]) + (yabanci ? w.slice(1).replace(/[Iİ]/g, "i").toLowerCase() : w.slice(1).replace(/I/g, "ı").replace(/İ/g, "i").toLocaleLowerCase("tr")) : w).join("");
const tffYarAd = (yar, kademe) => yar === "L" ? (kademe ? kademeAd(kademe) : "Lig") : YAR_AD[yar] || yar;
// kadın oyuncunun Avrupa maçları: özet, sezon-kulüp-kupa tablosu ve maç listesi
function kadinAvrupaHtml(l, M) {
  const ms = l.map(([mac, kulup, ilk11, gol, sari, kirmizi, giris, cikis]) => {
    const [tarih, sezon, lig, tur, ev, dep, evAd, depAd, eg, dg] = M[mac] || [];
    const evde = ev === kulup;
    return { mac, kulup, ilk11, gol, sari, kirmizi, giris, cikis, tarih, sezon, lig, tur, ev, dep, evAd, depAd, eg, dg,
      s: sonuc(evde ? eg : dg, evde ? dg : eg) };
  }).sort((a, b) => (b.tarih || "").localeCompare(a.tarih || ""));
  const top = ms.reduce((t, m) => (t.mac++, t.ilk += m.ilk11, t.gol += m.gol, t.sari += m.sari, t.kirmizi += m.kirmizi, t), { mac: 0, ilk: 0, gol: 0, sari: 0, kirmizi: 0 });
  const gr = [...ms.reduce((g, m) => { const k = `${m.sezon}|${m.kulup}|${m.lig}`; return g.set(k, [...(g.get(k) || []), m]); }, new Map())];
  return `<div class="kart bolum"><div class="ozet-sat">
    <div><b>${top.mac}</b><span>Avrupa maçı</span></div><div><b>${top.ilk}</b><span>İlk 11</span></div><div><b>${top.gol}</b><span>Gol</span></div>
    <div><b>${top.sari}</b><span>Sarı kart</span></div><div><b>${top.kirmizi}</b><span>Kırmızı kart</span></div></div></div>
  <div class="kart bolum tablo-kap"><table class="tablo"><thead><tr><th>Sezon</th><th class="ad">Kulüp</th><th class="ad">Kupa</th><th class="s">Maç</th><th class="s">İlk 11</th><th class="s">Gol</th><th class="s">Sarı</th><th class="s">Kırm.</th></tr></thead><tbody>
    ${gr.map(([k, l]) => `<tr><td>${esc(l[0].sezon)}</td><td class="ad">${kulupBag(l[0].kulup)}</td><td class="ad soluk">${esc(l[0].lig || "")}</td><td class="s">${l.length}</td>
      <td class="s">${l.reduce((s, m) => s + m.ilk11, 0)}</td><td class="s">${l.reduce((s, m) => s + m.gol, 0) || ""}</td><td class="s">${l.reduce((s, m) => s + m.sari, 0) || ""}</td><td class="s">${l.reduce((s, m) => s + m.kirmizi, 0) || ""}</td></tr>`).join("")}
  </tbody></table></div>
  <div class="kart bolum"><h3>Maçlar</h3>${ms.map(m => `<div class="akis-satir"><span class="akis-ic"><span class="son ${m.s}">${m.s === "N" ? "–" : m.s}</span> ${tarihYaz(m.tarih)} · ${esc(m.evAd)} ${skorBag(m.mac, `${m.eg ?? "–"} - ${m.dg ?? "–"}`)} ${esc(m.depAd)}
    <small class="soluk">${esc(m.tur || "")} · ${m.ilk11 ? "İlk 11" : m.giris != null ? `${m.giris}'de girdi` : ""}${m.cikis != null ? ` · ${m.cikis}'de çıktı` : ""}${m.gol ? " · " + "⚽".repeat(m.gol) : ""}${m.sari ? " · 🟨" : ""}${m.kirmizi ? " · 🟥" : ""}</small></span></div>`).join("")}</div>
  <p class="soluk not">Kaynak: UEFA maç kadroları; oyuncu, aynı kulüpte oynadığı sezon, ad ve doğum tarihiyle TFF kaydına eşlendi.</p>`;
}
// TFF lisans hareketleri (oyuncu sayfası): [veriliş, kulüp no ya da adı, tür (HAREKET_TUR sırası ya da adı), sözleşme baş., bitiş, yurt dışına çıkış]
const HAREKET_TUR = ["Amatör transfer", "Filiz lisans", "Yurt içi transfer", "Karşılıklı sona erdirme", "Profesyonelliğe geçiş",
  "Sözleşme yenileme", "Amatöre dönüş", "Geçici transfer (kiralık)", "Uzatma", "Yurt dışı transfer", "Tedbir kaldırma", "Fesih"];
// teknik direktörün TFF görev geçmişi (data/teknik.json gorev): [kulüp, görev, başlangıç, bitiş, fesih], en yeni başta
function gorevHtml(l) {
  if (!l.length) return "";
  const satir = ([k, g, b, s, f]) => `<tr><td class="ad">${typeof k === "number" ? kulupBag(k) : esc(k || "")}</td><td class="ad">${esc(g || "")}</td>
    <td class="soluk">${b ? tarihYaz(b) : "…"} – ${f ? `${tarihYaz(f)} <small>(fesih)</small>` : s ? tarihYaz(s) : "…"}</td></tr>`;
  const bas = `<thead><tr><th class="ad">Kulüp</th><th class="ad">Görev</th><th>Tarih</th></tr></thead>`;
  return `<h2 class="bolum">Görev geçmişi <small class="soluk" style="font-weight:400;font-size:14px">— TFF kayıtları, altyapı ve amatör takımlar dahil</small></h2>
  <div class="tablo-kap"><table class="tablo">${bas}<tbody>${l.slice(0, 15).map(satir).join("")}</tbody></table></div>
  ${l.length > 15 ? `<details class="donus-hepsi"><summary>${l.length - 15} görev daha</summary><div class="tablo-kap"><table class="tablo"><tbody>${l.slice(15).map(satir).join("")}</tbody></table></div></details>` : ""}`;
}
// ---------------------------------------------------------------- stadyum sayfası (data/tff/st: TFF maç sayfalarındaki stad bağlantısı + TFF stadyum kaydı)
const stadBag = (ad, no) => no ? `<a class="bag" href="#/stad/${no}">${esc(ad)}</a>` : esc(ad);
const STAD_BILGI = [["aciklama", "Açıklama"], ["olcu", "Saha ölçüsü"], ["zemin", "Zemin"], ["isik", "Işıklandırma"], ["koltuk", "Tribün"], ["engelli", "Engelli tribünü"], ["kamera", "Güvenlik kamerası"]];
let STAD_ARA = null;   // stadyum dizini (data/tff/stadlar.json + kadın): [{no, ad, sehir, kap, ilk, son, mac, foto, _n}]
async function stadAraAl() {
  if (STAD_ARA) return STAD_ARA;
  const l = await Promise.all(["data/tff/stadlar.json", "data/kadin/tff/stadlar.json"].map(y => al(`${y}?s=${OZET.surum || ""}`).catch(() => ({ stad: [] }))));
  const m = new Map();
  for (const d of l) for (const [no, ad, sehir, kap, ilk, son, mac, foto] of d.stad) {
    const x = m.get(no);
    if (x) { x.ilk = x.ilk < ilk ? x.ilk : ilk; x.son = x.son > son ? x.son : son; x.mac += mac; x.kadin += mac; }
    else m.set(no, { no, ad, sehir, kap, ilk, son, mac, foto, kadin: d === l[1] ? mac : 0, _n: norm(`${ad} ${sehir}`) });
  }
  return STAD_ARA = [...m.values()].sort((a, b) => b.mac - a.mac);
}
function stadAra(q, adet = 4) {
  const n = norm(q); if (!STAD_ARA || n.length < 3) return [];
  return STAD_ARA.map(k => [k._n.startsWith(n) ? 80 : (" " + k._n).includes(" " + n) ? 60 : 0, k])
    .filter(x => x[0]).sort((a, b) => b[0] - a[0] || b[1].mac - a[1].mac).slice(0, adet).map(x => x[1]);
}
async function stadSayfa(no) {
  icerik.innerHTML = `<div class="yukleniyor">Yükleniyor…</div>`;
  const [E, W] = await Promise.all([`data/tff/st/${no % 100}.json`, `data/kadin/tff/st/${no % 100}.json`]
    .map(y => al(`${y}?s=${OZET.surum || ""}`).catch(() => ({ stad: {} }))));
  const se = E.stad[no], sw = W.stad[no], s = se || sw;
  if (!s) { icerik.innerHTML = `<div class="bos">Stadyum bulunamadı.</div>`; return; }
  document.title = `${s.ad} · Stadyum · Türk Futbol Arşivi`;
  const WK = W.kulup || {};
  const satirlar = (x, kadin) => (x?.m || []).map(([id, tarih, sezon, yar, kademe, ev, dep, a, y, durum]) =>
    ({ id, tarih, sezon, yar, kademe, ev: kadin ? "k" + ev : ev, dep: kadin ? "k" + dep : dep, a, y, durum, kadin }));
  const M = [...satirlar(se, false), ...satirlar(sw, true)].sort((a, b) => (b.tarih || "").localeCompare(a.tarih || "") || b.id - a.id);
  const b = s.b || {}, nf = s.f || 0;
  const yarAd = m => m.yar === "W" ? (/kad[ıi]n/i.test(m.kademe) ? m.kademe : `${m.kademe} (kadın)`) : tffYarAd(m.yar, m.kademe);
  const kAd = k => typeof k === "string" ? WK[k.slice(1)] || "?" : kulupAd(k);
  const kBag = k => typeof k === "string" ? `<a class="bag" href="#/kadin/kulup/${k.slice(1)}">${esc(kAd(k))}</a>` : kulupBag(k);
  const grupla = (l, f) => [...l.reduce((g, m) => { const k = f(m); return g.set(k, [...(g.get(k) || []), m]); }, new Map())];
  const oyn = M.filter(m => m.a != null && m.durum !== "Hük." && m.durum !== "Çifte H");
  const gol = oyn.reduce((t, m) => t + m.a + m.y, 0);
  const evG = oyn.filter(m => m.a > m.y).length, ber = oyn.filter(m => m.a === m.y).length;
  const ilk = M.at(-1)?.sezon || "", son = M[0]?.sezon || "";
  // ev sahibi kulüpler: bu stadda ev sahibi olduğu maçlar
  const ev = grupla(M, m => m.ev).map(([k, l]) => { const o = l.filter(m => m.a != null && m.durum !== "Hük." && m.durum !== "Çifte H");
    return { k, n: l.length, G: o.filter(m => m.a > m.y).length, B: o.filter(m => m.a === m.y).length, M: o.filter(m => m.a < m.y).length,
      ilk: l.at(-1).sezon, son: l[0].sezon }; }).sort((a, b) => b.n - a.n);
  const evSatir = x => `<tr><td class="ad">${kBag(x.k)}</td><td class="soluk">${x.ilk.slice(0, 4)}–${x.son.slice(5) || x.son.slice(0, 4)}</td>
    <td class="s"><b>${x.n}</b></td><td class="s">${x.G}</td><td class="s">${x.B}</td><td class="s">${x.M}</td><td class="s">%${yuzde(x.G, x.G + x.B + x.M)}</td></tr>`;
  const sezonlar = grupla(M, m => m.sezon).sort((a, b) => b[0].localeCompare(a[0]));
  const sezSatir = ([sz, l]) => { const o = l.filter(m => m.a != null && m.durum !== "Hük." && m.durum !== "Çifte H"), g = o.reduce((t, m) => t + m.a + m.y, 0);
    return `<tr><td><a class="bag" href="#/sezon/${sz}">${sz}</a></td><td class="ad soluk">${[...new Set([...l].sort((a, b) => (a.yar === "L" ? "L" + a.kademe : a.yar).localeCompare(b.yar === "L" ? "L" + b.kademe : b.yar)).map(yarAd))].join(", ")}</td>
      <td class="ad">${[...new Set(l.map(m => m.ev))].slice(0, 3).map(kBag).join(", ")}</td><td class="s"><b>${l.length}</b></td><td class="s">${o.length ? (g / o.length).toFixed(2) : "–"}</td></tr>`; };
  const kb = id => typeof id === "string" ? kBag(id) : id != null && KULUP.has(id) ? `<a class="bag" href="#/kulup/${id}">${esc(kulupAd(id))}</a>` : `<span>${esc(kulupAd(id))}</span>`;
  const lg = id => typeof id === "string" ? "" : logoImg(id, "logo-k", kulupAd(id));
  const macSatir = m => { const skor = m.a == null ? "–" : `${m.a} - ${m.y}${m.durum === "Hük." ? ` <small class="soluk">(H)</small>` : ""}`;
    return `<div class="tabela" title="${esc(yarAd(m))}"><span class="tarih">${tarihYaz(m.tarih)}</span>
      <span class="ev">${lg(m.ev)}${kb(m.ev)}</span>
      ${m.kadin ? `<a class="skor bagli" href="#/kadin/mac/${m.id}" title="Maç ayrıntısı">${skor}</a>` : detayVar(m.id) ? `<a class="skor bagli" href="#/mac/${m.id}" title="Maç ayrıntısı">${skor}</a>` : `<b class="skor">${skor}</b>`}
      <span class="dep">${kb(m.dep)}${lg(m.dep)}</span></div>`; };
  const macListe = (l, n) => `<div class="tabelalar">${l.slice(0, n).map(macSatir).join("")}</div>
    ${l.length > n ? `<details class="donus-hepsi"><summary>${l.length - n} maç daha</summary><div class="tabelalar">${l.slice(n).map(macSatir).join("")}</div></details>` : ""}`;
  const enGollu = [...oyn].sort((a, b) => (b.a + b.y) - (a.a + a.y) || (a.tarih || "").localeCompare(b.tarih || "")).slice(0, 5);
  const enFark = [...oyn].sort((a, b) => Math.abs(b.a - b.y) - Math.abs(a.a - a.y) || (b.a + b.y) - (a.a + a.y)).slice(0, 5);
  const bilgi = STAD_BILGI.filter(([k]) => b[k]);
  // başlık: fotoğrafı olan stadyumda kulüp başlığı gibi geniş görsel (ilk foto), öbür fotoğraflar tıklayınca büyüyen galeri
  const baslikMetin = `<h1>${esc(s.ad)}</h1><p class="stad-meta">Stadyum${s.sehir ? ` · <b>${esc(s.sehir)}</b>` : ""} · ${ilk.slice(0, 4)}–${son.slice(5) || son.slice(0, 4)}${b.kapasite ? ` · <b>${sayiYaz(b.kapasite)}</b> kişilik` : ""}</p>`;
  icerik.innerHTML = `
  ${nf ? `<section class="stad-hero" style="--foto:url('stadfoto/${no}/0.jpg')"><div class="stad-hero-ic">${baslikMetin}</div><a class="dugme" href="#/stadlar">Bütün stadyumlar</a></section>
    ${nf > 1 ? `<div class="stad-foto bolum" aria-label="Fotoğraflar">${Array.from({ length: nf }, (_, i) => `<button type="button" data-i="${i}" aria-label="${esc(s.ad)} fotoğrafı ${i + 1}, büyüt"><img src="stadfoto/${no}/${i}k.jpg" alt="" loading="lazy" onerror="this.parentNode.remove()"></button>`).join("")}</div>` : ""}`
    : `<div class="sayfa-bas"><div>${baslikMetin}</div><a class="bag" href="#/stadlar">Bütün stadyumlar →</a></div>`}
  <div class="kart bolum"><div class="ozet-sat">
    <div><b>${sayiYaz(M.length)}</b><span>Maç</span></div>
    ${b.kapasite ? `<div><b>${sayiYaz(b.kapasite)}</b><span>Kapasite</span></div>` : ""}
    <div><b>${ev.length}</b><span>Ev sahibi kulüp</span></div>
    ${oyn.length ? `<div><b>${(gol / oyn.length).toFixed(2)}</b><span>Maç başı gol</span></div>
      <div><b>%${yuzde(evG, oyn.length)}</b><span>Ev sahibi kazandı</span></div><div><b>%${yuzde(ber, oyn.length)}</b><span>Beraberlik</span></div>` : ""}
  </div></div>
  ${bilgi.length ? `<div class="tablo-kap bolum"><table class="tablo"><tbody>${bilgi.map(([k, a]) => `<tr><td class="soluk">${a}</td><td class="ad">${esc(b[k])}</td></tr>`).join("")}</tbody></table></div>`
    : `<p class="soluk not bolum">TFF'de bu stadyumun kaydı artık yok (stadyum bilgisi ve fotoğraf yalnız TFF'nin güncel kayıtlarında var); maçları TFF maç sayfalarından.</p>`}
  <h2 class="bolum">Ev sahibi kulüpler</h2>
  <div class="kart kariyer-kart" id="evSerit"></div>
  <div class="tablo-kap"><table class="tablo"><thead><tr><th class="ad">Kulüp</th><th>Yıllar</th><th class="s">Maç</th><th class="s" title="Ev sahibi olarak galibiyet">G</th><th class="s">B</th><th class="s">M</th><th class="s">G%</th></tr></thead>
    <tbody>${ev.slice(0, 12).map(evSatir).join("")}</tbody></table></div>
  ${ev.length > 12 ? `<details class="donus-hepsi"><summary>${ev.length - 12} kulüp daha</summary><div class="tablo-kap"><table class="tablo"><tbody>${ev.slice(12).map(evSatir).join("")}</tbody></table></div></details>` : ""}
  ${oyn.length >= 10 ? `<div class="iki-sutun bolum"><div><h3>En gollü maçlar</h3><div class="tabelalar">${enGollu.map(macSatir).join("")}</div></div>
    <div><h3>En farklı sonuçlar</h3><div class="tabelalar">${enFark.map(macSatir).join("")}</div></div></div>` : ""}
  <h2 class="bolum">Sezon sezon</h2>
  <div class="tablo-kap"><table class="tablo"><thead><tr><th>Sezon</th><th class="ad">Yarışma</th><th class="ad">Ev sahibi</th><th class="s">Maç</th><th class="s">Gol / maç</th></tr></thead>
    <tbody>${sezonlar.map(sezSatir).join("")}</tbody></table></div>
  <h2 class="bolum">Maçlar</h2>${macListe(M, 20)}
  <p class="soluk not bolum">Kaynak: TFF maç sayfaları (profesyonel ligler 1990-91'den, Profesyonelliğe Geçiş Ligi, Türkiye Kupası, kadın ligleri) ve
    <a class="bag" href="https://www.tff.org/Default.aspx?pageId=394&stadId=${no}" target="_blank" rel="noopener">TFF stadyum sayfası</a>${nf ? " (bilgiler ve fotoğraflar TFF'nin bugünkü kaydıdır)" : ""}.
    Maçlar, TFF maç sayfasında bu stadyuma bağlı olanlardır.</p>`;
  EK.evSahipleri($("#evSerit"), M, kAd);
  if (nf) EK.galeri(icerik.querySelector(".stad-foto"), Array.from({ length: nf }, (_, i) => `stadfoto/${no}/${i}.jpg`), s.ad);
}
async function stadlarSayfa() {
  icerik.innerHTML = `<div class="yukleniyor">Yükleniyor…</div>`;
  document.title = "Stadyumlar · Türk Futbol Arşivi";
  const L = await stadAraAl();
  const sehirler = [...new Set(L.map(x => x.sehir).filter(Boolean))].sort((a, b) => a.localeCompare(b, "tr"));
  const d = { q: "", sehir: "", gor: L.some(x => x.foto) ? "kart" : "tablo" };
  const satir = x => `<tr><td class="ad"><a class="bag" href="#/stad/${x.no}">${esc(x.ad)}</a>${x.foto ? ` <small class="soluk" title="Fotoğraf">📷</small>` : ""}</td><td class="ad soluk">${esc(x.sehir)}</td>
    <td class="s" data-v="${x.kap || 0}">${x.kap ? sayiYaz(x.kap) : ""}</td><td class="soluk">${x.ilk.slice(0, 4)}–${x.son.slice(5) || x.son.slice(0, 4)}</td><td class="s" data-v="${x.mac}"><b>${sayiYaz(x.mac)}</b></td></tr>`;
  const kart = x => `<a class="stad-kart" href="#/stad/${x.no}">${x.foto ? `<img src="stadfoto/${x.no}/0k.jpg" alt="" loading="lazy" onerror="this.remove()">` : `<span class="sk-fotosuz" aria-hidden="true"></span>`}
    <span class="stk-ic"><b>${esc(x.ad)}</b><small>${[x.sehir, x.kap ? `${sayiYaz(x.kap)} kişilik` : "", `${sayiYaz(x.mac)} maç`].filter(Boolean).map(esc).join(" · ")}</small></span></a>`;
  icerik.innerHTML = `<div class="sayfa-bas"><div><h1>Stadyumlar</h1><p class="soluk">TFF maç sayfalarında adı geçen ${sayiYaz(L.length)} stadyum · ${sayiYaz(L.filter(x => x.kap).length)} tanesinin kapasitesi, ${sayiYaz(L.filter(x => x.foto).length)} tanesinin fotoğrafı TFF kaydında</p></div></div>
  <div class="filtre bolum"><input type="search" id="stadAra" placeholder="Stadyum ya da şehir ara" aria-label="Stadyum ya da şehir ara">
    <select id="stadSehir" aria-label="Şehir"><option value="">Bütün şehirler</option>${sehirler.map(x => `<option>${esc(x)}</option>`).join("")}</select>
    <div class="cipler gorunum" role="group" aria-label="Görünüm"><button type="button" class="cip" data-g="kart">Fotoğraflı kartlar</button><button type="button" class="cip" data-g="tablo">Tablo</button></div>
    <span class="soluk" id="stadSay" aria-live="polite"></span></div>
  <div id="stadGovde"></div>
  <p class="soluk not bolum">Kaynak: TFF maç ve stadyum sayfaları. Kapasite ve fotoğraflar yalnız TFF'de bugün kaydı duran stadyumlar için var; kart görünümü fotoğrafı olanları gösterir.</p>`;
  const ciz = () => {
    const n = norm(d.q);
    const l = L.filter(x => (!n || (" " + x._n).includes(" " + n) || x._n.includes(n)) && (!d.sehir || x.sehir === d.sehir));
    icerik.querySelectorAll("[data-g]").forEach(b => { b.classList.toggle("aktif", b.dataset.g === d.gor); b.setAttribute("aria-pressed", b.dataset.g === d.gor); });
    if (d.gor === "kart") { const k = l.filter(x => x.foto); $("#stadSay").textContent = `${sayiYaz(k.length)} fotoğraflı stadyum`;
      $("#stadGovde").innerHTML = k.length ? `<div class="stad-kartlar">${k.slice(0, 240).map(kart).join("")}</div>` : `<div class="bos">Fotoğraflı stadyum yok; tablo görünümüne geç.</div>`; return; }
    $("#stadSay").textContent = `${sayiYaz(l.length)} stadyum`;
    $("#stadGovde").innerHTML = `<div class="tablo-kap"><table class="tablo"><thead><tr><th class="ad">Stadyum</th><th class="ad">Şehir</th><th class="s" data-sira>Kapasite</th><th>Yıllar</th><th class="s" data-sira>Maç</th></tr></thead>
      <tbody>${l.slice(0, 300).map(satir).join("")}</tbody></table></div>${l.length > 300 ? `<p class="soluk">… ${sayiYaz(l.length - 300)} stadyum daha (aramayı ya da şehri daraltın)</p>` : ""}`;
    EK.siralanir($("#stadGovde table"));
  };
  $("#stadAra").addEventListener("input", e => { d.q = e.target.value; ciz(); });
  $("#stadSehir").addEventListener("change", e => { d.sehir = e.target.value; ciz(); });
  icerik.querySelector(".gorunum").addEventListener("click", e => { const b = e.target.closest("[data-g]"); if (b) { d.gor = b.dataset.g; ciz(); } });
  ciz();
}
// ---------------------------------------------------------------- hakem sayfası (data/tff/h: TFF maç sayfalarındaki hakem kadroları)
const HAKEM_ROL = ["Hakem", "1. Yardımcı Hakem", "2. Yardımcı Hakem", "Dördüncü Hakem", "VAR", "AVAR", "5. Hakem", "6. Hakem"];
const hakemBag = (ad, no) => no ? `<a class="bag" href="#/hakem/${no}">${esc(ad)}</a>` : esc(ad);
async function hakemSayfa(kisi) {
  icerik.innerHTML = `<div class="yukleniyor">Yükleniyor…</div>`;
  // erkek (data/tff/h) ve kadın (data/kadin/tff/h) maçları; aynı TFF kişi numarası
  const [E, W] = await Promise.all([`data/tff/h/${kisi % 200}.json`, `data/kadin/tff/h/${kisi % 200}.json`]
    .map(y => al(`${y}?s=${OZET.surum || ""}`).catch(() => ({ hakem: {} }))));
  const he = E.hakem[kisi], hw = W.hakem[kisi], h = he || hw;
  if (!h) { icerik.innerHTML = `<div class="bos">Hakem bulunamadı.</div>`; return; }
  document.title = `${h.ad} · Hakem · Türk Futbol Arşivi`;
  const satirlar = (x, kadin) => (x?.m || []).map(([id, tarih, sezon, yar, kademe, ev, dep, a, y, durum, rol, sari, kirmizi, evS, evK]) =>
    ({ id, tarih, sezon, yar, kademe, ev: kadin ? "k" + ev : ev, dep: kadin ? "k" + dep : dep, a, y, durum, kadin,
       rol: typeof rol === "number" ? HAKEM_ROL[rol] : rol, orta: rol === 0, sari: sari || 0, kirmizi: kirmizi || 0,
       evS: evS ?? null, evK: evK ?? null }));
  const M = [...satirlar(he, false), ...satirlar(hw, true)].sort((a, b) => (b.tarih || "").localeCompare(a.tarih || ""));
  const WK = W.kulup || {};
  const O = M.filter(m => m.orta);
  const say = (l, f) => l.filter(f).length;
  const yard = m => m.rol === "1. Yardımcı Hakem" || m.rol === "2. Yardımcı Hakem", var_ = m => m.rol === "VAR" || m.rol === "AVAR", dord = m => m.rol === "Dördüncü Hakem";
  const sarı = O.reduce((t, m) => t + m.sari, 0), kirm = O.reduce((t, m) => t + m.kirmizi, 0);
  const ilk = M.at(-1)?.sezon || "", son = M[0]?.sezon || "";
  const [dg, dyer] = h.d || [], [klasman, bolge] = h.kk || [];
  const dogumYaz = dg ? (["01-01", "07-01"].includes(dg.slice(5)) ? dg.slice(0, 4) : tarihYaz(dg)) : null;
  const yarAd = m => m.yar === "W" ? (/kad[ıi]n/i.test(m.kademe) ? m.kademe : `${m.kademe} (kadın)`) : tffYarAd(m.yar, m.kademe);
  const kAd = k => typeof k === "string" ? WK[k.slice(1)] || "?" : kulupAd(k);
  const kBag = k => typeof k === "string" ? `<a class="bag" href="#/kadin/kulup/${k.slice(1)}">${esc(kAd(k))}</a>` : kulupBag(k);
  const grupla = (l, f) => [...l.reduce((g, m) => { const k = f(m); return g.set(k, [...(g.get(k) || []), m]); }, new Map())];
  const evdeki = l => ({ e: say(l, m => m.a > m.y), b: say(l, m => m.a != null && m.a === m.y), d: say(l, m => m.a < m.y) });
  // sezon sezon: görevlerine göre maç sayısı, orta hakemlikte kart
  const sezonlar = grupla(M, m => m.sezon).sort((a, b) => b[0].localeCompare(a[0]));
  const sezSatir = ([sz, l]) => { const o = l.filter(m => m.orta);
    return `<tr><td><a class="bag" href="#/sezon/${sz}">${sz}</a></td><td class="ad soluk">${[...new Set([...l].sort((a, b) => (a.yar === "L" ? "L" + a.kademe : a.yar).localeCompare(b.yar === "L" ? "L" + b.kademe : b.yar)).map(yarAd))].join(", ")}</td>
      <td class="s"><b>${o.length || ""}</b></td><td class="s">${say(l, yard) || ""}</td><td class="s">${say(l, dord) || ""}</td><td class="s">${say(l, var_) || ""}</td>
      <td class="s">${o.reduce((t, m) => t + m.sari, 0) || ""}</td><td class="s">${o.reduce((t, m) => t + m.kirmizi, 0) || ""}</td></tr>`; };
  // yarışmaya göre (orta hakem): ev sahibi / beraberlik / deplasman, kart
  const yarlar = grupla(O, m => m.yar === "L" ? "L" + m.kademe : m.yar === "W" ? "W" + m.kademe : m.yar).sort((a, b) => a[0].localeCompare(b[0]));
  const yarSatir = (bas, l) => { const e = evdeki(l), s = l.reduce((t, m) => t + m.sari, 0), k = l.reduce((t, m) => t + m.kirmizi, 0);
    return `<tr><td class="ad">${bas}</td><td class="s"><b>${l.length}</b></td><td class="s">${e.e}</td><td class="s">${e.b}</td><td class="s">${e.d}</td>
      <td class="s">%${yuzde(e.e, l.length)}</td><td class="s">${s}</td><td class="s">${k}</td><td class="s">${l.length ? (s / l.length).toFixed(2) : "–"}</td></tr>`; };
  // kulüplere göre (orta hakem): o kulübün maçlarındaki sonuçları
  // kartlar taraf taraf: evS/evK ev sahibinin, gerisi deplasmanın (eski veride taraf yok: kart sütunları boş)
  const kul = [...O.reduce((g, m) => { const tr = m.evS != null;
    for (const [k, biz, onlar, s, kr] of [[m.ev, m.a, m.y, m.evS, m.evK], [m.dep, m.y, m.a, m.sari - m.evS, m.kirmizi - m.evK]]) {
      const x = g.get(k) || { O: 0, G: 0, B: 0, M: 0, S: 0, K: 0, KM: 0 };
      x.O++; if (biz != null) x[sonuc(biz, onlar)]++; if (tr) { x.S += s; x.K += kr; x.KM++; } g.set(k, x); } return g; }, new Map())].sort((a, b) => b[1].O - a[1].O || String(a[0]).localeCompare(String(b[0])));
  const kulSatir = ([k, x]) => `<tr><td class="ad">${kBag(k)}</td><td class="s"><b>${x.O}</b></td><td class="s">${x.G}</td><td class="s">${x.B}</td><td class="s">${x.M}</td>
    <td class="gbm-hucre"><span class="rm-cubuk" title="${x.G} G, ${x.B} B, ${x.M} M"><i class="g" style="width:${yuzde(x.G, x.O)}%"></i><i class="b" style="width:${yuzde(x.B, x.O)}%"></i><i class="m" style="width:${yuzde(x.M, x.O)}%"></i></span></td><td class="s" data-v="${x.O ? x.G / x.O : 0}">%${yuzde(x.G, x.O)}</td>
    ${kartVar ? `<td class="s">${x.KM ? x.S : ""}</td><td class="s">${x.KM ? x.K || "" : ""}</td><td class="s" data-v="${x.KM ? x.S / x.KM : -1}">${x.KM ? (x.S / x.KM).toFixed(2) : "–"}</td>` : ""}</tr>`;
  const kartVar = O.some(m => m.evS != null);
  const kb = id => typeof id === "string" ? kBag(id) : id != null && KULUP.has(id) ? `<a class="bag" href="#/kulup/${id}">${esc(kulupAd(id))}</a>` : `<span>${esc(kulupAd(id))}</span>`;
  const lg = id => typeof id === "string" ? "" : logoImg(id, "logo-k", kulupAd(id));
  const macSatir = m => { const skor = m.a == null ? "–" : `${m.a} - ${m.y}${m.durum === "Hük." ? ` <small class="soluk">(H)</small>` : ""}`;
    return `<div class="tabela" title="${esc(yarAd(m))}${m.orta ? "" : " · " + esc(m.rol)}"><span class="tarih">${tarihYaz(m.tarih)}</span>
      <span class="ev">${lg(m.ev)}${kb(m.ev)}</span>
      ${m.kadin ? `<a class="skor bagli" href="#/kadin/mac/${m.id}" title="Maç ayrıntısı">${skor}</a>` : detayVar(m.id) ? `<a class="skor bagli" href="#/mac/${m.id}" title="Maç ayrıntısı">${skor}</a>` : `<b class="skor">${skor}</b>`}
      <span class="dep">${kb(m.dep)}${lg(m.dep)}</span></div>`; };
  const macListe = (l, n) => `<div class="tabelalar">${l.slice(0, n).map(macSatir).join("")}</div>
    ${l.length > n ? `<details class="donus-hepsi"><summary>${l.length - n} maç daha</summary><div class="tabelalar">${l.slice(n).map(macSatir).join("")}</div></details>` : ""}`;
  const diger = M.filter(m => !m.orta);
  icerik.innerHTML = `
  <div class="sayfa-bas"><div><h1>${esc(h.ad)}</h1>
    <p class="soluk">Hakem · ${ilk.slice(0, 4)}–${son.slice(5) || son.slice(0, 4)}${klasman ? ` · ${esc(klasman)}` : ""}${bolge ? ` · ${esc(bolge)}` : ""}</p>
    ${dogumYaz || dyer ? `<p class="soluk">Doğum: ${[dogumYaz, dyer ? esc(okunurYer(dyer)) : ""].filter(Boolean).join(", ")}</p>` : ""}</div></div>
  <div class="kart bolum"><div class="ozet-sat">
    <div><b>${sayiYaz(O.length)}</b><span>Orta hakem</span></div><div><b>${sayiYaz(say(M, yard))}</b><span>Yardımcı hakem</span></div>
    <div><b>${sayiYaz(say(M, dord))}</b><span>Dördüncü hakem</span></div>${say(M, var_) ? `<div><b>${say(M, var_)}</b><span>VAR / AVAR</span></div>` : ""}
    ${O.length ? `<div><b>${sayiYaz(sarı)}</b><span>Sarı kart</span></div><div><b>${kirm}</b><span>Kırmızı kart</span></div>
      <div><b>${(sarı / O.length).toFixed(2)}</b><span>Maç başı sarı</span></div>` : ""}</div></div>
  <div class="kart bolum kariyer-kart" id="hakemSerit"></div>
  ${O.length ? `<h2 class="bolum">Orta hakem olarak</h2>
  <div class="tablo-kap"><table class="tablo"><thead><tr><th class="ad">Yarışma</th><th class="s">Maç</th><th class="s" title="Ev sahibi kazandı">Ev</th><th class="s" title="Beraberlik">B</th>
    <th class="s" title="Deplasman kazandı">Dep.</th><th class="s" title="Ev sahibinin kazandığı maçların oranı">Ev %</th><th class="s">Sarı</th><th class="s" title="Kırmızı kart (ikinci sarıdan dahil)">Kırm.</th><th class="s">Sarı / maç</th></tr></thead>
    <tbody>${yarlar.map(([, l]) => yarSatir(esc(yarAd(l[0])), l)).join("")}${yarlar.length > 1 ? yarSatir("<b>Toplam</b>", O).replace("<tr>", '<tr class="toplam">') : ""}</tbody></table></div>
  <h3 class="bolum">Kulüplere göre <small class="soluk" style="font-weight:400">— yönettiği maçlarda kulübün sonuçları${kartVar ? " ve kulübe gösterdiği kartlar" : ""}</small></h3>
  <div class="tablo-kap"><table class="tablo hakem-kulup"><thead><tr><th class="ad">Kulüp</th><th class="s" data-sira>Maç</th><th class="s" data-sira>G</th><th class="s" data-sira>B</th><th class="s" data-sira>M</th><th class="gbm-hucre"><span class="gorunmez">Galibiyet, beraberlik, mağlubiyet oranı</span></th><th class="s" data-sira>G%</th>${kartVar ? `<th class="s" data-sira title="Bu kulübün oyuncularına gösterdiği sarı kart">Sarı</th><th class="s" data-sira title="Kırmızı kart (ikinci sarıdan dahil)">Kırm.</th><th class="s" data-sira title="Maç başına bu kulübe gösterdiği sarı kart">Sarı / maç</th>` : ""}</tr></thead>
    <tbody>${kul.map((x, i) => kulSatir(x).replace("<tr>", i >= 12 ? '<tr class="fazla-kulup" hidden>' : "<tr>")).join("")}</tbody></table></div>
  ${kul.length > 12 ? `<button type="button" class="dugme daha" id="hkTum">${kul.length - 12} kulüp daha göster</button>` : ""}` : ""}
  <h2 class="bolum">Sezon sezon</h2>
  <div class="tablo-kap"><table class="tablo"><thead><tr><th>Sezon</th><th class="ad">Yarışma</th><th class="s">Orta hakem</th><th class="s">Yardımcı</th><th class="s" title="Dördüncü hakem">4. hakem</th>
    <th class="s">VAR</th><th class="s" title="Orta hakem olduğu maçlarda">Sarı</th><th class="s" title="Orta hakem olduğu maçlarda">Kırm.</th></tr></thead>
    <tbody>${sezonlar.map(sezSatir).join("")}</tbody></table></div>
  ${O.length ? `<h2 class="bolum">Yönettiği maçlar</h2>${macListe(O, 20)}` : ""}
  ${diger.length ? `<h2 class="bolum">Diğer görevleri <small class="soluk" style="font-weight:400;font-size:14px">— yardımcı, dördüncü hakem, VAR</small></h2>${macListe(diger, 10)}` : ""}
  <p class="soluk not bolum">Kaynak: TFF maç sayfaları (profesyonel ligler 1990-91'den, Profesyonelliğe Geçiş Ligi, Türkiye Kupası, kadın ligleri) ve
    <a class="bag" href="https://www.tff.org/Default.aspx?pageId=72&hakemId=${kisi}" target="_blank" rel="noopener">TFF hakem sayfası</a> (klasman ve bölge bugünkü kayıttır).
    Kartlar TFF maç sayfasında yazanlardır; ikinci sarıdan kırmızı, kırmızı olarak sayıldı.</p>`;
  EK.hakemGrafik($("#hakemSerit"), M);
  const ht = icerik.querySelector(".hakem-kulup"); if (ht) EK.siralanir(ht);
  $("#hkTum")?.addEventListener("click", e => { icerik.querySelectorAll(".fazla-kulup").forEach(tr => tr.hidden = false); e.target.remove(); });
}
function lisansHtml(h) {
  if (!h || !h.length) return "";
  const satir = r => {
    const [t, k, tur, b, s, yd] = r;
    const sz = b || s ? `${b ? tarihYaz(b) : "…"} – ${s ? tarihYaz(s) : "…"}` : "";
    return `<tr><td>${t ? tarihYaz(t) : "–"}</td><td class="ad">${typeof k === "number" ? kulupBag(k) : esc(k || "")}</td>
      <td class="ad">${esc(typeof tur === "number" ? HAREKET_TUR[tur] : tur)}${yd ? ` <small class="soluk">· yurt dışına çıkış ${tarihYaz(yd)}</small>` : ""}</td><td class="soluk">${sz}</td></tr>`;
  };
  const l = [...h].reverse();   // en yeni üstte
  return `<h2 class="bolum">Lisans hareketleri <small class="soluk" style="font-weight:400;font-size:14px">— TFF kayıtları, her sezon yenilenen vizeler hariç</small></h2>
  <div class="tablo-kap"><table class="tablo"><thead><tr><th>Tarih</th><th class="ad">Kulüp</th><th class="ad">İşlem</th><th>Sözleşme</th></tr></thead>
  <tbody>${l.slice(0, 15).map(satir).join("")}</tbody></table></div>
  ${l.length > 15 ? `<details class="donus-hepsi"><summary>${l.length - 15} kayıt daha</summary><div class="tablo-kap"><table class="tablo"><tbody>${l.slice(15).map(satir).join("")}</tbody></table></div></details>` : ""}`;
}
// TFF kişi sayfalarındaki uyruk kodu -> Türkçe ülke adı (yabancı golcüler listesi)
const TFF_ULKE = Object.fromEntries(("BRA Brezilya|FRA Fransa|NGR Nijerya|GHA Gana|POR Portekiz|CMR Kamerun|CIV Fildişi Sahili|NED Hollanda|AZE Azerbaycan|SEN Senegal|SRB Sırbistan|ROM Romanya|GEO Gürcistan|BIH Bosna-Hersek|GER Almanya|CRO Hırvatistan|MLI Mali|GBR Birleşik Krallık|POL Polonya|BEL Belçika|ITA İtalya|ESP İspanya|BUL Bulgaristan|YUG Yugoslavya|SWE İsveç|USA ABD|CZE Çekya|COL Kolombiya|ARG Arjantin|ARJ Arjantin|UKR Ukrayna|IRI İran|MAK Kuzey Makedonya|ALB Arnavutluk|CGO Kongo|RUS Rusya|SVK Slovakya|GRE Yunanistan|SLO Slovenya|NOR Norveç|EGY Mısır|EGP Mısır|TUN Tunus|HUN Macaristan|SUI İsviçre|RSA Güney Afrika|GUI Gine|GIN Gine|DEN Danimarka|MOR Fas|RKS Kosova|CAN Kanada|AUT Avusturya|ALG Cezayir|GAB Gabon|BUR Burkina Faso|BLR Belarus|KGZ Kırgızistan|UZB Özbekistan|URU Uruguay|KAZ Kazakistan|SCG Sırbistan-Karadağ|PAR Paraguay|SLE Sierra Leone|GAM Gambiya|CHI Şili|ZAM Zambiya|FIN Finlandiya|AUS Avustralya|VEN Venezuela|MNE Karadağ|ISR İsrail|LTU Litvanya|ANG Angola|ZAI Kongo DC|UGA Uganda|PER Peru|ISL İzlanda|LBR Liberya|KEN Kenya|ECU Ekvador|TRI Trinidad ve Tobago|PRK Kuzey Kore|NIR Kuzey İrlanda|BEN Benin|ZIM Zimbabve|TOG Togo|TKM Türkmenistan|TAN Tanzanya|SYR Suriye|MEX Meksika|JPN Japonya|FIJ Fiji|MLD Moldova|HON Honduras|HAI Haiti|CRC Kosta Rika|NZL Yeni Zelanda|JOR Ürdün|JAM Jamaika|IRQ Irak|IRL İrlanda|CS Çekoslovakya|CPV Yeşil Burun Adaları|CHA Çad|GNB Gine-Bissau|BDI Burundi|PNG Papua Yeni Gine|CHN Çin|TJK Tacikistan|RWA Ruanda|PAN Panama|MOZ Mozambik|LAT Letonya|BOL Bolivya|SCO İskoçya|NIG Nijer|NAM Namibya|MTN Moritanya|LUX Lüksemburg|LIB Lübnan|LBA Libya|KOR Güney Kore|GEQ Ekvator Ginesi|EQG Ekvator Ginesi|EST Estonya|ESA El Salvador|BOT Botsvana|UAE Birleşik Arap Emirlikleri|SUR Surinam|SUD Sudan|SOM Somali|SEY Seyşeller|PAK Pakistan|NCA Nikaragua|MLT Malta|MAW Malavi|MAD Madagaskar|KSA Suudi Arabistan|INA Endonezya|FRO Faroe Adaları|ETH Etiyopya|CYP Kıbrıs|CAF Orta Afrika Cumhuriyeti|BRN Bahreyn|BIZ Belize|BAR Barbados|ARM Ermenistan")
  .split("|").map(x => [x.slice(0, x.indexOf(" ")), x.slice(x.indexOf(" ") + 1)]));
// ---------------------------------------------------------------- oyuncunun maçları (tff/om): sayılara tıklayınca açılan liste
// tff/om/<kisi%500>.json {kisi: {kulüp: [[maç no farkı, giriş (0 = ilk 11), çıkış (0 = bitirdi), gol, pen, sarı, kırmızı], ...]}}
const OY_MAC = new Map();
function oyMacAl(kisi) {
  if (!OY_MAC.has(kisi)) OY_MAC.set(kisi, al(`${V}tff/om/${kisi % 500}.json?s=${OZET.surum || ""}`).then(d => {
    const out = {};
    for (const [kid, l] of Object.entries(d.oyuncu[kisi] || {})) {
      let f = 0;
      out[kid] = l.map(e => { f += e[0]; return { id: f, giris: e.length > 1 ? e[1] : 0, cikis: e[2] || 0, gol: e[3] || 0, pen: e[4] || 0, sari: e[5] || 0, kirmizi: e[6] || 0 }; });
    }
    return out;
  }).catch(() => ({})));
  return OY_MAC.get(kisi);
}
// süz: {kulup, sezon, yar, kademe, gol: yalnız gol attığı maçlar}; kulüp maç dosyalarından tarih, rakip ve skor
async function oyMacHtml(kisi, suz = {}) {
  const OM = await oyMacAl(kisi);
  const kids = Object.keys(OM).filter(k => suz.kulup == null || +k === +suz.kulup);
  const ms = [];
  for (const kid of kids) {
    let kd;
    try { kd = await al(`${V}kulup/${kid}.json?s=${OZET.surum || ""}`); } catch { continue; }
    const idx = new Map(kd.maclar.map(r => [r[0], r]));
    for (const x of OM[kid]) {
      const r = idx.get(x.id);
      if (!r) continue;
      const [id, tarih, sezon, yar, lig, kademe, grup, , saha, takim, rakipId, rakip, a, y, pa, py, durum] = r;
      if (suz.sezon && sezon !== suz.sezon) continue;
      if (suz.yar && (yar !== suz.yar || (yar === "L" && suz.kademe != null && (kademe || 0) !== +suz.kademe))) continue;
      if (suz.gol && !x.gol) continue;
      const dk = Math.max(0, Math.min(x.cikis || 90, 90) - Math.min(x.giris || 0, 90));
      ms.push({ ...x, dk, tarih, sezon, yar, lig, kademe: kademe || 0, tur: grup, saha, kulup: +kid, takim: KULUP.has(+kid) ? kulupAd(+kid) : takim,
        rakipId, rakip: rakipId != null && KULUP.has(rakipId) ? kulupAd(rakipId) : rakip, a, y, pa, py, durum, s: sonuc(a, y) });
    }
  }
  if (!ms.length) return `<p class="soluk">Maç listesi bulunamadı.</p>`;
  ms.sort((a, b) => (b.tarih || "").localeCompare(a.tarih || ""));
  // lig ve kupa ayrı: yarışma (ligde kademe) başına bölüm, başlıkta maç, gol ve dakika toplamı
  const sira = k => k[0] === "L" ? "0" + k : ({ T: "1", K: "2", O: "3" }[k] || "4") + k;   // önce lig (kademe sırasıyla), sonra kupalar
  const gr = [...ms.reduce((m, x) => { const k = x.yar === "L" ? "L" + x.kademe : x.yar; return m.set(k, [...(m.get(k) || []), x]); }, new Map())]
    .sort((a, b) => sira(a[0]).localeCompare(sira(b[0])));
  const katki = m => [m.giris === 0 ? "İlk 11" : m.giris == null ? "Oyuna girdi" : `Oyuna girdi: ${m.giris}'`, m.cikis ? `Çıktı: ${m.cikis}'` : "",
    `${m.dk} dk`, m.gol ? "⚽".repeat(m.gol) + (m.pen ? ` <small>(${m.pen === m.gol ? "" : m.pen + " "}pen.)</small>` : "") : "", m.sari ? "🟨" : "", m.kirmizi ? "🟥" : ""].filter(Boolean).join(" · ");
  return gr.map(([, l]) => `<div class="oy-mac-grup"><h4>${esc(tffYarAd(l[0].yar, l[0].kademe))}
      <small class="soluk">${l.length} maç · ${l.reduce((t, m) => t + m.gol, 0)} gol · ${sayiYaz(l.reduce((t, m) => t + m.dk, 0))} dk</small></h4>
    <div class="tabelalar">${l.map(m => `${tabelaSatir(m, true)}<div class="katki">${katki(m)}</div>`).join("")}</div></div>`).join("");
}
// tablo satırı ya da liste öğesinin altında aç/kapa (düğmenin data-oy: kisi|kulüp|sezon|yarışma|kademe|gol)
async function oyMacAc(b) {
  const [kisi, kulup, sezon, yar, kademe, gol] = b.dataset.oy.split("|");
  const tr = b.closest("tr"), li = tr ? null : b.closest("li");
  const sonraki = (tr || li).nextElementSibling;
  if (sonraki?.classList.contains("oy-mac-ac")) {
    const ayni = sonraki.dataset.oy === b.dataset.oy;
    sonraki.remove(); b.closest("table, ol")?.querySelectorAll(".sayi-bag.acik").forEach(x => x.classList.remove("acik"));
    if (ayni) return;
  }
  b.closest("table, ol")?.querySelectorAll(".sayi-bag.acik").forEach(x => x.classList.remove("acik"));
  b.classList.add("acik");
  const kap = document.createElement(tr ? "tr" : "li");
  kap.className = "oy-mac-ac"; kap.dataset.oy = b.dataset.oy;
  kap.innerHTML = tr ? `<td colspan="${tr.children.length}"><div class="oy-mac-ic yukleniyor">Yükleniyor…</div></td>` : `<div class="oy-mac-ic yukleniyor">Yükleniyor…</div>`;
  (tr || li).after(kap);
  const ic = kap.querySelector(".oy-mac-ic");
  ic.innerHTML = await oyMacHtml(+kisi, { kulup: kulup || null, sezon: sezon || null, yar: yar || null, kademe: kademe === "" ? null : kademe, gol: gol === "1" });
  ic.classList.remove("yukleniyor");
}
// sayıyı tıklanır düğmeye çevir (0 ya da boşsa düz)
const sayiBag = (n, kisi, suz, baslik, goster = n) => n ? `<button type="button" class="sayi-bag" title="${baslik}" data-oy="${[kisi, suz.kulup ?? "", suz.sezon ?? "", suz.yar ?? "", suz.kademe ?? "", suz.gol ? 1 : ""].join("|")}">${goster}</button>` : (goster || "");
document.addEventListener("click", e => { const b = e.target.closest(".sayi-bag"); if (b) { e.preventDefault(); oyMacAc(b); } });

async function tffOyuncuSayfa(kisi) {
  icerik.innerHTML = `<div class="yukleniyor">Yükleniyor…</div>`;
  const d = await al(`${V}tff/o/${kisi % 500}.json?s=${OZET.surum || ""}`), p = d.oyuncu[kisi];
  if (p?.bk) { location.replace(`#/${K}oyuncu/k${p.bk}`); return; }   // TFF'nin aynı kişiye verdiği ikinci numara
  if (!p) {   // kulüp kaydı yok (ör. yalnız yurt dışında oynamış milli futbolcu): yalnız milli takım bölümü
    icerik.innerHTML = `<div id="milliOyuncu"></div>`;
    if (typeof milliOyuncu === "function" && await milliOyuncu($("#milliOyuncu"), kisi, true)) return;
    icerik.innerHTML = `<div class="bos">Oyuncu bulunamadı.</div>`; return;
  }
  document.title = `${p.ad} · Türk Futbol Arşivi`;
  const S = p.s.map(r => ({ sezon: r[0], kulup: r[1], yar: r[2], kademe: r[3], mac: r[4], ilk: r[5], gol: r[6], pen: r[7], kk: r[8], sari: r[9], kirmizi: r[10], dk: r[11], kmac: r[13] || 0, gy: r[14] || 0, yenen: r[15] || 0 }))
    .filter(r => r.mac);
  if (!S.length) {   // hiç oyuna girmemiş: yalnız yedek kulübesinde oturduğu maçlar
    const Y = [...p.s.reduce((m, r) => { const k = `${r[0]}|${r[1]}`; return m.set(k, (m.get(k) || 0) + (r[12] || 0)); }, new Map())].filter(x => x[1]).sort((a, b) => b[0].localeCompare(a[0]));
    icerik.innerHTML = `<div class="sayfa-bas"><div><h1>${esc(p.ad)}</h1></div></div>
      <p class="bolum">Kayıtlı maçlarda hiç oyuna girmedi; ${sayiYaz(Y.reduce((t, x) => t + x[1], 0))} maçta yedek kulübesindeydi.</p>
      <div class="tablo-kap bolum"><table class="tablo"><thead><tr><th>Sezon</th><th class="ad">Kulüp</th><th class="s">Yedek kulübesi</th></tr></thead><tbody>
      ${Y.map(([k, n]) => { const [sz, kid] = k.split("|"); return `<tr><td><a class="bag" href="#/${K}sezon/${sz}">${sz}</a></td><td class="ad">${kulupBag(+kid)}</td><td class="s">${n}</td></tr>`; }).join("")}</tbody></table></div>
      <p class="soluk not">Kaynak: <a class="bag" href="https://www.tff.org/Default.aspx?pageId=30&kisiId=${kisi}" target="_blank" rel="noopener">TFF</a> maç sayfaları.</p>`;
    return;
  }
  const topla = l => l.reduce((t, r) => { for (const k of ["mac", "ilk", "gol", "pen", "kk", "sari", "kirmizi", "dk", "kmac", "gy", "yenen"]) t[k] += r[k]; return t; },
    { mac: 0, ilk: 0, gol: 0, pen: 0, kk: 0, sari: 0, kirmizi: 0, dk: 0, kmac: 0, gy: 0, yenen: 0 });
  const T = topla(S);
  const kaleci = T.kmac > 0 && T.kmac >= T.ilk / 2;   // ilk 11'de çoğunlukla kaleci olarak başlamış
  const grupla = (l, f) => [...l.reduce((m, r) => { const k = f(r); return m.set(k, [...(m.get(k) || []), r]); }, new Map())];
  const ilk = S.reduce((a, r) => a < r.sezon ? a : r.sezon, "9999"), son = S.reduce((a, r) => a > r.sezon ? a : r.sezon, "");
  // kaleci: oyuncu ve kaleci istatistikleri iki ayrı görünüm (aynı tablolarda; .oo yalnız oyuncu, .ko yalnız kaleci sütunu)
  const oo = kaleci ? ' oo' : '', ko = ' ko';
  // suz verilirse maç ve gol sayısı tıklanır: o maçların listesi satırın altında açılır (oyMacAc)
  const hucre = (t, suz) => `<td class="s">${suz ? sayiBag(t.mac, kisi, suz, "Maçları göster") : t.mac}</td><td class="s${oo}">${t.ilk}</td><td class="s${oo}"><b>${suz ? sayiBag(t.gol, kisi, { ...suz, gol: 1 }, "Gol attığı maçları göster") : t.gol || ""}</b></td><td class="s${oo}">${t.pen || ""}</td>
    <td class="s${oo}">${t.sari || ""}</td><td class="s${oo}">${t.kirmizi || ""}</td><td class="s${oo}">${t.dk ? sayiYaz(t.dk) : ""}</td>
    ${kaleci ? `<td class="s${ko}">${t.kmac || ""}</td><td class="s${ko}"><b>${t.gy || ""}</b></td><td class="s${ko}">${t.kmac ? yuzde(t.gy, t.kmac) : ""}</td><td class="s${ko}">${t.kmac ? t.yenen : ""}</td><td class="s${ko}">${t.kmac ? (t.yenen / t.kmac).toFixed(2) : ""}</td>` : ""}`;
  const bas = ek => `<thead><tr>${ek.map((x, i) => `<th${i ? ' class="ad"' : ""}>${x}</th>`).join("")}<th class="s">Maç</th><th class="s${oo}" title="İlk 11'de başladığı maç">İlk 11</th>
    <th class="s${oo}">Gol</th><th class="s${oo}" title="Penaltıdan gol">Pen.</th><th class="s${oo}" title="Sarı kart">Sarı</th><th class="s${oo}" title="Kırmızı kart (ikinci sarıdan dahil)">Kırm.</th><th class="s${oo}" title="Yaklaşık oynanan dakika">Dakika</th>
    ${kaleci ? `<th class="s${ko}" title="İlk 11'de kaleci olarak başladığı maç">Kalede</th><th class="s${ko}" title="Kaleci olarak ilk 11'de başladığı ve takımının gol yemediği maçlar">Gol yemeden</th><th class="s${ko}" title="Kalede başladığı maçların yüzde kaçında gol yemedi">Oran (%)</th>
    <th class="s${ko}" title="Kalede başladığı maçlarda takımının yediği gol">Yenen gol</th><th class="s${ko}" title="Kalede başladığı maçlarda maç başına yenen gol">Maç başı</th>` : ""}</tr></thead>`;
  const yarlar = grupla(S, r => r.yar === "L" ? "L" + r.kademe : r.yar).sort((a, b) => a[0].localeCompare(b[0]));
  const kulupler = grupla(S, r => r.kulup).sort((a, b) => topla(b[1]).mac - topla(a[1]).mac);
  const sezonlar = grupla(S, r => `${r.sezon}|${r.kulup}`).sort((a, b) => b[0].localeCompare(a[0]));
  const B = BOLUM === "erkek" ? await oyuncuBagAl() : {};
  const uNo = Object.keys(B).find(u => B[u] === kisi) || null;
  // aynı kişinin teknik direktörlük kaydı (teknik.json oyuncu: anahtar -> TFF oyuncu no)
  const TJ = BOLUM === "erkek" ? await al(`data/teknik.json?s=${OZET.surum || ""}`).catch(() => ({})) : {};
  const tdKs = Object.keys(TJ.oyuncu || {}).filter(k => TJ.oyuncu[k] === kisi), tdK = tdKs[0] || null;   // aynı kişinin birden çok kaydı olabilir (UEFA + TFF)
  const tdArg = tdK ? (tdK.startsWith("a") ? tdK : tdK.slice(1)) : null;
  // kadın bölümü: Avrupa maçları (kadin/avrupa_oyuncu.json; UEFA kadrolarından TFF oyuncusuyla eşlenen)
  const AV = BOLUM === "kadin" ? await al(`${V}avrupa_oyuncu.json?s=${OZET.surum || ""}`).catch(() => null) : null;
  const kAv = AV?.oyuncu?.[kisi] || null;
  const [dg, dyer, uyruk] = p.d || [];
  const dogumYaz = dg ? (["01-01", "07-01"].includes(dg.slice(5)) ? dg.slice(0, 4) : tarihYaz(dg)) : null;
  icerik.innerHTML = `
  <div class="sayfa-bas"><div><h1>${esc(p.ad)}</h1>${p.tam ? `<p class="soluk">Tam adı: ${esc(p.tam)}</p>` : ""}
    <p class="soluk">${ilk.slice(0, 4)}–${son.slice(5) || son.slice(0, 4)} · ${kulupler.map(([k]) => kulupBag(k)).join(", ")}</p>
    ${dogumYaz || dyer || uyruk ? `<p class="soluk">${[dogumYaz ? `Doğum: ${dogumYaz}${dyer ? `, ${esc(okunurYer(dyer, uyruk && uyruk !== "TC"))}` : ""}` : dyer ? `Doğum yeri: ${esc(okunurYer(dyer, uyruk && uyruk !== "TC"))}` : "", uyruk && uyruk !== "TC" ? `Uyruk: ${esc(uyruk)}` : ""].filter(Boolean).join(" · ")}</p>` : ""}</div></div>
  ${uNo || tdK || kAv ? `<nav class="sekmeler bolum" id="oySekme"><a href="#" data-k="lk" class="aktif">Lig ve kupa <small class="soluk">${sayiYaz(T.mac)} maç</small></a>
    <a href="#" data-k="av">Avrupa <small class="soluk" id="avSay"></small></a><a href="#" data-k="td" hidden>Teknik direktör <small class="soluk" id="tdSay"></small></a></nav>` : ""}
  <div id="sk-lk"${kaleci ? ' class="kv-k"' : ""}>
  <div class="kart bolum"><div class="ozet-sat">
    <div><b>${sayiYaz(T.mac)}</b><span>Maç</span></div><div><b>${sayiYaz(T.ilk)}</b><span>İlk 11</span></div><div><b>${T.gol}</b><span>Gol</span></div>
    <div><b>${T.pen}</b><span>Penaltı golü</span></div><div><b>${T.sari}</b><span>Sarı kart</span></div><div><b>${T.kirmizi}</b><span>Kırmızı kart</span></div>
    ${kaleci ? `<div><b>${T.gy}</b><span>Gol yemeden</span></div><div><b>%${yuzde(T.gy, T.kmac)}</b><span>Gol yemeden oranı</span></div>
      <div><b>${(T.yenen / T.kmac).toFixed(2)}</b><span>Maç başı yenen gol</span></div>`
      : `<div><b>${T.mac ? (T.gol / T.mac).toFixed(2) : "–"}</b><span>Maç başı gol</span></div>`}</div></div>
  <div class="kart bolum kariyer-kart" id="kariyerKart"></div>
  ${kaleci ? `<div class="cipler gorunum bolum" role="group" aria-label="Tablolarda gösterilen istatistikler"><button type="button" class="cip aktif" data-g="k" aria-pressed="true">Kaleci istatistikleri</button><button type="button" class="cip" data-g="o" aria-pressed="false">Oyuncu istatistikleri</button></div>` : ""}
  <div class="tablo-kap${kaleci ? "" : " bolum"}"><table class="tablo">${bas(["Yarışma"])}<tbody>${yarlar.map(([k, l]) => `<tr><td class="ad">${esc(tffYarAd(l[0].yar, l[0].kademe))}</td>${hucre(topla(l), { yar: l[0].yar, kademe: l[0].yar === "L" ? l[0].kademe : "" })}</tr>`).join("")}
      ${yarlar.length > 1 ? `<tr class="toplam"><td class="ad"><b>Toplam</b></td>${hucre(T, {})}</tr>` : ""}</tbody></table></div>
  <div class="tablo-kap bolum"><table class="tablo">${bas(["Kulüp"])}<tbody>${kulupler.map(([k, l]) => `<tr><td class="ad">${kulupBag(k)}</td>${hucre(topla(l), { kulup: k })}</tr>`).join("")}</tbody></table></div>
  <h2 class="bolum">Sezon sezon</h2>
  <div class="tablo-kap"><table class="tablo">${bas(["Sezon", "Kulüp", "Yarışma"])}<tbody>${sezonlar.map(([k, l]) => {
    const [sz, kid] = k.split("|");
    return `<tr><td><a class="bag" href="#/${K}sezon/${sz}">${sz}</a></td><td class="ad">${kulupBag(+kid)}</td><td class="ad soluk">${[...new Set(l.map(r => tffYarAd(r.yar, r.kademe)))].join(", ")}</td>${hucre(topla(l), { kulup: kid, sezon: sz })}</tr>`;
  }).join("")}</tbody></table></div>
  ${lisansHtml(p.h)}
  <p class="soluk not">Kaynak: <a class="bag" href="https://www.tff.org/Default.aspx?pageId=30&kisiId=${kisi}" target="_blank" rel="noopener">TFF</a> ${BOLUM === "kadin" ? "maç sayfaları (kadın ligleri, 2008-09'dan bugüne)." : `maç sayfaları (lig 1990-91'den, gol dakikaları 1991-92'den; Türkiye Kupası 1990-2007)${MK_NOT()}.`}
    Ligler bugünkü adlarıyla gösteriliyor (1. kademe: ${esc(KADEME_AD[1])}, 2. kademe: ${esc(KADEME_AD[2])}…). Dakika, oyuna giriş-çıkış ve kırmızı kart dakikalarından hesaplanan yaklaşık süredir; uzatmalar sayılmaz.
    ${kaleci ? "Kaleci istatistikleri ilk 11'de kaleci olarak başladığı maçlardan (TFF kadroyu kaleciyle başlatıyor); oyundan çıktığı maçlarda da bütün maçın skoru sayılır, hükmen maçlar hariç." : ""}
    ${BOLUM === "erkek" ? `${uNo ? "Avrupa maçları UEFA'dan (Avrupa sekmesi)." : "Avrupa maçı kaydı bu oyuncuyla eşlenmedi."} ${OZET?.mk_kadro ? `Süper Lig'de ${OZET.mk_kadro.slice(0, 4)} öncesi` : "1990 öncesi"} maçlar henüz bu sayfada yok.` : ""}</p>
  </div>
  <div id="sk-av" hidden></div><div id="sk-td" hidden></div>
  <div id="milliOyuncu"></div>`;
  EK.kariyer($("#kariyerKart"), S, kaleci, p.h);
  icerik.querySelectorAll(".gorunum .cip").forEach(b => b.addEventListener("click", () => {
    icerik.querySelectorAll(".gorunum .cip").forEach(x => { x.classList.toggle("aktif", x === b); x.setAttribute("aria-pressed", x === b); });
    $("#sk-lk").className = b.dataset.g === "k" ? "kv-k" : "kv-o";
  }));
  if (kAv) {
    $("#sk-av").innerHTML = kadinAvrupaHtml(kAv, AV.mac);
    $("#avSay").textContent = `${kAv.length} maç`;
  }
  if (uNo || tdK || kAv) {
    const n = uNo || tdK ? await oyuncuSayfa(uNo, tdArg, { oy: $("#sk-av"), td: $("#sk-td"), tdK: tdKs }) : null;
    if (n) {
      $("#avSay").textContent = `${n.oy} maç`;
      if (n.td) { const a = $('#oySekme a[data-k="td"]'); a.hidden = false; $("#tdSay").textContent = `${n.td} maç`; }
      if (!n.oy) $('#oySekme a[data-k="av"]').hidden = true;
    }
    icerik.querySelectorAll("#oySekme a").forEach(a => a.addEventListener("click", e => {
      e.preventDefault();
      icerik.querySelectorAll("#oySekme a").forEach(x => x.classList.toggle("aktif", x === a));
      for (const k of ["lk", "av", "td"]) $("#sk-" + k).hidden = a.dataset.k !== k;
    }));
  }
  if (typeof milliOyuncu === "function") {   // milli takım kaydı birleşmiş ikinci numarada olabilir
    for (const k of [kisi, ...(p.es || [])]) if (await milliOyuncu($("#milliOyuncu"), k, false)) break;
  }
}

// kulüp rekorları sekmesi: oyuncu rekorları (TFF maç sayfaları; filtreden bağımsız)
async function tffOyuncuRekorlari(kap, kid) {
  if (!kap) return;
  let d;
  try { d = await al(`${V}tff/kulup/${kid}.json?s=${OZET.surum || ""}`); } catch { return; }
  if (!d.lig_mac) return;
  const oy = (k, a) => `<a class="bag" href="#/${K}oyuncu/${String(k).startsWith("u") ? k : "k" + k}">${esc(a)}</a>`;   // u…: UEFA oyuncusu (TFF ile eşlenmemiş)
  const sira = (l, f) => { let r = 0, onc; return l.map((x, i) => { const v = f(x); if (v !== onc) { r = i + 1; onc = v; } return [r, x]; }); };
  // suz(x): sayı tıklanınca açılacak maç listesinin süzgeci (oyMacAc; UEFA'dan eşlenmemiş u… oyuncularda yok)
  const kart = (baslik, aciklama, l, deger, alt, suz) => `<div class="kart rekor-kart"><h3>${baslik}</h3>${aciklama ? `<p class="soluk aciklama">${aciklama}</p>` : ""}
    ${l.length ? `<ol class="sirali">${sira(l, deger).slice(0, l.length > 12 ? 10 : 12).map(([r, x]) => `<li><span class="sira">${r}</span><span class="kim">${oy(x[0], x[1])}<small class="soluk">${alt(x)}</small></span><b class="n">${suz && typeof x[0] === "number" ? sayiBag(deger(x), x[0], suz(x), "Maçları göster") : deger(x)}</b></li>`).join("")}</ol>
      ${l.length > 12 ? `<p class="soluk aciklama">ve aynı sayıyla ${l.length - 10} kayıt daha</p>` : ""}` : `<p class="soluk">—</p>`}</div>`;
  const yil = x => `${x[4].slice(0, 4)}–${x[5].slice(5)}`;
  const sz = x => `<a class="bag" href="#/${K}sezon/${x[2]}">${x[2]}</a>`;
  const mac = x => `${tarihYaz(x[5])} · ${x[6] != null ? kulupBag(x[6]) : ""} · ${skorBag(x[3], "maç")}`;
  kap.innerHTML = `<h2 class="bolum">Maç ve sezon rekorları</h2>
  <div class="izgara iki ust-hiza">
    ${kart("Ligde en çok maça çıkanlar", "İlk 11 ya da oyuna sonradan girerek", d.lig_mac, x => x[2], x => `${yil(x)} · ${x[3]} gol`, () => ({ kulup: kid, yar: "L" }))}
    ${kart("Ligde en çok gol atanlar", "Kendi kalesine goller hariç", d.lig_gol, x => x[3], x => `${yil(x)} · ${x[2]} maç`, () => ({ kulup: kid, yar: "L", gol: 1 }))}
    ${kart("Bir sezonda en çok gol", BOLUM === "kadin" ? "Lig, play-off ve final maçları" : "Lig ve kupa birlikte (Avrupa hariç)", d.sezon_gol, x => x[3], x => `${sz(x)} · ${x[6]} maç`, x => ({ kulup: kid, sezon: x[2], gol: 1 }))}
    ${kart("Bir sezonda ligde en çok gol", "", d.sezon_lig_gol, x => x[4], x => `${sz(x)}`, x => ({ kulup: kid, sezon: x[2], yar: "L", gol: 1 }))}
    ${kart("Bir sezonda kalesini en çok maçta gole kapatan kaleciler", `Kaleci: ilk 11'de başladığı ve takımının gol yemediği maçlar${BOLUM === "kadin" ? "" : ", lig ve kupa"}`, d.sezon_gy, x => x[5], x => `${sz(x)} · ${x[6]} maç`)}
    ${kart("Bir maçta en çok gol", BOLUM === "kadin" ? "Lig, play-off ve final maçları" : "Lig ve kupa", d.mac_gol, x => x[2], mac)}
    ${kart("Ligde bir maçta en çok gol", "", d.mac_lig_gol, x => x[2], mac)}
  </div>
  ${d.sari ? `<h2 class="bolum">Kartlar</h2>
  <div class="izgara iki ust-hiza">
    ${kart("En çok sarı kart görenler", BOLUM === "kadin" ? "Kulüpteki bütün maçlar" : "Kulüpteki bütün lig ve kupa maçları", d.sari, x => x[2], x => `${x[5].slice(0, 4)}–${x[6].slice(5)} · ${x[4]} maç`)}
    ${kart("En çok kırmızı kart görenler", "İkinci sarıdan kırmızı dahil", d.kirmizi, x => x[3], x => `${x[5].slice(0, 4)}–${x[6].slice(5)} · ${x[4]} maç`)}
    ${kart("Bir sezonda en çok sarı kart", BOLUM === "kadin" ? "" : "Lig ve kupa birlikte", d.sezon_sari, x => x[7], x => `${sz(x)} · ${x[6]} maç`)}
    ${kart("Bir sezonda en çok kırmızı kart", "İkinci sarıdan kırmızı dahil", d.sezon_kirmizi, x => x[8], x => `${sz(x)} · ${x[6]} maç`)}
  </div>` : ""}
  ${d.genc?.length ? (() => {   // yaş rekorları: maç günündeki yaş (tam doğum tarihi bilinen oyuncular)
    const yasMac = x => `${tarihYaz(x[3])} · ${x[5] != null ? kulupBag(x[5]) : ""} · ${skorBag(x[4], "maç")}`;
    const yk = (baslik, aciklama, l) => `<div class="kart rekor-kart"><h3>${baslik}</h3><p class="soluk aciklama">${aciklama}</p>
      ${l.length ? `<ol class="sirali">${l.map((x, i) => `<li><span class="sira">${i + 1}</span><span class="kim">${oy(x[0], x[1])}<small class="soluk">${yasMac(x)}</small></span><b class="n" style="font-size:13px;white-space:nowrap">${yasYaz(x)}</b></li>`).join("")}</ol>` : `<p class="soluk">—</p>`}</div>`;
    return `<h2 class="bolum">Yaş rekorları</h2>
  <div class="izgara iki ust-hiza">
    ${yk("En genç oyuncular", "Kulüpte oynadığı en erken maçtaki yaşı", d.genc)}
    ${yk("En yaşlı oyuncular", "Kulüpte oynadığı en geç maçtaki yaşı", d.yasli)}
    ${yk("En genç golcüler", "Kulüp için ilk golündeki yaşı (kendi kalesine hariç)", d.genc_gol)}
    ${yk("En yaşlı golcüler", "Kulüp için son golündeki yaşı", d.yasli_gol)}
  </div>
  <p class="soluk not">Yaş, maç günündeki yaştır; yalnız doğum tarihi tam bilinen oyuncular sayılır (TFF oyuncu sayfalarından, şimdilik ${sayiYaz(d.yas_kapsam || 0)} oyuncu).
    Az maça çıkmış oyuncuların sayfaları henüz inmediği için özellikle en genç oyuncu listeleri eksik olabilir; indirme tamamlandıkça güncellenecek.</p>`;
  })() : ""}
  <p class="soluk not">Kaynak: ${BOLUM === "kadin" ? `${KADIN_KAYNAK}.` : `TFF maç sayfaları — lig 1990-91'den (goller 1991-92'den), Türkiye Kupası 1990-2007${MK_NOT()}. Daha eski dönem ve Avrupa maçları bu listelere henüz girmiyor; seyirci kaydı TFF sayfalarında yok.`} Yukarıdaki filtreler bu bölümü etkilemez.</p>`;
}

// kulüp özeti: lig ve kupada en çok gol atan ve en çok maça çıkan oyuncular (TFF)
async function tffOyunculari(hedef, kid) {
  const kap = document.createElement("section");
  kap.className = "bolum";
  hedef.appendChild(kap);
  let d;
  try { d = await al(`${V}tff/kulup/${kid}.json?s=${OZET.surum || ""}`); } catch { kap.remove(); return; }
  const kir = d.kirilim || {};
  // yarışma seçimi: "" lig ve kupa birlikte; "L" bütün lig; "L1".. kademe; "K" Türkiye Kupası ...
  const anahtarlar = ["", ...Object.keys(kir).sort((a, b) => {
    const s_ = k => k === "L" ? "0" : k[0] === "L" ? "1" + k : ({ K: "2", O: "3", T: "4" }[k] || "5") + k;
    return s_(a).localeCompare(s_(b));
  })];
  const ad_ = k => k === "" ? (BOLUM === "kadin" ? "Bütün maçlar" : "Lig ve kupa") : k === "L" ? "Bütün lig maçları" : k[0] === "L" ? tffYarAd("L", +k.slice(1)) : tffYarAd(k);
  const suz = k => k === "" ? { kulup: kid } : k[0] === "L" ? { kulup: kid, yar: "L", kademe: k.length > 1 ? +k.slice(1) : "" } : { kulup: kid, yar: k };
  const sira = (l, f) => { let r = 0, onc; return l.map((x, i) => { const v = f(x); if (v !== onc) { r = i + 1; onc = v; } return [r, x]; }); };
  const liste = (l, f, alt, s_) => `<ol class="sirali">${sira(l, f).map(([r, x]) => `<li><span class="sira">${r}</span><span class="kim"><a class="bag" href="#/${K}oyuncu/k${x[0]}">${esc(x[1])}</a>
    <small class="soluk">${x[4].slice(0, 4)}–${x[5].slice(5)} · ${alt(x)}</small></span><b class="n">${sayiBag(f(x), x[0], s_, "Maçları göster")}</b></li>`).join("")}</ol>`;
  const kart = (baslik, aciklama, l, f, alt, s_) => `<div class="kart rekor-kart"><h3>${baslik}</h3><p class="soluk aciklama">${aciklama}</p>${l?.length ? liste(l, f, alt, s_) : `<p class="soluk">—</p>`}</div>`;
  const ciz = k => {
    const v = k === "" ? { gol: d.gol.slice(0, 15), mac: d.mac.slice(0, 15), yabanci_gol: d.yabanci_gol } : kir[k];
    const s_ = suz(k);
    kap.querySelector(".kir-kartlar").innerHTML = `
      ${kart("En çok gol atanlar", "Penaltı golleri dahil, kendi kalesine goller hariç", v.gol, x => x[3], x => `${x[2]} maç`, { ...s_, gol: 1 })}
      ${kart("En çok maça çıkanlar", "İlk 11 ya da oyuna sonradan girerek", v.mac, x => x[2], x => `${x[3]} gol`, s_)}
      ${v.yabanci_gol ? kart("En çok gol atan yabancı oyuncular", "Uyruğu TFF kişi sayfasından; 1990 öncesi oyuncularda uyruk bilgisi yok",
        v.yabanci_gol, x => x[3], x => `${x[2]} maç · ${esc(TFF_ULKE[x[6]] || x[6])}`, { ...s_, gol: 1 }) : ""}`;
    kap.querySelectorAll("[data-kir]").forEach(b => b.classList.toggle("aktif", b.dataset.kir === k));
  };
  kap.innerHTML = `<h2>${BOLUM === "kadin" ? "Oyuncular" : "Lig ve kupada oyuncular"}</h2>
    ${anahtarlar.length > 2 ? `<div class="cipler" style="margin-bottom:14px">${anahtarlar.map(k => `<button class="cip" data-kir="${k}">${esc(ad_(k))}</button>`).join("")}</div>` : ""}
    <div class="izgara iki ust-hiza kir-kartlar"></div>
    <p class="soluk not">Kaynak: ${BOLUM === "kadin" ? `${KADIN_KAYNAK}.` : `TFF maç sayfaları. Lig 1990-91'den, gol kayıtları 1991-92'den bugüne; Türkiye Kupası 1990-2007${MK_NOT()}. Daha eski dönem henüz yok.`}</p>`;
  kap.querySelectorAll("[data-kir]").forEach(b => b.addEventListener("click", () => ciz(b.dataset.kir)));
  ciz("");
}

// oyuncu arama dizini (kulüp arama kutusunda: en az 3 harf yazılınca yüklenir)
// yaş satırı [kisi, ad, gün, maç tarihi, ...]: maç günü ve gün farkından doğum tarihi -> "15 yaş 3 ay 18 gün"
function yasYaz(x) {
  const m = new Date(x[3] + "T12:00:00Z"), d = new Date(m - x[2] * 864e5);
  const ay = (dd, n) => { const s = Date.UTC(dd.getUTCFullYear(), dd.getUTCMonth() + n, 1);   // n ay sonrası (ay sonuna kırpılır)
    const son = new Date(Date.UTC(dd.getUTCFullYear(), dd.getUTCMonth() + n + 1, 0)).getUTCDate();
    return new Date(s + (Math.min(dd.getUTCDate(), son) - 1) * 864e5 + 432e5); };
  let n = (m.getUTCFullYear() - d.getUTCFullYear()) * 12 + m.getUTCMonth() - d.getUTCMonth();
  if (ay(d, n) > m) n--;
  const y = Math.floor(n / 12), a = n % 12, g = Math.round((m - ay(d, n)) / 864e5);
  return `${y} yaş${a ? ` ${a} ay` : ""}${g ? ` ${g} gün` : ""}`;
}

// ---------------------------------------------------------------- oyuncu istatistikleri (#/oyuncular; data/tff/istatistik.json)
// tum: 1959 öncesi arşiv kadroları dahil (Millî Küme, İstanbul ligleri...); tum59: 1959 öncesi hariç
const OY_KAPSAM = [["tum", "Bütün maçlar"], ["tum59", "1959 öncesi hariç"], ["sl", "Süper Lig"], ["lig", "Bütün ligler"], ["kupa", "Türkiye Kupası"]];
const YAS_KAPSAM = [["tum", "Bütün maçlar"], ["k1", "Süper Lig"], ["k2", "1. Lig"], ["k3", "2. Lig"], ["k4", "3. Lig"], ["k5", "PGL"], ["kupa", "Türkiye Kupası"]];
async function oyuncularSayfa(sekme, kapsam) {
  document.title = "Oyuncular · Türk Futbol Arşivi";
  icerik.innerHTML = `<div class="yukleniyor">Oyuncu istatistikleri yükleniyor…</div>`;
  const d = await al(`data/tff/istatistik.json?s=${OZET.surum || ""}`);
  const oyB = (k, a, sayfasiz) => sayfasiz ? esc(a) : `<a class="bag" href="#/oyuncu/k${k}">${esc(a)}</a>`;
  const yil = (a, b) => `${a.slice(0, 4)}–${(b.length > 4 ? b.slice(5) : b)}`;
  const SEK = [["gol", "Golcüler"], ["mac", "En çok maç"], ["krallar", "Gol kralları"], ...(d.yas && Object.keys(d.yas).length ? [["yas", "Yaş rekorları"]] : []), ["kart", "Kartlar"], ["karsilastir", "Karşılaştır"]];
  const kapsamlar = OY_KAPSAM.filter(([k]) => d.liste[k]);
  let govde = "";
  if (sekme === "karsilastir") return oyuncuKarsilastir(kapsam === "tum" ? "" : kapsam, SEK);
  if (sekme === "gol" || sekme === "mac") {
    const l = d.liste[kapsam]?.[sekme] || [];
    govde = `<div class="cipler gorunum">${kapsamlar.map(([k, ad]) => `<a class="cip ${k === kapsam ? "aktif" : ""}" href="#/oyuncular/${sekme}/${k}">${ad}</a>`).join("")}</div>
    ${kapsam === "tum" && d.liste.tum59 ? `<p class="soluk not">1959 öncesi (Millî Küme, İstanbul ligleri, Maarif Mükâfatı...) Maçkolik arşivinin kadrolarından sayılır; yalnız o dönemde oynamış oyuncuların sayfası yok (adları bağlantısız).</p>` : ""}
    ${kapsam === "tum" && d.liste.tum59 ? "" : `<div class="kart cy-kart" id="cyKart"></div>`}
    <div class="tablo-kap"><table class="tablo"><thead><tr><th class="s sira">#</th><th class="ad">Oyuncu</th><th class="ad">Son kulübü</th><th>Yıllar</th>
      <th class="s" data-sira>Maç</th><th class="s" data-sira>Gol</th><th class="s" title="Maç başına gol" data-sira>Gol/maç</th></tr></thead><tbody>
      ${l.map((x, i) => `<tr><td class="s soluk sira">${i + 1}</td><td class="ad">${oyB(x[0], x[1], x[7])}</td><td class="ad">${x[6] != null ? kulupBag(x[6]) : ""}</td><td class="soluk">${yil(x[4], x[5])}</td>
        <td class="s">${sekme === "mac" ? `<b>${sayiYaz(x[2])}</b>` : sayiYaz(x[2])}</td><td class="s">${sekme === "gol" ? `<b>${x[3]}</b>` : x[3]}</td>
        <td class="s soluk">${x[2] ? (x[3] / x[2]).toFixed(2) : ""}</td></tr>`).join("")}</tbody></table></div>`;
  } else if (sekme === "krallar") {
    const kd = +kapsam || 1;
    const kademeler = [...new Set(Object.values(d.krallar).flatMap(v => Object.keys(v).map(Number)))].sort();
    const sezonlar = Object.keys(d.krallar).filter(s => d.krallar[s][kd]).sort().reverse();
    govde = `<div class="cipler gorunum">${kademeler.map(k => `<a class="cip ${k === kd ? "aktif" : ""}" href="#/oyuncular/krallar/${k}">${esc(KADEME_AD[k] || k + ". kademe")}</a>`).join("")}</div>
    <div class="kart kral-kart" id="kralKart"></div>
    <div class="tablo-kap bolum"><table class="tablo"><thead><tr><th>Sezon</th><th class="ad">Gol kralı</th><th class="ad">Kulübü</th><th class="s">Gol</th><th class="s">Maç</th>
      <th class="ad">2.</th><th class="ad">3.</th></tr></thead><tbody>
      ${sezonlar.map(s => { const l = d.krallar[s][kd], esit = l.filter(x => x[2] === l[0][2]), sonra = l.filter(x => x[2] !== l[0][2]);
        return `<tr><td><a class="bag" href="#/sezon/${s}">${s}</a></td><td class="ad">${esit.map(x => oyB(x[0], x[1])).join(", ")}</td><td class="ad">${esit.map(x => kulupBag(x[4])).join(", ")}</td>
          <td class="s"><b>${l[0][2]}</b></td><td class="s soluk">${esit.map(x => x[3]).join(", ")}</td>
          ${[0, 1].map(i => `<td class="ad soluk">${sonra[i] ? `${oyB(sonra[i][0], sonra[i][1])} (${sonra[i][2]})` : ""}</td>`).join("")}</tr>`; }).join("")}</tbody></table></div>`;
  } else if (sekme === "yas") {
    const kp = d.yas[kapsam] ? kapsam : "tum", r = d.yas[kp] || {};
    const yasMac = x => `${tarihYaz(x[3])} · ${x[5] != null ? kulupBag(x[5]) : ""} · ${skorBag(x[4], "maç")}`;
    const yk = (baslik, aciklama, l = []) => `<div class="kart rekor-kart"><h3>${baslik}</h3><p class="soluk aciklama">${aciklama}</p>
      ${l.length ? `<ol class="sirali">${l.map((x, i) => `<li><span class="sira">${i + 1}</span><span class="kim">${oyB(x[0], x[1])}<small class="soluk">${yasMac(x)}</small></span><b class="n" style="font-size:13px;white-space:nowrap">${yasYaz(x)}</b></li>`).join("")}</ol>` : `<p class="soluk">—</p>`}</div>`;
    govde = `<div class="cipler gorunum">${YAS_KAPSAM.filter(([k]) => d.yas[k]).map(([k, ad]) => `<a class="cip ${k === kp ? "aktif" : ""}" href="#/oyuncular/yas/${k}">${ad}</a>`).join("")}</div>
    <div class="izgara iki ust-hiza">
      ${yk("En genç oyuncular", "İlk maçındaki yaşı", r.genc)}
      ${yk("En yaşlı oyuncular", "Son maçındaki yaşı", r.yasli)}
      ${yk("En genç golcüler", "İlk golündeki yaşı (kendi kalesine hariç)", r.genc_gol)}
      ${yk("En yaşlı golcüler", "Son golündeki yaşı", r.yasli_gol)}
    </div>
    <p class="soluk not">Yaş, maç günündeki yaştır; yalnız doğum tarihi tam bilinen oyuncular sayılır (TFF oyuncu sayfalarından, şimdilik ${sayiYaz(d.yas_kapsam || 0)} oyuncu).
      1959 öncesi ve Maçkolik arşivinden gelen (1959-90) oyuncuların çoğunun doğum tarihi bilinmediği için eski dönem listelerde az yer alır.</p>`;
  } else {
    const kt = (baslik, l) => `<div><h2>${baslik}</h2><div class="tablo-kap"><table class="tablo"><thead><tr><th class="s sira">#</th><th class="ad">Oyuncu</th><th class="s">Sayı</th><th class="s">Maç</th></tr></thead><tbody>
      ${l.map((x, i) => `<tr><td class="s soluk sira">${i + 1}</td><td class="ad">${oyB(x[0], x[1])}</td><td class="s"><b>${x[3]}</b></td><td class="s soluk">${sayiYaz(x[2])}</td></tr>`).join("")}</tbody></table></div></div>`;
    govde = `<div class="izgara iki ust-hiza">${kt("En çok sarı kart", d.kart.sari)}${kt("En çok kırmızı kart", d.kart.kirmizi)}</div>
      <p class="soluk not">Kırmızı kart: ikinci sarıdan kırmızı dahil. Kart kayıtları TFF maç sayfalarından (1990-91'den) ve Maçkolik arşivinden (Süper Lig 1984-91).</p>`;
  }
  icerik.innerHTML = `<div class="sayfa-bas"><div><h1>Oyuncular</h1>
    <p class="soluk">Lig ve Türkiye Kupası maçları: TFF maç sayfaları (lig 1990-91'den, goller 1991-92'den)${MK_NOT()}. Avrupa maçları bu listelere girmiyor.</p></div></div>
    <div class="filtre bolum"><input id="oyAra" type="search" placeholder="Oyuncu ara (en az 3 harf)…" autocomplete="off"></div><div id="oyAraSonuc"></div>
    <nav class="sekmeler bolum">${SEK.map(([k, ad]) => `<a href="#/oyuncular/${k}${k === "gol" || k === "mac" ? "/" + (OY_KAPSAM.some(x => x[0] === kapsam) ? kapsam : "tum") : ""}" class="${k === sekme ? "aktif" : ""}">${ad}</a>`).join("")}</nav>
    ${govde}`;
  // golcü yarışı oyuncu sayfalarındaki sezonlardan: 1959 öncesi orada yok, bu yüzden 1959 öncesini sayan listede yarış gösterilmez
  if (sekme === "gol" || sekme === "mac") { EK.oyuncuListesi(icerik, sekme); if (!(kapsam === "tum" && d.liste.tum59)) EK.golcuYarisi($("#cyKart"), d.liste[kapsam]?.[sekme] || [], kapsam === "tum59" ? "tum" : kapsam, sekme); }
  if (sekme === "krallar") EK.kralCizelgesi($("#kralKart"), d.krallar, +kapsam || 1);
  const ara = $("#oyAra");
  ara.addEventListener("input", async () => {
    const q = ara.value; if (norm(q).length < 3) { $("#oyAraSonuc").innerHTML = ""; return; }
    await oyuncuDiziniAl();
    const l = oyuncuAra(q, 20);
    $("#oyAraSonuc").innerHTML = l.length ? `<div class="tablo-kap bolum"><table class="tablo"><tbody>${l.map(o => `<tr><td class="ad">${oyB(o.kisi, o.ad)}</td><td class="ad">${kulupBag(o.kulup)}</td>
      <td class="soluk">${yil(o.ilk, o.son)}</td><td class="s">${sayiYaz(o.mac)} maç</td><td class="s">${o.gol} gol</td></tr>`).join("")}</tbody></table></div>` : `<p class="soluk">Bulunamadı.</p>`;
  });
}

// iki oyuncuyu yan yana (#/oyuncular/karsilastir/<no>_<no>): TFF kayıtları (lig ve kupa)
async function oyuncuKarsilastir(secim, SEK) {
  const [a, b] = (secim || "").split("_").map(Number).filter(Boolean).concat([null, null]).slice(0, 2);
  const oyAl = async k => k ? (await al(`data/tff/o/${k % 500}.json?s=${OZET.surum || ""}`)).oyuncu[k] : null;
  let [pa, pb] = await Promise.all([oyAl(a), oyAl(b)]);
  if (pa?.bk) pa = await oyAl(pa.bk); if (pb?.bk) pb = await oyAl(pb.bk);
  const ozet = p => {
    if (!p) return null;
    const S = p.s.filter(r => r[4]);
    const t = S.reduce((t, r) => (t.mac += r[4], t.ilk += r[5], t.gol += r[6], t.pen += r[7], t.sari += r[9], t.kirmizi += r[10], t.dk += r[11], t), { mac: 0, ilk: 0, gol: 0, pen: 0, sari: 0, kirmizi: 0, dk: 0 });
    const yar = new Map(), kul = new Map();
    for (const r of S) { const k = tffYarAd(r[2], r[3]); const y = yar.get(k) || [0, 0]; y[0] += r[4]; y[1] += r[6]; yar.set(k, y);
      const c = kul.get(r[1]) || [0, 0]; c[0] += r[4]; c[1] += r[6]; kul.set(r[1], c); }
    return { ...t, ad: p.ad, d: p.d || [], bas: S.length ? S.map(r => r[0]).sort()[0] : "", bit: S.length ? S.map(r => r[0]).sort().at(-1) : "",
      sezon: new Set(S.map(r => r[0])).size, yar, kul: [...kul].sort((x, y) => y[1][0] - x[1][0]) };
  };
  const A = ozet(pa), B = ozet(pb);
  const no = [a, b];
  const sec = i => `<div class="ust-ara" style="max-width:none"><input id="kar${i}" type="search" placeholder="${i ? "İkinci" : "Birinci"} oyuncu…" autocomplete="off" value="${esc((i ? B : A)?.ad || "")}"><div id="karO${i}" class="oneri" hidden></div></div>`;
  const satir = (ad, x, y, f = v => sayiYaz(v), cok = true) => {
    const vx = x ?? null, vy = y ?? null, kx = vx != null && vy != null && (cok ? vx > vy : vx < vy), ky = vx != null && vy != null && (cok ? vy > vx : vy < vx);
    return `<tr><td class="ad">${ad}</td><td class="s">${vx == null ? "–" : kx ? `<b>${f(vx)}</b>` : f(vx)}</td><td class="s">${vy == null ? "–" : ky ? `<b>${f(vy)}</b>` : f(vy)}</td></tr>`;
  };
  let tablo = "";
  if (A || B) {
    const yarlar = [...new Set([...(A?.yar.keys() || []), ...(B?.yar.keys() || [])])];
    const dg = o => o?.d?.[0] ? (["01-01", "07-01"].includes(o.d[0].slice(5)) ? o.d[0].slice(0, 4) : tarihYaz(o.d[0])) : "–";
    tablo = `<div class="tablo-kap bolum"><table class="tablo"><thead><tr><th class="ad"></th>
      <th class="s">${A ? `<a class="bag" href="#/oyuncu/k${a}">${esc(A.ad)}</a>` : "–"}</th><th class="s">${B ? `<a class="bag" href="#/oyuncu/k${b}">${esc(B.ad)}</a>` : "–"}</th></tr></thead><tbody>
      <tr><td class="ad">Doğum</td><td class="s">${dg(A)}</td><td class="s">${dg(B)}</td></tr>
      <tr><td class="ad">Yıllar</td><td class="s">${A ? `${A.bas.slice(0, 4)}–${A.bit.slice(5)}` : "–"}</td><td class="s">${B ? `${B.bas.slice(0, 4)}–${B.bit.slice(5)}` : "–"}</td></tr>
      ${satir("Sezon", A?.sezon, B?.sezon)}${satir("Maç", A?.mac, B?.mac)}${satir("İlk 11", A?.ilk, B?.ilk)}${satir("Gol", A?.gol, B?.gol)}
      ${satir("Maç başı gol", A && A.mac ? A.gol / A.mac : null, B && B.mac ? B.gol / B.mac : null, v => v.toFixed(2))}
      ${satir("Penaltı golü", A?.pen, B?.pen)}${satir("Dakika", A?.dk, B?.dk)}
      ${satir("Sarı kart", A?.sari, B?.sari, undefined, false)}${satir("Kırmızı kart", A?.kirmizi, B?.kirmizi, undefined, false)}
      <tr class="toplam"><td class="ad" colspan="3">Yarışmalara göre (maç / gol)</td></tr>
      ${yarlar.map(y => `<tr><td class="ad">${esc(y)}</td><td class="s">${A?.yar.get(y) ? `${A.yar.get(y)[0]} / ${A.yar.get(y)[1]}` : "–"}</td><td class="s">${B?.yar.get(y) ? `${B.yar.get(y)[0]} / ${B.yar.get(y)[1]}` : "–"}</td></tr>`).join("")}
      <tr class="toplam"><td class="ad" colspan="3">Kulüpler (maç / gol)</td></tr>
      ${Array.from({ length: Math.max(A?.kul.length || 0, B?.kul.length || 0) }, (_, i) => `<tr><td class="ad"></td>
        ${[A, B].map(o => `<td class="s">${o?.kul[i] ? `${kulupBag(o.kul[i][0])} ${o.kul[i][1][0]} / ${o.kul[i][1][1]}` : ""}</td>`).join("")}</tr>`).join("")}
    </tbody></table></div>
    <p class="soluk not">Lig ve Türkiye Kupası maçları (TFF maç sayfaları; Süper Lig 1984-91 Maçkolik arşivi). Avrupa ve milli maçlar oyuncu sayfalarında ayrı. Kalın: daha iyi olan.</p>`;
  }
  icerik.innerHTML = `<div class="sayfa-bas"><div><h1>Oyuncular</h1><p class="soluk">İki oyuncuyu yan yana karşılaştır.</p></div></div>
    <nav class="sekmeler bolum">${SEK.map(([k, ad]) => `<a href="#/oyuncular/${k}" class="${k === "karsilastir" ? "aktif" : ""}">${ad}</a>`).join("")}</nav>
    <div class="izgara iki bolum">${sec(0)}${sec(1)}</div>${tablo || `<p class="soluk">Karşılaştırmak için iki oyuncu seç (ör. Tanju Çolak ve Hakan Şükür).</p>`}`;
  for (const i of [0, 1]) {
    const inp = $("#kar" + i), kutu = $("#karO" + i);
    inp.addEventListener("input", async () => {
      if (norm(inp.value).length < 3) { kutu.hidden = true; return; }
      await oyuncuDiziniAl();
      const l = oyuncuAra(inp.value, 8);
      kutu.innerHTML = l.map(o => `<a href="#/oyuncular/karsilastir/${i ? `${no[0] || ""}_${o.kisi}` : `${o.kisi}_${no[1] || ""}`}"><span>${esc(o.ad)}</span><small>${o.ilk.slice(0, 4)}–${o.son.slice(5)} · ${o.mac} maç · ${o.gol} gol</small></a>`).join("");
      kutu.hidden = !l.length;
    });
  }
}

let OYUNCULAR = null, OYUNCU_YUKLENIYOR = null;
function oyuncuDiziniAl() {
  return OYUNCU_YUKLENIYOR ||= al(`data/tff/oyuncular.json?s=${OZET.surum || ""}`).then(d => {
    OYUNCULAR = d.oyuncu.map(r => ({ kisi: r[0], ad: r[1], mac: r[2], gol: r[3], ilk: r[4], son: r[5], kulup: r[6], n: norm(r[1]) }));
    return OYUNCULAR;
  });
}
function oyuncuAra(q, adet = 5) {
  const n = norm(q); if (!OYUNCULAR || n.length < 3) return [];
  const out = [];
  for (const o of OYUNCULAR) {   // dizin maç sayısına göre sıralı: ilk eşleşenler en çok oynayanlar
    if (o.n.startsWith(n) || o.n.includes(" " + n) || (n.includes(" ") && o.n.includes(n))) { out.push(o); if (out.length >= adet) break; }
  }
  return out;
}

// ---------------------------------------------------------------- oyuncu sayfası (şimdilik UEFA: Avrupa maçları)
// UEFA oyuncusu -> TFF oyuncusu (oyuncu_bag.py): eşlenen oyuncunun tek sayfası TFF sayfasıdır, Avrupa maçları orada sekmede
let OYUNCU_BAG = null;
const oyuncuBagAl = async () => OYUNCU_BAG ||= await al(`data/oyuncu_bag.json?s=${OZET.surum || ""}`).catch(() => ({}));
async function oyuncuSayfa(no, tdNo, hedef) {
  if (!hedef) icerik.innerHTML = `<div class="yukleniyor">Yükleniyor…</div>`;
  const [d, av] = await Promise.all([al(`data/oyuncu_uefa.json?s=${OZET.surum || ""}`), al(`data/avrupa.json?s=${OZET.surum || ""}`)]);
  // teknik direktör sayfası oyuncu kaydına bağlıysa oyuncu sayfasına yönlen; oyuncunun teknik direktörlük kaydını bul
  if (tdNo && !hedef) {   // teknik direktör: TFF oyuncusuyla aynı kişiyse tek oyuncu sayfasına; TFF antrenör no UEFA kaydıyla birleşmişse oraya
    const T1 = await al(`data/teknik.json?s=${OZET.surum || ""}`), anahtar = tdNo.startsWith("a") ? tdNo : "t" + tdNo;
    const k = tdNo.startsWith("a") ? T1.tff?.[tdNo.slice(1)] : null, kk = k && k !== tdNo ? k : anahtar;
    if (T1.oyuncu?.[kk]) { location.replace(`#/oyuncu/k${T1.oyuncu[kk]}`); return; }
    if (k && k !== tdNo) { location.replace(`#/oyuncu/${k.startsWith("t") ? "t" + k.slice(1) : k}`); return; }
  }
  if (tdNo && !hedef && d.td_oyuncu[tdNo]) { location.replace(`#/oyuncu/u${d.td_oyuncu[tdNo]}`); return; }
  if (!hedef && no) { const B = await oyuncuBagAl(); if (B[no]) { location.replace(`#/oyuncu/k${B[no]}`); return; } }
  if (!tdNo) tdNo = Object.keys(d.td_oyuncu).find(k => d.td_oyuncu[k] === no) || null;
  const T0 = tdNo?.startsWith("a") ? await al(`data/teknik.json?s=${OZET.surum || ""}`) : null;
  const o = no ? d.oyuncu[no] : d.td[tdNo] ? [d.td[tdNo], null, null] : T0?.kisi[tdNo] ? [T0.kisi[tdNo][0], null, null] : null;
  if (!o) { icerik.innerHTML = `<div class="bos">Kişi bulunamadı.</div>`; return; }
  const [ad, dogum, ulke] = o;
  if (!hedef) document.title = `${ad} · Türk Futbol Arşivi`;
  const mac = new Map(av.maclar.map(r => [r[0], r]));
  const ks = d.katilim.filter(k => k[0] === no).map(k => {
    const r = mac.get(k[1]); const ev = r[5] === k[2];
    return { id: k[1], kulup: k[2], ilk11: k[3], gol: k[4], sari: k[5], kirmizi: k[6], giris: k[7], cikis: k[8], dakika: k[9], tarih: r[1], sezon: r[2], lig: r[3], tur: r[4],
      saha: ev ? "E" : "D", rakipId: ev ? r[6] : r[5], rakip: kulupAd(ev ? r[6] : r[5]) || (ev ? r[13] : r[12]), takim: kulupAd(k[2]),
      a: ev ? r[7] : r[8], y: ev ? r[8] : r[7], pa: ev ? r[9] : r[10], py: ev ? r[10] : r[9], durum: r[11] };
  }).map(m => ({ ...m, s: sonuc(m.a, m.y) })).sort((a, b) => b.tarih.localeCompare(a.tarih));
  const top = ks.reduce((t, k) => (t.mac++, t.ilk += k.ilk11, t.gol += k.gol, t.sari += k.sari, t.kirmizi += k.kirmizi, t.dk += k.dakika || 0, t), { mac: 0, ilk: 0, gol: 0, sari: 0, kirmizi: 0, dk: 0 });
  const kulupler = [...ks.reduce((m, k) => m.set(k.kulup, [...(m.get(k.kulup) || []), k]), new Map())];
  const yas = dogum && dogum.slice(5) !== "01-01" ? tarihYaz(dogum) : dogum ? dogum.slice(0, 4) : null;
  // teknik direktörlük (data/teknik.json: TFF lig/kupa + UEFA Avrupa)
  const T = await al(`data/teknik.json?s=${OZET.surum || ""}`);
  const tKey = tdNo ? (tdNo.startsWith("a") ? tdNo : "t" + tdNo) : null;
  const tKeys = new Set(hedef?.tdK?.length ? hedef.tdK : tKey ? [tKey] : []);
  const td = tKeys.size ? T.maclar.filter(x => tKeys.has(x[0])).map(x => ({ id: x[1], kulup: x[2], sezon: x[3], yar: x[4], a: x[5], y: x[6], tarih: x[7], s: sonuc(x[5], x[6]) })) : [];
  const ozetle = l => l.reduce((t, m) => (t.O++, t[m.s]++, t), { O: 0, G: 0, B: 0, M: 0 });
  const pm = t => t.O ? ((3 * t.G + t.B) / t.O).toFixed(2) : "–";
  const satirT = (bas, t, ek = "") => `<tr><td class="ad">${bas}</td>${ek}<td class="s">${t.O}</td><td class="s">${t.G}</td><td class="s">${t.B}</td><td class="s">${t.M}</td>
    <td class="s">%${yuzde(t.G, t.O)}</td><td class="s"><b>${pm(t)}</b></td></tr>`;
  const bas = ek => `<thead><tr><th>${ek[0]}</th>${ek.slice(1).map(x => `<th>${x}</th>`).join("")}<th class="s">O</th><th class="s">G</th><th class="s">B</th><th class="s">M</th><th class="s">G%</th><th class="s" title="Maç başı puan (galibiyet 3 puan)">P/M</th></tr></thead>`;
  const YAR_TD = { L: "Lig", K: "Türkiye Kupası", O: "Diğer kupalar", A: "Avrupa", T: "Terfi" };
  const tdHtml = !td.length ? "" : (() => {
    const t = ozetle(td);
    const yarlar = ["L", "K", "O", "A", "T"].filter(y => td.some(m => m.yar === y));
    const sezon = [...td.reduce((m, x) => { const k = `${x.sezon}|${x.kulup}`; return m.set(k, [...(m.get(k) || []), x]); }, new Map())]
      .sort((a, b) => b[0].localeCompare(a[0]));
    const kul = [...td.reduce((m, x) => m.set(x.kulup, [...(m.get(x.kulup) || []), x]), new Map())].sort((a, b) => b[1].length - a[1].length);
    return `<div class="kart"><div class="ozet-sat">
      <div><b>${t.O}</b><span>Maç</span></div><div><b>${t.G}</b><span>Galibiyet</span></div><div><b>${t.B}</b><span>Beraberlik</span></div>
      <div><b>${t.M}</b><span>Mağlubiyet</span></div><div><b>%${yuzde(t.G, t.O)}</b><span>Kazanma</span></div><div><b>${pm(t)}</b><span>Maç başı puan</span></div></div>
      <div class="cubuk"><i class="g" style="width:${yuzde(t.G, t.O)}%"></i><i class="b" style="width:${yuzde(t.B, t.O)}%"></i><i class="m" style="width:${yuzde(t.M, t.O)}%"></i></div></div>
    <div class="izgara iki bolum ust-hiza">
      <div class="tablo-kap"><table class="tablo">${bas(["Yarışma"])}<tbody>${yarlar.map(y => satirT(YAR_TD[y], ozetle(td.filter(m => m.yar === y)))).join("")}${yarlar.length > 1 ? satirT("<b>Toplam</b>", t).replace("<tr>", '<tr class="toplam">') : ""}</tbody></table></div>
      <div class="tablo-kap"><table class="tablo">${bas(["Kulüp"])}<tbody>${kul.map(([kid, l]) => satirT(kulupBag(kid), ozetle(l))).join("")}</tbody></table></div>
    </div>
    <div class="tablo-kap bolum"><table class="tablo">${bas(["Sezon", "Kulüp", "Yarışma"])}<tbody>${sezon.map(([k, l]) => {
      const [sz, kid] = k.split("|");
      return satirT(`<a class="bag" href="#/${K}sezon/${sz}">${sz}</a>`, ozetle(l), `<td class="ad">${kulupBag(+kid)}</td><td class="soluk">${[...new Set(l.map(m => YAR_TD[m.yar]))].join(", ")}</td>`);
    }).join("")}</tbody></table></div>
    ${gorevHtml([...tKeys].flatMap(k => T.gorev?.[k] || []))}
    <p class="soluk not">Lig ve kupa maçları TFF maç sayfalarından (dört profesyonel lig 1990-91'den, Türkiye Kupası 1990-2007 ve 2007 sonrası özel kupalar${MK_NOT()}), Avrupa maçları UEFA'dan. Maç başı puan bütün sezonlarda galibiyet 3 puanla hesaplandı; hükmen maçlar dahil değil.</p>`;
  })();
  const html = `
  <div class="sayfa-bas"><div><h1>${esc(ad)}</h1>
    <p class="soluk">${ulke ? (ULKE[ulke] ? ulkeHtml(ulke) : ulke === "TUR" ? `${bayrak("TUR")} Türkiye` : esc(ulke)) : ""}${yas ? ` · Doğum: ${yas}` : ""}</p></div></div>
  ${ks.length && td.length ? `<nav class="sekmeler bolum">
    <a href="#" data-k="oy" class="${ks.length >= td.length ? "aktif" : ""}">Oyuncu olarak <small class="soluk">${ks.length} maç</small></a>
    <a href="#" data-k="td" class="${ks.length < td.length ? "aktif" : ""}">Teknik direktör olarak <small class="soluk">${td.length} maç</small></a></nav>`
    : ks.length ? `<h2 class="bolum">Oyuncu olarak</h2>` : td.length ? `<h2 class="bolum">Teknik direktör olarak</h2>` : ""}
  <div id="sk-oy" ${ks.length && td.length && ks.length < td.length ? "hidden" : ""}>
  ${ks.length ? `<div class="kart"><div class="ozet-sat">
    <div><b>${top.mac}</b><span>Avrupa maçı</span></div><div><b>${top.ilk}</b><span>İlk 11</span></div><div><b>${top.gol}</b><span>Gol</span></div>
    <div><b>${top.sari}</b><span>Sarı kart</span></div><div><b>${top.kirmizi}</b><span>Kırmızı kart</span></div>
    ${top.dk ? `<div><b>${sayiYaz(top.dk)}</b><span>Dakika*</span></div>` : ""}</div>
    ${top.dk ? `<p class="soluk not" style="margin:8px 0 0">* Dakika bilgisi UEFA'nın istatistik tuttuğu maçlardan.</p>` : ""}</div>` : ""}
  ${ks.length ? (() => {   // kulüp ve sezon tabloları: oyuncunun katkısı ve oynadığı maçlarda takımın sonuçları
    const say = l => l.reduce((t, k) => (t.mac++, t.ilk += k.ilk11, t.gol += k.gol, t.sari += k.sari, t.kirmizi += k.kirmizi, t.dk += k.dakika || 0, t[k.s] = (t[k.s] || 0) + 1, t),
      { mac: 0, ilk: 0, gol: 0, sari: 0, kirmizi: 0, dk: 0, G: 0, B: 0, M: 0 });
    const hucre = t => `<td class="s"><b>${t.mac}</b></td><td class="s">${t.ilk}</td><td class="s"><b>${t.gol || ""}</b></td><td class="s">${t.sari || ""}</td><td class="s">${t.kirmizi || ""}</td>
      <td class="s">${t.dk ? sayiYaz(t.dk) : ""}</td><td class="s">${t.G}</td><td class="s">${t.B}</td><td class="s">${t.M}</td><td class="s">%${yuzde(t.G, t.mac)}</td>`;
    const bas_ = ek => `<thead><tr>${ek.map((x, i) => `<th${i ? ' class="ad"' : ""}>${x}</th>`).join("")}<th class="s">Maç</th><th class="s" title="İlk 11'de başladığı maç">İlk 11</th>
      <th class="s">Gol</th><th class="s" title="Sarı kart">Sarı</th><th class="s" title="Kırmızı kart">Kırm.</th><th class="s" title="UEFA'nın istatistik tuttuğu maçlarda">Dakika</th>
      <th class="s" title="Oynadığı maçlarda takımının galibiyeti">G</th><th class="s">B</th><th class="s">M</th><th class="s" title="Galibiyet yüzdesi">G%</th></tr></thead>`;
    const sezonlar = [...ks.reduce((m, k) => { const x = `${k.sezon}|${k.kulup}`; return m.set(x, [...(m.get(x) || []), k]); }, new Map())];
    return `<div class="tablo-kap bolum"><table class="tablo">${bas_(["Kulüp"])}<tbody>
      ${kulupler.map(([kid, l]) => `<tr><td class="ad">${kid != null && KULUP.has(kid) ? kulupBag(kid) : esc(kulupAd(kid))}</td>${hucre(say(l))}</tr>`).join("")}
      ${kulupler.length > 1 ? `<tr class="toplam"><td class="ad"><b>Toplam</b></td>${hucre(say(ks))}</tr>` : ""}</tbody></table></div>
    <h3 class="bolum">Sezon sezon</h3>
    <div class="tablo-kap"><table class="tablo">${bas_(["Sezon", "Kulüp", "Kupa"])}<tbody>${sezonlar.map(([x, l]) => {
      const [sz, kid] = x.split("|");
      return `<tr><td><a class="bag" href="#/${K}sezon/${sz}">${sz}</a></td><td class="ad">${kulupBag(+kid)}</td><td class="ad soluk">${[...new Set(l.map(m => m.lig))].map(esc).join(", ")}</td>${hucre(say(l))}</tr>`;
    }).join("")}</tbody></table></div>
    <h3 class="bolum">Maçlar</h3>`;
  })() : ""}
  <div class="izgara iki ust-hiza">${kulupler.map(([kid, l]) => `<div class="kart"><h3>${kid != null && KULUP.has(kid) ? kulupBag(kid) : esc(kulupAd(kid))}</h3>
    <p class="soluk" style="margin:0 0 6px;font-size:13px">${l.length} maç · ${l.reduce((s, k) => s + k.gol, 0)} gol · ${l.at(-1).sezon} – ${l[0].sezon}</p>
    <div class="tabelalar">${l.map(m => `${tabelaSatir(m, true)}<div class="katki">${m.ilk11 ? "İlk 11" : `${m.giris}'de girdi`}${m.cikis != null ? ` · ${m.cikis}'de çıktı` : ""}${m.gol ? ` · ${"⚽".repeat(m.gol)}` : ""}${m.sari ? " · 🟨" : ""}${m.kirmizi ? " · 🟥" : ""}</div>`).join("")}</div></div>`).join("")}</div>
  </div>
  <div id="sk-td" ${ks.length && td.length && ks.length >= td.length ? "hidden" : ""}>${tdHtml}</div>
  <p class="soluk not bolum">Kaynak: UEFA (Türk takımlarının Avrupa kupası maçları)${tdHtml ? "; teknik direktörlükte lig ve kupa maçları TFF maç sayfalarından" : ""}.</p>`;
  if (hedef) {   // TFF oyuncu sayfasının Avrupa ve teknik direktör sekmeleri
    const g = document.createElement("div"); g.innerHTML = html;
    hedef.oy.replaceChildren(...g.querySelector("#sk-oy").childNodes);
    hedef.td.replaceChildren(...g.querySelector("#sk-td").childNodes);
    return { oy: ks.length, td: td.length };
  }
  icerik.innerHTML = html;

  icerik.querySelectorAll(".sekmeler a[data-k]").forEach(a => a.addEventListener("click", e => {
    e.preventDefault();
    icerik.querySelectorAll(".sekmeler a[data-k]").forEach(x => x.classList.toggle("aktif", x === a));
    $("#sk-oy").hidden = a.dataset.k !== "oy"; $("#sk-td").hidden = a.dataset.k !== "td";
  }));
}

// ---------------------------------------------------------------- Avrupa: ülkelere göre
const ULKE = {   // UEFA ülke kodu -> [Türkçe ad, bayrak]
  ALB: ["Arnavutluk", "🇦🇱"], AND: ["Andorra", "🇦🇩"], ARM: ["Ermenistan", "🇦🇲"], AUT: ["Avusturya", "🇦🇹"], AZE: ["Azerbaycan", "🇦🇿"],
  BEL: ["Belçika", "🇧🇪"], BIH: ["Bosna-Hersek", "🇧🇦"], BLR: ["Belarus", "🇧🇾"], BUL: ["Bulgaristan", "🇧🇬"], CRO: ["Hırvatistan", "🇭🇷"],
  CYP: ["Kıbrıs", "🇨🇾"], CZE: ["Çekya", "🇨🇿"], TCH: ["Çekoslovakya", "🇨🇿"], DEN: ["Danimarka", "🇩🇰"], ENG: ["İngiltere", "🏴󠁧󠁢󠁥󠁮󠁧󠁿"],
  ESP: ["İspanya", "🇪🇸"], EST: ["Estonya", "🇪🇪"], FIN: ["Finlandiya", "🇫🇮"], FRA: ["Fransa", "🇫🇷"], FRO: ["Faroe Adaları", "🇫🇴"],
  GEO: ["Gürcistan", "🇬🇪"], GER: ["Almanya", "🇩🇪"], FRG: ["Batı Almanya", "🇩🇪"], GDR: ["Doğu Almanya", "🇩🇪"], GIB: ["Cebelitarık", "🇬🇮"],
  GRE: ["Yunanistan", "🇬🇷"], HUN: ["Macaristan", "🇭🇺"], IRL: ["İrlanda", "🇮🇪"], ISL: ["İzlanda", "🇮🇸"], ISR: ["İsrail", "🇮🇱"],
  ITA: ["İtalya", "🇮🇹"], KAZ: ["Kazakistan", "🇰🇿"], KOS: ["Kosova", "🇽🇰"], LIE: ["Lihtenştayn", "🇱🇮"], LTU: ["Litvanya", "🇱🇹"],
  LUX: ["Lüksemburg", "🇱🇺"], LVA: ["Letonya", "🇱🇻"], MDA: ["Moldova", "🇲🇩"], MKD: ["Kuzey Makedonya", "🇲🇰"], MLT: ["Malta", "🇲🇹"],
  MNE: ["Karadağ", "🇲🇪"], NED: ["Hollanda", "🇳🇱"], NIR: ["Kuzey İrlanda", "🇬🇧"], NOR: ["Norveç", "🇳🇴"], POL: ["Polonya", "🇵🇱"],
  POR: ["Portekiz", "🇵🇹"], ROU: ["Romanya", "🇷🇴"], RUS: ["Rusya", "🇷🇺"], URS: ["Sovyetler Birliği", "🇷🇺"], SCO: ["İskoçya", "🏴󠁧󠁢󠁳󠁣󠁴󠁿"],
  SMR: ["San Marino", "🇸🇲"], SRB: ["Sırbistan", "🇷🇸"], YUG: ["Yugoslavya", "🇷🇸"], SCG: ["Sırbistan-Karadağ", "🇷🇸"], SUI: ["İsviçre", "🇨🇭"],
  SVK: ["Slovakya", "🇸🇰"], SVN: ["Slovenya", "🇸🇮"], SWE: ["İsveç", "🇸🇪"], UKR: ["Ukrayna", "🇺🇦"], WAL: ["Galler", "🏴󠁧󠁢󠁷󠁬󠁳󠁿"],
};
const ulkeAd = u => u ? (ULKE[u] ? ULKE[u][0] : u) : "Bilinmiyor";
// bayrak resmi (docs/bayrak/<iso>.svg; Windows bayrak emojisi göstermiyor). Tarihi ülkeler kendi bayraklarıyla.
const ULKE_BAYRAK = { TCH: "cs", GDR: "dd", URS: "su", YUG: "yu" };
function bayrakKod(u) {
  if (ULKE_BAYRAK[u]) return ULKE_BAYRAK[u];
  const e = ULKE[u]?.[1]; if (!e) return u === "TUR" ? "tr" : null;
  const cp = [...e].map(c => c.codePointAt(0));
  if (cp.length === 2 && cp.every(c => c >= 0x1F1E6 && c <= 0x1F1FF)) return cp.map(c => String.fromCharCode(c - 0x1F1E6 + 97)).join("");
  const etiket = cp.filter(c => c >= 0xE0061 && c <= 0xE007A).map(c => String.fromCharCode(c - 0xE0000)).join("");
  return { gbeng: "gb-eng", gbsct: "gb-sct", gbwls: "gb-wls", gbnir: "gb-nir" }[etiket] || null;
}
const bayrak = u => { const k = bayrakKod(u); return k ? `<img class="bayrak" src="bayrak/${k}.svg" alt="" loading="lazy">` : ""; };
const ulkeHtml = u => `${bayrak(u)} ${esc(ulkeAd(u))}`;
const avrupaDurum = { kulup: "", yar: "", sira: "O", ters: true, ulke: null };

// sabit: kulüp sayfasının "Ülkelere göre" sekmesi (kap o sekmenin alanı, kulüp seçimi yok, kendi durumu)
const kulupUlkeDurum = { kulup: "", yar: "", sira: "O", ters: true, ulke: null };
async function avrupaUlkeler(kap, sabit) {
  if (!kap) { kap = document.createElement("section"); kap.className = "bolum"; icerik.appendChild(kap); }
  const baslik = sabit ? "" : `<h2>Avrupa'da ülkelere göre</h2>`;
  kap.innerHTML = `${baslik}<div class="yukleniyor" style="padding:20px">Yükleniyor…</div>`;
  if (sabit && kulupUlkeDurum.kulup !== String(sabit)) Object.assign(kulupUlkeDurum, { kulup: String(sabit), yar: "", ulke: null });
  const d = await al(`data/avrupa.json?s=${OZET.surum || ""}`);
  // kulübe bağlanmamış rakip (RSSSF Intertoto): adından yabancı kulüp kaydı bulunursa ona bağla
  const adIndeks = new Map();
  for (const k of KULUPLER) if (!k.yerli) for (const a of [k.ad, ...k.adlar.map(x => x[0])]) adIndeks.set(norm(a), k.id);
  const bagla = (id, ad) => id ?? adIndeks.get(norm(ad)) ?? null;
  const adUlke = new Map(Object.entries(d.ad_ulke || {}).map(([a, u]) => [norm(a), u]));   // büyük/küçük harf farkı tutsun
  const tum = d.maclar.map(r => ({ id: r[0], tarih: r[1], sezon: r[2], lig: r[3], tur: r[4], ev: bagla(r[5], r[12]), dep: bagla(r[6], r[13]), eg: r[7], dg: r[8], ep: r[9], dp: r[10], durum: r[11], evAd: r[12], depAd: r[13] }));
  const turk = id => KULUP.get(id)?.yerli;
  const kulupler = [...tum.reduce((m, x) => { for (const k of [x.ev, x.dep]) if (turk(k)) m.set(k, (m.get(k) || 0) + 1); return m; }, new Map())].sort((a, b) => b[1] - a[1]);
  const ligler = [...new Set(tum.map(m => m.lig))];
  const ciz = () => {
    const D = sabit ? kulupUlkeDurum : avrupaDurum;
    // her maç, Türk tarafının bakışıyla (iki Türk takımı karşılaştıysa — Süper Kupa vb. — dışarıda kalır)
    const satir = [];
    for (const m of tum) {
      if (m.eg == null || (D.yar && m.lig !== D.yar)) continue;
      const evT = !!turk(m.ev), depT = !!turk(m.dep);
      if (evT === depT) continue;
      const biz = evT ? m.ev : m.dep, rakip = evT ? m.dep : m.ev;
      if (D.kulup && biz !== +D.kulup) continue;
      const a = evT ? m.eg : m.dg, y = evT ? m.dg : m.eg;
      satir.push({ ...m, biz, rakip, rakipAd: evT ? m.depAd : m.evAd, a, y, saha: evT ? "E" : "D", s: sonuc(a, y), ulke: KULUP.get(rakip)?.ulke || adUlke.get(norm(evT ? m.depAd : m.evAd)) || "" });
    }
    const tablo = new Map();
    for (const m of satir) {
      const x = tablo.get(m.ulke) || { ulke: m.ulke, O: 0, G: 0, B: 0, M: 0, AG: 0, YG: 0, rakip: new Set() };
      x.O++; x[m.s]++; x.AG += m.a; x.YG += m.y; x.rakip.add(m.rakip ?? m.rakipAd); tablo.set(m.ulke, x);
    }
    const anahtar = { O: x => x.O, G: x => x.G, B: x => x.B, M: x => x.M, AG: x => x.AG, YG: x => x.YG, Av: x => x.AG - x.YG, Y: x => x.G / x.O, ad: x => ulkeAd(x.ulke) };
    const l = [...tablo.values()].sort((p, q) => { const f = anahtar[D.sira], a = f(p), b = f(q); return (typeof a === "string" ? a.localeCompare(b, "tr") : a - b) * (D.ters ? -1 : 1) || q.O - p.O; });
    const top = satir.reduce((t, m) => (t.O++, t[m.s]++, t.AG += m.a, t.YG += m.y, t), { O: 0, G: 0, B: 0, M: 0, AG: 0, YG: 0 });
    const ayrinti = D.ulke !== null ? satir.filter(m => m.ulke === D.ulke).sort((p, q) => q.tarih.localeCompare(p.tarih)) : [];
    kap.innerHTML = `${baslik}
      <p class="soluk not">${sabit ? `${esc(kulupAd(sabit))} kulübünün Avrupa kupası maçları, rakibin ülkesine göre` : "Türk kulüplerinin Avrupa kupası maçları, rakibin ülkesine göre"}. Bir ülkeye tıklayınca o ülke takımlarıyla oynanan maçlar açılır.</p>
      <div class="filtre">
        ${sabit ? "" : `<select id="avKulup" aria-label="Kulüp"><option value="">Bütün Türk kulüpleri</option>${kulupler.map(([id, n]) => `<option value="${id}" ${+D.kulup === id ? "selected" : ""}>${esc(kulupAd(id))} (${n})</option>`).join("")}</select>`}
        <select id="avYar" aria-label="Kupa"><option value="">Bütün kupalar</option>${ligler.map(y => `<option ${D.yar === y ? "selected" : ""}>${esc(y)}</option>`).join("")}</select>
        <span class="soluk">${top.O} maç · ${top.G}G ${top.B}B ${top.M}M · ${top.AG}-${top.YG}</span>
      </div>
      <div class="rakip-mozaik bolum-ic">${[...l].sort((p, q) => q.O - p.O || ulkeAd(p.ulke).localeCompare(ulkeAd(q.ulke), "tr")).map(x => { const pp = (x.G + x.B / 2) / x.O;
        return `<a href="#" data-u="${x.ulke}" class="rm ${x.O >= 25 ? "b3" : x.O >= 10 ? "b2" : ""}${D.ulke === x.ulke ? " secili" : ""}" style="--p:${pp.toFixed(3)}" title="${esc(ulkeAd(x.ulke))}: ${x.O} maç, ${x.G} G, ${x.B} B, ${x.M} M, gol ${x.AG}-${x.YG}">
          <span class="rm-ad">${ulkeHtml(x.ulke)}</span><span class="rm-say"><b>${x.G}-${x.B}-${x.M}</b> <small>${x.O} maç</small></span>
          <span class="rm-cubuk"><i class="g" style="width:${yuzde(x.G, x.O)}%"></i><i class="b" style="width:${yuzde(x.B, x.O)}%"></i><i class="m" style="width:${yuzde(x.M, x.O)}%"></i></span></a>`; }).join("")}</div>
      <p class="soluk not">Renk, Türk tarafının puan payı (galibiyet 1, beraberlik ½): yeşil üstün, kırmızı rakipler üstün. Karta ya da satıra tıklayınca maçlar açılır.</p>
      <div class="tablo-kap bolum-ic"><table class="tablo"><thead><tr>
        ${[["ad", "Ülke"], ["O", "O"], ["G", "G"], ["B", "B"], ["M", "M"], ["AG", "AG"], ["YG", "YG"], ["Av", "Av"], ["Y", "G%"]].map(([k, a]) => `<th class="sirala ${k === "ad" ? "" : "s"}" data-k="${k}">${a}${D.sira === k ? (D.ters ? " ↓" : " ↑") : ""}</th>`).join("")}
        <th class="s gizle-mobil">Rakip</th></tr></thead>
        <tbody>${l.map(x => `<tr class="${D.ulke === x.ulke ? "vurgu-sat" : ""}" data-u="${x.ulke}" style="cursor:pointer"><td class="ad">${ulkeHtml(x.ulke)}</td><td class="s">${x.O}</td><td class="s">${x.G}</td><td class="s">${x.B}</td><td class="s">${x.M}</td>
          <td class="s">${x.AG}</td><td class="s">${x.YG}</td><td class="s">${x.AG - x.YG > 0 ? "+" : ""}${x.AG - x.YG}</td><td class="s">%${yuzde(x.G, x.O)}</td><td class="s gizle-mobil">${x.rakip.size}</td></tr>`).join("")}</tbody></table></div>
      ${D.ulke !== null ? `<div class="kart bolum"><h3>${ulkeHtml(D.ulke)} — ${ayrinti.length} maç</h3><div class="tabelalar">${ayrinti.map(m => tabelaSatir({
        id: m.id, tarih: m.tarih, lig: m.lig, tur: m.tur, saha: m.saha, kulup: m.biz, takim: kulupAd(m.biz), rakipId: m.rakip, rakip: m.rakip != null ? kulupAd(m.rakip) : m.rakipAd,
        a: m.a, y: m.y, pa: m.saha === "E" ? m.ep : m.dp, py: m.saha === "E" ? m.dp : m.ep, durum: m.durum, s: m.s }, true)).join("")}</div></div>` : ""}`;
    kap.querySelector("#avKulup")?.addEventListener("change", e => { D.kulup = e.target.value; D.ulke = null; ciz(); });
    kap.querySelector("#avYar").addEventListener("change", e => { D.yar = e.target.value; D.ulke = null; ciz(); });
    kap.querySelectorAll("th.sirala").forEach(th => th.addEventListener("click", () => { if (D.sira === th.dataset.k) D.ters = !D.ters; else { D.sira = th.dataset.k; D.ters = th.dataset.k !== "ad"; } ciz(); }));
    kap.querySelectorAll("tr[data-u], .rm[data-u]").forEach(tr => tr.addEventListener("click", e => { e.preventDefault(); D.ulke = D.ulke === tr.dataset.u ? null : tr.dataset.u; ciz(); kap.querySelector(".kart.bolum")?.scrollIntoView({ block: "nearest", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); }));
  };
  ciz();
}

// ---------------------------------------------------------------- sezonlar
// sezon özetleri (sezon_ozet.py üretir): şampiyon, kupa galibi, Süper Lig takım/maç/gol, çıkan ve düşenler
const sezonOzetAl = () => al(`sezon_ozet.json?s=${OZET.surum || ""}`).then(d => d.sezon).catch(() => ({}));
const golOrt = sl => sl && sl[1] ? (sl[2] / sl[1]).toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : null;
const formaSerit = id => { const r = KULUP.get(id)?.renk; return r?.length ? `--f1:${r[0]};--f2:${r[1] || r[0]}` : ""; };
async function sezonlarSayfa() {
  document.title = "Sezonlar · Türk Futbol Arşivi";
  const Z = await sezonOzetAl();
  const on = new Map();
  for (const s of [...OZET.sezonlar].reverse()) { const d = s.slice(0, 3) + "0"; (on.get(d) || on.set(d, []).get(d)).push(s); }
  // süzgeç: en çok şampiyon olan dört kulüp + diğerleri
  const say = new Map();
  for (const o of Object.values(Z)) if (o.sampiyon != null) say.set(o.sampiyon, (say.get(o.sampiyon) || 0) + 1);
  const buyuk = [...say].sort((a, b) => b[1] - a[1]).slice(0, 4).map(x => x[0]);
  const kisa = id => KULUP.get(id)?.ad ?? "?";
  const kart = s => {
    const o = Z[s] || {}, sp = o.sampiyon ?? o.lider, surer = o.sampiyon == null && o.lider != null;
    const k1 = o.k?.["1"], ort = golOrt(o.sl);
    const grup = o.sampiyon == null ? "" : buyuk.includes(o.sampiyon) ? String(o.sampiyon) : "diger";
    return `<a class="sezon-kart${sp != null ? " renkli" : ""}" href="#/${K}sezon/${s}" data-sp="${grup}" style="${sp != null ? formaSerit(sp) : ""}">
      <span class="sk-yil">${s.length > 4 ? `${s.slice(0, 4)}<small>–${s.slice(7)}</small>` : s}</span>
      ${sp != null ? `<span class="sk-sp">${logoImg(sp)}<span><b>${esc(kisa(sp))}</b><small>${surer ? "lider, sezon sürüyor" : "şampiyon"}</small></span></span>`
        : `<span class="sk-sp bos"><small>${o.sl?.[0] ? "şampiyon belirsiz" : "Süper Lig yok"}</small></span>`}
      <span class="sk-alt">${o.kupa != null ? `<span title="Türkiye Kupası galibi">Kupa: ${esc(kisa(o.kupa))}</span>` : ""}
        ${o.sl?.[0] ? `<span>${o.sl[0]} takım${ort ? ` · ${ort} gol/maç` : ""}</span>` : `<span>${sayiYaz(o.mac || 0)} maç</span>`}
        ${k1?.d?.length ? `<span class="sk-dus" title="Süper Lig'den düşenler: ${esc(k1.d.map(kisa).join(", "))}">↓ ${k1.d.length} düştü</span>` : ""}</span></a>`;
  };
  icerik.innerHTML = `<div class="sayfa-bas"><div><h1>Sezonlar</h1><p class="soluk">1959'dan bugüne her sezon: Süper Lig şampiyonu, kupa galibi ve ligin gol ortalaması. Puan tabloları maç sonuçlarından hesaplanır. Sezon sayfalarında Süper Lig'den PGL'ye beş profesyonel kademenin altında, 2007-08'den bu yana il amatör ligleri de var: Süper Amatör (6.), 1. Amatör (7.), 2. Amatör (8. kademe).</p>
    <p><a class="bag" href="#/eski">1959 öncesi →</a> <span class="soluk">Millî Küme, Türkiye Futbol Şampiyonası, Başbakanlık ve Federasyon kupaları (1924-1958)</span></p></div></div>
    <div class="cipler sezon-suz" role="group" aria-label="Şampiyona göre vurgula"><button class="cip aktif" data-k="">Tümü</button>${buyuk.map(id => `<button class="cip" data-k="${id}" style="${formaSerit(id)}">${logoImg(id)}${esc(kisa(id))} <b>${say.get(id)}</b></button>`).join("")}<button class="cip" data-k="diger">Diğer şampiyonlar <b>${[...say].filter(([id]) => !buyuk.includes(id)).reduce((t, x) => t + x[1], 0)}</b></button></div>
    <div class="sezon-zaman">${[...on].map(([d, ss]) => `<section class="sz-on"><h2>${d}'lar</h2><div class="sezon-kartlar">${ss.map(kart).join("")}</div></section>`).join("")}</div>`;
  const kap = icerik.querySelector(".sezon-zaman");
  icerik.querySelector(".sezon-suz").addEventListener("click", e => {
    const b = e.target.closest("button"); if (!b) return;
    icerik.querySelectorAll(".sezon-suz .cip").forEach(x => x.classList.toggle("aktif", x === b));
    kap.classList.toggle("suzulu", !!b.dataset.k);
    kap.querySelectorAll(".sezon-kart").forEach(k => k.classList.toggle("eslesir", !!b.dataset.k && k.dataset.sp === b.dataset.k));
  });
}
// sezon sayfasının lig seçicisinde PGL'nin altındaki il amatör ligleri (6.-8. kademe), amatör bölümündeki sayfalarına bağlantı
let AMATOR_KADEME_SZ = null;
async function amatorKademeCiz(el, sezon) {
  AMATOR_KADEME_SZ ||= al("data/amator/kademe.json", { cache: "no-cache" }).catch(() => ({}));
  const o = (await AMATOR_KADEME_SZ)[sezon];
  if (!o || !el?.isConnected) return;
  el.insertAdjacentHTML("beforeend", Object.entries(AMATOR_KADEME).filter(([, [dz]]) => o[dz]).map(([k, [dz, ad]]) =>
    `<a class="cip cip-amator" href="#/amator/${dz}/${sezon}" title="${k}. kademe: ${o[dz][0]} il, ${sayiYaz(o[dz][1])} maç">${esc(ad)} <small>${o[dz][0]} il</small></a>`).join(""));
}
async function sezonSayfa(sezon) {
  document.title = `${sezon} · Türk Futbol Arşivi`;
  icerik.innerHTML = `<div class="yukleniyor">${esc(sezon)} yükleniyor…</div>`;
  const d = await al(`data/sezon/${sezon}.json?s=${OZET.surum || ""}`);
  const ms = d.maclar.map(r => ({ id: r[0], tarih: r[1], yar: r[2], lig: r[3], kademe: r[4], tur: r[5], po: r[6] === "p" || r[6] === "x", iptal: r[6] === "x", ev: r[7], evAd: r[8], dep: r[9], depAd: r[10], eg: r[11], dg: r[12], ep: r[13], dp: r[14], durum: r[15], saat: r[17] }));
  const i = OZET.sezonlar.indexOf(sezon);
  const onceki = OZET.sezonlar[i - 1], sonraki = OZET.sezonlar[i + 1];
  const gruplar = new Map();
  for (const m of ms) if ((m.yar === "L" || m.yar === "T") && !m.po) {
    const k = `${m.yar}|${m.kademe ?? 9}|${m.lig}|${m.tur}`;
    (gruplar.get(k) || gruplar.set(k, { yar: m.yar, kademe: m.kademe, lig: m.lig, grup: m.tur, ms: [] }).get(k)).ms.push(m);
  }
  const sirali = [...gruplar.values()].sort((a, b) => (a.yar === "T") - (b.yar === "T") || (a.kademe ?? 9) - (b.kademe ?? 9) || a.lig.localeCompare(b.lig, "tr") || String(a.grup).localeCompare(String(b.grup), "tr", { numeric: true }));
  // resmi puan durumu (TFF / Maçkolik arşivi): puan silmeleri her haftaya, son haftada sıra ve puan (oynanan maçlar tutuyorsa)
  for (const g of sirali) {
    const r = d.resmi?.[`${g.yar}|${g.kademe}|${g.grup || ""}`];
    if (!r) continue;
    g.silme = new Map(r.filter(x => x[0] != null && x[9]).map(x => [x[0], x[9]]));
    g.resmiKaynak = r[0][10] === "tff" ? "TFF puan durumu" : "Maçkolik puan durumu";
    if (r.every(x => x[0] != null)) { g.resmi = r.map(([id, ad, O, G, B, M, AG, YG, P]) => ({ id, ad, O, G, B, M, AG, YG, Av: AG - YG, P })); g.resmiDenetle = true; }
  }
  const p = puan(sezon);
  const Z = await sezonOzetAl();
  const kupa = ms.filter(m => m.yar === "K"), ozel = [...new Set(ms.filter(m => m.yar === "O").map(m => m.lig))].map((lig, i) => ({ k: "oz" + i, lig, ms: ms.filter(m => m.yar === "O" && m.lig === lig) })), avrupa = ms.filter(m => m.yar === "A"), po = ms.filter(m => (m.yar === "L" || m.yar === "T") && m.po);
  const turlara = l => { const t = new Map(); for (const m of l) (t.get(m.tur || m.lig) || t.set(m.tur || m.lig, []).get(m.tur || m.lig)).push(m); return [...t]; };
  const o = Z[sezon] || {}, kul = id => KULUP.get(id)?.ad ?? "?";
  const kutu = (baslik, id, ek = "") => id != null ? `<a class="oz-kutu" href="#/${K}kulup/${id}" style="${formaSerit(id)}">${logoImg(id)}<span><small>${baslik}</small><b>${esc(kul(id))}</b>${ek}</span></a>` : "";
  const liste = (l, cls, baslik) => l?.length ? `<div class="oz-liste ${cls}"><small>${baslik}</small><span>${l.map(id => `<a href="#/${K}kulup/${id}">${logoImg(id)}${esc(kul(id))}</a>`).join("")}</span></div>` : "";
  icerik.innerHTML = `
  <div class="sayfa-bas"><h1>${esc(sezon)} sezonu</h1>
    <div class="yan-yana">${onceki ? `<a class="cip" href="#/${K}sezon/${onceki}">← ${onceki}</a>` : ""}${sonraki ? `<a class="cip" href="#/${K}sezon/${sonraki}">${sonraki} →</a>` : ""}</div></div>
  <section class="sezon-ozet" id="szOzet" aria-label="Sezon özeti (seçili lig)" aria-live="polite">
    ${sirali.length ? "" : `${kutu(o.sampiyon != null ? "Süper Lig şampiyonu" : "Süper Lig lideri", o.sampiyon ?? o.lider)}${kutu("Türkiye Kupası", o.kupa)}`}
  </section>
  <p class="soluk not">${sayiYaz(ms.length)} maç · Puan tabloları sonuçlardan hesaplandı (galibiyet ${p} puan). ${d.resmi ? "Puan silme cezaları resmi puan durumundan; son haftanın sırası ve puanları da oradan (averaj kuralı dahil)." : "Puan silme ve averaj kuralı farkları dahil değil."}</p>
  <nav class="sekmeler">${sirali.length ? `<a href="#lig" data-k="lig" class="aktif">Lig</a>` : ""}${po.length ? `<a href="#po" data-k="po">Play-off / baraj</a>` : ""}${kupa.length ? `<a href="#kupa" data-k="kupa">Türkiye Kupası</a>` : ""}${ozel.map(o => `<a href="#${o.k}" data-k="${o.k}">${esc(o.lig)}</a>`).join("")}${avrupa.length ? `<a href="#avrupa" data-k="avrupa">Avrupa</a>` : ""}</nav>
  <h2 class="gorunmez">Puan tabloları</h2>
  <div id="sz-lig"></div>
  <div id="sz-po" hidden><p class="soluk not">Normal sezondan sonra oynanan yükselme play-off'ları, düşme barajları ve gruplar arası final maçları. Puan tablolarına girmez. Turlar (yarı final, final...) TFF'nin yazdığı yerde ondan, yazmadığı yerde eşleşmelerden çıkarıldı.</p>
    ${playoffHtml(po, ms)}</div>
  <div id="sz-kupa" hidden>${turlara(kupa).map(([t, l]) => `<div class="kart" style="margin-bottom:12px"><h3>${esc(t)}</h3>${macListesi(l)}</div>`).join("")}</div>
  ${ozel.map(o => `<div id="sz-${o.k}" hidden>${macListesi(o.ms)}</div>`).join("")}
  <div id="sz-avrupa" hidden>${turlara(avrupa.map(m => ({ ...m, tur: `${m.lig}${m.tur ? " · " + m.tur : ""}` }))).map(([t, l]) => `<div class="kart" style="margin-bottom:12px"><h3>${esc(t)}</h3>${macListesi(l)}</div>`).join("")}</div>`;
  // özet şeridi seçili lige göre (sezon.js ozetCiz); gol kralı TFF istatistiklerinden, kademe kademe
  const kral = kd => BOLUM !== "erkek" ? Promise.resolve(null) : al(`data/tff/istatistik.json?s=${OZET.surum || ""}`).then(d => {
    const l = d.krallar?.[sezon]?.[kd]; if (!l?.length) return null;
    return l.filter(x => x[2] === l[0][2]).map(x => ({ kisi: x[0], ad: x[1], gol: x[2], kulup: x[4] }));
  });
  if (sirali.length) ligBolumu($("#sz-lig"), sezon, sirali, Z, { ozet: $("#szOzet"), kupa: o.kupa, kral });
  if (sirali.length && BOLUM === "erkek") amatorKademeCiz($("#sz-lig .lig-sec"), sezon);
  const ilk = sirali.length ? "lig" : po.length ? "po" : kupa.length ? "kupa" : ozel.length ? ozel[0].k : "avrupa";
  const goster = k => { ["lig", "po", "kupa", ...ozel.map(o => o.k), "avrupa"].forEach(x => { const e = $("#sz-" + x); if (e) e.hidden = x !== k; }); icerik.querySelectorAll(".sekmeler a").forEach(a => a.classList.toggle("aktif", a.dataset.k === k)); };
  icerik.querySelectorAll(".sekmeler a").forEach(a => a.addEventListener("click", e => { e.preventDefault(); goster(a.dataset.k); }));
  goster(ilk);
}
// ---------------------------------------------------------------- play-off turları
// Aynı ligin play-off maçları, birbiriyle oynamış takım kümelerine (eşleşme ağaçlarına) ayrılır. Her ağaçta iki takımın
// maçları bir eşleşmedir (tek maç ya da iki ayak); tur = takımların bir önceki eşleşmesinin turu + 1. En son tur final,
// bir önceki yarı final... Son turda iki eşleşme varsa önceki turu kazananlarınki final, diğeri 3.lük maçı.
// Takım sayısından çok eşleşme varsa (herkes herkesle) ağaç değil, play-off grubudur.
const TFF_TUR = [[/^final/i, "Final"], [/^yar[ıi] ?final/i, "Yarı final"], [/^çeyrek ?final/i, "Çeyrek final"], [/^(\d)\. ?tur/i, m => `${m[1]}. tur`]];
function tffTur(t) { for (const [re, ad] of TFF_TUR) { const m = String(t || "").match(re); if (m) return typeof ad === "function" ? ad(m) : ad; } return null; }
function playoffHtml(po, ms) {
  const takim = (m, s) => s === "ev" ? (m.ev ?? "a" + m.evAd) : (m.dep ?? "a" + m.depAd);
  const grupOf = new Map();   // takımın normal sezondaki grubu
  for (const m of ms) if (m.yar === "L" && !m.po && m.tur) for (const s of ["ev", "dep"]) grupOf.set(takim(m, s), m.tur);
  const ligler = new Map();
  for (const m of po) (ligler.get(m.lig) || ligler.set(m.lig, []).get(m.lig)).push(m);
  const sirali = [...ligler].sort((a, b) => (a[1][0].kademe ?? 9) - (b[1][0].kademe ?? 9) || a[0].localeCompare(b[0], "tr"));
  return sirali.map(([lig, l]) => {
    l = [...l].sort((a, b) => (a.tarih || "").localeCompare(b.tarih || ""));
    // eşleşme ağaçları: birlikte oynamış takımlar (birleşim-bul)
    const ata = new Map(), bul = x => { while (ata.get(x) !== x) x = ata.get(x); return x; };
    for (const m of l) for (const s of ["ev", "dep"]) if (!ata.has(takim(m, s))) ata.set(takim(m, s), takim(m, s));
    for (const m of l) { const a = bul(takim(m, "ev")), b = bul(takim(m, "dep")); if (a !== b) ata.set(a, b); }
    const agaclar = new Map();
    for (const m of l) (agaclar.get(bul(takim(m, "ev"))) || agaclar.set(bul(takim(m, "ev")), []).get(bul(takim(m, "ev")))).push(m);
    const bolumler = [...agaclar.values()].map(ml => {
      const esl = new Map();   // eşleşme: takım çifti
      for (const m of ml) { const k = [takim(m, "ev"), takim(m, "dep")].map(String).sort().join("|"); (esl.get(k) || esl.set(k, { ms: [] }).get(k)).ms.push(m); }
      const es = [...esl.values()].sort((a, b) => (a.ms[0].tarih || "").localeCompare(b.ms[0].tarih || ""));
      const takimlar = new Set(ml.flatMap(m => [takim(m, "ev"), takim(m, "dep")]));
      const grupMu = es.length > takimlar.size;
      const kazanan = e => {   // toplam skor, eşitse son maçın penaltıları
        const t = new Map();
        // yalnız penaltı skoru bilinen tek maç (2006-2010 yükselme): penaltıları kazanan
        for (const m of e.ms) { if (m.eg == null) return e.ms.length === 1 && m.ep != null ? (m.ep > m.dp ? takim(m, "ev") : takim(m, "dep")) : null; t.set(takim(m, "ev"), (t.get(takim(m, "ev")) || 0) + m.eg); t.set(takim(m, "dep"), (t.get(takim(m, "dep")) || 0) + m.dg); }
        const [[a, ga], [b, gb]] = [...t];
        if (ga !== gb) return ga > gb ? a : b;
        const s = e.ms.at(-1); if (s.ep == null) return null;
        return s.ep > s.dp ? takim(s, "ev") : takim(s, "dep");
      };
      const son = new Map(), kazandi = new Map();
      for (const e of es) {
        const [a, b] = [takim(e.ms[0], "ev"), takim(e.ms[0], "dep")];
        e.tur = 1 + Math.max(son.get(a) || 0, son.get(b) || 0);
        e.onceKazandi = [a, b].every(x => kazandi.get(x) !== false && son.has(x));
        son.set(a, e.tur); son.set(b, e.tur);
        const w = kazanan(e); kazandi.set(a, w == null ? undefined : w === a); kazandi.set(b, w == null ? undefined : w === b);
      }
      const enUst = Math.max(...es.map(e => e.tur));
      const sonTur = es.filter(e => e.tur === enUst);
      for (const e of es) {
        const tff = tffTur(e.ms.at(-1).tur);
        if (grupMu) e.ad = "Play-off grubu";
        else if (tff) e.ad = tff;
        else if (es.length === 1) {
          const g = [...takimlar].map(t => grupOf.get(t));
          e.ad = g[0] && g[1] && g[0] !== g[1] ? "Final" : "Eşleşme";
        } else if (e.tur === enUst) e.ad = sonTur.length === 2 && !e.onceKazandi && sonTur.some(x => x.onceKazandi) ? "3.lük maçı" : "Final";
        else e.ad = enUst - e.tur === 1 ? "Yarı final" : enUst - e.tur === 2 ? "Çeyrek final" : `${e.tur}. tur`;
      }
      // grup adı: ağaçtaki takımların normal sezon grubu tekse
      const gruplar = new Set([...takimlar].map(t => grupOf.get(t)).filter(Boolean));
      const tarih = ml.at(-1).tarih;
      return { es, baslik: gruplar.size === 1 ? `${[...gruplar][0]} play-off'u` : null, tarih };
    }).sort((a, b) => (a.baslik || "").localeCompare(b.baslik || "", "tr", { numeric: true }) || a.tarih.localeCompare(b.tarih));
    const SIRA = ["1. tur", "2. tur", "3. tur", "Çeyrek final", "Yarı final", "3.lük maçı", "Final", "Eşleşme", "Play-off grubu"];
    const bolumHtml = b => {
      const turlar = new Map();
      for (const e of b.es) (turlar.get(e.ad) || turlar.set(e.ad, []).get(e.ad)).push(...e.ms);
      return [...turlar].sort((x, y) => SIRA.indexOf(x[0]) - SIRA.indexOf(y[0]) || x[1][0].tarih.localeCompare(y[1][0].tarih))
        .map(([ad, l2]) => `<div class="po-tur"><span class="rozet${ad === "Final" ? " final" : ""}">${esc(ad)}</span>${macListesi(l2.sort((a, c) => a.tarih.localeCompare(c.tarih)))}</div>`).join("");
    };
    return `<div class="kart" style="margin-bottom:12px"><h3>${esc(lig)}</h3>${bolumler.map((b, i) =>
      `${bolumler.length > 1 ? `<h4 class="po-agac">${esc(b.baslik || `${i + 1}. eşleşme ağacı`)}</h4>` : ""}${bolumHtml(b)}`).join("")}</div>`;
  }).join("");
}

function macListesi(ms) {
  if (!ms.length) return `<div class="bos">Maç yok.</div>`;
  return `<div style="overflow-x:auto"><table class="tablo mac-liste"><tbody>${ms.map(m => `<tr><td class="soluk">${tarihYaz(m.tarih)}</td>
    <td class="ad" style="text-align:right">${kulupBag(m.ev, m.evAd)}</td><td class="o skor">${skorBag(m.id, skorYaz(m.eg, m.dg, m.ep, m.dp, m.durum))}</td><td class="ad">${kulupBag(m.dep, m.depAd)}</td></tr>`).join("")}</tbody></table></div>`;
}

// ---------------------------------------------------------------- tüm zamanlar rekorları
const SERI_AD = {
  yenilmez: ["Yenilmezlik serisi", "Art arda yenilmediği maç"],
  ic_yenilmez: ["İç sahada yenilmezlik", "İç sahada art arda yenilmediği maç"],
  dis_yenilmez: ["Deplasmanda yenilmezlik", "Deplasmanda art arda yenilmediği maç"],
  galibiyet: ["Galibiyet serisi", "Art arda kazandığı maç"],
  galibiyetsiz: ["Galibiyetsiz seri", "Art arda kazanamadığı maç"],
  golyemeden: ["Gol yemeden seri", "Kalesini art arda gole kapattığı maç"],
  golsuz: ["Gol atamama serisi", "Art arda gol atamadığı maç"],
};
const rekorDurum = { tablo: 20, acik: new Set() };

async function rekorlarSayfa(kap) {
  document.title = `${BOLUM === "kadin" ? "Kadın futbolu rekorları" : "Tüm zamanlar rekorları"} · Türk Futbol Arşivi`;
  icerik.innerHTML = `<div class="yukleniyor">Rekorlar yükleniyor…</div>`;
  const [R, TR] = await Promise.all([al(`${V}rekorlar.json?s=${OZET.surum || ""}`), al(`${V}tff/rekor.json?s=${OZET.surum || ""}`).catch(() => null)]);
  if (!R.veri[kap]) kap = R.kapsamlar[0][0];   // eski önbellekteki dosyada olmayan sekme
  // 1959 öncesi dahil: sitede kulübü olmayan eski kulüpler "e<sıra>" kimliğiyle (R.ek_kulup: [ad, logo]); maçın sezon sayfası m[14]
  const EKK = R.ek_kulup || {}, ekLogo = id => EKK[id]?.[1] ? `<img class="logo-k" src="logo/${EKK[id][1]}.png" alt="" loading="lazy">` : "";
  const kB = (id, ad) => typeof id === "string" ? `${ekLogo(id)}${esc(ad ?? EKK[id]?.[0] ?? "?")}` : kulupBag(id, ad);
  const lgR = id => typeof id === "string" ? ekLogo(id) : logoImg(id), kisaR = (id, ad) => typeof id === "string" ? ad : kisaAd(id, ad);
  const szH = m => m[14] ? `#/${m[14]}` : `#/${K}sezon/${m[1]}`;
  const v = R.veri[kap];
  const kapAd = Object.fromEntries(R.kapsamlar)[kap];
  if (!v.tablo) v.tablo = null;
  const lig = kap !== "kupa";
  const sira = (l, f) => { let r = 0, onceki; return l.map((x, i) => { const d = f(x); if (d !== onceki) { r = i + 1; onceki = d; } return r; }); };

  // rekor maçının yarışması, kaynaklardaki farklı yazımlar tek biçime: "3.Lig" -> "3. Lig", "Grup 4"/"04"/"4.GRUP" -> "4. Grup"
  const REKOR_LIG = { "1.Ligi": "1. Lig", "Milli Ligi": "Millî Lig", "1.Ligi / Milli Ligi": "Millî Lig", "2.Futbol Ligi": "2. Lig" };
  const rekorYarisma = (lig, tur) => {
    const nokta = x => x.replace(/(\d)\.(?=\p{L})/gu, "$1. ");
    lig = REKOR_LIG[lig] || nokta(lig || "");
    tur = nokta((tur || "").trim().replace(/^Kupa /, "")).replace(/GRUP/g, "Grup");
    let r;
    if (/^\d+$/.test(tur)) tur = `${+tur}. Grup`;
    else if ((r = tur.match(/^Grup (\d+)$/))) tur = `${r[1]}. Grup`;
    else if ((r = tur.match(/^(?:Grup )?([A-Z])$/))) tur = `${r[1]} Grubu`;
    else if (/^(Beyaz|Kırmızı|Yeşil|Mavi|Sarı)$/.test(tur)) tur = `${tur} Grup`;
    else if (tur === "Lig") tur = "";
    return esc(lig) + (tur ? ` · ${esc(tur)}` : "");
  };
  const macTablo = (l, id) => {
    const r = sira(l, m => id === "gollu" ? m[8] + m[9] : `${Math.abs(m[8] - m[9])}|${Math.max(m[8], m[9])}`);
    const acik = rekorDurum.acik.has(id), n = acik ? l.length : 10;
    return `<div class="tablo-kap rekor-tablo-kap"><table class="tablo rekor-tablo"><tbody>${l.slice(0, n).map((m, i) => `<tr class="rk-ust">
      <td class="s sira" rowspan="2">${r[i]}</td><td class="tarih" rowspan="2">${tarihYaz(m[0])}<br><a class="bag" href="${szH(m)}">${esc(m[1])}</a></td>
      <td class="ad" style="text-align:right" title="${esc(m[5])}">${kB(m[4], m[5])}</td><td class="o skor">${m[15] ? `<a class="skor bagli" href="#/${m[15]}">${skorYaz(m[8], m[9], m[10], m[11], m[12])}</a>` : skorBag(m[13], skorYaz(m[8], m[9], m[10], m[11], m[12]))}</td><td class="ad" title="${esc(m[7])}">${kB(m[6], m[7])}</td></tr>
      <tr class="rk-alt"><td class="yar" colspan="3">${rekorYarisma(m[2], m[3])}</td></tr>`).join("")}</tbody></table></div>
      ${l.length > 10 ? `<button class="dugme daha" data-ac="${id}">${acik ? "Daha az göster" : `İlk ${l.length}'i göster`}</button>` : ""}`;
  };
  const seriKart = k => {
    const l = v.seriler[k] || [], r = sira(l, s => s[1]);
    const acik = rekorDurum.acik.has(k), n = acik ? l.length : 10;
    return `<div class="kart rekor-kart"><h3>${SERI_AD[k][0]}</h3><p class="soluk aciklama">${SERI_AD[k][1]}</p>
      <ol class="sirali">${l.slice(0, n).map((s, i) => `<li><span class="sira">${r[i]}</span><span class="kim">${kB(s[0])}
        <small class="soluk">${tarihYaz(s[2])} – ${s[6] ? "<b>sürüyor</b>" : tarihYaz(s[3])}</small></span>
        <b class="n">${s[1]}</b></li>`).join("") || `<li class="soluk">—</li>`}</ol>
      ${l.length > 10 ? `<button class="dugme daha" data-ac="${k}">${acik ? "Daha az" : `İlk ${l.length}`}</button>` : ""}</div>`;
  };
  const sayimKart = (id, baslik, aciklama, l) => {
    const r = sira(l, x => x[1]);
    const acik = rekorDurum.acik.has(id), n = acik ? l.length : 10;
    return `<div class="kart rekor-kart"><h3>${baslik}</h3><p class="soluk aciklama">${aciklama}</p>
      <ol class="sirali">${l.slice(0, n).map((x, i) => `<li><span class="sira">${r[i]}</span><span class="kim">${kB(x[0])}
        <small class="soluk">${sayiYaz(x[2])} maçta · %${yuzde(x[1], x[2])}</small></span><b class="n">${sayiYaz(x[1])}</b></li>`).join("")}</ol>
      ${l.length > 10 ? `<button class="dugme daha" data-ac="${id}">${acik ? "Daha az" : `İlk ${l.length}`}</button>` : ""}</div>`;
  };
  // bir maçta en çok gol atan futbolcular (TFF maç sayfaları, 1991-92'den)
  const golKap = { tum: x => true, kupa: x => x[8] === "K", pro: x => x[8] === "L", 1: x => x[8] === "L" && x[9] === 1, 2: x => x[8] === "L" && x[9] === 2, 3: x => x[8] === "L" && x[9] === 3, 4: x => x[8] === "L" && x[9] === 4, eski: x => x[8] === "L" && x[9] === 1 };
  const oyuncuGol = () => {
    if (!TR) return "";
    const l = TR.mac_gol.filter(golKap[kap] || (() => false));
    if (!l.length) return "";
    const r = sira(l, x => x[2]), acik = rekorDurum.acik.has("oygol");
    let n = acik ? l.length : 10;
    if (!acik) while (n < l.length && n < 25 && l[n][2] === l[n - 1][2] && r[n] === r[n - 1]) n++;   // 10. sıradaki eşitlikler
    return `<h2 class="bolum">Bir maçta en çok gol atan futbolcular</h2>
    <div class="tablo-kap rekor-tablo-kap"><table class="tablo rekor-tablo"><tbody>${l.slice(0, n).map((x, i) => `<tr>
      <td class="s sira">${r[i]}</td><td class="tarih">${tarihYaz(x[4])}<br><a class="bag" href="#/${K}sezon/${x[5]}">${esc(x[5])}</a></td>
      <td class="ad"><a class="bag" href="#/${K}oyuncu/k${x[0]}">${esc(x[1])}</a><br><small class="soluk">${kulupBag(x[6])}</small></td>
      <td class="o"><b>${x[2]}</b> gol</td><td class="ad"><small class="soluk">Rakip</small> ${kulupBag(x[7])} <small>${skorBag(x[3], "· maç")}</small></td>
      <td class="ek soluk" style="font-size:13px">${esc(x[8] === "L" ? KADEME_AD[x[9]] || "Lig" : YAR_AD[x[8]] || "")}${x[10] ? " · play-off" : ""}</td></tr>`).join("")}</tbody></table></div>
    ${l.length > n ? `<button class="dugme daha" data-ac="oygol">${acik ? "Daha az göster" : `${sayiYaz(l.length)} maçın hepsini göster (3+ gol)`}</button>` : acik ? `<button class="dugme daha" data-ac="oygol">Daha az göster</button>` : ""}
    <p class="soluk not">Kaynak: ${BOLUM === "kadin" ? `${KADIN_KAYNAK}. Kendi kalesine goller hariç, penaltı golleri dahil.` : `TFF maç sayfaları — lig 1991-92'den, Türkiye Kupası 1991-2007${MK_NOT()}. Kendi kalesine goller hariç, penaltı golleri dahil.`}</p>`;
  };
  // tabela kartları: kapsamın zirvesindeki rekorlar büyük skor tabelasında
  const tabelaKart = (baslik, m) => !m ? "" : `<a class="tabela-kart" href="${detayVar(m[13]) ? `#/${K}mac/${m[13]}` : m[15] ? `#/${m[15]}` : szH(m)}">
    <span class="tk-bas">${baslik}</span>
    <span class="tk-skor"><span class="tk-takim">${lgR(m[4])}<span>${esc(kisaR(m[4], m[5]))}</span></span><b>${m[8]}<i>:</i>${m[9]}</b><span class="tk-takim">${lgR(m[6])}<span>${esc(kisaR(m[6], m[7]))}</span></span></span>
    <span class="tk-alt">${tarihYaz(m[0])} · ${rekorYarisma(m[2], m[3])}</span></a>`;
  const oyuncuTabela = () => { const x = TR?.mac_gol.filter(golKap[kap] || (() => false))[0]; return x ? `<a class="tabela-kart" href="#/${K}oyuncu/k${x[0]}">
    <span class="tk-bas">Bir maçta en çok gol</span><span class="tk-skor tk-oyuncu"><b>${x[2]}</b><span class="tk-takim"><span><b class="tk-ad">${esc(x[1])}</b><small>${esc(KULUP.get(x[6])?.ad || "")} – ${esc(KULUP.get(x[7])?.ad || "")}</small></span></span></span>
    <span class="tk-alt">${tarihYaz(x[4])} · ${esc(x[8] === "L" ? KADEME_AD[x[9]] || "Lig" : YAR_AD[x[8]] || "")}</span></a>` : ""; };
  const tablo = () => {
    const l = v.tablo, n = Math.min(rekorDurum.tablo, l.length);
    return `<div class="tablo-kap"><table class="tablo"><thead><tr><th class="s">#</th><th>Kulüp</th><th class="s" title="Sezon">Sz</th><th class="s">O</th><th class="s">G</th><th class="s">B</th><th class="s">M</th>
      <th class="s">AG</th><th class="s">YG</th><th class="s">Av</th><th class="s">P</th></tr></thead>
      <tbody>${l.slice(0, n).map((x, i) => `<tr><td class="s">${i + 1}</td><td class="ad">${kB(x[0])}</td><td class="s">${x[1]}</td><td class="s">${sayiYaz(x[2])}</td>
        <td class="s">${sayiYaz(x[3])}</td><td class="s">${sayiYaz(x[4])}</td><td class="s">${sayiYaz(x[5])}</td><td class="s">${sayiYaz(x[6])}</td><td class="s">${sayiYaz(x[7])}</td>
        <td class="s">${x[6] - x[7] > 0 ? "+" : ""}${sayiYaz(x[6] - x[7])}</td><td class="s"><b>${sayiYaz(x[8])}</b></td></tr>`).join("")}</tbody></table></div>
      ${l.length > n ? `<button class="dugme daha" data-tablo="1">${sayiYaz(l.length - n)} kulüp daha göster</button>` : ""}`;
  };

  const ciz = () => {
    icerik.innerHTML = `
    ${BOLUM_UST[BOLUM] ? `${BOLUM_UST[BOLUM]("rekorlar")}<h2>Tüm zamanlar rekorları</h2>` : "<h1>Tüm zamanlar rekorları</h1>"}
    <nav class="sekmeler">${R.kapsamlar.map(([k, ad]) => `<a href="#/${K}rekorlar/${k}" class="${k === kap ? "aktif" : ""}">${esc(ad)}</a>`).join("")}</nav>
    <p class="soluk">${esc(kapAd)} · ${esc(v.sezon[0])} – ${esc(v.sezon[1])} · ${sayiYaz(v.mac)} maç.
      ${kap === "pro" || kap === "lig" ? `${KADEME_AD[5] ? (kap === "pro" ? `Profesyonel lig seviyeleri (${esc(KADEME_AD[1])} – ${esc(KADEME_AD[4])}) bir arada; ${esc(KADEME_AD[5])} dahil değil.` : `${esc(KADEME_AD[5])} dahil bütün lig seviyeleri bir arada.`) : "Bütün lig seviyeleri bir arada."} Bir kulübün üst ligden alt lige geçişi seriyi bozmaz.` : ""}
      ${kap === "eski" ? `Süper Lig ile 1959 öncesinin lig ve şampiyonluk yarışmaları birlikte: Millî Küme, Türkiye Futbol Şampiyonası, Federasyon Kupası ve şehir ligleri (İstanbul; Ankara ve İzmir ligleri 1959 öncesi bölümüne eklendikçe). Başbakanlık Kupası ve tek tük ünlü maçlar dahil değil. 1959 öncesi maçların çoğunun tarihi kaynakta olmadığı için seriler büyük ölçüde 1959 sonrasından; tablo ve maç rekorları hepsini kapsar. <a class="bag" href="#/eski">1959 öncesi</a>` : ""}</p>
    <div class="tabela-kartlar bolum">${tabelaKart("En farklı galibiyet", v.fark[0])}${tabelaKart("En gollü maç", v.gollu[0])}${tabelaKart("Deplasmanda en farklı", v.dep_fark[0])}${oyuncuTabela()}</div>

    ${v.tablo ? `<h2 class="bolum">Tüm zamanlar tablosu</h2>
    <p class="soluk not">Galibiyet bütün sezonlar için 3 puan sayıldı. ${lig ? "Play-off maçları ve puan silme cezaları dahil değil; hükmen sonuçlar dahil." : "Uzatmada biten maçlar skora göre, penaltıyla biten maçlar beraberlik sayıldı."}</p>
    ${tablo()}` : `<p class="soluk not">Bütün lig seviyeleri ve Türkiye Kupası birlikte. Seriler ve tablolar her yarışma için ayrı sekmelerde.</p>`}

    <h2 class="bolum">Maç rekorları</h2>
    <div class="kart bolum rekor-zaman" id="rekorZaman"></div>
    <div class="izgara genis">
      <div><h3>En farklı galibiyetler</h3>${macTablo(v.fark, "fark")}</div>
      <div><h3>En gollü maçlar</h3>${macTablo(v.gollu, "gollu")}</div>
      <div><h3>Deplasmanda en farklı galibiyetler</h3>${macTablo(v.dep_fark, "dep_fark")}</div>
    </div>
    ${oyuncuGol()}

    ${v.seriler ? `<h2 class="bolum">Seriler</h2>
    <div class="izgara k3">${["yenilmez", "ic_yenilmez", "dis_yenilmez", "galibiyetsiz", "galibiyet", "golyemeden", "golsuz"].map(seriKart).join("")}</div>

    <h2 class="bolum">Toplam maç sayıları</h2>
    <div class="izgara k2">
      ${sayimKart("gy", "Kalesini en çok gole kapatanlar", "Gol yemediği maç sayısı", v.golyemedi)}
      ${sayimKart("gs", "En çok maçta gol atamayanlar", "Gol atamadığı maç sayısı", v.golatamadi)}
    </div>` : ""}
    <p class="soluk not bolum">Seriler kulübün bu kapsamdaki maçlarının tarih sırasıyla sayılır ve sezonlar arası sürer; kulüp bir sezon bu kapsamda yer almazsa seri kesilir.
      Hükmen sonuçlar ile tarihi bilinmeyen maçlar serilere, maç rekorlarına ve gol sayımlarına girmez. Kulüpler bugünkü adlarıyla, maçlar dönemin adlarıyla gösterilir.
      Eski sezonlardaki çok farklı skorlar kaynaklarda yazdığı gibidir.</p>`;
    icerik.querySelectorAll("[data-ac]").forEach(b => b.addEventListener("click", () => {
      const k = b.dataset.ac; rekorDurum.acik.has(k) ? rekorDurum.acik.delete(k) : rekorDurum.acik.add(k);
      const y = scrollY; ciz(); scrollTo(0, y);
    }));
    const nav = icerik.querySelector(".sekmeler"), ak = nav.querySelector(".aktif");
    nav.scrollLeft = ak.offsetLeft - (nav.clientWidth - ak.offsetWidth) / 2;
    icerik.querySelector("[data-tablo]")?.addEventListener("click", () => { rekorDurum.tablo += 100; const y = scrollY; ciz(); scrollTo(0, y); });
    EK.rekorZaman($("#rekorZaman"), v);
  };
  rekorDurum.tablo = 20;
  ciz();
}

// ---------------------------------------------------------------- hakkında
function hakkindaSayfa() {
  document.title = "Hakkında · Türk Futbol Arşivi";
  const eksik = OZET.kapsam.filter(k => k[4] !== k[5]).length;
  icerik.innerHTML = `<div style="max-width:760px">
  <h1>Veri hakkında</h1>
  <p>Bu arşiv, Türkiye'de 1959'dan bu yana oynanan profesyonel lig maçlarını (Süper Lig'den Profesyonelliğe Geçiş Ligi'ne beş kademe), terfi maçlarını, Türkiye Kupası'nı, Süper Kupa'yı ve Türk kulüplerinin resmi Avrupa kupası maçlarını bir araya getirir. Toplam <b>${sayiYaz(OZET.mac)}</b> maç ve <b>${sayiYaz(OZET.kulup)}</b> kulüp var. Site her gün güncellenir${OZET.surum ? `; son güncelleme ${tarihYaz(`${OZET.surum.slice(0, 4)}-${OZET.surum.slice(4, 6)}-${OZET.surum.slice(6, 8)}`)}` : ""}.</p>
  <p>Maçların kadroları, golleri, kartları ve oyuncu değişiklikleri 1990'dan bugüne TFF maç sayfalarından; 1959-1991 Süper Lig ile 1962-1990 Türkiye Kupası ve Süper Kupa maçlarında Maçkolik arşivinden gelir. Oyuncu sayfalarında maç, gol, kart ve dakika istatistikleri, doğum bilgileri, TFF lisans hareketleri (transfer, kiralık, sözleşme), Avrupa ve milli takım maçları yer alır. A Milli Takım ve kadın ligleri ayrı bölümlerdedir.</p>
  <h2 class="bolum">Kaynaklar</h2>
  <ul>
    <li><b>TFF</b>: 1984-85'ten bugüne Süper Lig, 1990-91'den bugüne alt ligler, Profesyonelliğe Geçiş Ligi (2010-11'den), kadın ligleri (2007-08'den) ve Türkiye Kupası; maç sayfaları (kadro 1990-91'den, gol dakikaları 1991-92'den), oyuncu, teknik direktör ve hakem sayfaları, A Milli Takım maçları. Doğum tarihleri TFF kayıtlarındaki gibidir.</li>
    <li><b>Maçkolik</b> (yeni site ve arşiv): 1959-1990 arası ligler, Türkiye Kupası ve Avrupa kupaları; arşivden 1959-1991 Süper Lig ve 1962-1990 Türkiye Kupası ile Süper Kupa kadroları ve gol dakikaları.</li>
    <li><b>UEFA</b>: Avrupa kupası maçlarının kadroları, olayları ve istatistikleri.</li>
    <li><b>RSSSF ve Vikipedi</b>: 1959 öncesi milli küme ve federasyon kupası maçları; 1995-2003 Intertoto maçları; kulüp ardıllıkları ve eski adlar; 1966'dan bugüne Cumhurbaşkanlığı (1980-82'de Devlet Başkanlığı) Kupası, TFF Süper Kupa ve Başbakanlık Kupası maçları (1991-2006 arası TFF maç sayfalarından).</li>
    <li><b>Kulüp logoları</b>: Football Manager topluluk logo paketi (TCM), kulüplerin bugünkü logoları; FM kimlikleri Sortitoutsi'den eşlendi; pakette olmayan kulüplerde Türkçe Vikipedi'deki arma. Kadın kulüplerinde erkek takımıyla aynı kulüpse onun logosu, değilse TFF maç sayfalarındaki kulüp logosu. Logolar kulüplerin tescilli markasıdır.</li>
  </ul>
  <h2 class="bolum">Kulüpler nasıl eşlendi</h2>
  <p>Her kulüp TFF kulüp numarasına göre tanımlanır. 1990 öncesi kayıtlar, puan tablosu imzası ve ad benzerliğiyle TFF numarasına bağlandı. Aynı adı taşıyan ama farklı olan kulüpler (ör. 1984 Muşspor ile 2015 Muşspor) ayrı tutulur; bir kulübün yerine kurulan ya da hakkını devralan kulüp "ardıl" olarak gösterilir. Maçlarda takımın o dönemki adı yazar.</p>
  <h2 class="bolum">Bilinen sınırlar</h2>
  <ul>
    <li>Puan tabloları maç sonuçlarından hesaplanır. Resmi puan durumu bulunan sezonlarda (TFF, Maçkolik arşivi) puan silme cezaları her haftaya uygulanır ve son haftanın sırası ile puanları resmi tablodan alınır.</li>
    <li>Ankara, İstanbul ve İzmir mahalli ligleri kapsam dışıdır.</li>
    <li>Lig gruplarının ${OZET.kapsam.length - eksik} / ${OZET.kapsam.length} tanesinde maç sayısı tam; kalanlar ligden çekilen takımlar, dört devreli gruplar ya da lig içinde oynanan play-off maçlarıdır.</li>
    <li>1990 öncesi 2. ve 3. Lig maçlarında kadro ve gol bilgisi yoktur; 1959-1990 Süper Lig ve kupa maçlarının bir kısmında da Maçkolik arşivinde kadro bulunmuyor.</li>
    <li>Oyuncular TFF kişi numarasıyla tanımlanır; 1990 öncesi arşiv oyuncuları ad, kulüp, sezon ve yaşa bakılarak TFF kaydına bağlanır, bağlanamayanlar ayrı sayfa olarak kalır.</li>
  </ul></div>`;
}

// ---------------------------------------------------------------- başlat
(async function basla() {
  try {
    OZET = await al("data/ozet.json", { cache: "no-cache" });   // sürüm anahtarı: veri dosyaları eski önbellekten gelmesin
    KULUPLER = await al(`data/kulupler.json?s=${OZET.surum || ""}`);
  } catch (e) {
    icerik.innerHTML = `<div class="bos">Veri yüklenemedi (${esc(e.message)}). Sayfayı bir web sunucusu üzerinden açın.</div>`;
    return;
  }
  for (const k of KULUPLER) { adSadele(k); KULUP.set(k.id, k); }
  aramaIndeksi();
  oneriKutusu($("#ustAra"), $("#ustOneri"), k => { location.hash = `#/kulup/${k.id}`; $("#ustAra").value = ""; });
  yonlendir();
})();
