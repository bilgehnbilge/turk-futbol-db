#!/usr/bin/env python3
"""Amatör kulüp eşlemesi: (1) amatorfutbol.org kulüplerini Maçkolik amatör kulüplerine, (2) amatör kulüpleri
futbol.db'deki profesyonel / PGL (BAL) kulüplerine bağlar.

  python3 amator_esle.py            # amator_esle.json yazar, özet ve inceleme listesi (amator_esle_inceleme.tsv)

(1) amatorfutbol.org <-> Maçkolik: iki kaynakta aynı il, gün ve skorla geçen maçlar eşlenir; her amatorfutbol.org
    kulübü, ortak maçlarında karşısına en sık çıkan Maçkolik kulübüne bağlanır (en az 3 maç, oyların en az %80'i).
    Ortak maçı olmayanlar eskisi gibi aynı ildeki aynı adlı (ad_anahtar) tek Maçkolik kulübüne bağlanır.
(2) amatör <-> profesyonel: (a) aynı Maçkolik kimliği; (b) aynı il ve aynı ad (kulübün bütün adları, iki tarafta da);
    (c) aynı il ve benzer ad. Sezonlar kanıt olarak tartılır: iki kayıt aynı sezonda iki ayrı ligde oynuyorsa (ör. PGL ve
    Süper Amatör) aynı kulüp olamaz; profesyonel dönemin hemen ardından ya da öncesinde amatör dönem gelmesi (düşme /
    yükselme) güçlü kanıttır. Elle verilen kararlar amator_esle_elle.json'da: {"af123": 456 | null, "<Maçkolik kimliği>": ...}
    (null: bağlama). Çıktı amator_esle.json: {"af_mk": {"<il>|<af kimliği>": "<Maçkolik kimliği>"}, "pro": {"<amatör kimlik>": <kulup_id>}}.
"""
import collections, difflib, gzip, json, os, re, sqlite3, sys

KOK = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, KOK)
from amator_site import ad_anahtar, genc_kupa, hukmen_gibi, yerel   # noqa: E402

CIKTI = os.path.join(KOK, "amator_esle.json")
ELLE = os.path.join(KOK, "amator_esle_elle.json")
INCELEME = os.path.join(KOK, "amator_esle_inceleme.tsv")


def sz(s):
    """'2015-2016' / '2015/16' / '2015-16' -> 2015"""
    m = re.match(r"(\d{4})", s or "")
    return int(m[1]) if m else None


def il_norm(s):
    return (s or "").replace("İ", "i").replace("I", "ı").lower().translate(str.maketrans("çğıöşüâî", "cgiosuai")).strip()


KISA = [   # (desen, yerine) ad_anahtar'dan önce, küçük harf ve Türkçe harfsiz metinde
    (r"\bg\.? ?b\.?(irligi)?\b|\bg\.birligi\b|\bgenclerbirligi(spor)?\b|\bgenclerbirlik\b", " gb "),
    (r"\bi\.? ?y\.?\b|\bidman ?yurdu(spor)?\b|\bidmanyurdu\b", " iy "),
    (r"\bgenclik ve spor\b|\bgenclik spor\b|\bgencliksp\b|\bgsk\b", " genclik "),
    (r"\by\. ?", "yeni "),
    (r"\bbldsk\b|\bbld\.?\b|\bbel\.|\bbelediye(si)?(spor)?\b|\bbsb\b|\bbuyuksehir\b|\bbs ?bld\b", " bld "),
    (r"\b(futbol )?a\.? ?s\.?\b|\bfas\b|\bf\.?a\.?s\.?\b|\bsportif faaliyetler\b|\bsfs\b|\bjk\b|\bspor kulubu\b|\bkulubu\b|\bsk\b", " "),
    (r"\bve\b", " "),
]


def anahtar(ad):
    """ad_anahtar'ın kısaltmaları açan sıkı biçimi: 'Silopigücü Gençlikspor' ~ 'SİLOPİGÜCÜ GENÇLİK VE SPOR'"""
    a_ = (ad or "").replace("İ", "i").replace("I", "ı").lower().translate(str.maketrans("çğıöşüâî", "cgiosuai"))
    a_ = re.sub(r"[.\-/']", lambda m: "." if m[0] == "." else " ", a_)
    a_ = re.sub(r"(\w)\.(\w)", r"\1. \2", a_)
    for d_, y in KISA: a_ = re.sub(d_, y, a_)
    a_ = re.sub(r"spor\b", " ", a_)
    return re.sub(r"[^a-z0-9]", "", a_)


