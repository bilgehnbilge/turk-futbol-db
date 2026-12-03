"""İl amatör ligleri -> docs/data/amator/ (sitenin "Amatör" bölümü: PGL'nin altındaki 6.-8. kademeler).

  python3 amator_site.py      (web_aktar.py da çağırır; girdiler depodaki amator_maclar.json ve amator_ayrinti.json.gz)

Girdi: amator_maclar.json (mackolik_amator.py ayikla), varsa amator_ayrinti.json.gz (mackolik_amator.py macayikla)
ve varsa amatorfutbol_maclar.json.gz (amatorfutbol_al.py; amatorfutbol.org, 2009-10'dan bugüne).
Kaynak seçimi il + sezon + düzey başına: Maçkolik o il/sezon/düzeyin oynanmış maçlarının en az %90'ını veriyorsa Maçkolik
(kadro ve goller onda), yoksa amatorfutbol.org. amatorfutbol.org'un puan tablosu yok: tablolar maç sonuçlarından hesaplanır.
amatorfutbol.org kulüpleri aynı ildeki aynı adlı Maçkolik kulübüne bağlanır, bağlanamayanlar "af<kimlik>" alır.
Çıktı:
  amator/ozet.json            sezonlar, düzeyler (sal / 1a / 2a) -> sezon -> il -> [maç, grup], kulüpler
  amator/s/<düzey>_<sezon>.json  o düzey ve sezonun maçları ve puan tabloları (Maçkolik'in tabloları)
  amator/kulup/<kimlik>.json  kulübün bütün maçları
  amator/mac/<kova>.json      her maçın temel satırı, varsa ayrıntısı ve kişi adları (kova = Maçkolik maç kimliğinin son iki harfi)
Kimlikler Maçkolik'inkiler; amatorfutbol.org maçları "af-<kimlik>", kulüpleri "af<kimlik>".
Satırların sondaki boş (null/0) alanları yazılmaz.
"""
import collections, datetime, gzip, json, os, re

KOK = os.path.dirname(os.path.abspath(__file__))
GIRDI = os.path.join(KOK, "amator_maclar.json")
AYRINTI = os.path.join(KOK, "amator_ayrinti.json.gz")
AF = os.path.join(KOK, "amatorfutbol_maclar.json.gz")
CIKTI = os.path.join(KOK, "docs", "data", "amator")
DUZEY = {"Süper Amatör": "sal", "1. Amatör": "1a", "2. Amatör": "2a"}


def kirp(r):
    """Satırın sonundaki boş alanları atar (site eksik alanı boş sayar)."""
    r = list(r)
    while len(r) > 11 and r[-1] in (None, 0):   # skor alanlarına (9-10) dokunulmaz
        r.pop()
    return r


def yaz(yol, veri):
    os.makedirs(os.path.dirname(yol), exist_ok=True)
    with open(yol, "w", encoding="utf-8") as f:
        json.dump(veri, f, ensure_ascii=False, separators=(",", ":"))


def yerel(tarih, saat):
    """Maçkolik UTC verir: Türkiye saati (UTC+3). 2100 gibi yer tutucu tarihler boş."""
    if not tarih or tarih >= "2099":
        return None, None
    if not saat:
        return tarih, None
    t = datetime.datetime.fromisoformat(f"{tarih} {saat}") + datetime.timedelta(hours=3)
    return t.strftime("%Y-%m-%d"), t.strftime("%H:%M") if t.strftime("%H:%M") != "03:00" else None


def ad_anahtar(ad):
    """Kulüp adlarını kaynaklar arası eşlemek için sadeleştirir: 'Yeni Mahalle Spor Kulübü' ~ 'Yenimahallespor'."""
    a = ad.replace("İ", "i").replace("I", "ı").lower()
    a = a.translate(str.maketrans("çğıöşüâî", "cgiosuai"))
    a = re.sub(r"\bbelediye(si)?(spor)?\b", " bld ", a)
    a = re.sub(r"\bidman ?yurdu(spor)?\b", " iy ", a)
    a = re.sub(r"\b(spor kulubu|sk|s\.k\.|gsk|kulubu|futbol kulubu|fk)\b", " ", a)
    return re.sub(r"[^a-z0-9]", "", a).replace("spor", "")


def af_tablo(ms):
    """[sira, kulüp, O, G, B, M, A, Y, P, None] (3-1-0; ceza ve geri çekilmeler bilinmiyor)"""
    t = collections.defaultdict(lambda: [0] * 7)
    for m in ms:
        if m["eg"] is None:
            for k in (m["ev"], m["dep"]): t[k]
            continue
        for k, a, y in ((m["ev"], m["eg"], m["dg"]), (m["dep"], m["dg"], m["eg"])):
            r = t[k]; r[0] += 1; r[4] += a; r[5] += y
            if a > y: r[1] += 1; r[6] += 3
            elif a == y: r[2] += 1; r[6] += 1
            else: r[3] += 1
    sira = sorted(t.items(), key=lambda kv: (-kv[1][6], -(kv[1][4] - kv[1][5]), -kv[1][4]))
    return [[i, k] + v + [None] for i, (k, v) in enumerate(sira, 1)]


