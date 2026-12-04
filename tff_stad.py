#!/usr/bin/env python3
"""TFF stadyum (stat) bilgileri: kapasite, şehir, zemin, ışıklandırma, tribün bilgileri.

TFF maç sayfasındaki stad adı stadyum sayfasına bağlıdır (Default.aspx?pageId=394&stadId=<no>). Stadyum numaraları
indirilmiş maç sayfalarından çıkarılır (ağa çıkmadan), sonra her stadyumun sayfası bir kez indirilir.
Bazı stadyum sayfalarında fotoğraflar var (fys.tff.org/TFFUploadFolder/StadResimleri/...; büyük boy ve "_t" küçük boy).

  python3 tff_stad.py numara    # maç sayfaları (raw/tff_mac, tff_bal_mac, tff_kadin_mac) -> raw/tff_stad/mac_stad.tsv
  python3 tff_stad.py indir     # stadyum sayfaları -> raw/tff_stad/sayfa/<no>.html.gz (kaldığı yerden; 2 sn arayla)
  python3 tff_stad.py foto      # sayfalardaki fotoğraflar (büyük + küçük boy) -> raw/tff_stad/foto/<no>/ (kaldığı yerden)
  python3 tff_stad.py ayikla    # -> stad_tff.json (depoda; site bundan üretilir)
  python3 tff_stad.py site      # fotoğrafların site boyları -> docs/stadfoto/<no>/<sıra>.jpg (800 px) ve <sıra>k.jpg (400 px)

stad_tff.json: {"stad": {no: {ad, kapasite, sehir, aciklama, olcu, zemin, isik, koltuk, engelli, kamera, foto: [dosya adı], mac}},
                "mac": {no: [TFF maç no farkları]},   — indirilmiş maç sayfalarındaki bağlantı (kesin)
                "ad": {maç sayfasındaki stad adı (topla.temiz): no}}  — yalnız tek stadyuma giden adlar; yeni maçları (bot) bağlar.
"""
import collections, glob, gzip, html, json, os, re, subprocess, sys, time, urllib.parse

import topla

KOK = os.path.dirname(os.path.abspath(__file__))
HAM = os.path.join(KOK, "raw", "tff_stad")
SAYFA = os.path.join(HAM, "sayfa")
FOTO = os.path.join(HAM, "foto")
FOTO_RE = re.compile(r'rptStadResimleri_ctl\d+_imgStadResim"[^>]*href="(https://fys\.tff\.org/[^"]+)"')
TSV = os.path.join(HAM, "mac_stad.tsv")
CIKTI = os.path.join(KOK, "stad_tff.json")
MAC_KLASOR = ["tff_mac", "tff_bal_mac", "tff_kadin_mac"]
URL = "https://www.tff.org/Default.aspx?pageId=394&stadId={}"
UA = topla.UA
BEKLE = 2.0
STAD_RE = re.compile(rb'lnkStad"\s+href="Default\.aspx\?pageId=394&amp;stadId=(\d+)">([^<]*)<')
ALAN = {"kapasite": "lblKulupKodu", "sehir": "Label3", "aciklama": "Label4", "olcu": "Label5", "zemin": "Label1",
        "isik": "Label6", "koltuk": "kapasite", "engelli": "Label7", "kamera": "Label8"}


def numara():
    """Maç sayfalarındaki stadyum bağlantıları -> mac_stad.tsv (klasör, maç no, stadyum no, ad). Önceki tarama korunur:
    yalnız henüz taranmamış maç sayfaları okunur."""
    os.makedirs(HAM, exist_ok=True)
    gorulen = set()
    if os.path.exists(TSV):
        for s in open(TSV, encoding="utf-8"):
            k, m = s.split("\t")[:2]
            gorulen.add((k, m))
    n = yeni = 0
    with open(TSV, "a", encoding="utf-8") as out:
        for k in MAC_KLASOR:
            for f in glob.iglob(os.path.join(KOK, "raw", k, "*", "*.html.gz")):
                m = os.path.basename(f)[:-8]
                if (k, m) in gorulen:
                    continue
                n += 1
                try:
                    t = gzip.open(f).read()
                except (OSError, EOFError):
                    continue
                r = STAD_RE.search(t)
                out.write(f"{k}\t{m}\t{r.group(1).decode() if r else ''}\t{topla.temiz(r.group(2).decode('cp1254', 'replace')) if r else ''}\n")
                yeni += bool(r)
                if n % 20000 == 0:
                    print(f"  {n} sayfa okundu", flush=True)
    stad = {s.split("\t")[2] for s in open(TSV, encoding="utf-8") if s.split("\t")[2]}
    print(f"{n} yeni maç sayfası okundu ({yeni} stadyumlu); toplam {len(stad)} stadyum -> {TSV}")


