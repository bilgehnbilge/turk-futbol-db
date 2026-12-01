#!/usr/bin/env python3
"""İl amatör ligleri (yeni Maçkolik sitesi): Süper Amatör Lig (bütün iller tek yarışmada, il/grup puan tabloları ve
play-off/baraj aşamalarıyla), İstanbul 1. ve 2. Amatör, 1./2. Amatör Play-Off, Diyarbakır 1. Amatör.

  python3 mackolik_amator.py indir            # her ligin her sezon sayfası -> raw/mackolik_amator/<lig>_<sezon>.html.gz
  python3 mackolik_amator.py indir --yenile   # güncel (bitmemiş) sezonları yeniden indir
  python3 mackolik_amator.py say              # inen sayfalardaki maç ve puan tablosu sayıları

Sezon sayfaları çok büyük (2-60 MB): sunucu ilk istekte 504 verip sayfayı arkada hazırlamayı sürdürüyor, bir süre
sonra aynı adres önbellekten hemen geliyor. Bu yüzden 504'te bekleyip yeniden denenir. /api/ yollarına istek atılmaz.
"""
import argparse, glob, gzip, html, json, os, re, subprocess, sys, time

import mackolik as M

KOK = os.path.dirname(os.path.abspath(__file__))
HAM = os.path.join(KOK, "raw", "mackolik_amator")
SITE = "https://www.mackolik.com"
BEKLE = 5.0

# kod: (tür, slug (yüzde kodlu), kimlik) -- yeni sitenin aramasıyla bulundu (01.12.2026)
LIGLER = {
    "super_amator": ("kupa", "t%C3%BCrkiye-s%C3%BCper-amat%C3%B6r-lig", "macko16413686295837732868"),
    "ist_1amator": ("puan-durumu", "t%C3%BCrkiye-istanbul-1-amat%C3%B6r-lig", "macko17444549918443329756"),
    "ist_2amator": ("kupa", "t%C3%BCrkiye-istanbul-2-amat%C3%B6r-lig", "macko1741344391760993970"),
    "1amator_playoff": ("kupa", "t%C3%BCrkiye-1amat%C3%B6r-play-off", "macko17398972563918024461"),
    "2amator_playoff": ("puan-durumu", "t%C3%BCrkiye-2amat%C3%B6r-play-off", "macko17412725710262259811"),
    "diyarbakir_1amator": ("puan-durumu", "t%C3%BCrkiye-diyarbak%C4%B1r-1amat%C3%B6r", "macko17810799227668107895"),
}


def adres(kod, etiket=None):
    tur, slug, kid = LIGLER[kod]
    sez = f"/{etiket}" if etiket else ""
    return f"{SITE}/{tur}/{slug}{sez}/fikstur/{kid}" if tur == "kupa" else f"{SITE}/{tur}/{slug}{sez}/{kid}"


def getir(url, deneme=10):
    """Sayfa metni ya da None. 504'te sunucu sayfayı hazırlamayı sürdürür: bekleyip yeniden sorulur."""
    for i in range(deneme):
        r = subprocess.run(["curl", "-sL", "--compressed", "-m", "240", "-A", M.UA, "-w", "\n%{http_code}", url],
                           capture_output=True)
        govde, _, kod = r.stdout.rpartition(b"\n")
        kod = kod.decode().strip()
        if kod == "200":
            return govde.decode("utf-8", "replace")
        if kod == "404":
            return None
        bekle = 60 * min(i + 1, 5)
        print(f"    HTTP {kod or 'yok'}, {bekle} sn sonra yeniden ({i + 1}/{deneme})", flush=True)
        time.sleep(bekle)
    return None


def ayarlar(t):
    """Sayfaya gömülü yarışma verisi (data-settings JSON'u)."""
    m = re.search(r'class="page-competition-index" data-settings="([^"]*)"', t)
    return json.loads(html.unescape(m.group(1)))["competition"] if m else None


def sezonlar(t):
    c = ayarlar(t) or {}
    return [(s["name"].replace("/", "-"), s.get("endDate") or "") for s in (c.get("tournamentCalendar") or {}).values()]


def yol(kod, etiket):
    return os.path.join(HAM, f"{kod}_{etiket}.html.gz")


def mac_say(c):
    """(maç sayısı, puan tablosu sayısı): fikstür sayfasında gamesets, puan durumu sayfasında standings."""
    ids = set()
    for g in c.get("gamesets") or []:
        ids.update(m.get("id") for m in (g.get("matches") or {}).values())
    for s in c.get("standings") or []:
        for m in (s.get("matches") or []) if isinstance(s, dict) else []:
            ids.add(m.get("id") if isinstance(m, dict) else m)
    ids.discard(None)
    return len(ids), len(c.get("standings") or [])


def indir(yenile):
    os.makedirs(HAM, exist_ok=True)
    bugun = time.strftime("%Y-%m-%d")
    for kod in LIGLER:
        t = getir(adres(kod))
        if t is None:
            print(f"{kod}: ana sayfa alınamadı", flush=True); continue
        sz = sezonlar(t)
        print(f"{kod}: {len(sz)} sezon {[e for e, _ in sz]}", flush=True)
        time.sleep(BEKLE)
        for etiket, bitis in sz:
            y = yol(kod, etiket)
            if os.path.exists(y) and not (yenile and bitis >= bugun):
                continue
            s = getir(adres(kod, etiket))
            time.sleep(BEKLE)
            if s is None:
                print(f"  {etiket}: alınamadı", flush=True); continue
            c = ayarlar(s)
            if c is None:
                print(f"  {etiket}: sayfada yarışma verisi yok, kaydedilmedi", flush=True); continue
            with gzip.open(y + ".gecici", "wt", encoding="utf-8") as f:
                f.write(s)
            os.replace(y + ".gecici", y)
            n, p = mac_say(c)
            print(f"  {etiket}: {n} maç, {p} puan tablosu ({len(s) // 1_000_000} MB)", flush=True)


def say():
    for y in sorted(glob.glob(os.path.join(HAM, "*.html.gz"))):
        c = ayarlar(gzip.open(y, "rt", encoding="utf-8").read())
        n, p = mac_say(c)
        print(f"{os.path.basename(y)[:-8]}: {n} maç, {p} puan tablosu")


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("komut", choices=["indir", "say"])
    p.add_argument("--yenile", action="store_true")
    a = p.parse_args()
    indir(a.yenile) if a.komut == "indir" else say()
