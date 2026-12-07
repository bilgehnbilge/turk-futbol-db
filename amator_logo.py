#!/usr/bin/env python3
"""amatorfutbol.org kulüp logoları -> docs/logo/af/<özet>.webp ve amatorfutbol_logolar.json {"<af kimliği>": "<özet>"}.

  python3 amator_logo.py <klasör>

<klasör>: kullanıcının logo indirme kodunun (team_logo_scraper.py) çıktısının KOPYASI (logos/ ve state.sqlite3).
Asıl indirme klasörüne dokunulmaz; önce kopyalanır. Site her takım için o anki logoyu verir (sezona göre logo yok).
Logosu olmayan takımlara site boş bir yer tutucu (blank.gif) ya da genel bir top resmi (soccerball.gif) gösterir;
onlar logosuz sayılır ve sitede docs/logo/af/kalkan.svg görünür. Aynı resim (aynı içerik özeti) tek dosya olarak yazılır.
Dönüştürme cwebp ile, kayıpsız. Bot bu betiği çalıştırmaz: docs/logo/af ve amatorfutbol_logolar.json depoda durur.
"""
import json, os, sqlite3, subprocess, sys

KOK = os.path.dirname(os.path.abspath(__file__))
CIKTI = os.path.join(KOK, "docs", "logo", "af")
ESLEME = os.path.join(KOK, "amatorfutbol_logolar.json")
YER_TUTUCU = ("/logos/blank.gif", "/logos/soccerball.gif")


def al(klasor):
    db = sqlite3.connect(f"file:{os.path.join(klasor, 'state.sqlite3')}?mode=ro", uri=True)
    satir = db.execute("select team_id, logo_url, logo_file, logo_sha256 from teams where status='downloaded'").fetchall()
    os.makedirs(CIKTI, exist_ok=True)
    esle, yazildi, logosuz, eksik = {}, set(), 0, 0
    for tid, url, dosya, ozet in satir:
        if not url or url.endswith(YER_TUTUCU) or not ozet:
            logosuz += 1
            continue
        kaynak = os.path.join(klasor, dosya)
        if not os.path.exists(kaynak):
            eksik += 1
            continue
        ad = ozet[:12]
        hedef = os.path.join(CIKTI, f"{ad}.webp")
        if ad not in yazildi and not os.path.exists(hedef):
            subprocess.run(["cwebp", "-quiet", "-lossless", "-z", "4", "-metadata", "none", kaynak, "-o", hedef], check=True)
        yazildi.add(ad)
        esle[str(tid)] = ad
    with open(ESLEME, "w", encoding="utf-8") as f:
        json.dump(dict(sorted(esle.items(), key=lambda kv: int(kv[0]))), f, separators=(",", ":"))
    toplam = sum(os.path.getsize(os.path.join(CIKTI, x)) for x in os.listdir(CIKTI))
    print(f"{len(satir)} takım: {len(esle)} logolu ({len(yazildi)} ayrı resim), {logosuz} logosuz, {eksik} dosyası yok"
          f" -> {CIKTI} ({toplam / 1e6:.1f} MB)")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    al(sys.argv[1])
