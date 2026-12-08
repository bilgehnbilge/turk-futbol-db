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
AF_ESLE = os.path.join(KOK, "amator_esle.json")   # amator_esle.py: amatorfutbol.org -> Maçkolik ve amatör -> profesyonel kulüp eşlemesi
AF_LOGO = os.path.join(KOK, "amatorfutbol_logolar.json")   # amator_logo.py: {"<af kimliği>": "<docs/logo/af/ dosya adı>"}
CIKTI = os.path.join(KOK, "docs", "data", "amator")
DUZEY = {"Süper Amatör": "sal", "1. Amatör": "1a", "2. Amatör": "2a"}


def hukmen_gibi(dep, eg, dg):
    """Kulübün 0-3 yenilgisi: kaynak hükmen işaretini her maça koymuyor (ligden çekilen kulübün maçları)"""
    return (eg, dg) == ((3, 0) if dep else (0, 3))


def genc_kupa(lig):
    """Gençler (U11-U21) ve kupa: profesyonel kulübün altyapısı da oynar; büyükler ligi sayılmaz"""
    return bool(re.search(r"\bu\s?-?\d{2}\b|kupa", (lig or "").lower()))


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


AF_ASAMA = [(r"play\s*-?\s*out", "Play-out"), (r"play\s*-?\s*off|yükselme", "Play-off"),
            (r"baraj|kalma maçı", "Baraj"), (r"final|şampiyonluk|birinciliği", "Final"),
            (r"tekrar maçı|extra", "Ek maç"), (r"kupa", "Kupa")]


def af_asama(ad):
    """amatorfutbol.org lig adından aşama: lig dışı turlar (puan tablosu çıkmaz); None = lig grubu (klasman, ön eleme dahil)"""
    k = (ad or "").lower()
    return next((a for d, a in AF_ASAMA if re.search(d, k)), None)


