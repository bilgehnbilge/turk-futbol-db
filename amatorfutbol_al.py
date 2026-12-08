#!/usr/bin/env python3
"""amatorfutbol.org il amatör lig maçları (kullanıcının kendi indirme betiğinin çıktısı) -> amatorfutbol_maclar.json.gz

  python3 amatorfutbol_al.py [çıktı klasörü ...]   # baştan: verilen klasörlerin bütün maçları
  python3 amatorfutbol_al.py --ekle <klasör>       # haftalık bot (amator.yml): güncel sezonu depodakiyle birleştirir
  python3 amatorfutbol_al.py --birlestir <klasör>  # eksik lig indirmesi (eksik_lig_indir.py): depoda olmayan maçları ekler

İndirme klasörüne YAZMAZ, hiçbir dosyayı taşımaz ya da silmez: matches.csv önce geçici bir kopyaya alınır, oradan okunur
(indirme sürerken de çalıştırılabilir; o an yazılmakta olan yarım satır atlanır). Birden çok klasör verilirse maç kimliğine
göre tekilleştirilir. Çıktı depodadır; amator_site.py (web_aktar.py) siteyi bundan üretir.

Çıktı: {"alanlar": [...], "maclar": [[...], ...]}
"""
import csv, gzip, json, os, re, shutil, sys, tempfile

KOK = os.path.dirname(os.path.abspath(__file__))
KAYNAK = os.path.expanduser("~/.codex/.chatgpt-projects/g-p-68b69cf93390819199299f91c5d94dde/amatorfutbol-scraper")
VARSAYILAN = [os.path.join(KAYNAK, "output-all-seasons"), os.path.join(KAYNAK, "output-all-seasons-2")]
CIKTI = os.path.join(KOK, "amatorfutbol_maclar.json.gz")
ALANLAR = ["sezon", "il", "lig", "duzey", "hafta", "tarih", "saat", "ev", "ev_ad", "dep", "dep_ad", "ev_gol", "dep_gol",
           "hukmen", "durum", "af_kimlik"]
DUZEY = {"super": "Süper Amatör", "1": "1. Amatör", "2": "2. Amatör"}
DURUM = {"played": None, "scheduled": "oynanmadı"}
GENC = re.compile(r"\bu\s?-?\d{2}\b", re.I)   # gençler ligleri (U11-U19 ve play-off'ları): siteye alınmaz, yalnız büyükler


def genc(lig):
    return bool(GENC.search(lig or ""))


def sezon(s):
    m = re.fullmatch(r"(\d{4})/(\d{2})", s.strip())
    return f"{m.group(1)}-{m.group(1)[:2]}{m.group(2)}" if m else None


def tarih(s):
    m = re.fullmatch(r"(\d{2})/(\d{2})/(\d{4})", s.strip())
    return f"{m.group(3)}-{m.group(2)}-{m.group(1)}" if m else None


def oku(klasor):
    kaynak = os.path.join(klasor, "matches.csv")
    if not os.path.exists(kaynak):
        return []
    with tempfile.TemporaryDirectory() as g:
        kopya = os.path.join(g, "matches.csv")
        shutil.copyfile(kaynak, kopya)          # yalnız okuma: kaynak dosya yerinde kalır
        with open(kopya, encoding="utf-8-sig", newline="") as f:
            satirlar = list(csv.DictReader(f))
    out = []
    for r in satirlar:
        if not r.get("match_id") or r.get("detail_status") is None or r.get("level") not in DUZEY:
            continue                                # o an yazılmakta olan yarım satır
        sz = sezon(r["season"])
        if not sz or genc(r["league"]):
            continue
        oyn = r["status"] == "played" and r["home_score"] != "" and r["away_score"] != ""
        out.append([sz, r["city"].strip(), r["league"].strip(), DUZEY[r["level"]], int(r["week"]) if r["week"].isdigit() else None,
                    tarih(r["date"]), r["time"].strip() or None,
                    r["home_team_id"], r["home_team"].strip(), r["away_team_id"], r["away_team"].strip(),
                    int(r["home_score"]) if oyn else None, int(r["away_score"]) if oyn else None,
                    1 if oyn and ("*" in r["score"] or "hükmen" in r["score_note"]) else 0,
                    None if oyn else DURUM.get(r["status"], "bilinmiyor"), r["match_id"]])
    return out


