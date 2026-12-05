"""TFF kulüp künyeleri (tff.org pageId=28&kulupId=N): kulüp kodu, adres, şehir, bölge, başkan, web sitesi, iç saha stadı ve
bu sezonun forma görselleri.

  python3 -B tff_kulup.py indir [--bekle 1.5]   # raw/tff_kulup/<kulupId>.html.gz (var olanı atlar)
  python3 -B tff_kulup.py ayikla                # -> tff_kulup.json (depo kökünde; site tff_detay.py ile okur)
  python3 -B tff_kulup.py forma                 # forma görselleri -> raw/tff_kulup/forma/<sezon>/<dosya>.png (404 -> .yok)
  python3 -B tff_kulup.py site                  # formaları küçült -> docs/forma/<sezon>/<dosya>.webp (cwebp gerekir)

Kulüp numaraları raw/tff.db, raw/kadin.db, raw/bal.db 'kulup' tablolarından (TFF maç sayfalarında geçen kulüpler).
Telefon/faks alınmaz. TFF formaları yalnız 2025-26 ve 2026-27 sezonları için tutuyor (KulupForma/25, /26)."""
import gzip, html, json, os, re, sqlite3, subprocess, sys, time

KOK = os.path.dirname(os.path.abspath(__file__))
RAW = os.path.join(KOK, "raw", "tff_kulup")
CIKTI = os.path.join(KOK, "tff_kulup.json")
UA = "turk-futbol-db/0.1 (kisisel arsiv)"
URL = "https://www.tff.org/Default.aspx?pageId=28&kulupId={}"
FORMA_URL = "https://fys.tff.org/TFFUploadFolder/KulupForma/{}/{}.png"
SEZONLAR = {"25": "2025-2026", "26": "2026-2027"}
# alınan formalar: iç saha (I), dış saha (D), üçüncü (Y); her biri forma (F), şort (S), konç (K)
TAKIM = ("I_1", "D_1", "Y_1")
PARCA = ("F", "S", "K")


def kulup_idleri():
    ids = set()
    for d in ("tff", "kadin", "bal"):
        p = os.path.join(KOK, "raw", f"{d}.db")
        if os.path.exists(p):
            ids |= {int(r[0]) for r in sqlite3.connect(p).execute("SELECT tff_id FROM kulup") if r[0] and str(r[0]).isdigit()}
    return sorted(ids)


def curl(url, hedef):
    """200 -> True, 404 -> None, başka -> False."""
    tmp = hedef + ".tmp"
    r = subprocess.run(["curl", "-s", "-L", "--max-time", "60", "-A", UA, "-o", tmp, "-w", "%{http_code}", url],
                       capture_output=True, text=True)
    kod = r.stdout.strip()
    if kod == "200" and os.path.exists(tmp) and os.path.getsize(tmp) > 2000:
        os.replace(tmp, hedef)
        return True
    if os.path.exists(tmp):
        os.remove(tmp)
    return None if kod == "404" else False


def indir(bekle):
    os.makedirs(RAW, exist_ok=True)
    ids = [i for i in kulup_idleri() if not os.path.exists(os.path.join(RAW, f"{i}.html.gz"))]
    print(f"{len(ids)} kulüp sayfası indirilecek", flush=True)
    hata = 0
    for n, i in enumerate(ids, 1):
        hedef = os.path.join(RAW, f"{i}.html")
        s = curl(URL.format(i), hedef)
        if s:
            with open(hedef, "rb") as f, gzip.open(hedef + ".gz", "wb") as g:
                g.write(f.read())
            os.remove(hedef)
            hata = 0
        else:
            hata += 1
            print(f"  {i}: hata", flush=True)
            if hata >= 10:
                sys.exit("10 hata üst üste, durdu (yeniden çalıştırınca kaldığı yerden sürer)")
            time.sleep(30)
        if n % 100 == 0:
            print(f"  {n}/{len(ids)} {time.strftime('%H:%M')}", flush=True)
        time.sleep(bekle)
    print("Bitti.")


def metin(s):
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", s))).strip()


def ayir(t):
    k = {}
    i = t.find("dtKulupBilgisi")
    if i < 0:
        return None
    blok = t[i:t.find("m_28_398", i) if t.find("m_28_398", i) > 0 else i + 15000]
    m = re.search(r'dtKulupBilgisi_lnkKulup"[^>]*>([^<]*)<', blok)
    k["ad"] = metin(m.group(1)) if m else ""
    alan = {"6": "kod", "2": "adres", "3": "sehir", "14": "bolge", "7": "baskan"}
    for n, a in alan.items():
        m = re.search(rf'dtKulupBilgisi_Label{n}"[^>]*>([^<]*)<', blok)
        if m and len(re.sub(r"\W", "", metin(m.group(1)))) >= (5 if a == "adres" else 1):
            k[a] = metin(m.group(1))
    m = re.search(r'dtKulupBilgisi_lnkWeb"[^>]*href="([^"]*)"', blok)
    if m and re.search(r"\w\.\w", m.group(1)):
        k["web"] = html.unescape(m.group(1)).strip()
    j = t.find("dtStadBilgisi")
    if j >= 0:
        s = metin(t[j:j + 3000]).split("Genel Bilgiler")[0]
        s = re.sub(r'^[^>]*>\s*', "", s).strip()
        if s:
            k["stad"] = s
    f = {}
    for sz, ad in re.findall(r"KulupForma/(\d+)/(\d+_[A-Z]+_\d_[FSK])_1500\.png", t):
        f.setdefault(sz, set()).add(ad)
    # sayfadaki sezonda hangi takımların (iç saha, dış saha, üçüncü) forması var
    f = {sz: [tk[0] for tk in TAKIM if any(a.endswith(f"_{tk}_F") for a in v)] for sz, v in f.items()}
    f = {sz: v for sz, v in f.items() if v}
    if f:
        k["forma"] = f
    return k