def af_oku(T, mk_say):
    """amatorfutbol.org maçları: (satırlar, tablolar, kulüp eşleme sayısı). Maçkolik'in yeterli olduğu il/sezon/düzeyler atlanır."""
    if not os.path.exists(AF):
        return [], [], 0, {}, {}
    a = json.load(gzip.open(AF, "rt", encoding="utf-8"))
    af_say = collections.Counter((m[0], m[1], m[3]) for m in a["maclar"] if m[11] is not None)
    mk_ad = collections.defaultdict(list)       # (il, ad anahtarı) -> Maçkolik kulüp kimlikleri
    for (il, k) in mk_say["kulup_il"]:
        mk_ad[(il, ad_anahtar(T.get(k, "")))].append(k)
    esle, bagli = {}, 0
    af_mk = json.load(open(AF_ESLE, encoding="utf-8"))["af_mk"] if os.path.exists(AF_ESLE) else {}
    mk_var = {k for (_, k) in mk_say["kulup_il"]}
    kulup_af = collections.defaultdict(list)   # site kulübü -> amatorfutbol.org kimlikleri (logo için)
    def kulup(il, af_id, ad):
        nonlocal bagli
        if (il, af_id) not in esle:
            l = mk_ad.get((il, ad_anahtar(ad)), [])
            if af_mk.get(f"{il}|{af_id}") in mk_var:   # ortak maçlardan bulunan eş (amator_esle.py)
                esle[(il, af_id)] = af_mk[f"{il}|{af_id}"]; bagli += 1
            elif f"{il}|{af_id}" not in af_mk and len(l) == 1:   # eşleme dosyasında yoksa (yeni kulüp) aynı adlı tek kulüp
                esle[(il, af_id)] = l[0]; bagli += 1
            else:
                esle[(il, af_id)] = f"af{af_id}"; T.setdefault(f"af{af_id}", ad)
            kulup_af[esle[(il, af_id)]].append(af_id)
        return esle[(il, af_id)]
    satir, gr = [], collections.defaultdict(list)
    # aynı maç iki kimlikle (lig sayfası sezon içinde yeniden adlandırılmış: "1.Amatör" -> "Erzurum 1.Amatör"): il adlı lig kalır
    a["maclar"].sort(key=lambda m: not m[2].startswith(m[1] + " "))
    af_gorulen = set()
    for (sezon, il, lig, duz, hafta, tarih, saat, ev, ev_ad, dep, dep_ad, eg, dg, huk, durum, afk) in a["maclar"]:
        if tarih and tarih < "2099":
            if (sezon, il, tarih, ev, dep) in af_gorulen:
                continue
            af_gorulen.add((sezon, il, tarih, ev, dep))
        evk, depk = kulup(il, ev, ev_ad), kulup(il, dep, dep_ad)   # atlanan maçlar da: Maçkolik kulübüne logo bağlamak için
        if mk_say["mac"][(sezon, il, duz)] >= 0.9 * af_say[(sezon, il, duz)] > 0:
            continue
        ad = lig[len(il):].strip() if lig.startswith(il + " ") else lig
        po = af_asama(ad)
        m = dict(sezon=sezon, il=il, duz=duz, asama=po, grup=None if po else ad, hafta=hafta,
                 tarih=tarih if tarih and tarih < "2099" else None, saat=saat if saat and saat != "00:00" else None,
                 ev=evk, dep=depk, eg=eg, dg=dg, huk=huk, durum=durum, mid=f"af-{afk}", lig=lig)
        satir.append(m)
        if not po:
            gr[(sezon, il, duz, ad)].append(m)
    tablolar = [[sezon, il, duz, grup, af_tablo(ms)] for (sezon, il, duz, grup), ms in gr.items()]
    takma = {f"af{af}": k for (il, af), k in esle.items() if not k.startswith("af")}   # eski "af…" adresleri birleşen kulübe gider
    return satir, tablolar, bagli, kulup_af, takma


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
    af_satir, af_tablolar, af_bagli, kulup_af, takma = af_oku(T, mk_say)
    _e = json.load(open(AF_ESLE, encoding="utf-8")) if os.path.exists(AF_ESLE) else {}
    pro, pro_lig = _e.get("pro", {}), {int(k): set(v) for k, v in _e.get("pro_lig", {}).items()}
    af_logo = json.load(open(AF_LOGO, encoding="utf-8")) if os.path.exists(AF_LOGO) else {}
    logo = {k: next((af_logo[str(i)] for i in l if str(i) in af_logo), None) for k, l in kulup_af.items()}

    dosya = collections.defaultdict(lambda: {"maclar": [], "tablolar": []})
    kulup_mac = collections.defaultdict(list)
    kulup_il = collections.defaultdict(collections.Counter)
    kulup_duz = collections.defaultdict(set)
    kulup_oyna, kulup_macli = collections.defaultdict(set), collections.defaultdict(set)   # çakışma denetimi için (amator_esle.py ile aynı kural)
    ozet = collections.defaultdict(lambda: collections.defaultdict(lambda: collections.defaultdict(lambda: [0, set()])))
    # iki kaynak aynı il/sezon/düzeyde: amatorfutbol.org seçildiyse Maçkolik'in aynı maçı bir kez yazılır. Aynı maç: tarih + iki
    # takım, tarih + bir takım + skor ya da (tarihsiz) iki takım + skor; tarihli anahtarlar ev/deplasman ters yazılmışsa da tutar.
    # Kalan Maçkolik satırıdır (kadro, ilk yarı, kart onda); grup/aşama/hafta ve skor amatorfutbol.org'dan (tablolar ondan)
    af_idx, af_dus, mk_grup = collections.defaultdict(dict), set(), collections.defaultdict(lambda: [0, 0])
    for m in af_satir:
        for x in (("g", m["tarih"], m["ev"], m["dep"]), ("e", m["tarih"], m["ev"], m["eg"], m["dg"]),
                  ("d", m["tarih"], m["dep"], m["eg"], m["dg"]), ("t", m["ev"], m["dep"], m["eg"], m["dg"]),
                  ("k", m["tarih"], m["ev"]), ("k", m["tarih"], m["dep"])):
            if x[1] is not None:
                af_idx[(m["sezon"], m["il"], m["duz"])].setdefault(x, m)
    for m in d["maclar"]:
        (sezon, lig, il, duz, asama, grup, hafta, t_utc, s_utc, ev, dep, eg, dg, iye, iyd, uze, uzd, pe, pd,
         kke, kkd, huk, durum, mid) = m
        dz = DUZEY[duz]
        tarih, saat = yerel(t_utc, s_utc)
        idx = af_idx.get((sezon, il, duz))
        if idx is not None:
            mk_grup[(sezon, il, duz, asama, grup)][0] += 1
            aday = []
            if tarih:
                aday = [(("g", tarih, ev, dep), 0), (("e", tarih, ev, eg, dg), 0), (("d", tarih, dep, eg, dg), 0),
                        (("g", tarih, dep, ev), 1), (("e", tarih, dep, dg, eg), 1), (("d", tarih, ev, dg, eg), 1)]
            if tarih:
                aday += [(("k", tarih, ev), 0), (("k", tarih, dep), 0)]   # kulüp bir günde tek maç oynar
            aday.append((("t", ev, dep, eg, dg), 0))   # en son tarihsiz (amatorfutbol.org'da tarihi açıklanmamış fikstür)
            e, ters = next(((idx[x], t) for x, t in aday if x in idx and idx[x]["mid"] not in af_dus), (None, 0))
            if e and (e["ev"] == dep or e["dep"] == ev):
                ters = 1   # "k" anahtarı: yön kulübün hangi tarafta olduğundan
            if e:
                af_dus.add(e["mid"]); mk_grup[(sezon, il, duz, asama, grup)][1] += 1
                asama, grup, hafta = e["asama"], e["grup"], e["hafta"]
                a_eg, a_dg = (e["dg"], e["eg"]) if ters else (e["eg"], e["dg"])
                if (a_eg, a_dg) != (eg, dg):
                    eg, dg, iye, iyd, uze, uzd, pe, pd = a_eg, a_dg, None, None, None, None, None, None
                huk, durum = e["huk"] or huk, e["durum"]
        satir = kirp([mid, il, None if asama == "Normal Sezon" else asama, grup, hafta, tarih, saat, ev, dep, eg, dg, iye, iyd,
                 uze, uzd, pe, pd, kke or 0, kkd or 0, huk, durum, 1 if mid in aym else 0])
        dosya[(dz, sezon)]["maclar"].append(satir)
        for k in (ev, dep):
            kulup_mac[k].append([dz, sezon] + satir)
            if il: kulup_il[k][il] += 1
            kulup_duz[k].add((dz, sezon)); kulup_macli[k].add(int(sezon[:4]))
            if not (huk or hukmen_gibi(k == dep, eg, dg) or genc_kupa(lig)): kulup_oyna[k].add(int(sezon[:4]))
        o = ozet[dz][sezon][il or "?"]
        o[0] += 1
        if grup: o[1].add(grup)
    for t in d["tablolar"]:
        sezon, lig, il, duz, asama, grup, satirlar = t
        n, dus_ = mk_grup.get((sezon, il, duz, asama, grup), (0, 0))
        if n and dus_ * 2 >= n:
            continue   # grubun maçları amatorfutbol.org'unkiyle birleşti: tablo oradan (maçlardan) hesaplanır
        dz = DUZEY[duz]
        dosya[(dz, sezon)]["tablolar"].append([il, None if asama == "Normal Sezon" else asama, grup, satirlar])
        for s in satirlar:
            if il: kulup_il[s[1]][il] += 0   # maçı olmayan (çekilen) takım da kulüp listesinde
            kulup_duz[s[1]].add((dz, sezon))
        ozet[dz][sezon][il or "?"][1].add(grup)

    for m in af_satir:
        if m["mid"] in af_dus:
            continue
        dz = DUZEY[m["duz"]]
        satir = kirp([m["mid"], m["il"], m["asama"], m["grup"], m["hafta"], m["tarih"], m["saat"], m["ev"], m["dep"], m["eg"], m["dg"],
                 None, None, None, None, None, None, 0, 0, m["huk"], m["durum"]])
        dosya[(dz, m["sezon"])]["maclar"].append(satir)
        for k in (m["ev"], m["dep"]):
            kulup_mac[k].append([dz, m["sezon"]] + satir)
            kulup_il[k][m["il"]] += 1
            kulup_duz[k].add((dz, m["sezon"])); kulup_macli[k].add(int(m["sezon"][:4]))
            if not (m["huk"] or hukmen_gibi(k == m["dep"], m["eg"], m["dg"]) or genc_kupa(m["lig"])): kulup_oyna[k].add(int(m["sezon"][:4]))
        o = ozet[dz][m["sezon"]][m["il"]]
        o[0] += 1
        if m["grup"]: o[1].add(m["grup"])
    for sezon, il, duz, grup, satirlar in af_tablolar:
        dosya[(DUZEY[duz], sezon)]["tablolar"].append([il, None, grup, satirlar, 1])   # 1: maçlardan hesaplandı
    # kulübün düzey/sezon sırası (normal sezon tablolarından; birkaç grup ya da tablo varsa en iyisi): profesyonel kulübün lig yolculuğu için
    sira = {}
    for (dz, sezon), v in dosya.items():
        for t in v["tablolar"]:
            if t[1]: continue
            for r in t[3]:
                k_, e = (r[1], dz, sezon), (r[0], len(t[3]))
                if k_ not in sira or e[0] < sira[k_][0]: sira[k_] = e
    for (dz, sezon), v in dosya.items():
        v["maclar"].sort(key=lambda r: (r[5] or "9", r[6] or "", r[0]))
        yaz(os.path.join(CIKTI, "s", f"{dz}_{sezon}.json"), v)
    # bir kulüp bir sezonda tek ligde oynar: iki kaynak birleştikten sonra amatör sezonu profesyonel kaydın lig sezonuyla
    # çakışan bağ düşer (amator_esle.py aynı kuralı kendi gördüğü sezonlarla uygular)
    dus = 0
    for k in list(pro):
        # hükmen-yalnız (ligden çekilme), gençler ve kupa sezonları çakışma sayılmaz; maçsız tablo sezonu sayılır
        yil = kulup_oyna.get(k, set()) | ({int(s_[:4]) for _, s_ in kulup_duz.get(k, ())} - kulup_macli.get(k, set()))
        kal = [p_ for p_ in pro[k] if not (yil & pro_lig.get(p_, set()))]
        dus += len(pro[k]) - len(kal)
        if kal: pro[k] = kal
        else: del pro[k]
    kulupler, pro_am, pro_yol = [], collections.defaultdict(list), collections.defaultdict(dict)
    KADEME = {"sal": 6, "1a": 7, "2a": 8}
    for k in sorted(set(kulup_mac) | set(kulup_duz)):
        il = kulup_il[k].most_common(1)[0][0] if kulup_il[k] else None
        sz = sorted(x[1] for x in kulup_duz[k])
        ek = [logo.get(k) or "", pro[k]] if k in pro else [logo[k]] if logo.get(k) else []
        kulupler.append([k, T.get(k, "?"), il, len(kulup_mac[k]), sz[0], sz[-1]] + ek)   # maç sayısı, sezon aralığı, logo, profesyonel kulüpler
        for p_ in pro.get(k, []):
            pro_am[p_].append([k, T.get(k, "?"), il, sz[0], sz[-1]])
            for dz, sezon in kulup_duz[k]:   # sezon başına en üst düzey
                x = [sezon, KADEME[dz], *sira.get((k, dz, sezon), (None, None)), k]
                if sezon not in pro_yol[p_] or x[1] < pro_yol[p_][sezon][1]: pro_yol[p_][sezon] = x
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
    # profesyonel kulüp sayfası için: k: kulüp -> [[amatör kimlik, ad, il, ilk, son sezon]]; y: kulüp -> [[sezon, kademe 6-8, sıra, takım sayısı, amatör kimlik]]
    yaz(os.path.join(CIKTI, "pro.json"), {"k": pro_am, "y": {p_: [v[s_] for s_ in sorted(v)] for p_, v in pro_yol.items()}})
    # sezon sayfası için: sezon -> düzey -> [il sayısı, maç]
    yaz(os.path.join(CIKTI, "kademe.json"), {s_: {dz: [len(ozet[dz][s_]), sum(v[0] for v in ozet[dz][s_].values())] for dz in ozet if s_ in ozet[dz]}
                                             for s_ in sorted({s_ for dz in ozet for s_ in ozet[dz]})})
    yaz(os.path.join(CIKTI, "ozet.json"), {
        "surum": datetime.datetime.now().strftime("%Y%m%d%H%M"),
        "duzeyler": {dz: {s: {il: [v[0], sorted(v[1])] for il, v in sorted(ils.items())} for s, ils in sorted(ss.items(), reverse=True)}
                     for dz, ss in ozet.items()},
        "tahmini": sorted(tahmini),
        "mac": sum(len(v["maclar"]) for v in dosya.values()), "ayrintili": len(aym), "kulupler": kulupler, "takma": takma,
        "af_mac": len(af_satir)})
    toplam = sum(os.path.getsize(os.path.join(a, f)) for a, _, fs in os.walk(CIKTI) for f in fs)
    print(f"amatör: {sum(len(v['maclar']) for v in dosya.values())} maç (amatorfutbol.org {len(af_satir)}, {af_bagli} kulüp Maçkolik'e bağlandı), {len(kulupler)} kulüp ({sum(1 for k in kulupler if len(k) > 6 and k[6])} logolu, {len(pro_am) and sum(1 for k in kulupler if len(k) > 7)} profesyonel kulübe bağlı; aynı sezon iki ligde olduğu için {dus} bağ düştü), {len(aym)} ayrıntılı maç, {len(af_dus)} ortak maç tek yazıldı -> {CIKTI} ({toplam / 1e6:.1f} MB)")


if __name__ == "__main__":
    aktar()