def kelime(ad):
    """adın 4+ harfli ayırt edici kelimeleri ('spor', 'belediye' vb. atılır)"""
    a_ = (ad or "").replace("İ", "i").replace("I", "ı").lower().translate(str.maketrans("çğıöşüâî", "cgiosuai"))
    k = {re.sub(r"spor$", "", w) for w in re.split(r"[^a-z0-9]+", a_)}
    return {w for w in k if len(w) >= 4} - {"belediye", "belediyesi", "genclik", "kulubu", "futbol", "idman", "yurdu", "genclerbirligi"}


def amator_oku():
    d = json.load(open(os.path.join(KOK, "amator_maclar.json"), encoding="utf-8"))
    a = json.load(gzip.open(os.path.join(KOK, "amatorfutbol_maclar.json.gz"), "rt", encoding="utf-8"))
    return d, a


def af_mk(d, a):
    """{(il, af kimliği): Maçkolik kimliği} ve kanıt sayıları"""
    T = d["takimlar"]
    mk = collections.defaultdict(list)
    for m in d["maclar"]:
        if m[11] is None:
            continue
        t, _ = yerel(m[7], m[8])
        if t:
            mk[(m[2], t, m[11], m[12])].append((m[9], m[10]))
    oy = collections.defaultdict(collections.Counter)
    for m in a["maclar"]:
        sezon, il, lig, duz, hafta, tarih, saat, ev, ev_ad, dep, dep_ad, eg, dg = m[:13]
        if eg is None or not tarih:
            continue
        l = mk.get((il, tarih, eg, dg), [])
        if len(l) == 1:
            oy[(il, ev)][l[0][0]] += 1
            oy[(il, dep)][l[0][1]] += 1
    esle, kanit = {}, {}
    for k, c in oy.items():
        (mid, n), top = c.most_common(1)[0], sum(c.values())
        if n >= 3 and n >= 0.8 * top:
            esle[k] = mid; kanit[k] = (n, top)
    # ortak maçı yetmeyenler: aynı ildeki aynı adlı tek Maçkolik kulübü (amator_site.py'nin eski yöntemi)
    mk_ad = collections.defaultdict(set)
    for m in d["maclar"]:
        for k in (m[9], m[10]):
            if m[2]: mk_ad[(m[2], ad_anahtar(T.get(k, "")))].add(k)
    adlar = collections.defaultdict(set)
    for m in a["maclar"]:
        adlar[(m[1], m[7])].add(m[8]); adlar[(m[1], m[9])].add(m[10])
    ad_ile = 0
    for k, ads in adlar.items():
        if k in esle or k in oy and sum(oy[k].values()) >= 3:
            continue   # ortak maçı bol ama dağınık: ad eşlemesine de güvenme
        l = {x for ad in ads for x in mk_ad.get((k[0], ad_anahtar(ad)), ())}
        if len(l) == 1:
            esle[k] = next(iter(l)); kanit[k] = ("ad",); ad_ile += 1
    return esle, kanit, ad_ile


