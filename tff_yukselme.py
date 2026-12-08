"""TFF 3. Lig'e Yükselme müsabakaları, 2006-07 – 2009-10 (BAL kurulmadan önce il şampiyonlarının turnuvası).

O yıllarda il amatör ligleri doğrudan TFF 3. Lig'in altındaydı; bu maçlar sitede 5. seviye (play-off) olarak görünür.
Kaynak yalnız tff.org: Amatörler haber arşivi (pageID=435, 125 sayfa; en eski haber Mart 2007) ve haberlere ekli .doc dosyaları.

  python3 tff_yukselme.py indir    # haber listesi + yükselme haberleri + ekler -> raw/tff_yukselme/ (2 sn arayla)
  python3 tff_yukselme.py ayikla   # -> tff_yukselme_maclar.csv (birlestir.py okur); futbol.db ile kulüp eşlemesi yapar

ayikla .doc dosyalarını macOS textutil ile metne çevirir (yalnız yerelde çalışır); bot yalnız CSV'yi okur.
"""
import collections
import csv
import glob
import html
import os
import re
import sqlite3
import subprocess
import sys
import time
import urllib.parse
import urllib.request

KOK = os.path.dirname(os.path.abspath(__file__))
RAW = os.path.join(KOK, "raw", "tff_yukselme")
CIKTI = os.path.join(KOK, "tff_yukselme_maclar.csv")
UA = {"User-Agent": "turk-futbol-db/0.1 (kisisel arsiv)"}
LIG = "3. Lig'e Yükselme"


def al(url):
    return urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60).read()


# ---------------------------------------------------------------- indir
def liste():
    """haber listesi sayfalarından {ftxtID: başlık + özet}"""
    r = {}
    for f in glob.glob(os.path.join(RAW, "liste", "p*.html")):
        t = open(f, "rb").read().decode("cp1254", "replace")
        for m in re.finditer(r'<div class="n-title">(.*?)</div>\s*<div class="n-content"><a href=\'[^\']*ftxtID=(\d+)\'>(.*?)</a>', t, re.S):
            r[int(m[2])] = html.unescape(m[1] + " " + m[3])
    return r


def indir():
    for d in ("liste", "haber", "ek"):
        os.makedirs(os.path.join(RAW, d), exist_ok=True)
    for n in range(1, 126):
        yol = os.path.join(RAW, "liste", f"p{n}.html")
        if not os.path.exists(yol):
            open(yol, "wb").write(al(f"https://www.tff.org/default.aspx?pageID=435&2566pg={n}")); time.sleep(2)
    hab = [i for i, b in liste().items() if i <= 10200 and re.search(r"[Yy]ükselme|3\. ?Lig|Profesyonel Takımı Olmayan|yükselen", b)]
    for i in sorted(hab):
        yol = os.path.join(RAW, "haber", f"{i}.html")
        if not os.path.exists(yol):
            open(yol, "wb").write(al(f"https://www.tff.org/default.aspx?pageID=470&ftxtID={i}")); time.sleep(2)
    ekler = set()
    for f in glob.glob(os.path.join(RAW, "haber", "*.html")):
        t = open(f, "rb").read().decode("cp1254", "replace")
        for u in re.findall(r'href=["\']([^"\']+\.(?:doc|docx))["\']', t, re.I):
            if not any(x in u for x in ("STATULER/2025", "FGD/", "2024-2025-Sezonu")):
                ekler.add(u.replace("https://www.tff.org/", "").lstrip("/"))
    for i, u in enumerate(sorted(ekler)):
        ad = f"{i:02d}_" + os.path.basename(urllib.parse.unquote(u)).replace(" ", "_")
        yol = os.path.join(RAW, "ek", ad)
        if not os.path.exists(yol):
            open(yol, "wb").write(al("https://www.tff.org/" + urllib.parse.quote(u, safe="/%-._"))); time.sleep(2)
    print(f"haber {len(hab)}, ek {len(ekler)}")


