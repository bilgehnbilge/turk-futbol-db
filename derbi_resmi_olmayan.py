#!/usr/bin/env python3
"""Büyük derbilerin resmî olmayan maçları (özel maçlar, TSYD Kupası, Donanma Kupası, İstanbul Şildi, gazete kupaları ...):
tr.wikipedia derbi maç listeleri -> derbi_resmi_olmayan.json (web_aktar.py docs/data/resmi_olmayan.json olarak kopyalar).

Bu maçlar futbol.db'ye ve eski.json'a girmez: Elo, rekorlar, istatistikler ve kulüp/karşılaştırma sayıları değişmez;
yalnız iki kulübün karşılaştırma sayfasında "Resmî olmayan maçlar" bölümünde görünür (skor, gol atanlar, kırmızı kartlar).

  python3 derbi_resmi_olmayan.py indir    # maddeleri raw/wiki_derbi/maddeler.json'a indirir (Vikipedi API)
  python3 derbi_resmi_olmayan.py ayikla   # -> derbi_resmi_olmayan.json
"""
import json, os, re, sys

import wiki_kupa as W

KOK = os.path.dirname(os.path.abspath(__file__))
HAM = os.path.join(KOK, "raw", "wiki_derbi", "maddeler.json")
CIKTI = os.path.join(KOK, "derbi_resmi_olmayan.json")
GS, FB, BJK = 846, 463, 95
# madde, tablonun başlangıcı, (A, B) kulüpleri; "evdep": tabloda ev sahibi ve deplasman sütunları var (yoksa skor A-B sırasıyla)
MADDELER = [
    ("Beşiktaş-Galatasaray derbisi", "Tüm maçlar", (BJK, GS), False),
    ("Fenerbahçe-Galatasaray futbol maçları listesi", "{|", (FB, GS), False),
    ("Beşiktaş-Fenerbahçe derbisi", "Tüm maçlar", (BJK, FB), True),
]
AD = {"Beşiktaş": BJK, "Fenerbahçe": FB, "Galatasaray": GS}
# resmî yarışmalar (sitedeki maçlarla aynı): bunların dışındakiler resmî olmayan sayılır
RESMI = re.compile(r"^(İstanbul Ligi|Cuma Ligi|İstanbul Profesyonel Ligi|Millî Küme|Maarif Mük|Millî Eğitim Kupası|Federasyon Kupası|"
                   r"Başbakanlık Kupası|İstanbul Kupası|Spor Toto Kupası|Millî Lig|1\. Futbol Ligi|Türkiye 1\. Ligi|Süper Lig|"
                   r"Türkiye Kupası|Süper Kupa|Cumhurbaşkanlığı Kupası|Devlet Başkanlığı Kupası)")


def indir():
    os.makedirs(os.path.dirname(HAM), exist_ok=True)
    w = W.icerik([m[0] for m in MADDELER])
    json.dump(w, open(HAM, "w", encoding="utf-8"), ensure_ascii=False)
    print(len(w), "madde ->", HAM)


def ref_sil(s):
    s = re.sub(r"<ref[^>]*/>", "", s)
    return re.sub(r"<ref.*?</ref>", "", s, flags=re.S)


def metin(s):
    s = re.sub(r"\[\[[^\]|]*\|([^\]]*)\]\]", r"\1", s)
    s = re.sub(r"\[\[([^\]]*)\]\]", r"\1", s)
    s = re.sub(r"\{\{[^{}]*\}\}", "", s)
    s = re.sub(r"<[^>]+>", "", s)
    s = re.sub(r"(bgcolor|style)=\"?[^|\"]*\"?\s*\|", "", s)
    return re.sub(r"\s+", " ", s).replace("''", "").strip(" ,;")


def skor(s):
    m = re.findall(r"(\d+)\s*[-–]\s*(\d+)", metin(s))
    return (int(m[-1][0]), int(m[-1][1])) if m else (None, None)