def amator_kulupler(d, a, esle):
    """amatör kimlik (Maçkolik kimliği ya da 'af<kimlik>') -> {adlar: {ad: [ilk, son]}, il: Counter, sezon: {yıl: düzey kümesi}}"""
    K = collections.defaultdict(lambda: {"adlar": {}, "il": collections.Counter(), "sezon": collections.defaultdict(set), "af": set(),
                                         "oyna": set(), "macli": set()})   # oyna: en az bir hükmen olmayan maçı olan sezonlar
    def ad_ekle(k, ad, y):
        if not ad: return
        a_ = K[k]["adlar"].setdefault(ad, [y, y])
        a_[0], a_[1] = min(a_[0], y), max(a_[1], y)
    T = d["takimlar"]
    for m in d["maclar"]:
        y = sz(m[0])
        for k in (m[9], m[10]):
            ad_ekle(k, T.get(k), y); K[k]["sezon"][y].add(m[3]); K[k]["macli"].add(y)
            if not (m[21] or hukmen_gibi(k == m[10], m[11], m[12]) or genc_kupa(m[1])): K[k]["oyna"].add(y)
            if m[2]: K[k]["il"][m[2]] += 1
    for t in d["tablolar"]:
        for s in t[6]:
            K[s[1]]["sezon"][sz(t[0])].add(t[3]); K[s[1]].setdefault("tablo", set()).add(sz(t[0]))
    for m in a["maclar"]:
        y, il = sz(m[0]), m[1]
        for af, ad in ((m[7], m[8]), (m[9], m[10])):
            k = esle.get((il, af), f"af{af}")
            ad_ekle(k, ad, y); K[k]["sezon"][y].add(m[3]); K[k]["il"][il] += 1; K[k]["af"].add(af); K[k]["macli"].add(y)
            if not (m[13] or hukmen_gibi(af == m[9], m[11], m[12]) or genc_kupa(m[2])): K[k]["oyna"].add(y)
    for x in K.values():   # yalnız puan tablosunda görünen sezon: maç yoksa oynamış say
        x["oyna"] |= x.pop("tablo", set()) - x["macli"]
    return K


def pro_kulupler():
    """futbol.db kulüp kimliği -> {ad, adlar: {ad: [ilk, son]}, il, sezon: {yıl: kademe kümesi}, mk: Maçkolik kimlikleri}"""
    db = sqlite3.connect(f"file:{os.path.join(KOK, 'futbol.db')}?mode=ro", uri=True)
    tk = json.load(open(os.path.join(KOK, "tff_kulup.json"), encoding="utf-8"))
    P = {kid: {"ad": ad, "adlar": {}, "il": None, "sezon": collections.defaultdict(set), "lig": set(), "mk": set()} for kid, ad in db.execute("select id, ad from kulup")}
    for kid, ad, ilk, son in db.execute("select kulup_id, ad, ilk_sezon, son_sezon from kulup_adi"):
        if kid in P: P[kid]["adlar"][ad] = [sz(ilk), sz(son)]
    for kid, kaynak, kid2 in db.execute("select kulup_id, kaynak, kaynak_id from kulup_kimlik"):
        if kid not in P: continue
        if kaynak == "tff" and tk.get(kid2, {}).get("sehir"): P[kid]["il"] = tk[kid2]["sehir"]
        if kaynak == "mackolik": P[kid]["mk"].add(kid2)
    for kid_e, kid_d, kademe, sezon in db.execute("select ev_kulup, dep_kulup, kademe, sezon from mac where yarisma in ('lig', 'terfi') and kademe is not null"):
        for k in (kid_e, kid_d):
            if k in P: P[k]["sezon"][sz(sezon)].add(kademe)
    # normal sezonunu oynadığı lig sezonları (play-off ve terfi maçları hariç: amatör şampiyonlar PGL'ye terfi için oynar)
    # hükmen maçlar sayılmaz: bütün maçlarını hükmen kaybeden (ligden çekilen) kulüp o sezon sahaya çıkmamıştır
    for kid_e, kid_d, sezon in db.execute("select ev_kulup, dep_kulup, sezon from mac where yarisma = 'lig' and asama = 'lig'"
                                          " and coalesce(durum, '') not in ('Hük.', 'Çifte H')"):
        for k in (kid_e, kid_d):
            if k in P: P[k]["lig"].add(sz(sezon))
    return P