def stadlar():
    say = collections.Counter(s.split("\t")[2] for s in open(TSV, encoding="utf-8") if s.split("\t")[2])
    return [s for s, _ in say.most_common()]   # en çok maç oynanandan başlayarak


def yol(no):
    return os.path.join(SAYFA, f"{no}.html.gz")


def indir():
    liste = [s for s in stadlar() if not os.path.exists(yol(s)) and not os.path.exists(yol(s) + ".yok")]
    print(f"{len(liste)} stadyum sayfası indirilecek (~{len(liste) * (BEKLE + 1) / 60:.0f} dk)", flush=True)
    os.makedirs(SAYFA, exist_ok=True)
    hata = 0
    for i, s in enumerate(liste, 1):
        r = subprocess.run(["curl", "-sL", "--compressed", "-m", "60", "-A", UA, "-w", "\n%{http_code}", URL.format(s)], capture_output=True)
        govde, _, kod = r.stdout.rpartition(b"\n")
        if kod.decode().strip() == "200" and b"dtStadBilgisi" in govde:
            with gzip.open(yol(s) + ".tmp", "wb") as g:
                g.write(govde)
            os.replace(yol(s) + ".tmp", yol(s))
            hata = 0
        elif kod.decode().strip() == "200" and len(govde) > 15000 and b"tff.org" in govde.lower():
            open(yol(s) + ".yok", "w").close()   # TFF sayfası açılıyor ama stadyum kaydı yok (ör. 13: Cebeci İnönü)
            hata = 0
        else:
            hata += 1
            print(f"  {s}: HTTP {kod.decode().strip() or 'yok'}, atlandı", flush=True)
            if hata >= 10:
                sys.exit("Art arda 10 hata: durdum (aynı komut kaldığı yerden devam eder).")
            time.sleep(30 * hata)
        if i % 100 == 0:
            print(f"  {i}/{len(liste)} {time.strftime('%H:%M')}", flush=True)
        time.sleep(BEKLE)
    print("Bitti.", flush=True)


def sayfa_oku(t):
    out = {}
    m = re.search(r'dtStadBilgisi_ctl00_Label2">([^<]*)<', t)
    out["ad"] = topla.temiz(m.group(1)) if m else None
    for a, kimlik in ALAN.items():
        m = re.search(rf'dtStadBilgisi_ctl00_{kimlik}">([^<]*)<', t)
        v = topla.temiz(m.group(1)) if m else ""
        if v:
            out[a] = int(v) if a == "kapasite" and v.isdigit() else v
    foto = [html.unescape(u) for u in FOTO_RE.findall(t)]
    if foto:
        out["foto_url"] = foto
    return out


def foto_ad(u):
    """https://.../StadResimleri/3402/Drone%20%c3%87ekimi.jpg -> Drone Çekimi.jpg (klasördeki dosya adı)"""
    return urllib.parse.unquote(u.rsplit("/", 1)[1]).strip()


def kucuk(u):
    b, _, uz = u.rpartition(".")
    return f"{b}_t.{uz}"


def curl_dosya(u, hedef):
    r = subprocess.run(["curl", "-sL", "-m", "120", "-A", UA, "-w", "%{http_code}", "-o", hedef + ".tmp", u], capture_output=True)
    kod = r.stdout.decode().strip()
    if kod == "200" and os.path.exists(hedef + ".tmp") and os.path.getsize(hedef + ".tmp") > 500:
        os.replace(hedef + ".tmp", hedef)
        return True
    if os.path.exists(hedef + ".tmp"):
        os.remove(hedef + ".tmp")
    if kod == "404":   # TFF'de dosya yok (ör. video karesi fotoğrafların küçük boyu): bir daha denenmez, hata sayılmaz
        open(hedef + ".yok", "w").close()
        return None
    print(f"  {u}: HTTP {kod or 'yok'}, atlandı", flush=True)
    return False