def af_oku(T, mk_say):
    """amatorfutbol.org maçları: (satırlar, tablolar, kulüp eşleme sayısı). Maçkolik'in yeterli olduğu il/sezon/düzeyler atlanır."""
    if not os.path.exists(AF):
        return [], [], 0
    a = json.load(gzip.open(AF, "rt", encoding="utf-8"))
    af_say = collections.Counter((m[0], m[1], m[3]) for m in a["maclar"] if m[11] is not None)
    mk_ad = collections.defaultdict(list)       # (il, ad anahtarı) -> Maçkolik kulüp kimlikleri
    for (il, k) in mk_say["kulup_il"]:
        mk_ad[(il, ad_anahtar(T.get(k, "")))].append(k)
    esle, bagli = {}, 0
    def kulup(il, af_id, ad):
        nonlocal bagli
        if (il, af_id) not in esle:
            l = mk_ad.get((il, ad_anahtar(ad)), [])
            if len(l) == 1:
                esle[(il, af_id)] = l[0]; bagli += 1
            else:
                esle[(il, af_id)] = f"af{af_id}"; T.setdefault(f"af{af_id}", ad)
        return esle[(il, af_id)]
    satir, gr = [], collections.defaultdict(list)
    for (sezon, il, lig, duz, hafta, tarih, saat, ev, ev_ad, dep, dep_ad, eg, dg, huk, durum, afk) in a["maclar"]:
        if mk_say["mac"][(sezon, il, duz)] >= 0.9 * af_say[(sezon, il, duz)] > 0:
            continue
        ad = lig[len(il):].strip() if lig.startswith(il + " ") else lig
        po = re.search(r"(?i)play-?off", ad)
        m = dict(sezon=sezon, il=il, duz=duz, asama="Play-off" if po else None, grup=None if po else ad, hafta=hafta,
                 tarih=tarih if tarih and tarih < "2099" else None, saat=saat if saat and saat != "00:00" else None,
                 ev=kulup(il, ev, ev_ad), dep=kulup(il, dep, dep_ad), eg=eg, dg=dg, huk=huk, durum=durum, mid=f"af-{afk}")
        satir.append(m)
        if not po:
            gr[(sezon, il, duz, ad)].append(m)
    tablolar = [[sezon, il, duz, grup, af_tablo(ms)] for (sezon, il, duz, grup), ms in gr.items()]
    return satir, tablolar, bagli