def ayikla():
    # stadyum adı -> no: stad_tff.json "ad" anahtarları "AD - ŞEHİR"; kulüp sayfasında yalnız AD var
    stad_ad = {}
    p = os.path.join(KOK, "stad_tff.json")
    if os.path.exists(p):
        for a, no in json.load(open(p, encoding="utf-8")).get("ad", {}).items():
            stad_ad.setdefault(a.split(" - ")[0].strip(), set()).add(int(no))
    stad_ad = {a: next(iter(v)) for a, v in stad_ad.items() if len(v) == 1}
    out, bos = {}, 0
    for fn in sorted(os.listdir(RAW)):
        if not fn.endswith(".html.gz"):
            continue
        t = gzip.open(os.path.join(RAW, fn)).read().decode("cp1254", "replace")
        k = ayir(t)
        if not k or not k.get("ad"):
            bos += 1
            continue
        if k.get("stad") in stad_ad:
            k["stad_no"] = stad_ad[k["stad"]]
        out[int(fn.split(".")[0])] = k
    with open(CIKTI, "w", encoding="utf-8") as f:
        json.dump(dict(sorted(out.items())), f, ensure_ascii=False, separators=(",", ":"))
        f.write("\n")
    print(f"{len(out)} kulüp künyesi ({bos} boş sayfa); stadı bağlanan {sum('stad_no' in k for k in out.values())}, "
          f"forması olan {sum('forma' in k for k in out.values())} -> {CIKTI}")


def forma_listesi():
    K = json.load(open(CIKTI, encoding="utf-8"))
    l = []
    for k in K.values():
        if not k.get("kod"):
            continue
        kod, F = k["kod"], k.get("forma", {})
        if not F:
            continue
        for sz in SEZONLAR:
            for tk in TAKIM:
                if sz in F and tk[0] not in F[sz]:
                    continue   # sayfadaki sezonda bu takım forması yok
                for p in PARCA:
                    l.append((sz, f"{kod}_{tk}_{p}"))
    return l


def forma():
    l = forma_listesi()
    print(f"{len(l)} forma görseli denenecek", flush=True)
    hata = 0
    for n, (sz, ad) in enumerate(l, 1):
        d = os.path.join(RAW, "forma", sz)
        os.makedirs(d, exist_ok=True)
        hedef = os.path.join(d, ad + ".png")
        if os.path.exists(hedef) or os.path.exists(hedef + ".yok"):
            continue
        s = curl(FORMA_URL.format(sz, ad + "_1500"), hedef)
        if s is None:
            open(hedef + ".yok", "w").close()
        elif s is False:
            hata += 1
            if hata >= 10:
                sys.exit("10 hata üst üste, durdu")
            time.sleep(30)
            continue
        hata = 0
        if n % 200 == 0:
            print(f"  {n}/{len(l)} {time.strftime('%H:%M')}", flush=True)
        time.sleep(0.5)
    print("Bitti.")


def site():
    kaynak = os.path.join(RAW, "forma")
    say = 0
    for sz in sorted(os.listdir(kaynak)) if os.path.isdir(kaynak) else []:
        hd = os.path.join(KOK, "docs", "forma", sz)
        os.makedirs(hd, exist_ok=True)
        for fn in os.listdir(os.path.join(kaynak, sz)):
            if not fn.endswith(".png"):
                continue
            h = os.path.join(hd, fn[:-4] + ".webp")   # 128 px genişlik (sitede 64 px, retina), saydam WebP ~3-4 KB
            if not os.path.exists(h):
                subprocess.run(["cwebp", "-quiet", "-q", "70", "-alpha_q", "80", "-resize", "128", "0",
                                os.path.join(kaynak, sz, fn), "-o", h], capture_output=True)
                say += 1
    print(f"{say} forma küçültüldü -> docs/forma/")


if __name__ == "__main__":
    a = sys.argv[1:]
    if not a:
        sys.exit(__doc__)
    if a[0] == "indir":
        indir(float(a[a.index("--bekle") + 1]) if "--bekle" in a else 1.5)
    elif a[0] == "ayikla":
        ayikla()
    elif a[0] == "forma":
        forma()
    elif a[0] == "site":
        site()
    else:
        sys.exit(__doc__)
