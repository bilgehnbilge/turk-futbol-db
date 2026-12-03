#!/usr/bin/env python3
"""İl amatör ligleri (yeni Maçkolik sitesi): Süper Amatör Lig (bütün iller tek yarışmada, il/grup puan tabloları ve
play-off/baraj aşamalarıyla), İstanbul 1. ve 2. Amatör, 1./2. Amatör Play-Off, Diyarbakır 1. Amatör.

  python3 mackolik_amator.py indir            # her ligin her sezon sayfası -> raw/mackolik_amator/<lig>_<sezon>.html.gz
  python3 mackolik_amator.py indir --yenile   # güncel (bitmemiş) sezonları yeniden indir
  python3 mackolik_amator.py say              # inen sayfalardaki maç ve puan tablosu sayıları

Sezon sayfaları çok büyük (2-60 MB): sunucu ilk istekte 504 verip sayfayı arkada hazırlamayı sürdürüyor, bir süre
sonra aynı adres önbellekten hemen geliyor. Bu yüzden 504'te bekleyip yeniden denenir. /api/ yollarına istek atılmaz.
"""
import argparse, collections, glob, gzip, html, json, os, re, subprocess, sys, time

import mackolik as M

KOK = os.path.dirname(os.path.abspath(__file__))
HAM = os.path.join(KOK, "raw", "mackolik_amator")
SITE = "https://www.mackolik.com"
BEKLE = 5.0

