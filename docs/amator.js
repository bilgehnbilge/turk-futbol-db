/* İl amatör ligleri: Süper Amatör, 1. Amatör ve 2. Amatör ayrı sekmelerde; sezon -> il -> grupların puan tabloları ve maçları,
   kulüp ve maç sayfaları. TFF'nin resmî amatör kademeleri: PGL'nin altında Süper Amatör (6.), 1. Amatör (7.), 2. Amatör (8.).
   Veri: data/amator/ (amator_site.py): yeni Maçkolik sitesinin il amatör ligleri (kadro ve goller onda) ve amatorfutbol.org
   (2009-10'dan; yalnız sonuçlar). Kimlikler Maçkolik'inkiler; amatorfutbol.org maçları "af-…", kulüpleri "af…".
   app.js'ten sonra yüklenir; $, esc, al, tarihYaz, sayiYaz, macCiz, icerik, yollar app.js'ten gelir. */
(() => {
const DUZ = [["sal", "Süper Amatör"], ["1a", "1. Amatör"], ["2a", "2. Amatör"]];
const DUZ_AD = Object.fromEntries(DUZ);
let AZ = null;
const AK = new Map(), SF = new Map(), KF = new Map();
const az = async () => {
  if (AZ) return AZ;
  AZ = await al("data/amator/ozet.json", { cache: "no-cache" });
  for (const [id, ad, il] of AZ.kulupler) AK.set(id, { id, ad, il });
  return AZ;
};
const s_ = () => AZ?.surum || "";
const sezonAl = (dz, s) => SF.get(`${dz}_${s}`) || SF.set(`${dz}_${s}`, al(`data/amator/s/${dz}_${s}.json?s=${s_()}`)).get(`${dz}_${s}`);
const kovaAl = kv => KF.get(kv) || KF.set(kv, al(`data/amator/mac/${kv}.json?s=${s_()}`)).get(kv);
// sezon dosyasının maç satırı -> nesne (amator_site.py: dosya maclar satırı)
const MAC = r => ({ id: r[0], il: r[1], asama: r[2], grup: r[3], hafta: r[4], tarih: r[5], saat: r[6], ev: r[7], dep: r[8],
  eg: r[9], dg: r[10], iye: r[11], iyd: r[12], uze: r[13], uzd: r[14], pe: r[15], pd: r[16], kke: r[17], kkd: r[18], huk: r[19], durum: r[20], ayr: r[21] });
const kAd = id => AK.get(id)?.ad ?? "?";
const kBag = (id, ayni) => id === ayni ? `<b>${esc(kAd(id))}</b>` : `<a class="bag" href="#/amator/kulup/${id}">${esc(kAd(id))}</a>`;
const ilKod = il => encodeURIComponent(il);
function skorHtml(m) {
  let s;
  if (m.eg == null) s = `<span class="soluk">${esc(m.durum || "oynanmadı")}</span>`;
  else {
    const ge = m.uze ?? m.eg, gd = m.uzd ?? m.dg;
    s = `${ge}-${gd}`;
    if (m.uze != null) s += ` <small class="soluk">uz.</small>`;
    if (m.pe != null) s += ` <small class="soluk">(pen ${m.pe}-${m.pd})</small>`;
    if (m.huk) s += ` <small class="soluk" title="Hükmen">(H)</small>`;
    if (m.durum) s += ` <small class="soluk">${esc(m.durum)}</small>`;
  }
  return `<a class="skor bagli" href="#/amator/mac/${m.id}" title="${m.ayr ? "Kadro ve goller" : "Maç bilgisi"}">${s}</a>`;
}
const kirmizi = n => n ? ` <span title="${n} kırmızı kart">${"🟥".repeat(Math.min(n, 3))}</span>` : "";
function macListe(ms, ayni, sezonGoster) {
  if (!ms.length) return `<div class="bos">Maç yok.</div>`;
  return `<div class="tablo-kap"><table class="tablo mac-liste"><tbody>${ms.map(m => `<tr>
    <td class="soluk">${tarihYaz(m.tarih)}${sezonGoster ? `<br><small>${esc(sezonGoster(m))}</small>` : ""}</td>
    <td class="ad" style="text-align:right">${kBag(m.ev, ayni)}${kirmizi(m.kke)}</td><td class="o skor">${skorHtml(m)}${m.ayr ? ` <small title="Kadro ve goller var">⚽</small>` : ""}</td>
    <td class="ad">${kirmizi(m.kkd)}${kBag(m.dep, ayni)}</td></tr>`).join("")}</tbody></table></div>`;
}
const basOn = (baslik, alt) => `<div class="sayfa-bas"><div><h1>${baslik}</h1>${alt ? `<p class="soluk">${alt}</p>` : ""}</div></div>`;
const NOT = `Veri: Maçkolik (2021-22'den; puan tabloları ve maç sayfalarındaki kadrolar, goller Maçkolik'in) ve amatorfutbol.org (2009-10'dan; yalnız maç sonuçları, şimdilik 81 ilin bir kısmı, indirme sürüyor). Bir il, sezon ve düzey için Maçkolik eksiksizse o, değilse amatorfutbol.org kullanıldı; amatorfutbol.org gruplarının puan tabloları maç sonuçlarından hesaplandı (puan silme ve çekilmeler yansımaz). İki kaynaktaki kulüpler adları tutuyorsa birleştirildi; tutmayanlar ayrı görünebilir. 2020-21 sezonu (salgın) yok. Saatler Türkiye saati.`;
const AF = id => String(id).startsWith("af-");
const sekmeler = (dz) => `<nav class="sekmeler">${DUZ.map(([k, a]) => `<a href="#/amator/${k}" class="${k === dz ? "aktif" : ""}">${a}</a>`).join("")}<a href="#/amator/kulupler" class="${dz === "kulupler" ? "aktif" : ""}">Kulüpler</a></nav>`;
function ust(dz) {
  const z = AZ, sezonlar = new Set(Object.values(z.duzeyler).flatMap(o => Object.keys(o)));
  const il = new Set(Object.values(z.duzeyler).flatMap(o => Object.values(o).flatMap(x => Object.keys(x)))); il.delete("?");
  return `${basOn("Amatör Futbol", "TFF'nin il amatör ligleri: Profesyonelliğe Geçiş Ligi'nin altında Süper Amatör Lig (6. kademe), 1. Amatör Lig (7.) ve 2. Amatör Lig (8.).")}
    <div class="kart bolum"><div class="ozet-sat">
      <div><b>${sayiYaz(z.mac)}</b><span>Maç</span></div><div><b>${sayiYaz(z.kulupler.length)}</b><span>Kulüp</span></div>
      <div><b>${il.size}</b><span>İl</span></div><div><b>${sezonlar.size}</b><span>Sezon</span></div>
      <div><b>${sayiYaz(z.ayrintili)}</b><span>Kadrolu maç</span></div></div></div>
    ${sekmeler(dz)}`;
}

// ---------------------------------------------------------------- düzey sayfası: sezon seçimi ve iller
async function duzeySayfa(dz = "sal", sezon) {
  document.title = `${DUZ_AD[dz]} · Amatör Futbol · Türk Futbol Arşivi`;
  icerik.innerHTML = `<div class="yukleniyor">Amatör ligler yükleniyor…</div>`;
  const z = await az(), o = z.duzeyler[dz] || {}, sz = Object.keys(o);
  sezon = sezon && o[sezon] ? sezon : sz[0];
  const iller = Object.entries(o[sezon] || {}).filter(([il]) => il !== "?").sort((a, b) => a[0].localeCompare(b[0], "tr"));
  const tahmini = new Set(z.tahmini.filter(x => x.startsWith(sezon)).map(x => x.slice(10)));
  icerik.innerHTML = `${ust(dz)}
    <div class="cipler bolum" role="group" aria-label="Sezon">${sz.map(s => `<a class="cip${s === sezon ? " aktif" : ""}" href="#/amator/${dz}/${s}">${s}</a>`).join("")}</div>
    ${iller.length ? `<h2 class="bolum">${DUZ_AD[dz]} ${esc(sezon)} · ${iller.length} il</h2>
    <div class="sezon-izgara">${iller.map(([il, [n, g]]) => `<a href="#/amator/${dz}/${sezon}/${ilKod(il)}" title="${n} maç${g.length ? ", " + g.length + " grup" : ""}">${esc(il === "?" ? "İl belirsiz" : il)}${tahmini.has(il) ? "*" : ""}<br><small class="soluk">${sayiYaz(n)} maç${g.length > 1 ? ` · ${g.length} grup` : ""}</small></a>`).join("")}</div>
    ${tahmini.size ? `<p class="soluk not">* Bu sezonun grup adlarında düzey yazmıyor; ilin düzeyi önceki sezondan tahmin edildi.</p>` : ""}`
    : `<div class="bos bolum">Bu düzeyde maç yok.</div>`}
    <p class="soluk not bolum">${NOT}</p>`;
}

// ---------------------------------------------------------------- il sayfası: grupların puan tabloları ve maçları
async function ilSayfa(dz, sezon, il) {
  document.title = `${il} ${DUZ_AD[dz]} ${sezon} · Türk Futbol Arşivi`;
  icerik.innerHTML = `<div class="yukleniyor">Yükleniyor…</div>`;
  await az();
  const d = await sezonAl(dz, sezon);
  const ms = d.maclar.map(MAC).filter(m => (m.il || "?") === il);
  const tablolar = d.tablolar.filter(t => (t[0] || "?") === il);
  const sz = Object.keys(AZ.duzeyler[dz] || {}), ilVar = s => AZ.duzeyler[dz][s]?.[il];
  const once = sz.slice(sz.indexOf(sezon) + 1).find(ilVar), sonra = sz.slice(0, sz.indexOf(sezon)).reverse().find(ilVar);
  // gruplar: önce normal sezon, sonra play-off grupları (Maçkolik'in tablo sırası); tablosu olmayan aşamalar (eleme turları) en sonda
  const bolumler = [];
  for (const [, asama, grup, satir, hesap] of tablolar) {
    const gm = ms.filter(m => m.grup === grup && (m.asama || null) === (asama || null));
    bolumler.push({ baslik: `${asama ? asama.replace(/^SPO$/, "Play-off") + " · " : ""}${grup}`, satir, ms: gm, hesap });
  }
  const kalan = ms.filter(m => !m.grup), asamalar = new Map();
  for (const m of kalan) (asamalar.get(m.asama || "Diğer maçlar") || asamalar.set(m.asama || "Diğer maçlar", []).get(m.asama || "Diğer maçlar")).push(m);
  const tablo = satir => `<div class="tablo-kap"><table class="tablo"><thead><tr><th class="s">#</th><th>Kulüp</th><th class="s">O</th><th class="s ek2">G</th><th class="s ek2">B</th><th class="s ek2">M</th><th class="s ek">AG</th><th class="s ek">YG</th><th class="s">Av</th><th class="s">P</th></tr></thead>
    <tbody>${satir.map(([sira, k, O, G, B, M, A, Y, P, bolge]) => `<tr${bolge ? ` title="${esc(bolge)}"` : ""}><td class="s soluk">${sira}</td><td class="takim">${kBag(k)}${bolge ? ` <small class="soluk">${esc(bolge)}</small>` : ""}</td>
      <td class="s">${O}</td><td class="s ek2">${G}</td><td class="s ek2">${B}</td><td class="s ek2">${M}</td><td class="s ek">${A}</td><td class="s ek">${Y}</td><td class="s">${A - Y > 0 ? "+" : ""}${A - Y}</td><td class="s p">${P}</td></tr>`).join("")}</tbody></table></div>`;
  const haftalar = l => { const h = new Map(); for (const m of l) { const k = m.hafta ? `${m.hafta}. hafta` : (m.asama || "Diğer"); (h.get(k) || h.set(k, []).get(k)).push(m); }
    return [...h].map(([k, x]) => `<div class="kadro-bolum">${esc(k)}</div>${macListe(x)}`).join(""); };
  icerik.innerHTML = `
  <div class="sayfa-bas"><div><h1>${esc(il)} ${DUZ_AD[dz]} ${esc(sezon)}</h1>
    <p class="soluk"><a class="bag" href="#/amator/${dz}/${sezon}">${DUZ_AD[dz]} ${esc(sezon)}</a> · ${ms.length} maç${tablolar.length ? ` · ${tablolar.length} puan tablosu` : ""}</p></div>
    <div class="yan-yana">${once ? `<a class="cip" href="#/amator/${dz}/${once}/${ilKod(il)}">← ${once}</a>` : ""}${sonra ? `<a class="cip" href="#/amator/${dz}/${sonra}/${ilKod(il)}">${sonra} →</a>` : ""}</div></div>
  ${bolumler.map(b => `<div class="kart bolum"><h2 class="h3">${esc(b.baslik)}</h2>${tablo(b.satir)}${b.hesap ? `<p class="soluk not">Kaynak: amatorfutbol.org · tablo maç sonuçlarından hesaplandı (3-1-0; puan silme yansımaz).</p>` : ""}
    ${b.ms.length ? `<details class="bolum"><summary>Maçlar (${b.ms.length})</summary>${haftalar(b.ms)}</details>` : ""}</div>`).join("")}
  ${[...asamalar].map(([a, l]) => `<div class="kart bolum"><h2 class="h3">${esc(a === "SPO" ? "Play-off" : a)}</h2>${macListe(l)}</div>`).join("")}
  ${!ms.length && !tablolar.length ? `<div class="bos bolum">Bu il için maç yok.</div>` : ""}
  <p class="soluk not bolum">${NOT}</p>`;
}

// ---------------------------------------------------------------- kulüpler: arama
async function kuluplerSayfa() {
  document.title = "Amatör kulüpler · Türk Futbol Arşivi";
  const z = await az();
  icerik.innerHTML = `${ust("kulupler")}
    <div class="bolum"><input id="amAra" type="search" class="ara-kutu" placeholder="Kulüp ya da il adı yaz…" autocomplete="off" style="width:100%;max-width:420px"></div>
    <div id="amSonuc"></div><p class="soluk not bolum">${NOT}</p>`;
  const n = s => (s || "").toLocaleLowerCase("tr").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/ı/g, "i");
  const liste = [...AK.values()].map(k => ({ ...k, _n: n(k.ad + " " + (k.il || "")) }));
  const ciz = () => {
    const q = n($("#amAra").value.trim());
    const l = (q ? liste.filter(k => q.split(/\s+/).every(p => k._n.includes(p))) : liste).sort((a, b) => (a.il || "").localeCompare(b.il || "", "tr") || a.ad.localeCompare(b.ad, "tr"));
    $("#amSonuc").innerHTML = `<p class="soluk">${sayiYaz(l.length)} kulüp${l.length > 300 ? " (ilk 300)" : ""}</p>
      <div class="tablo-kap"><table class="tablo"><thead><tr><th>Kulüp</th><th>İl</th></tr></thead><tbody>${l.slice(0, 300).map(k => `<tr><td class="ad">${kBag(k.id)}</td><td class="soluk">${esc(k.il || "—")}</td></tr>`).join("")}</tbody></table></div>`;
  };
  $("#amAra").addEventListener("input", ciz); ciz();
}

// ---------------------------------------------------------------- kulüp sayfası
// amatör maçı -> app.js'in kulüp maçı biçimi (rekorHtml, seriler, tabelaSatir)
function kulupMaci(m, id) {
  const ev = m.ev === id, eg = m.uze ?? m.eg, dg = m.uzd ?? m.dg, [a, y] = ev ? [eg, dg] : [dg, eg];
  return { id: null, tarih: m.tarih, sezon: m.sezon, saha: ev ? "E" : "D", kulup: id, takim: kAd(id), rakipId: null, rid: ev ? m.dep : m.ev, rakip: kAd(ev ? m.dep : m.ev),
    a, y, pa: m.pe == null ? null : ev ? m.pe : m.pd, py: m.pe == null ? null : ev ? m.pd : m.pe, durum: m.huk ? "Hük." : "MS", s: sonuc(a, y),
    lig: `${m.il || ""} ${DUZ_AD[m.dz]}`.trim(), tur: m.asama ? m.asama.replace(/^SPO$/, "Play-off") : m.grup, eh: `#/amator/mac/${m.id}`,
    szh: `#/amator/${m.dz}/${m.sezon}${m.il ? "/" + ilKod(m.il) : ""}` };
}
async function kulupSayfa(id, sekme) {
  icerik.innerHTML = `<div class="yukleniyor">Yükleniyor…</div>`;
  await az();
  const k = AK.get(id);
  if (!k) { icerik.innerHTML = `<div class="bos">Kulüp bulunamadı. <a class="bag" href="#/amator">Amatör Futbol</a></div>`; return; }
  document.title = `${k.ad} · Amatör Futbol · Türk Futbol Arşivi`;
  const d = await al(`data/amator/kulup/${id}.json?s=${s_()}`);
  const ms = d.maclar.map(r => ({ dz: r[0], sezon: r[1], ...MAC(r.slice(2)) }));
  // sezon sezon: düzey, il, grup ve Maçkolik puan tablosundaki yeri (sezon dosyasından)
  const sezonlar = [...new Map(d.duzey.map(([dz, s]) => [`${s}|${dz}`, [dz, s]])).values()].sort((a, b) => b[1].localeCompare(a[1]) || a[0].localeCompare(b[0]));
  const yerler = await Promise.all(sezonlar.map(async ([dz, s]) => {
    const f = await sezonAl(dz, s).catch(() => null);
    return (f?.tablolar || []).filter(t => t[3].some(x => x[1] === id)).map(t => ({ dz, s, il: t[0], asama: t[1], grup: t[2], x: t[3].find(x => x[1] === id) }));
  }));
  const top = ms.filter(m => m.eg != null).reduce((t, m) => { const ev = m.ev === id, a = ev ? m.eg : m.dg, y = ev ? m.dg : m.eg;
    t.O++; t.A += a; t.Y += y; a > y ? t.G++ : a < y ? t.M++ : t.B++; return t; }, { O: 0, G: 0, B: 0, M: 0, A: 0, Y: 0 });
  const grup = new Map();
  for (const m of ms) { const g = `${m.sezon} · ${DUZ_AD[m.dz]}`; (grup.get(g) || grup.set(g, []).get(g)).push(m); }
  const bas = `
  ${basOn(esc(k.ad), `<a class="bag" href="#/amator/kulupler">Amatör kulüpler</a>${k.il ? ` · ${esc(k.il)}` : ""}`)}
  <div class="kart bolum"><div class="ozet-sat">
    <div><b>${top.O}</b><span>Maç</span></div><div><b>${top.G}</b><span>Galibiyet</span></div><div><b>${top.B}</b><span>Beraberlik</span></div>
    <div><b>${top.M}</b><span>Mağlubiyet</span></div><div><b>${top.A}:${top.Y}</b><span>Gol</span></div></div></div>
  <nav class="sekmeler">${[["", "Özet ve maçlar"], ["/rekorlar", "Rekorlar ve seriler"]].map(([y, a]) => `<a href="#/amator/kulup/${id}${y}" class="${(sekme ? "/" + sekme : "") === y ? "aktif" : ""}">${a}</a>`).join("")}</nav>`;
  if (sekme === "rekorlar") {
    const rm = ms.map(m => kulupMaci(m, id)).sort((a, b) => (a.tarih || "9").localeCompare(b.tarih || "9"));
    icerik.innerHTML = `${bas}<div class="bolum">${rekorHtml(rm, { git: false, kulupHref: r => `#/amator/kulup/${r}`,
      not: "Seriler kulübün bütün amatör lig maçlarının (Süper Amatör, 1. Amatör, 2. Amatör ve play-off'lar) tarih sırasıyla hesaplanır; kulüp bir sezon ya da daha uzun süre kaynaklarda yoksa (ör. 2020-21, salgın) seri kesilir. Penaltıyla biten maçlar beraberlik sayılır. Tarihi bilinmeyen maçlar serilere girmez." })}</div>
    <p class="soluk not bolum">${NOT}</p>`;
    $("#donusAlan")?.remove();
    return;
  }
  icerik.innerHTML = `${bas}
  ${yerler.flat().length ? `<h2 class="bolum">Sezonlar</h2><div class="tablo-kap"><table class="tablo"><thead><tr><th>Sezon</th><th>Lig</th><th>Grup</th><th class="s">Sıra</th><th class="s">O</th><th class="s">P</th><th class="ek">Durum</th></tr></thead><tbody>
    ${yerler.flat().map(y => `<tr><td>${esc(y.s)}</td><td>${y.il ? `<a class="bag" href="#/amator/${y.dz}/${y.s}/${ilKod(y.il)}">${esc(y.il)} ${DUZ_AD[y.dz]}</a>` : DUZ_AD[y.dz]}</td>
      <td class="soluk">${y.asama ? esc(y.asama.replace(/^SPO$/, "Play-off")) + " · " : ""}${esc(y.grup)}</td><td class="s">${y.x[0]}</td><td class="s">${y.x[2]}</td><td class="s p">${y.x[8]}</td><td class="ek soluk">${esc(y.x[9] || "")}</td></tr>`).join("")}</tbody></table></div>` : ""}
  ${[...grup].map(([g, l]) => `<h2 class="bolum">${esc(g)}</h2>${macListe(l, id)}`).join("")}
  <p class="soluk not bolum">${NOT}</p>`;
}

// ---------------------------------------------------------------- maç sayfası (app.js macCiz ile)
const KART = { s: "YELLOW_CARD", k: "RED_CARD", sk: "RED_YELLOW_CARD" };
async function macSayfa(id) {
  icerik.innerHTML = `<div class="yukleniyor">Yükleniyor…</div>`;
  await az();
  const kv = await kovaAl(id.slice(-2)).catch(() => null), t = kv?.temel?.[id];
  if (!t) { icerik.innerHTML = `<div class="bos">Maç bulunamadı. <a class="bag" href="#/amator">Amatör Futbol</a></div>`; return; }
  const [dz, sezon] = t, m = MAC([id, ...t.slice(2)]), r = kv.maclar[id], K_ = kv.kisi || {};
  const ad = p => K_[p] || "?";
  const olay = (r?.olay || []).map(([tur, taraf, dk, kisi, ek]) => {
    const [d, e] = String(dk ?? "").split("+").map(x => x ? +x : null);
    if (tur === "gol") return [taraf, "GOAL", d, e, kisi ? ad(kisi) : "?", null, ek === "pen" ? "PENALTY" : ek === "kk" ? "OWN" : null, null, null];
    if (tur === "kart") return [taraf, KART[ek] || "YELLOW_CARD", d, e, kisi ? ad(kisi) : "?", null, null, null, null];
    return [taraf, "SUBSTITUTION", d, e, ek ? ad(ek) : "?", kisi ? ad(kisi) : "?", null, null, null];   // ek: çıkan, kisi: giren
  });
  const kadro = ["1", "2"].map(tr => (r?.kadro?.[tr] || []).map(([p, ilk, no, mev]) => [no ?? "", ad(p), ilk, 0, null]));
  const teknik = ["1", "2"].map(tr => r?.td?.[tr] ? [ad(r.td[tr])] : []);
  const ge = m.uze ?? m.eg, gd = m.uzd ?? m.dg;
  const orta = (r?.hakem || []).find(h => /Orta/.test(h[1]));
  macCiz({
    ev: [m.ev, kAd(m.ev)], dep: [m.dep, kAd(m.dep)], skor: [ge, gd, m.pe, m.pd, m.uze != null ? "UZ" : null],
    tarih: m.tarih, saat: m.saat, sezon, olay, kadro, teknik, olayLehine: true,
    hakem: orta?.[0], hakemler: (r?.hakem || []).map(([a, g]) => [a, g === "Orta Hakem" ? "Hakem" : g]),
    kulupHref: kid => AK.has(kid) ? `#/amator/kulup/${kid}` : null, kulupBilgi: kid => AK.get(kid) || { ad: "?" },
    ustHtml: `<a class="bag" href="#/amator/${dz}">${DUZ_AD[dz]}</a> · <a class="bag" href="#/amator/${dz}/${sezon}${m.il ? "/" + ilKod(m.il) : ""}">${esc(m.il || "")} ${esc(sezon)}</a>${m.grup && m.grup !== m.il ? ` · ${esc(m.grup)}` : ""}${m.asama ? ` · ${esc(m.asama.replace(/^SPO$/, "Play-off"))}` : ""}${m.hafta ? ` · ${m.hafta}. hafta` : ""}`,
    kaynak: AF(id) ? "amatorfutbol.org (maç sonucu)" : "Maçkolik (maç sayfası)",
    ekNot: [m.iye != null ? `İlk yarı: ${m.iye}-${m.iyd}.` : "", m.uze != null ? `Normal süre: ${m.eg}-${m.dg}.` : "", m.huk ? "Hükmen sonuç." : "", m.durum ? `Durum: ${m.durum}.` : "",
      !r && m.eg != null && !m.huk ? (AF(id) ? "Bu kaynakta maçın kadrosu ve golleri yok." : "Bu maçın kadrosu ve golleri henüz indirilmedi.") : ""].filter(Boolean).join(" ")
  });
  document.title = `${kAd(m.ev)} ${ge ?? "–"}-${gd ?? "–"} ${kAd(m.dep)} · Amatör Futbol · Türk Futbol Arşivi`;
}

yollar.splice(yollar.length - 1, 0,
  [/^#\/amator$/, () => duzeySayfa("sal")],
  [/^#\/amator\/kulupler$/, kuluplerSayfa],
  [/^#\/amator\/kulup\/([\w-]+?)(?:\/(rekorlar))?$/, (id, s) => kulupSayfa(id, s)],
  [/^#\/amator\/mac\/([\w-]+)$/, id => macSayfa(id)],
  [/^#\/amator\/(sal|1a|2a)(?:\/([\d-]+))?$/, (dz, s) => duzeySayfa(dz, s)],
  [/^#\/amator\/(sal|1a|2a)\/([\d-]+)\/([^/]+)$/, (dz, s, il) => ilSayfa(dz, s, il)]);
})();