# ---------------------------------------------------------------- ayikla: ek dosyalar
SKOR = re.compile(r"(?:\(\s*(\d+)\s*[-–]\s*(\d+)\s*(Pen\.?|hük\.?|H)?\s*\)|(?<=\t)\s*(\d+)\s*[-–]\s*(\d+)(?=\s*(?:Penaltılarla)?\s*$))"
                  r"\s*(Penaltılarla|Pen\.?)?", re.I)
TAR = re.compile(r"(\d{1,2})\.(\d{2})\.(\d{4})")
AY = {"OCAK": 1, "ŞUBAT": 2, "MART": 3, "NİSAN": 4, "MAYIS": 5, "HAZİRAN": 6}
TAR2 = re.compile(r"(\d{1,2})\s+(OCAK|ŞUBAT|MART|NİSAN|MAYIS|HAZİRAN)\s+(\d{4})")


def takimlar(on):
    on = on.replace("–", "-").rstrip(" \t-")
    par = [p.strip() for p in re.split(r"\t+|\s{3,}", on) if p.strip()]
    j = []
    for p in par:   # tire ile biten/başlayan parçayı komşusuyla birleştir
        if j and (j[-1].endswith("-") or p.startswith("-")):
            j[-1] = j[-1] + p
        else:
            j.append(p)
    for p in reversed(j):
        m = re.search(r"\s*-\s*(?=[A-ZÇĞİÖŞÜ])", p)
        if m:
            a, b = p[:m.start()].strip(" -"), p[m.end():].strip(" -")
            if a and b:
                return a, b
    return None


def ek_maclar():
    txt = os.path.join(RAW, "ek_txt")
    os.makedirs(txt, exist_ok=True)
    out = []
    for f in sorted(glob.glob(os.path.join(RAW, "ek", "*"))):
        t = os.path.join(txt, os.path.splitext(os.path.basename(f))[0] + ".txt")
        if not os.path.exists(t):
            subprocess.run(["textutil", "-convert", "txt", "-encoding", "UTF-8", "-output", t, f], check=True)
        son = None
        for ln in open(t, encoding="utf-8", errors="replace"):
            tm = TAR.search(ln)
            tar = (tm.start(), f"{tm[3]}-{tm[2]}-{int(tm[1]):02d}") if tm else None
            if not tm:
                t2 = TAR2.search(ln)
                if t2:
                    tar = (t2.start(), f"{t2[3]}-{AY[t2[2]]:02d}-{int(t2[1]):02d}")
            m = SKOR.search(ln)
            if tar and (not m or tar[0] < m.start()):
                son = tar[1]
            if not m:
                continue
            tarih = tar[1] if tar else son
            if not tarih:
                continue
            on = re.sub(r"\((?:[a-z]\d+)\)", "-", ln[:m.start()]).lstrip(" -\t")
            on = re.sub(r"^\s*\d\.\s*GÜN\s*", "", on).lstrip(" -\t")
            tk = takimlar(on)
            if not tk:
                continue
            g1, g2 = (m[1], m[2]) if m[1] else (m[4], m[5])
            pen = bool(m[3] and m[3].lower().startswith("pen")) or bool(m[6])
            huk = bool(m[3] and m[3].lower().startswith(("hük", "h")))
            out.append(dict(tarih=tarih, ev=tk[0], dep=tk[1], g1=int(g1), g2=int(g2),
                            tip="pen" if pen else "huk" if huk else "", kaynak="ek:" + os.path.basename(f)[:2]))
    return out


# ---------------------------------------------------------------- ayikla: haber metinleri
def haber_metni(i):
    t = open(os.path.join(RAW, "haber", f"{i}.html"), "rb").read().decode("cp1254", "replace")
    s = re.sub(r"<script.*?</script>|<style.*?</style>", "", t, flags=re.S)
    x = html.unescape(re.sub(r"<[^>]+>", " | ", s))
    x = re.sub(r"(\s*\|\s*)+", " | ", x)
    a = x.rfind("Amatörler Haber Detay")
    return x[a:x.find("Diğer Haberler", a)]