def efn(s):
    """{{efn|...}} notları (dengeli süslü parantezle)"""
    out = []
    for m in re.finditer(r"\{\{\s*efn\s*\|", s):
        i, d = m.start(), 0
        for j in range(i, len(s)):
            if s.startswith("{{", j): d += 1
            elif s.startswith("}}", j):
                d -= 1
                if d == 0:
                    out.append(metin(s[m.end():j]).strip())
                    break
    return out


def efn_sil(s):
    while True:
        m = re.search(r"\{\{\s*efn\s*\|", s)
        if not m:
            return s
        d = 0
        for j in range(m.start(), len(s)):
            if s.startswith("{{", j): d += 1
            elif s.startswith("}}", j):
                d -= 1
                if d == 0:
                    s = s[:m.start()] + s[j + 2:]
                    break
        else:
            return s[:m.start()]


def goller(h):
    """Gol hücresi -> ([ad, dakika, tip], ...), ([ad, dakika], ...) kırmızı kartlar.
    Biçimler: "[[A|Ad]] {{gol|27|pen}}", "{{gol|5}} [[Ad]]", "{{gol}}{{gol}} [[Ad]]", "{{gol|30||70}} Ad", "Ad (?)"."""
    g, k = [], []
    h = re.sub(r"^\s*(?:bgcolor|style|align|colspan)=[^|]*\|", "", h)
    if metin(h).lower() == "hükmen":
        return g, k
    if metin(h) in ("", "-", "–", "|-", "?"):
        return g, k
    for parca in re.split(r",\s*(?![^\[]*\]\])(?![^{]*\}\})|<br\s*/?>", h):
        ad = metin(re.sub(r"\{\{[^{}]*\}\}", "", parca)).replace("(?)", "").strip()
        sablon = re.findall(r"\{\{\s*([Gg]ol|[Kk]ırmızı kart|[Kk]k|[Oo]g)\s*((?:\|[^{}]*)?)\}\}", parca)
        if not sablon and ad:
            kat = re.fullmatch(r"(.*?)\s*\((\d+)\s*x\)", ad)   # "Eşref (2x)"
            g.extend([[kat.group(1), None, None]] * int(kat.group(2)) if kat else [[ad, None, None]]); continue
        for tur, arg in sablon:
            a = arg.split("|")[1:]
            if tur.lower().startswith("k"):
                dk = next((x for x in a[1:] if x.strip().isdigit()), None)
                k.append([ad or None, int(dk) if dk else None]); continue
            say = 0
            for x in a:
                x = x.strip()
                if x.isdigit() or re.fullmatch(r"\d+\+\d+", x):
                    g.append([ad or None, x if "+" in x else int(x), None]); say += 1
                elif x.lower() in ("pen", "p", "penaltı") and g:
                    g[-1][2] = "pen"
                elif x.lower() in ("kk", "og", "k.k.") and g:
                    g[-1][2] = "kk"
            if not say:
                g.append([ad or None, None, "kk" if tur.lower() == "og" else None])
    return g, k


def hucreler(r):
    """Tablo satırını hücrelere böler: satır başındaki '|' ya da '||' (şablon ve bağlantı içindekiler hariç)."""
    out, cur, d, i = [], "", 0, 0
    r = "\n" + r.strip()
    while i < len(r):
        if r.startswith("{{", i) or r.startswith("[[", i):
            d += 1; cur += r[i:i + 2]; i += 2; continue
        if (r.startswith("}}", i) or r.startswith("]]", i)) and d:
            d -= 1; cur += r[i:i + 2]; i += 2; continue
        if d == 0 and (r.startswith("||", i) or r.startswith("\n|", i)):
            out.append(cur); cur = ""; i += 2; continue
        cur += r[i]; i += 1
    out.append(cur)
    return [x.strip() for x in out[1:]]