def aday_bul(K, P, iller):
    """[(amatör, pro, yöntem, ad benzerliği, çakışan sezonlar, bitişik mi, açıklama)]"""
    il_ad = {il_norm(x): x for x in iller}
    def pro_il(p):
        if p["il"]: return il_ad.get(il_norm(p["il"]))
        for ad in p["adlar"] or {p["ad"]: 0}:   # ilsiz eski kulüp: adında il geçiyorsa
            n = il_norm(ad)
            for k, v in il_ad.items():
                if re.search(rf"\b{re.escape(k)}", n): return v
        return None
    mk_pro = {m: kid for kid, p in P.items() for m in p["mk"]}
    pro_ad = collections.defaultdict(set)       # (il, anahtar) -> pro
    pro_il_ = {}
    for kid, p in P.items():
        il = pro_il(p); pro_il_[kid] = il
        for ad in set(p["adlar"]) | {p["ad"]}:
            pro_ad[(il, anahtar(ad))].add(kid)
    il_pro = collections.defaultdict(list)
    for kid, il in pro_il_.items(): il_pro[il].append(kid)
    out = []
    for k, x in K.items():
        il = x["il"].most_common(1)[0][0] if x["il"] else None
        anah = {anahtar(ad) for ad in x["adlar"]} - {""}
        aday = {}
        if k in mk_pro: aday[mk_pro[k]] = "maçkolik"
        for an in anah:
            for kid in pro_ad.get((il, an), ()): aday.setdefault(kid, "ad")
        for kid, yol in aday.items():
            pa = {anahtar(ad) for ad in set(P[kid]["adlar"]) | {P[kid]["ad"]}}
            r = max((difflib.SequenceMatcher(None, u, v).ratio() for u in anah for v in pa if u and v), default=0)
            A, Pr = set(x["sezon"]), {y for y, kd in P[kid]["sezon"].items() if kd & {1, 2, 3, 4, 5}}
            cak = sorted(A & Pr)
            bitis = any(y + 1 in Pr or y - 1 in Pr for y in A)
            out.append((k, kid, yol, round(r, 2), cak, bitis, il))
    return out



def pro_ad_yil(p, y):
    for ad, (i, s) in p["adlar"].items():
        if i is not None and s is not None and i <= y <= s: return ad
    return None


def sec(K, P, aday, elle):
    """Bütün adaylar bağlanır (futbol.db'de aynı kulübün birden çok kaydı ve aynı adlı eski kulüpler olabilir);
    elle: {"<amatör>": {"-": [pro, ...], "+": [pro, ...]}} ya da {"<amatör>": null} (hiç bağlama).
    Bir kulüp bir sezonda tek ligde oynar: amatör kulüp, profesyonel kaydın normal lig sezonu oynadığı bir sezonda amatör
    ligde de görünüyorsa ikisi aynı kulüp değildir (aday reddedilir; elle "+" ile eklenmiş olsa bile çakışma raporlanır).
    Dönüş: {amatör: [(pro, sınıf, açıklama, ad çelişkisi)]}, inceleme (çoklu ya da çelişkili), red [(amatör, pro, çakışan sezonlar)]."""
    by = collections.defaultdict(list)
    for x in aday: by[x[0]].append(x)
    sonuc, incele, red = {}, [], []
    for k in set(by) | set(elle):
        e = elle.get(k, {})
        if k in elle and e is None: continue
        sec_ = []
        for (_, kid, yol, r, cak, bitis, il) in by.get(k, []):
            if kid in e.get("-", []): continue
            p, x = P[kid], K[k]
            cakisan = sorted(x["oyna"] & p["lig"])   # hükmen-yalnız sezon (ligden çekilme) çakışma sayılmaz
            if cakisan: red.append((k, kid, cakisan)); continue
            if yol == "maçkolik":
                sec_.append((kid, "A", "aynı Maçkolik kimliği", False)); continue
            bosluk, celiski, aciklama = 99, False, ""
            for an, (i1, s1) in x["adlar"].items():
                for pn, (pi, ps) in p["adlar"].items():
                    if anahtar(an) != anahtar(pn): continue
                    if pi is None: pi, ps = (min(p["sezon"]), max(p["sezon"])) if p["sezon"] else (i1, s1)
                    g = max(0, pi - s1, i1 - ps)
                    if g < bosluk: bosluk, aciklama = g, f"{an} ({i1}-{s1}) = {pn} ({pi}-{ps})"
                    for y in range(i1, s1 + 1):   # amatör bu adı kullanırken pro kulüp ortak kelimesiz başka bir adla oynuyor
                        pa = pro_ad_yil(p, y)
                        if y in p["sezon"] and pa and kelime(pa) and kelime(an) and not (kelime(pa) & kelime(an)): celiski = True
            g2 = min((abs(a_ - b_) for a_ in x["sezon"] for b_ in p["sezon"]), default=None)
            sinif = "A" if g2 is not None and g2 <= 1 else "B"   # A: amatör ve pro dönemleri bitişik ya da iç içe
            sec_.append((kid, sinif, aciklama, celiski))
        for kid in e.get("+", []):
            if kid in P and kid not in [t[0] for t in sec_]: sec_.append((kid, "elle", "elle eklendi", False))
        if len(sec_) > 1 or any(t[3] for t in sec_): incele.append((k, sec_))
        if sec_: sonuc[k] = sec_
    return sonuc, incele, red


