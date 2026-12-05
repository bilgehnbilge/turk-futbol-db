"""Güncel sezonun Türkiye Kupası maçları TFF'den (bot her çalışmada indirir; Maçkolik GitHub sunucularına 403 veriyor).

  python3 -B kupa_guncel.py indir [--sezon 2026-2027]   # raw/tff_kupa/kupa_<sezon>_<pageID>.html + grup sayfaları
  python3 -B kupa_guncel.py liste [--sezon ...]          # ayıklanan maçlar

birlestir.py bu maçlarla Maçkolik'in o sezonki kupa satırlarını günceller (skor, tarih, saat) ve Maçkolik'te olmayan
maçları (sonraki turlar, grup aşaması) TFF satırı olarak ekler.

TFF yazımı: ana skor 90 dakika; "(Uzt. a-b)" uzatma sonrası skor; "(Pen. a-b)" uzatma skoru ile penaltıların TOPLAMI
(uzatma skoru ayrıca verilmiyor) -> penaltılı maçta yalnız kazanan ve not yazılır, penaltı skoru uydurulmaz."""
import glob, os, re, sys

import topla

KOK = os.path.dirname(os.path.abspath(__file__))
SAYFA = os.path.join(KOK, "raw", "tff_kupa")
GRUP = os.path.join(KOK, "raw", "tff_kupa_grup")
GUNCEL_PID = 598   # tff.org'da güncel sezonun Türkiye Kupası sayfası (sezon bitince arşiv pageID'si alır)


def simdiki_sezon():
    import datetime
    b = datetime.date.today()
    y = b.year if b.month >= 7 else b.year - 1
    return f"{y}-{y + 1}"


def indir(sezon, pid=GUNCEL_PID):
    """Sezon sayfasını ve (varsa) grup aşamasının grup/hafta sayfalarını baştan indirir."""
    import shutil
    d = topla.Indirici()
    yol = os.path.join(SAYFA, f"kupa_{sezon}_{pid}.html")
    gecici = yol + ".yeni"
    t = d.al(f"{topla.TAB}?pageID={pid}", gecici)
    if t is None or not topla.maclar(t):
        if os.path.exists(gecici):
            os.remove(gecici)
        print("TFF kupa sayfası alınamadı ya da maç yok; eski sayfa kalır", flush=True)
        return 0
    os.replace(gecici, yol)
    n = 1
    if topla.gruplar(t):   # grup aşaması: grup ve hafta sayfaları (sonuçlar değiştiği için her seferinde baştan)
        klasor = os.path.join(GRUP, f"kupa_{sezon}_{pid}")
        if os.path.isdir(klasor):
            shutil.rmtree(klasor)
        eski = topla.HAM
        topla.HAM = GRUP
        try:
            onceki = d.indirilen
            topla.sezon_indir(d, "kupa", sezon, pid)
            n += d.indirilen - onceki
        finally:
            topla.HAM = eski
    return n


def _tur_adi(s):
    s = re.sub(r"\s*Maçları\s*$", "", s.strip())
    s = re.sub(r"^(\d+)\.\s*Tur$", r"\1. Tur", s)
    return s


def sayfa_maclari(t, tur_vars=None):
    """Bir kupa sayfasındaki maçlar; tur adı maçın üstündeki "<tur> Maçları" başlığından."""
    basliklar = [(m.start(), _tur_adi(topla.temiz(m.group(1))))
                 for m in re.finditer(r'_lblGrup"[^>]*>(.*?)</span>', t, re.S)]
    bilgi = {m.group(1): topla.temiz(m.group(2)) for m in
             re.finditer(r'(kupaMaclari_ctl\d+)_lblSkor90SonrasiBilgi"[^>]*>(.*?)</span>', t, re.S)}
    out = []
    konumlar = [(m.start(), m.group(1)) for m in re.finditer(r'(kupaMaclari_ctl\d+)_lblTakim1"', t)]
    for m in topla.maclar(t):
        if not m["mac"] or not m["ev_id"] or not m["dep_id"]:
            continue
        x = re.search(rf'mac[Ii][Dd]={m["mac"]}\b', t)
        k = x.start() if x else 0
        ctl = next((c for p, c in reversed(konumlar) if p < k), "")
        tur = next((ad for p, ad in reversed(basliklar) if p < k), tur_vars)
        out.append(dict(m, tur=tur or tur_vars, ek=bilgi.get(ctl, "")))
    return out


def maclar(sezon):
    """[{kaynak_id, tarih, saat, tur, ev_tff, dep_tff, ev_adi, dep_adi, ev_gol, dep_gol, ev_90, dep_90, kazanan, not}]"""
    sayfalar = sorted(glob.glob(os.path.join(SAYFA, f"kupa_{sezon}_*.html")))
    if not sayfalar:
        return []
    gor, out = set(), []
    dosyalar = [(f, None) for f in sayfalar]
    for k in sorted(glob.glob(os.path.join(GRUP, f"kupa_{sezon}_*"))):
        dosyalar += [(f, "Grup Aşaması") for f in sorted(glob.glob(os.path.join(k, "*.html")))]
    for f, vars_ in dosyalar:
        for m in sayfa_maclari(topla.oku(f), vars_):
            if m["mac"] in gor:
                continue
            gor.add(m["mac"])
            if vars_:
                m["tur"] = vars_
            s = re.fullmatch(r"(\d+)\s*-\s*(\d+)", m["skor"] or "")
            e = re.search(r"(\d+)\s*-\s*(\d+)", m["pen"] or "")
            r = dict(kaynak_id=m["mac"], tarih=m["tarih"], saat=m["saat"] or None, tur=m["tur"] or "Türkiye Kupası",
                     ev_tff=m["ev_id"], dep_tff=m["dep_id"], ev_adi=m["ev"], dep_adi=m["dep"],
                     ev_gol=None, dep_gol=None, ev_90=None, dep_90=None, kazanan=None, durum=None, not_=None)
            if s:
                a, b = int(s[1]), int(s[2])
                r.update(ev_gol=a, dep_gol=b, durum="MS")
                if e and "Uz" in m["ek"]:
                    r.update(ev_90=a, dep_90=b, ev_gol=int(e[1]), dep_gol=int(e[2]))
                elif e and "Pen" in m["ek"]:
                    x, y = int(e[1]), int(e[2])
                    r.update(ev_90=a, dep_90=b, not_=f"Penaltılarla; TFF: uzatma ve penaltı toplamı {x}-{y}")
                    r["kazanan"] = "ev" if x > y else "dep" if y > x else None
                if r["kazanan"] is None and r["ev_gol"] != r["dep_gol"]:
                    r["kazanan"] = "ev" if r["ev_gol"] > r["dep_gol"] else "dep"
            out.append(r)
    return out


if __name__ == "__main__":
    a = sys.argv[1:]
    sz = a[a.index("--sezon") + 1] if "--sezon" in a else simdiki_sezon()
    if a and a[0] == "indir":
        print("indirilen sayfa:", indir(sz))
    elif a and a[0] == "liste":
        import collections
        ms = maclar(sz)
        print(len(ms), "maç;", dict(collections.Counter(m["tur"] for m in ms)))
        for m in ms[:5]:
            print(m)
    else:
        sys.exit(__doc__)