def haber_maclar():
    out = []

    def ekle(tarih, ev, dep, g1, g2, tip, kaynak, **k):
        out.append(dict(tarih=tarih, ev=ev.strip(" |"), dep=dep.strip(" |"), g1=int(g1), g2=int(g2), tip=tip, kaynak=kaynak, **k))
    ayl = {"Nisan": "04", "Mayıs": "05", "Haziran": "06"}
    # 1068: 2006-07 profesyonel takımı olmayan iller, "TAKIM(n)TAKIM(m)" tarih başlıklarıyla
    tarih = None
    for p in haber_metni(1068).split(" | "):
        m = re.match(r"(\d+) (Nisan|Mayıs) (\d{4})$", p.strip())
        if m:
            tarih = f"{m[3]}-{ayl[m[2]]}-{int(m[1]):02d}"; continue
        m = re.match(r"(.+?)\s*\((\d+)\)\s*(.+?)\s*\((\d+)\)$", p.strip())
        if m and tarih:
            ekle(tarih, m[1], m[3], m[2], m[4], "", "h1068")
    # 1253: 2006-07 1. kademe 1. hafta (5-6 Mayıs 2007; gün belli değil)
    tk = [m for m in (re.match(r"(.+?)\s*\((\d+)\)$", p.strip()) for p in haber_metni(1253).split(" | ")) if m]
    for a, b in zip(tk[::2], tk[1::2]):
        ekle(None, a[1], b[1], a[2], b[2], "", "h1253", tahmini="2007-05-06")
    # 1310: 2006-07 1. kademe 2. hafta (12-13 Mayıs 2007)
    par = [p.strip() for p in haber_metni(1310).split(" | ")]
    for i, p in enumerate(par):
        m = re.match(r"(\d+)-(\d+)(\(Penaltılarla\))?$", p)
        if m and 0 < i < len(par) - 1:
            ekle(None, par[i - 1], par[i + 1], m[1], m[2], "pen" if m[3] else "", "h1310", tahmini="2007-05-13")
    # 3885: 2007-08 1. kademe 1. hafta (23-27 Nisan 2008)
    t = haber_metni(3885)
    t = t[t.find("sonuçlar alındı"):]
    for m in re.finditer(r"([A-ZÇĞİÖŞÜ][^|()]*?)\s*\|?\s*\((\d+)\)-\((\d+)\)\s*\|?\s*([A-ZÇĞİÖŞÜ][^|()]*?)\s*"
                         r"(\(Penaltılarla\)|\|\s*\(Penaltılarla\))?\s*\|", t):
        ekle(None, m[1], m[4], m[2], m[3], "pen" if m[5] else "", "h3885", tahmini="2008-04-27")
    # 7213 / 7223: 2008-09 2. kademe yarı final ve final tabloları
    for hid in (7213, 7223):
        par = [p.strip() for p in haber_metni(hid).split(" | ")]
        tarih = None
        for i, p in enumerate(par):
            m = re.match(r"(\d{2})\.(\d{2})\.(\d{4})", p)
            if m:
                tarih = f"{m[3]}-{m[2]}-{m[1]}"
            m = re.match(r"(\d+)-(\d+)( \(P\.\))?$", p)
            if not (m and tarih and i + 1 < len(par)) or re.match(r"\d+-\d+", par[i - 1]):
                continue
            pm = re.match(r"(\d+)-(\d+) \(P\.\)$", par[i + 1])
            dep = par[i + 2] if pm else par[i + 1]
            if dep in ("İst.", "Kocaeli", "Ankara"):
                dep += " " + par[par.index(dep, i) + 1]
            if pm:   # normal süre + uzatma berabere, ardından penaltı skoru
                ekle(tarih, par[i - 1], dep, m[1], m[2], "uzpen", f"h{hid}", pen=(pm[1], pm[2]))
            else:
                ekle(tarih, par[i - 1], dep, m[1], m[2], "pen" if m[3] else "", f"h{hid}")
    # düz yazı haberler
    ekle("2007-05-25", "İZMİR ÇİĞLİ BLD.SPOR", "İZMİR BERGAMA BLD.SPOR", 3, 2, "", "h1417")
    ekle("2007-05-25", "İZMİR TORBALI BLD.SPOR", "DENİZLİ YENİMAHALLE KÜLTÜRSPOR", 1, 0, "", "h1417")
    ekle("2007-06-03", "MALATYA BELEDİYESPOR", "DİYARBAKIR BAĞLAR VURALSPOR", 2, 1, "", "h1509")
    ekle("2009-06-03", "KAYSERİ PANSU ŞEKERSPOR", "HATAY KIRIKHANSPOR", 3, 3, "uzpen", "h7287", pen=("3", "5"))
    ekle("2010-06-06", "HATAY Y.İSKENDERUNSPOR", "ADANA KOZAN BLD.SPOR", 2, 1, "", "h10193")
    return out