# kod: (tür, slug (yüzde kodlu), kimlik) -- yeni sitenin aramasıyla bulundu (01.12.2026)
LIGLER = {
    "super_amator": ("kupa", "t%C3%BCrkiye-s%C3%BCper-amat%C3%B6r-lig", "macko16413686295837732868"),
    "ist_1amator": ("kupa", "t%C3%BCrkiye-istanbul-1-amat%C3%B6r-lig", "macko17444549918443329756"),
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
        bekle = 300 if kod == "429" else 60 * min(i + 1, 5)   # 429: site yavaşlamamızı istiyor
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


CIKTI = os.path.join(KOK, "amator_maclar.json")
ILLER = ("Adana Adıyaman Afyonkarahisar Ağrı Amasya Ankara Antalya Artvin Aydın Balıkesir Bilecik Bingöl Bitlis Bolu Burdur "
         "Bursa Çanakkale Çankırı Çorum Denizli Diyarbakır Edirne Elazığ Erzincan Erzurum Eskişehir Gaziantep Giresun Gümüşhane "
         "Hakkari Hatay Isparta Mersin İstanbul İzmir Kars Kastamonu Kayseri Kırklareli Kırşehir Kocaeli Konya Kütahya Malatya "
         "Manisa Kahramanmaraş Mardin Muğla Muş Nevşehir Niğde Ordu Rize Sakarya Samsun Siirt Sinop Sivas Tekirdağ Tokat Trabzon "
         "Tunceli Şanlıurfa Uşak Van Yozgat Zonguldak Aksaray Bayburt Karaman Kırıkkale Batman Şırnak Bartın Ardahan Iğdır "
         "Yalova Karabük Kilis Osmaniye Düzce").split()
# ayrı yarışmalar: (sabit il, düzey); süper amatörde il ve düzey grup/tur adından çıkarılır
LIG_DUZEY = {"ist_1amator": ("İstanbul", "1. Amatör"), "ist_2amator": ("İstanbul", "2. Amatör"),
             "diyarbakir_1amator": ("Diyarbakır", "1. Amatör"), "1amator_playoff": (None, "1. Amatör"),
             "2amator_playoff": (None, "2. Amatör")}
# grup/tur adında il yazmayan sezonlar (2021-22: yalnız İzmir Süper Amatör play-off'u; takımların hepsi İzmir'in)
SEZON_IL = {("super_amator", "2021-2022"): "İzmir"}
DURUM = {"Played": None, "Cancelled": "iptal", "Suspended": "yarıda kaldı", "Postponed": "ertelendi", "Fixture": "oynanmadı"}


def il_bul(*metinler):
    for t in metinler:
        t = (t or "").replace("Istanbul", "İstanbul").replace("Izmir", "İzmir").replace("Afyon ", "Afyonkarahisar ")
        for il in sorted(ILLER, key=len, reverse=True):     # "Kahramanmaraş" "Maraş"tan, "Kırşehir" "Şehir"den önce
            if re.search(rf"(^|[\s\-(]){il}($|[\s\-)0-9.])", t):
                return il
    return None


def duzey_ad(*metinler):
    t = " ".join(x or "" for x in metinler)
    if re.search(r"\b1\s*A\b|1\.\s*Amatör", t): return "1. Amatör"
    if re.search(r"\b2\s*A\b|2\.\s*Amatör", t): return "2. Amatör"
    return None


def ayikla():
    """Bütün inen sayfalar -> amator_maclar.json (maçlar, takımlar, puan tabloları)."""
    takim, maclar, tablolar = {}, [], []
    ozet = collections.Counter()
    for y in sorted(glob.glob(os.path.join(HAM, "*.html.gz"))):
        ad = os.path.basename(y)[:-8]
        kod, sezon = ad.rsplit("_", 1)
        c = ayarlar(gzip.open(y, "rt", encoding="utf-8").read())
        sabit_il, sabit_duzey = LIG_DUZEY.get(kod, (None, None))
        sabit_il = SEZON_IL.get((kod, sezon), sabit_il)
        # puan tabloları: tur + takım -> grup
        grup_of = collections.defaultdict(list)
        for s in c.get("standings") or []:
            tur, grup = s["round"]["name"].strip(), s["name"].strip()
            il = sabit_il or il_bul(grup, tur)
            duz = sabit_duzey or duzey_ad(grup, tur) or "Süper Amatör"
            asama = "Normal Sezon" if tur == "Normal Sezon" else tur
            satir = []
            for t in s["table"]:
                tk = t["team"]; takim[tk["uuid"]] = tk.get("display_name") or tk["name"]
                grup_of[(s["round"]["id"], tk["uuid"])].append((il, duz, asama, grup))
                satir.append([t["rank"], tk["uuid"], t["played"], t["win"], t["draw"], t["lost"], t["pro"], t["against"], t["pts"],
                              (t.get("zone") or {}).get("name")])
            tablolar.append([sezon, kod, il, duz, asama, grup, satir])
        gor = set()
        for g in c.get("gamesets") or []:
            for m in (g.get("matches") or {}).values():
                r = m["raw"]["match"]
                if r["id"] in gor: continue
                gor.add(r["id"])
                a, b = r["team_A"], r["team_B"]
                for x in (a, b): takim.setdefault(x["uuid"], x.get("display_name") or x["name"])
                ga = grup_of.get((r["round"]["id"], a["uuid"]), [])
                gb = {x[3] for x in grup_of.get((r["round"]["id"], b["uuid"]), [])}
                ortak = [x for x in ga if x[3] in gb]
                tur_ad, set_ad = r["round"]["name"].strip(), (g.get("name") or "").strip()
                if ortak:
                    il, duz, asama, grup = ortak[0]
                else:
                    il = sabit_il or il_bul(tur_ad, set_ad)
                    duz = sabit_duzey or duzey_ad(tur_ad, set_ad) or "Süper Amatör"
                    asama, grup = ("Normal Sezon" if tur_ad == "Normal Sezon" else tur_ad), None
                hafta = int(set_ad) if set_ad.isdigit() else None
                ex = r.get("extras") or {}
                tarih, saat = (r.get("date_time_utc") or " ").split(" ")
                maclar.append([sezon, kod, il, duz, asama, grup, hafta, tarih or None, saat[:5] or None, a["uuid"], b["uuid"],
                               r.get("fts_A"), r.get("fts_B"), r.get("hts_A"), r.get("hts_B"), r.get("ets_A"), r.get("ets_B"),
                               r.get("ps_A"), r.get("ps_B"), ex.get("team_A_redcards", 0), ex.get("team_B_redcards", 0),
                               1 if r.get("is_awarded") else 0, DURUM.get(r.get("status"), r.get("status")), r["uuid"]])
                ozet[(sezon, kod, "il yok" if not il else "grup" if grup else "grupsuz")] += 1
    # 2026-27 gibi grup adında "1A" yazmayan sezonlarda düzey: aynı ilin önceki sezonda yalnız 1. Amatör grubu varsa 1. Amatör
    onceki = collections.defaultdict(set)
    for t in tablolar:
        if t[1] == "super_amator" and t[4] == "Normal Sezon":
            onceki[(t[0], t[2])].add(t[3])
    sezonlar_ = sorted({t[0] for t in tablolar if t[1] == "super_amator"})
    tahmin = {}
    for i, s in enumerate(sezonlar_[1:], 1):
        if any(d == "1. Amatör" for (s2, _), ds in onceki.items() if s2 == s for d in ds):
            continue   # bu sezonda adlar düzeyi zaten söylüyor
        for (s2, il), ds in onceki.items():
            if s2 == sezonlar_[i - 1] and ds == {"1. Amatör"}:
                tahmin[(s, il)] = "1. Amatör"
    for lst, iil, idz in ((maclar, 2, 3), (tablolar, 2, 3)):
        for x in lst:
            if x[1] == "super_amator" and (x[0], x[iil]) in tahmin:
                x[idz] = tahmin[(x[0], x[iil])]
    json.dump({"_aciklama": "İl amatör ligleri (yeni Maçkolik; mackolik_amator.py ayikla). Düzey grup adından; "
                            "adında düzey yazmayan sezonlarda önceki sezondan tahmin.",
               "mac_alanlar": ["sezon", "lig", "il", "duzey", "asama", "grup", "hafta", "tarih_utc", "saat_utc", "ev", "dep",
                               "ev_gol", "dep_gol", "iy_ev", "iy_dep", "uz_ev", "uz_dep", "pen_ev", "pen_dep",
                               "ev_kirmizi", "dep_kirmizi", "hukmen", "durum", "mackolik_id"],
               "tablo_alanlar": ["sezon", "lig", "il", "duzey", "asama", "grup",
                                 "satirlar [sira, takim, O, G, B, M, A, Y, P, bolge]"],
               "tahmini_duzey": sorted(f"{s} {il}" for s, il in tahmin),
               "takimlar": takim, "maclar": maclar, "tablolar": tablolar},
              open(CIKTI, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    print(len(maclar), "maç,", len(tablolar), "tablo,", len(takim), "takım ->", CIKTI)
    for k, v in sorted(ozet.items()): print(" ", *k, v)
    print("tahmini düzey:", len(tahmin))


# ---- maç ayrıntıları (gol, kart, değişiklik, ilk 11, yedekler, teknik direktör, hakemler): her maçın kendi sayfası ----
MAC_HAM = os.path.join(HAM, "mac")
MAC_CIKTI = os.path.join(KOK, "amator_ayrinti.json.gz")
MAC_BEKLE = 4.0   # 1.5 sn ile sık 429 geldi (02.12.2026)


def mac_yol(mid):
    return os.path.join(MAC_HAM, mid[-2:], mid + ".html.gz")


def mac_indir(sinir=None):
    """amator_maclar.json'daki oynanmış (hükmen olmayan) maçların sayfaları; inenler atlanır, yarıda kesilirse kaldığı yerden."""
    d = json.load(open(CIKTI, encoding="utf-8"))
    ms = sorted((m for m in d["maclar"] if m[22] is None and not m[21] and m[11] is not None),
                key=lambda m: m[7] or "", reverse=True)   # yeni maçlar önce
    ids = [m[23] for m in ms]
    kalan = [i for i in ids if not os.path.exists(mac_yol(i))]
    print(f"{len(ids)} oynanmış maç, {len(kalan)} eksik (~{len(kalan) * (MAC_BEKLE + 0.8) / 3600:.1f} saat)", flush=True)
    bas = time.time()
    for n, mid in enumerate(kalan[:sinir], 1):
        t = getir(f"{SITE}/r/mac/{mid}", deneme=4)
        if t:
            os.makedirs(os.path.dirname(mac_yol(mid)), exist_ok=True)
            with gzip.open(mac_yol(mid) + ".gecici", "wt", encoding="utf-8") as f:
                f.write(t)
            os.replace(mac_yol(mid) + ".gecici", mac_yol(mid))
        if n % 200 == 0:
            gec = time.time() - bas
            print(f"  {n}/{len(kalan)} {time.strftime('%H:%M')} (~{gec / n * (len(kalan) - n) / 3600:.1f} saat kaldı)", flush=True)
        time.sleep(MAC_BEKLE)


def kisi_id(url):
    return (url or "").rstrip("/").rsplit("/", 1)[-1] or None


def mac_coz(t):
    """Maç sayfası -> {olaylar, kadro, td, hakemler}. Kişiler Maçkolik kimliğiyle; adlar ayrı sözlükte."""
    adlar, olay = {}, []
    for m in re.findall(r'data-settings="([^"]*keyEvents[^"]*)"', t):
        for e in json.loads(html.unescape(m)).get("keyEvents") or []:
            k = kisi_id(e.get("playerUrl"))
            if k: adlar[k] = e.get("playerName")
            taraf = 1 if e.get("position") == "home" else 2
            dk = e.get("timeMin")
            if e.get("type") == "goal":
                tip = {"penalty-goal": "pen", "own-goal": "kk"}.get(e.get("subType"), None)
                olay.append(["gol", taraf, dk, k, tip])
            elif e.get("type") == "card":
                olay.append(["kart", taraf, dk, k, {"yc": "s", "rc": "k", "y2c": "sk"}.get(e.get("subType"), e.get("subType"))])
            elif e.get("type") == "substitute":
                c = kisi_id(e.get("playerOutUrl"))
                if c: adlar[c] = e.get("playerOutName")
                olay.append(["deg", taraf, dk, k, c])
    # kadrolar: başlık (İlk 11 / Yedekler / Teknik Direktör) -> taraf tablosu -> satırlar
    kadro, td = {"1": [], "2": []}, {}
    bolum, taraf = None, None
    for m in re.finditer(r'header-title">\s*([^<]+?)\s*<|widget-match-stats__team--(home|away)|'
                         r'<tr class="widget-match-stats__row" data-person-id="([^"]+)"(.*?)</tr>|'
                         r'person-name" href="[^"]*/antrenor/[^"]*/([^"/]+)"[^>]*>\s*([^<]+?)\s*<', t, re.S):
        if m.group(1):
            bolum = m.group(1); taraf = None
            if bolum == "Teknik Direktör": tdsira = len(td) + 1
        elif m.group(2):
            taraf = "1" if m.group(2) == "home" else "2"
        elif m.group(3) and bolum == "Teknik Direktör":
            a_ = re.search(r'/antrenor/[^"]*/([^"/]+)"[^>]*>\s*([^<]+?)\s*<', m.group(4))
            if a_:
                tr = taraf or ("1" if "1" not in td else "2")
                td[tr] = a_.group(1); adlar[a_.group(1)] = html.unescape(a_.group(2))
        elif m.group(3) and bolum in ("İlk 11", "Yedekler") and taraf:
            r = m.group(4)
            no = re.search(r'shirt-number">\s*([^<]*?)\s*<', r)
            mev = re.search(r'<abbr title="([^"]+)"', r)
            ad = re.search(r'person-name"[^>]*>\s*([^<]+?)\s*<', r)
            pid = m.group(3); adlar[pid] = html.unescape(ad.group(1)) if ad else adlar.get(pid)
            no = no.group(1) if no and no.group(1).strip("- ") else None
            kadro[taraf].append([pid, 1 if bolum == "İlk 11" else 0, int(no) if no and no.isdigit() else None,
                                 mev.group(1) if mev else None])
        elif m.group(5) and bolum == "Teknik Direktör":
            # taraf tablosu yoksa sırayla: ilk ev, sonra deplasman
            tr = taraf or ("1" if "1" not in td else "2")
            td[tr] = m.group(5); adlar[m.group(5)] = html.unescape(m.group(6))
    hakem = []
    i = t.find("Hakemler")
    if i > 0:
        parca = re.sub(r"<[^>]+>", "\n", t[i:i + 4000].split("<script")[0])
        satir = [x.strip() for x in parca.split("\n") if x.strip()][1:]
        for ad, gorev in zip(satir[::2], satir[1::2]):
            if "Hakem" not in gorev and "Gözlemci" not in gorev and "Temsilci" not in gorev: break
            hakem.append([html.unescape(ad), gorev])
    return {"olay": olay, "kadro": kadro, "td": td, "hakem": hakem}, adlar


def mac_ayikla():
    """İnen maç sayfaları -> amator_ayrinti.json {maclar: {mackolik_id: ayrıntı}, kisiler: {kimlik: ad}}."""
    out, kisiler = {}, {}
    for y in glob.glob(os.path.join(MAC_HAM, "*", "*.html.gz")):
        r, adlar = mac_coz(gzip.open(y, "rt", encoding="utf-8").read())
        kisiler.update({k: v for k, v in adlar.items() if v})
        if r["olay"] or r["kadro"]["1"] or r["kadro"]["2"] or r["hakem"]:
            out[os.path.basename(y)[:-8]] = r
    json.dump({"_aciklama": "Amatör maç ayrıntıları (Maçkolik maç sayfaları; mackolik_amator.py macayikla). "
                            "olay: [tür gol/kart/deg, taraf 1/2, dakika, kişi, tip (gol: pen/kk; kart: s/k/sk; deg: çıkan)]; "
                            "kadro taraf: [kişi, ilk11 1/0, forma no, mevki]; td: {taraf: kişi}; hakem: [ad, görev]",
               "maclar": out, "kisiler": kisiler}, gzip.open(MAC_CIKTI, "wt", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    print(len(out), "maç ayrıntısı,", len(kisiler), "kişi ->", MAC_CIKTI)


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("komut", choices=["indir", "say", "ayikla", "macindir", "macayikla"])
    p.add_argument("--yenile", action="store_true")
    p.add_argument("--sinir", type=int)
    a = p.parse_args()
    {"indir": lambda: indir(a.yenile), "say": say, "ayikla": ayikla, "macindir": lambda: mac_indir(a.sinir),
     "macayikla": mac_ayikla}[a.komut]()