def hafta_anahtari(m):
    return (m[0], m[1], m[2], m[4])   # sezon, il, lig, hafta


def ekle(klasor):
    """Haftalık bot: depodaki amatorfutbol_maclar.json.gz + yeni indirilen (güncel sezon) klasör. Yeni veride bulunan
    her (sezon, il, lig, hafta) eskisinin yerine geçer (sonuçlar, ertelenen maçlar); yeni veride olmayan haftalar ve
    eski sezonlar olduğu gibi kalır (bir sayfa inmediyse o hafta eski hâliyle durur)."""
    yeni = oku(klasor)
    if not yeni:
        sys.exit(f"{klasor}: maç yok; birleştirilmedi")
    with gzip.open(CIKTI, "rt", encoding="utf-8") as f:
        eski = json.load(f)["maclar"]
    haftalar = {hafta_anahtari(m) for m in yeni}
    kalan = [m for m in eski if hafta_anahtari(m) not in haftalar]
    gorulen = {m[-1] for m in kalan}
    eklenen = 0
    for m in yeni:
        if m[-1] not in gorulen:
            gorulen.add(m[-1]); kalan.append(m); eklenen += 1
    print(f"eski {len(eski)} maç; yeni indirmede {len(yeni)} maç, {len(haftalar)} hafta yenilendi "
          f"(çıkan {len(eski) - (len(kalan) - eklenen)}, giren {eklenen})")
    yaz(kalan)


def birlestir(klasor):
    """Ek indirme (play-off, baraj, eksik gruplar): depodakine dokunmadan yalnız kimliği olmayan maçları ekler"""
    yeni = oku(klasor)
    with gzip.open(CIKTI, "rt", encoding="utf-8") as f:
        eski = json.load(f)["maclar"]
    gorulen = {m[-1] for m in eski}
    ek = [m for m in yeni if m[-1] not in gorulen and not gorulen.add(m[-1])]
    print(f"eski {len(eski)} maç; {klasor}: {len(yeni)} maç, {len(ek)} yeni")
    yaz(eski + ek)


def al(klasorler):
    maclar, gorulen = [], set()
    for k in klasorler:
        n = 0
        for m in oku(k):
            if m[-1] not in gorulen:
                gorulen.add(m[-1]); maclar.append(m); n += 1
        print(f"{k}: {n} yeni maç")
    yaz(maclar)


def yaz(maclar):
    maclar.sort(key=lambda m: (m[0], m[1], m[3], m[2], m[4] or 0, m[5] or "", m[-1]))
    tmp = CIKTI + ".tmp"
    with gzip.open(tmp, "wt", encoding="utf-8") as f:
        json.dump({"alanlar": ALANLAR, "maclar": maclar}, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(tmp, CIKTI)
    print(f"{len(maclar)} maç, {len({m[1] for m in maclar})} il -> {CIKTI} ({os.path.getsize(CIKTI) / 1e6:.1f} MB)")


def genc_ayikla():
    """Depodaki dosyadan gençler liglerini bir kez çıkarır (yeni alımlar oku() içinde zaten ayıklanır)"""
    with gzip.open(CIKTI, "rt", encoding="utf-8") as f:
        eski = json.load(f)["maclar"]
    kalan = [m for m in eski if not genc(m[2])]
    print(f"gençler: {len(eski) - len(kalan)} maç çıkarıldı")
    yaz(kalan)


if __name__ == "__main__":
    if sys.argv[1:2] == ["--genc-ayikla"]:
        genc_ayikla()
    elif sys.argv[1:2] == ["--birlestir"]:
        birlestir(sys.argv[2])
    elif sys.argv[1:2] == ["--ekle"]:
        ekle(sys.argv[2])
    else:
        al(sys.argv[1:] or VARSAYILAN)