def foto():
    is_ = []
    for f in sorted(glob.glob(os.path.join(SAYFA, "*.html.gz"))):
        no = os.path.basename(f)[:-8]
        for u in sayfa_oku(gzip.open(f).read().decode("cp1254", "replace")).get("foto_url", []):
            for uu, ad in ((u, foto_ad(u)), (kucuk(u), "_t/" + foto_ad(u))):
                hedef = os.path.join(FOTO, no, ad)
                if not os.path.exists(hedef) and not os.path.exists(hedef + ".yok"):
                    is_.append((uu, hedef))
    print(f"{len(is_)} fotoğraf dosyası indirilecek (büyük ve küçük boy; ~{len(is_) * (BEKLE + 1) / 60:.0f} dk)", flush=True)
    hata = 0
    for i, (u, hedef) in enumerate(is_, 1):
        os.makedirs(os.path.dirname(hedef), exist_ok=True)
        if curl_dosya(u, hedef) is not False:
            hata = 0
        else:
            hata += 1
            if hata >= 10:
                sys.exit("Art arda 10 hata: durdum (aynı komut kaldığı yerden devam eder).")
        if i % 100 == 0:
            print(f"  {i}/{len(is_)} {time.strftime('%H:%M')}", flush=True)
        time.sleep(BEKLE)
    print("Bitti.", flush=True)


def ayikla():
    say = collections.Counter()
    ad = collections.defaultdict(collections.Counter)
    mac = collections.defaultdict(set)
    for s in open(TSV, encoding="utf-8"):
        _, m, no, a = s.rstrip("\n").split("\t")
        if no:
            say[no] += 1
            ad[a][no] += 1
            mac[no].add(int(m))
    stad = {}
    for no in say:
        if os.path.exists(yol(no)):
            s = sayfa_oku(gzip.open(yol(no)).read().decode("cp1254", "replace"))
            fu = s.pop("foto_url", [])
            if fu:
                s["foto"] = [foto_ad(u) for u in fu]
            stad[no] = {**s, "mac": say[no]}
    adlar = {a: next(iter(c)) for a, c in ad.items() if a and len(c) == 1 and not a.startswith("-")}
    fark = lambda l: [b - a for a, b in zip([0] + l[:-1], l)]
    with open(CIKTI, "w", encoding="utf-8") as f:
        json.dump({"stad": dict(sorted(stad.items(), key=lambda x: int(x[0]))),
                   "mac": {no: fark(sorted(l)) for no, l in sorted(mac.items(), key=lambda x: int(x[0]))},
                   "ad": dict(sorted(adlar.items()))},
                  f, ensure_ascii=False, separators=(",", ":"))
    print(f"{len(stad)}/{len(say)} stadyumun bilgisi, {len(adlar)} ad -> {CIKTI}")


def site():
    """stad_tff.json'daki fotoğraf sırasıyla küçültülmüş kopyalar (macOS sips). Asıllar raw/tff_stad/foto'da kalır;
    docs/stadfoto botun sildiği docs/data dışında, elle commit edilir."""
    S = json.load(open(CIKTI, encoding="utf-8"))["stad"]
    hedef_kok = os.path.join(KOK, "docs", "stadfoto")
    n = eksik = 0
    for no, s in S.items():
        for i, ad in enumerate(s.get("foto", [])):
            kaynak = os.path.join(FOTO, no, ad)
            if not os.path.exists(kaynak):
                eksik += 1
                continue
            os.makedirs(os.path.join(hedef_kok, no), exist_ok=True)
            for ek, boy, kalite in (("", 800, 40), ("k", 400, 45)):
                h = os.path.join(hedef_kok, no, f"{i}{ek}.jpg")
                if not os.path.exists(h):
                    subprocess.run(["sips", "-s", "format", "jpeg", "-s", "formatOptions", str(kalite), "-Z", str(boy), kaynak, "--out", h],
                                   capture_output=True)
                    n += 1
    print(f"{n} site fotoğrafı yazıldı ({eksik} fotoğrafın aslı henüz yok) -> {hedef_kok}")


if __name__ == "__main__":
    {"numara": numara, "indir": indir, "foto": foto, "ayikla": ayikla, "site": site}.get(sys.argv[1] if len(sys.argv) > 1 else "", lambda: print(__doc__))()