def aktar():
    if not os.path.exists(GIRDI):
        return
    import shutil
    if os.path.isdir(CIKTI):
        shutil.rmtree(CIKTI)
    d = json.load(open(GIRDI, encoding="utf-8"))
    T = d["takimlar"]
    ay = {}
    if os.path.exists(AYRINTI):
        ay = json.load(gzip.open(AYRINTI, "rt", encoding="utf-8"))
    aym = ay.get("maclar", {})
    tahmini = set(d.get("tahmini_duzey", []))
    mk_say = {"mac": collections.Counter((m[0], m[2], m[3]) for m in d["maclar"] if m[11] is not None),
              "kulup_il": {(m[2], k) for m in d["maclar"] for k in (m[9], m[10]) if m[2]}}
    af_satir, af_tablolar, af_bagli = af_oku(T, mk_say)

    dosya = collections.defaultdict(lambda: {"maclar": [], "tablolar": []})
    kulup_mac = collections.defaultdict(list)
    kulup_il = collections.defaultdict(collections.Counter)
    kulup_duz = collections.defaultdict(set)
    ozet = collections.defaultdict(lambda: collections.defaultdict(lambda: collections.defaultdict(lambda: [0, set()])))
    for m in d["maclar"]:
        (sezon, lig, il, duz, asama, grup, hafta, t_utc, s_utc, ev, dep, eg, dg, iye, iyd, uze, uzd, pe, pd,
         kke, kkd, huk, durum, mid) = m
        dz = DUZEY[duz]
        tarih, saat = yerel(t_utc, s_utc)
        satir = kirp([mid, il, None if asama == "Normal Sezon" else asama, grup, hafta, tarih, saat, ev, dep, eg, dg, iye, iyd,
                 uze, uzd, pe, pd, kke or 0, kkd or 0, huk, durum, 1 if mid in aym else 0])
        dosya[(dz, sezon)]["maclar"].append(satir)
        for k in (ev, dep):
            kulup_mac[k].append([dz, sezon] + satir)
            if il: kulup_il[k][il] += 1
            kulup_duz[k].add((dz, sezon))
        o = ozet[dz][sezon][il or "?"]
        o[0] += 1
        if grup: o[1].add(grup)
    for t in d["tablolar"]:
        sezon, lig, il, duz, asama, grup, satirlar = t
        dz = DUZEY[duz]
        dosya[(dz, sezon)]["tablolar"].append([il, None if asama == "Normal Sezon" else asama, grup, satirlar])
        for s in satirlar:
            if il: kulup_il[s[1]][il] += 0   # maçı olmayan (çekilen) takım da kulüp listesinde
            kulup_duz[s[1]].add((dz, sezon))
        ozet[dz][sezon][il or "?"][1].add(grup)

    for m in af_satir:
        dz = DUZEY[m["duz"]]
        satir = kirp([m["mid"], m["il"], m["asama"], m["grup"], m["hafta"], m["tarih"], m["saat"], m["ev"], m["dep"], m["eg"], m["dg"],
                 None, None, None, None, None, None, 0, 0, m["huk"], m["durum"]])
        dosya[(dz, m["sezon"])]["maclar"].append(satir)
        for k in (m["ev"], m["dep"]):
            kulup_mac[k].append([dz, m["sezon"]] + satir)
            kulup_il[k][m["il"]] += 1
            kulup_duz[k].add((dz, m["sezon"]))
        o = ozet[dz][m["sezon"]][m["il"]]
        o[0] += 1
        if m["grup"]: o[1].add(m["grup"])
    for sezon, il, duz, grup, satirlar in af_tablolar:
        dosya[(DUZEY[duz], sezon)]["tablolar"].append([il, None, grup, satirlar, 1])   # 1: maçlardan hesaplandı
    for (dz, sezon), v in dosya.items():
        v["maclar"].sort(key=lambda r: (r[5] or "9", r[6] or "", r[0]))
        yaz(os.path.join(CIKTI, "s", f"{dz}_{sezon}.json"), v)
    kulupler = []
    for k in sorted(set(kulup_mac) | set(kulup_duz)):
        il = kulup_il[k].most_common(1)[0][0] if kulup_il[k] else None
        sz = sorted(x[1] for x in kulup_duz[k])
        kulupler.append([k, T.get(k, "?"), il, len(kulup_mac[k]), sz[0], sz[-1]])   # arama kutusu için maç sayısı ve sezon aralığı
        yaz(os.path.join(CIKTI, "kulup", f"{k}.json"),
            {"maclar": sorted(kulup_mac[k], key=lambda r: (r[7] or "9", r[8] or "")), "duzey": sorted(kulup_duz[k])})
    # maç ayrıntıları: kova başına bir dosya, içinde geçen kişilerin adları
    kisiler = ay.get("kisiler", {})
    kova, temel = collections.defaultdict(dict), collections.defaultdict(dict)
    for (dz, sezon), v in dosya.items():
        for r in v["maclar"]:
            temel[r[0][-2:]][r[0]] = [dz, sezon] + r[1:]
    for mid, r in aym.items():
        kova[mid[-2:]][mid] = r
    for kv in temel:
        ms = kova.get(kv, {})
        kim = set()
        for r in ms.values():
            kim.update(o[3] for o in r["olay"] if o[3]); kim.update(o[4] for o in r["olay"] if o[0] == "deg" and o[4])
            for tr in r["kadro"].values(): kim.update(p[0] for p in tr)
            kim.update(r["td"].values())
        yaz(os.path.join(CIKTI, "mac", f"{kv}.json"), {"temel": temel[kv], "maclar": ms, "kisi": {k: kisiler.get(k) for k in kim if k}})
    yaz(os.path.join(CIKTI, "ozet.json"), {
        "surum": datetime.datetime.now().strftime("%Y%m%d%H%M"),
        "duzeyler": {dz: {s: {il: [v[0], sorted(v[1])] for il, v in sorted(ils.items())} for s, ils in sorted(ss.items(), reverse=True)}
                     for dz, ss in ozet.items()},
        "tahmini": sorted(tahmini),
        "mac": sum(len(v["maclar"]) for v in dosya.values()), "ayrintili": len(aym), "kulupler": kulupler,
        "af_mac": len(af_satir)})
    toplam = sum(os.path.getsize(os.path.join(a, f)) for a, _, fs in os.walk(CIKTI) for f in fs)
    print(f"amatör: {sum(len(v['maclar']) for v in dosya.values())} maç (amatorfutbol.org {len(af_satir)}, {af_bagli} kulüp Maçkolik'e bağlandı), {len(kulupler)} kulüp, {len(aym)} ayrıntılı maç -> {CIKTI} ({toplam / 1e6:.1f} MB)")


if __name__ == "__main__":
    aktar()