# ---------------------------------------------------------------- kulüp eşleme
IL_KISA = [(r"^İST\.\s*", "İSTANBUL "), (r"^SAM\.\s*", "SAMSUN "), (r"^TRB\.\s*", "TRABZON "), (r"^D\.\s*BAKIR\s*", "DİYARBAKIR "),
           (r"^Ş\.\s*URFA\s*", "ŞANLIURFA "), (r"^K\.\s*MARAŞ\s*", "KAHRAMANMARAŞ "), (r"^ANTLAYA\b", "ANTALYA")]


def buyuk(ad):
    a = re.sub(r"\s+", " ", ad.replace("İ", "İ").strip()).replace("i", "İ").upper()
    for d, y in IL_KISA:
        a = re.sub(d, y, a)
    return a


def ayikla():
    sys.path.insert(0, KOK)
    from amator_esle import anahtar, il_norm
    ms = ek_maclar() + haber_maclar()
    gor, tek = set(), []
    for m in ms:   # aynı maç hem ekte hem haberde: ilk gelen (ek) kalır
        g = m["tarih"] or m["tahmini"]
        k = (g[:7], frozenset((anahtar(buyuk(m["ev"]))[-8:], anahtar(buyuk(m["dep"]))[-8:])))
        if k not in gor:
            gor.add(k); tek.append(m)
    for m in tek:
        y, ay = int((m["tarih"] or m["tahmini"])[:4]), int((m["tarih"] or m["tahmini"])[5:7])
        m["sezon"] = f"{y - 1}-{y}" if ay < 8 else f"{y}-{y + 1}"
    db = sqlite3.connect(os.path.join(KOK, "futbol.db"))
    # bu dosyanın daha önce eklediği kulüpler (yalnız "yuk:" kimlikli) aday değil: eşleme her seferinde aynı çıksın
    yalniz_yuk = {k for (k,) in db.execute("""SELECT kulup_id FROM kulup_kimlik GROUP BY kulup_id
                                               HAVING SUM(kaynak_id NOT LIKE 'yuk:%') = 0""")}
    ad_k = collections.defaultdict(set)
    for kid, ad in db.execute("SELECT kulup_id, ad FROM kulup_adi UNION SELECT id, ad FROM kulup"):
        if kid not in yalniz_yuk:
            ad_k[anahtar(ad)].add(kid)
    tff_no = {}
    for kid, t, son in db.execute("""SELECT kulup_id, kaynak_id, son_sezon FROM kulup_kimlik
                                     WHERE kaynak='tff' AND kaynak_id NOT LIKE 'yuk:%' ORDER BY son_sezon"""):
        tff_no[kid] = t
    lig = collections.defaultdict(set)
    for e, d, s in db.execute("SELECT ev_kulup, dep_kulup, sezon FROM mac WHERE yarisma='lig' AND asama='lig'"):
        lig[e].add(s); lig[d].add(s)
    iller = {il_norm(a) for (a,) in db.execute("SELECT 1 WHERE 0")} | set(
        "adana adiyaman afyon afyonkarahisar agri aksaray amasya ankara antalya ardahan artvin aydin balikesir bartin batman bayburt "
        "bilecik bingol bitlis bolu burdur bursa canakkale cankiri corum denizli diyarbakir duzce edirne elazig erzincan erzurum "
        "eskisehir gaziantep giresun gumushane hakkari hatay igdir isparta istanbul izmir kahramanmaras karabuk karaman kars "
        "kastamonu kayseri kilis kirikkale kirklareli kirsehir kocaeli konya kutahya malatya manisa mardin mersin mugla mus "
        "nevsehir nigde ordu osmaniye rize sakarya samsun sanliurfa siirt sinop sivas sirnak tekirdag tokat trabzon tunceli usak "
        "van yalova yozgat zonguldak".split())

    def govde(ad):   # il önekini at ("İZMİR TORBALISPOR" -> "TORBALISPOR"); geriye yalnız "BELEDİYESPOR" kalırsa atma
        w = ad.split(" ", 1)
        if len(w) == 2 and il_norm(w[0]) in iller and anahtar(w[1]) not in ("bld", "", "ilozelidare"):
            return w[1]
        return ad
    # aynı sezonda il önekli/öneksiz yazımlar tek kulüp: anahtar = il önekli tam ad
    tam = collections.defaultdict(dict)
    for m in tek:
        for s in ("ev", "dep"):
            a = buyuk(m[s])
            if govde(a) != a:
                tam[m["sezon"]][anahtar(govde(a))] = a
    eslesen, red, yeni = {}, [], set()

    def kulup(ad, sezon):
        a = buyuk(ad)
        if govde(a) == a and anahtar(a) in tam[sezon]:
            a = tam[sezon][anahtar(a)]
        ids = set().union(*(ad_k.get(anahtar(x), set()) for x in {a, govde(a)}))
        if len(ids) == 1:
            k = next(iter(ids))
            if sezon in lig[k]:   # aynı sezon profesyonel ligde: başka kulüp (bir kulüp bir sezonda tek lig)
                red.append((sezon, ad, k))
            elif k in tff_no:
                eslesen[(sezon, a)] = k
                return tff_no[k], a
        yeni.add(anahtar(a))
        return "yuk:" + anahtar(a), a
    with open(CIKTI, "w", encoding="utf-8", newline="") as f:
        w = csv.writer(f)
        w.writerow(["kaynak_id", "yarisma", "lig", "kademe", "sezon", "organizasyon", "tarih", "saat", "ev_tff", "ev_adi",
                    "dep_tff", "dep_adi", "ev_gol", "dep_gol", "ev_pen", "dep_pen", "durum", "not"])
        yazilan = set()
        for m in sorted(tek, key=lambda m: (m["tarih"] or m["tahmini"], m["kaynak"].startswith("h"), m["ev"])):
            et, ea = kulup(m["ev"], m["sezon"])
            dt, da = kulup(m["dep"], m["sezon"])
            kid = f"yuk:{m['tarih'] or m['tahmini']}:{anahtar(ea)}:{anahtar(da)}"
            if kid in yazilan:   # ek ile haber farklı yazımla aynı maçı veriyor
                continue
            yazilan.add(kid)
            g1, g2, p1, p2, durum, not_ = m["g1"], m["g2"], "", "", "MS", ""
            if m["tip"] == "pen":   # kaynak yalnız penaltı skorunu veriyor; normal süre berabere, skoru bilinmiyor
                g1, g2, p1, p2, durum, not_ = "", "", m["g1"], m["g2"], "Pen", f"Penaltılarla {m['g1']}-{m['g2']} (normal süre skoru kaynakta yok)"
            elif m["tip"] == "uzpen":
                p1, p2, durum = m["pen"][0], m["pen"][1], "Pen"
            elif m["tip"] == "huk":
                durum = "Hük."
            if not m["tarih"]:
                not_ = (not_ + "; " if not_ else "") + "Tarih yaklaşık: kaynakta yalnız haftası var"
            w.writerow([kid, "lig", LIG, 5, m["sezon"],
                        m["kaynak"], m["tarih"] or m["tahmini"], "", et, ea, dt, da, g1, g2, p1, p2, durum, not_])
    print(f"maç {len(tek)} ({collections.Counter(m['sezon'] for m in tek)}); mevcut kulübe bağlanan ad {len(eslesen)}, "
          f"yeni kulüp {len(yeni)}, aynı sezon pro ligde olduğu için bağlanmayan {len(red)}")
    for r in red:
        print("   bağlanmadı:", r)


if __name__ == "__main__":
    {"indir": indir, "ayikla": ayikla}[sys.argv[1]]()