if __name__ == "__main__":
    d, a = amator_oku()
    esle, kanit, ad_ile = af_mk(d, a)
    K = amator_kulupler(d, a, esle)
    P = pro_kulupler()
    aday = aday_bul(K, P, {il for x in K.values() for il in x["il"]})
    elle = {k: v for k, v in json.load(open(ELLE, encoding="utf-8")).items() if not k.startswith("_")} if os.path.exists(ELLE) else {}
    sonuc, incele, red = sec(K, P, aday, elle)
    json.dump({"af_mk": {f"{il}|{af}": m for (il, af), m in sorted(esle.items(), key=lambda kv: (kv[0][0], int(kv[0][1])))},
               "pro": {k: sorted({t[0] for t in v}) for k, v in sorted(sonuc.items())},
               # bağlı profesyonel kulüplerin normal lig sezonları (yıl): amator_site.py iki kaynağın birleşmesinden sonra
               # çakışmayı yeniden denetler (bir kulüp bir sezonda tek ligde oynar)
               "pro_lig": {str(kid): sorted(P[kid]["lig"]) for kid in sorted({t[0] for v in sonuc.values() for t in v}) if P[kid]["lig"]}},
              open(CIKTI, "w", encoding="utf-8"), ensure_ascii=False, indent=0)
    def ad(k): return " / ".join(sorted(K[k]["adlar"], key=lambda n: K[k]["adlar"][n][1]))
    def il(k): return K[k]["il"].most_common(1)[0][0] if K[k]["il"] else ""
    def ara(k): return f"{min(K[k]['sezon'])}-{max(K[k]['sezon'])}" if K[k]["sezon"] else "-"   # elle eklenen, maçı kalmamış kulüp
    def pro(kid): y = sorted(P[kid]["sezon"]); return f"{kid} {P[kid]['ad']} ({y[0] if y else '-'}-{y[-1] if y else '-'})"
    with open(INCELEME, "w", encoding="utf-8") as f:
        f.write("durum\tamatör\til\tamatör adları\tamatör sezonlar\tprofesyonel\tsınıf\taçıklama\n")
        for k, sec_ in incele:
            for kid, sinif, ac, cel in sec_:
                f.write(f"{'ad çelişkisi' if cel else 'çoklu'}\t{k}\t{il(k)}\t{ad(k)}\t{ara(k)}\t{pro(kid)}\t{sinif}\t{ac}\n")
        for k, kid, cak in sorted(red, key=lambda t: (il(t[0]), ad(t[0]))):
            f.write(f"red: aynı sezon iki ligde\t{k}\t{il(k)}\t{ad(k)}\t{ara(k)}\t{pro(kid)}\t-\tçakışan sezonlar: {', '.join(map(str, cak))}\n")
        for k, v in sorted(sonuc.items(), key=lambda kv: (il(kv[0]), ad(kv[0]))):
            for kid, sinif, ac, cel in v:
                f.write(f"kabul\t{k}\t{il(k)}\t{ad(k)}\t{ara(k)}\t{pro(kid)}\t{sinif}\t{ac}\n")
    print(f"af -> Maçkolik: {len(esle)} ({len(esle) - ad_ile} ortak maçla, {ad_ile} adla); amatör kulüp {len(K)}")
    print(f"amatör -> profesyonel: {len(sonuc)} amatör kulüp, {len({t[0] for v in sonuc.values() for t in v})} profesyonel kulüp; "
          f"sınıf {dict(collections.Counter(t[1] for v in sonuc.values() for t in v))}; incelenecek {len(incele)}; "
          f"aynı sezon iki ligde olduğu için reddedilen {len(red)}")