def ayikla():
    w = json.load(open(HAM, encoding="utf-8"))
    out = []
    for madde, bas, (a, b), evdep in MADDELER:
        v = w[madde]
        i = v.find(bas); i = v.find("{|", i); j = v.find("\n|}", i)
        t = ref_sil(v[i:j])
        bas_satir = [metin(x) for x in re.findall(r"\n!([^\n]*)", t.split("\n|-", 2)[1] if t.count("\n|-") > 1 else t)]
        for r in t.split("\n|-")[1:]:
            notlar = efn(r)
            c = hucreler(efn_sil(r))
            if len(c) < 5 or not c[0].strip().isdigit():
                continue
            from_tarih = re.search(r"\{\{(?:[Ss]tit|Başlangıç tarihi)\|(?:[^|}]*=[^|}]*\|)*(\d{4})\|(\d{1,2})\|(\d{1,2})", c[1])
            if from_tarih:
                tarih = f"{from_tarih[1]}-{int(from_tarih[2]):02d}-{int(from_tarih[3]):02d}"
            else:
                tarih = W.tarih(c[1])
            org = metin(c[2])
            if RESMI.match(org) or (org.startswith("Atatürk Kupası") and tarih and tarih >= "1990"):
                continue
            if evdep:
                ev, dep = AD.get(metin(c[3])), AD.get(metin(c[5]))
                eg, dg = skor(c[4])
                g1, g2 = (goller(c[6]) if len(c) > 6 else ([], [])), (goller(c[7]) if len(c) > 7 else ([], []))
                yer = None
            else:
                yer = metin(c[3]) or None
                ag, bg = skor(c[4])
                ga, gb = (goller(c[5]) if len(c) > 5 else ([], [])), (goller(c[6]) if len(c) > 6 else ([], []))
                ev, dep, eg, dg, g1, g2 = a, b, ag, bg, ga, gb   # tabloda ev sahibi yok: A-B sırası
            durum = "hükmen" if "hükmen" in metin(r).lower() else None
            out.append(dict(tarih=tarih, organizasyon=org, ev=ev, dep=dep, ev_gol=eg, dep_gol=dg, ev_sahibi_belli=evdep,
                            yer=yer, goller=[[*x, 1] for x in g1[0]] + [[*x, 2] for x in g2[0]],
                            kartlar=[[*x, 1] for x in g1[1]] + [[*x, 2] for x in g2[1]],
                            durum=durum, not_="; ".join(n for n in notlar if n) or None, kaynak=madde))
    # 1959 öncesi bölümünde ("Ünlü maçlar" vb.) zaten olan maçlar iki kez görünmesin: aynı gün, aynı iki kulüp
    e = json.load(open(os.path.join(KOK, "docs", "data", "eski.json"), encoding="utf-8"))
    ek = [k.get("kulup") for k in e["kulupler"]]
    var = {(m[5], frozenset((ek[m[0]], ek[m[1]]))) for s_ in e["sezonlar"] for m in s_["maclar"] if m[5]}
    once = len(out)
    out = [x for x in out if (x["tarih"], frozenset((x["ev"], x["dep"]))) not in var]
    print(f"1959 öncesi bölümünde zaten olan: {once - len(out)}")
    out.sort(key=lambda x: (x["tarih"] or "", x["kaynak"]))
    json.dump({"_aciklama": "Derbilerin resmî olmayan maçları (tr.wikipedia derbi maç listeleri; derbi_resmi_olmayan.py). "
                            "Elo, rekor ve istatistiklere girmez; karşılaştırma sayfasında ayrı bölüm.",
               "alanlar": ["tarih", "organizasyon", "ev", "dep", "ev_gol", "dep_gol", "ev_sahibi_belli", "yer", "goller", "kartlar", "durum", "not", "kaynak"],
               "maclar": [[x["tarih"], x["organizasyon"], x["ev"], x["dep"], x["ev_gol"], x["dep_gol"], 1 if x["ev_sahibi_belli"] else 0, x["yer"],
                           x["goller"], x["kartlar"], x["durum"], x["not_"], x["kaynak"]] for x in out]},
              open(CIKTI, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    import collections
    print(len(out), "maç ->", CIKTI)
    print(collections.Counter((x["kaynak"].split()[0]) for x in out))
    print(collections.Counter(x["organizasyon"] for x in out).most_common(15))


if __name__ == "__main__":
    {"indir": indir, "ayikla": ayikla}[sys.argv[1]]()
