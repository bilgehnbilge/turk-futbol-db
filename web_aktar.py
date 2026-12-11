"""futbol.db -> docs/data/*.json (GitHub Pages arayuzu icin).

  python3 web_aktar.py

Uretilen dosyalar:
  docs/data/ozet.json          genel sayilar, sezon listesi, lig adlari
  docs/data/eski.json          1959 oncesi (eski_site.py, RSSSF)
  docs/data/kulupler.json      kulup listesi (arama icin): id, ad, donem adlari, ilk/son sezon, mac sayisi, ardillik
  docs/data/kulup/<id>.json    kulubun tum maclari (takim bakis acisiyla)
  docs/data/sezon/<sezon>.json sezonun tum maclari (puan tablosu ve fikstur icin)
  docs/data/rekorlar.json      tum zamanlar rekorlari, seriler ve tablolar (rekor.py)

Satir bicimleri dosyalarin "alanlar" anahtarinda yazar.
"""
import collections, datetime, json, os, shutil, sqlite3

import rekor
import sayilar
import elo
import tff_detay

KOK = os.path.dirname(os.path.abspath(__file__))
DB = os.path.join(KOK, "futbol.db")
CIKTI = os.path.join(KOK, "docs", "data")
YAR = {"lig": "L", "kupa": "K", "ozel_kupa": "O", "avrupa": "A", "terfi": "T"}


KISALTMA = {"MKE", "PTT", "DSİ", "YSE", "GSK", "TEK", "THY", "PTT", "TCDD", "SAİ", "TKİ", "DHMİ", "TSK", "İDSİ", "BŞB", "ASKİ", "İSKİ"}


TR_BUYUK = set("ÇĞİÖŞÜ")
KATLA = str.maketrans("ÇĞİÖŞÜ", "CGIOSU")
SOZLUK = collections.defaultdict(collections.Counter)   # ASCII hali -> Turkce harfli yazimlar


def sozluk_kur(adlar):
    """Turkce harfle yazilmis buyuk harfli adlardaki kelimeler: 'PENDİKSPOR' -> PENDIKSPOR anahtari."""
    for ad in adlar:
        if ad and not any(ch.islower() for ch in ad) and TR_BUYUK & set(ad):
            for w in ad.split():
                SOZLUK[w.translate(KATLA)][w] += 1


def turkcele(ad):
    """TFF'nin bazi eski kayitlari Turkce harfsiz ('PENDIKSPOR'): kelimeyi sozlukteki Turkce yazimiyla degistir."""
    if not ad or any(ch.islower() for ch in ad) or TR_BUYUK & set(ad):
        return ad
    return " ".join(SOZLUK[w].most_common(1)[0][0] if w in SOZLUK else w for w in ad.split(" "))


def okunur(ad):
    """TFF'nin tamamen buyuk harfli adlari: 'GÖZTEPE A.Ş.' -> 'Göztepe A.Ş.' (kisaltmalar korunur)."""
    if not ad or any(ch.islower() for ch in ad):
        return ad
    ad = turkcele(ad)
    def kelime(w):
        harf = "".join(ch for ch in w if ch.isalpha())
        if len(harf) <= 2 or harf in KISALTMA or w.replace(".", "") in KISALTMA:
            return w
        out, bas = [], True
        for ch in w:
            if ch.isalpha():
                out.append(ch if bas else ch.replace("I", "ı").replace("İ", "i").lower())
                bas = False
            else:
                out.append(ch)
                bas = ch in ".-/("
        return "".join(out)
    return " ".join(kelime(w) for w in ad.split(" "))


def gorunen(ad, adlar):
    """Kulup adi: TFF'nin buyuk harfli adi okunur hale getirilir."""
    return okunur(ad)


def yaz(yol, veri):
    os.makedirs(os.path.dirname(yol), exist_ok=True)
    with open(yol, "w", encoding="utf-8") as f:
        json.dump(veri, f, ensure_ascii=False, separators=(",", ":"))


def araliklar(l):
    """[5, 6, 7, 10] -> [[5, 3], [10, 1]] (başlangıç, uzunluk)"""
    out = []
    for x in sorted(l):
        if out and out[-1][0] + out[-1][1] == x:
            out[-1][1] += 1
        else:
            out.append([x, 1])
    return out


def mac_detay(maclar, okunur):
    """raw/uefa_detay.db'deki kadro/olay/hakem bilgisini maç başına küçük JSON dosyalarına yazar; ayrıntılı maç no listesi döner."""
    yol = os.path.join(KOK, "raw", "uefa_detay.db")
    if not os.path.exists(yol):
        return []
    u = sqlite3.connect(yol)
    m_ = {m["id"]: m for m in maclar}
    out = []
    oyuncular = {}       # UEFA oyuncu no -> [ad, doğum, ülke]
    td_bilgi, td_mac = {}, []   # teknik direktör: UEFA kişi no -> ad; [kişi, maç, kulüp, diziliş]
    katilim = []         # [oyuncu, maç, kulüp, ilk11, gol, sarı, kırmızı, giriş dk, çıkış dk]
    mac_tarih = {}       # UEFA maç no -> tarih
    for pid, ad, dogum, ulke in u.execute("SELECT oyuncu, ad, MAX(dogum), MAX(ulke) FROM kadro WHERE oyuncu IS NOT NULL GROUP BY oyuncu"):
        oyuncular[pid] = [ad, dogum, ulke]
    for uid, mid, stad, sehir, seyirci, hakem, hakem_ulke in u.execute(
            "SELECT uefa_id, mac_id, stad, sehir, seyirci, hakem, hakem_ulke FROM mac WHERE mac_id IS NOT NULL"):
        m = m_.get(mid)
        if not m:
            continue
        kadro = {1: [], 2: []}
        for taraf, oyuncu, ad, forma, ilk11, kaptan in u.execute(
                "SELECT taraf, oyuncu, ad, forma, ilk11, kaptan FROM kadro WHERE uefa_id=? ORDER BY taraf, ilk11 DESC, CAST(forma AS INTEGER)", (uid,)):
            kadro[taraf].append([forma, ad, ilk11, kaptan, oyuncu])
        teknik = {1: [], 2: []}
        for taraf, ad, kisi in u.execute("SELECT taraf, ad, kisi FROM teknik WHERE uefa_id=?", (uid,)):
            teknik[taraf].append([ad, kisi])
            td_bilgi.setdefault(kisi, ad)
        dizilis = {1: None, 2: None}
        for taraf, dz in u.execute("SELECT taraf, dizilis FROM dizilis WHERE uefa_id=?", (uid,)):
            dizilis[taraf] = dz
        olay = [[taraf, tur, dk, ek, ad, ad2, ay, o1, o2] for taraf, tur, dk, ek, ad, ad2, ay, o1, o2 in u.execute(
            "SELECT taraf, tur, dk, ek, ad, ad2, ayrinti, oyuncu, oyuncu2 FROM olay WHERE uefa_id=? ORDER BY dk, ek", (uid,))]
        # UEFA'da ev/deplasman bizimkinin tersi olabilir (ör. tarafsız saha): takım adına göre değil, skora göre değil,
        # UEFA ev sahibi = bizim ev sahibi varsayılır; ters ise taraflar değiştirilir
        ters = u.execute("SELECT ev_gol, dep_gol FROM mac WHERE uefa_id=?", (uid,)).fetchone() != (m["ev_gol"], m["dep_gol"]) \
            and u.execute("SELECT dep_gol, ev_gol FROM mac WHERE uefa_id=?", (uid,)).fetchone() == (m["ev_gol"], m["dep_gol"])
        if ters:
            kadro = {1: kadro[2], 2: kadro[1]}; teknik = {1: teknik[2], 2: teknik[1]}; dizilis = {1: dizilis[2], 2: dizilis[1]}
            olay = [[3 - o[0], *o[1:]] for o in olay]
        # takım ve oyuncu istatistikleri (uefa_detay.py istat): ev/deplasman sırasıyla
        istat, oy_istat = None, {}
        iy = os.path.join(KOK, "raw", "uefa_istat", f"{uid}.json.gz")
        if os.path.exists(iy):
            import gzip
            iv = json.load(gzip.open(iy, "rt", encoding="utf-8"))
            ev_u, dep_u = u.execute("SELECT ev_uefa, dep_uefa FROM mac WHERE uefa_id=?", (uid,)).fetchone()
            if ters:
                ev_u, dep_u = dep_u, ev_u
            ti = {x["takim"]: x["istat"] for x in iv.get("takim", [])}
            if ti.get(ev_u) or ti.get(dep_u):
                istat = [ti.get(ev_u, {}), ti.get(dep_u, {})]
            KISA = {"minutes_played_official": "dk", "goals": "g", "assists": "a", "attempts": "s", "attempts_on_target": "is",
                    "passes_attempted": "p", "passes_completed": "pt", "tackles": "t", "recovered_ball": "tk", "saves": "kr",
                    "distance_covered": "km", "top_speed": "hz"}
            for x in iv.get("oyuncu", []):
                v = {KISA[k]: x["istat"][k] for k in KISA if k in x["istat"] and x["istat"][k] not in ("0", 0)}
                if x.get("oyuncu") and v:
                    oy_istat[x["oyuncu"]] = v
        for taraf in (1, 2):
            for p_ in kadro[taraf]:
                if p_[4] in oy_istat:
                    p_.append(oy_istat[p_[4]])
        for taraf in (1, 2):
            kid = m["ev_kulup"] if taraf == 1 else m["dep_kulup"]
            for ad_, kisi in teknik[taraf]:
                td_mac.append([kisi, mid, kid])
            for forma, ad, ilk11, kaptan, pid, *_ in kadro[taraf]:
                if not pid:
                    continue
                ol = [o for o in olay if o[7] == pid or o[8] == pid]
                gol = sum(o[1] == "GOAL" and o[7] == pid and o[6] != "OWN" for o in ol)
                sari = sum(o[1] in ("YELLOW_CARD",) and o[7] == pid for o in ol)
                kirmizi = sum(o[1] in ("RED_CARD", "RED_YELLOW_CARD", "YELLOW_CARD_SECOND") and o[7] == pid for o in ol)
                giris = next((o[2] for o in ol if o[1] == "SUBSTITUTION" and o[8] == pid), None)
                cikis = next((o[2] for o in ol if o[1] == "SUBSTITUTION" and o[7] == pid), None)
                if ilk11 or giris is not None:   # yedek kulübesinde kalanlar katılım sayılmaz
                    dk, asist = oy_istat.get(pid, {}).get("dk"), oy_istat.get(pid, {}).get("a")
                    katilim.append([pid, mid, kid, ilk11, gol, sari, kirmizi, giris, cikis, int(dk) if dk and str(dk).isdigit() else None,
                                    int(asist) if asist and str(asist).isdigit() else 0])
        yaz(os.path.join(CIKTI, "mac", f"{mid}.json"), {
            "id": mid, "tarih": m["tarih"], "saat": m["saat"], "sezon": m["sezon"], "lig": m["lig"], "tur": m["tur"] or m["grup"],
            "ev": [m["ev_kulup"], okunur(m["ev_adi"])], "dep": [m["dep_kulup"], okunur(m["dep_adi"])],
            "skor": [m["ev_gol"], m["dep_gol"], m["ev_pen"], m["dep_pen"], m["durum"]],
            "stad": stad, "sehir": sehir, "seyirci": seyirci, "hakem": hakem, "hakem_ulke": hakem_ulke, "kaynak": "UEFA",
            "kadro": [kadro[1], kadro[2]], "teknik": [teknik[1], teknik[2]], **({"istat": istat} if istat else {}),
            "olay_alanlar": ["taraf", "tur", "dk", "ek", "oyuncu", "oyuncu2", "ayrinti", "oyuncu_no", "oyuncu2_no"], "olay": olay})
        out.append(mid)
        mac_tarih[mid] = m["tarih"]
    kullanilan = {k[0] for k in katilim}
    for k_, v in json.load(open(os.path.join(KOK, "dogum_duzeltme.json"), encoding="utf-8")).items():   # elle düzeltilen UEFA doğum tarihleri
        p_ = next((x for x in (k_[1:], int(k_[1:]) if k_[1:].isdigit() else None) if x in oyuncular), None) if k_.startswith("u") else None
        if p_ is not None:
            oyuncular[p_][1] = v[0]
    # UEFA bazı oyunculara adaşının doğum tarihini yazmış (ör. 1976-85 Galatasaray'da oynayan Ömer Kılıç'a 1971 doğumlu
    # Bursasporlu Ömer Kılıç'ınki): ilk Avrupa maçında 15 yaşından küçük görünen oyuncunun doğum tarihi gösterilmez
    ilk_mac = {}
    for k in katilim:
        t_ = mac_tarih.get(k[1])
        if t_ and (k[0] not in ilk_mac or t_ < ilk_mac[k[0]]):
            ilk_mac[k[0]] = t_
    for p_, v in oyuncular.items():
        if v[1] and p_ in ilk_mac and int(ilk_mac[p_][:4]) - int(v[1][:4]) < 15:
            oyuncular[p_] = [v[0], None, *v[2:]]
    # teknik direktörü oyuncu kaydına bağla: adı (büyük/küçük harf ve aksan farkı gözetmeden) tek bir oyuncuyla tutuyorsa
    import unicodedata
    sade = lambda s: "".join(c for c in unicodedata.normalize("NFKD", (s or "").replace("ı", "i").lower()) if not unicodedata.combining(c)).strip()
    ad_oy = collections.defaultdict(list)
    for p_, v in oyuncular.items():
        if p_ in kullanilan:
            ad_oy[sade(v[0])].append(p_)
    td_oyuncu = {k: ad_oy[sade(a)][0] for k, a in td_bilgi.items() if len(ad_oy.get(sade(a), [])) == 1}
    yaz(os.path.join(CIKTI, "oyuncu_uefa.json"), {
        "oyuncu": {p: v for p, v in oyuncular.items() if p in kullanilan},
        "alanlar": ["oyuncu", "mac", "kulup", "ilk11", "gol", "sari", "kirmizi", "giris", "cikis", "dakika", "asist"], "katilim": katilim,
        "td": td_bilgi, "td_oyuncu": td_oyuncu, "td_alanlar": ["kisi", "mac", "kulup"], "td_mac": td_mac})
    return sorted(out)


def teknik_aktar(maclar, okunur):
    """Kişi anahtarı: UEFA teknik direktör no ("t…") ya da TFF antrenör no ("a…"); ikisi aynı kişiyse adla birleşir.
    Satırlar: [kişi, maç, kulüp, sezon, yarışma (L/K/A/T), attığı, yediği, tarih]."""
    import unicodedata
    sade = lambda s: " ".join("".join(c for c in unicodedata.normalize("NFKD", (s or "").replace("İ", "i").replace("I", "ı").replace("ı", "i").lower())
                                       if not unicodedata.combining(c)).split())
    m_ = {m["id"]: m for m in maclar}
    kisi, satir, ant_ = {}, [], {}
    uefa_oy = json.load(open(os.path.join(CIKTI, "oyuncu_uefa.json"), encoding="utf-8")) if os.path.exists(os.path.join(CIKTI, "oyuncu_uefa.json")) else {}
    td_ad = {sade(a): k for k, a in uefa_oy.get("td", {}).items()}
    def ekle(anahtar, mid, kid):
        m = m_.get(mid)
        if not m or m["ev_gol"] is None or m["durum"] in ("Hük.", "Çifte H") or m["asama"] == "gecersiz":
            return
        ev = m["ev_kulup"] == kid
        satir.append([anahtar, mid, kid, m["sezon"], YAR[m["yarisma"]], m["ev_gol"] if ev else m["dep_gol"], m["dep_gol"] if ev else m["ev_gol"], m["tarih"]])
    # UEFA (Avrupa)
    for k, mid, kid in uefa_oy.get("td_mac", []):
        kisi.setdefault("t" + k, [uefa_oy["td"][k], uefa_oy.get("td_oyuncu", {}).get(k)])
        ekle("t" + k, mid, kid)
    # TFF (lig/kupa): maç no = kaynak_id, taraf 1 = ev sahibi
    oy = os.path.join(KOK, "raw", "oyuncu.db")
    if os.path.exists(oy):
        tff = {}
        for m in maclar:
            if m["kaynak"] == "tff" and m["kaynak_id"]:
                tff[m["kaynak_id"]] = m
        o = sqlite3.connect(oy)
        kisi_ad = tff_detay.kisi_okunur_kur(o, okunur)   # yabancı adlarda I = i
        import mackolik_td   # TFF'de boş kalan teknik direktörler: Maçkolik arşivi takım fikstürleri
        for mac, taraf, ant, ad in list(o.execute("SELECT mac, taraf, kisi, ad FROM teknik")) + mackolik_td.ek_satirlar(o):
            m = tff.get(str(mac))
            if not m:
                continue
            anahtar = "t" + td_ad[sade(ad)] if sade(ad) in td_ad else "a" + str(ant)
            ant_[str(ant)] = anahtar
            if anahtar not in kisi:
                kisi[anahtar] = [kisi_ad(ad), None]
            ekle(anahtar, m["id"], m["ev_kulup"] if taraf == 1 else m["dep_kulup"])
    # teknik direktör -> TFF oyuncusu (aynı kişi: tek oyuncu sayfası). UEFA teknik direktörü UEFA oyuncusuna bağlıysa onun TFF
    # eşi; değilse ad: TFF oyuncuları arasında bu adda tek kişi olmalı ve oyunculuğu teknik direktörlüğünden önce başlamış olmalı
    oy_ = {}
    oyl = os.path.join(CIKTI, "tff", "oyuncular.json")
    bag_ = json.load(open(os.path.join(CIKTI, "oyuncu_bag.json"), encoding="utf-8")) if os.path.exists(os.path.join(CIKTI, "oyuncu_bag.json")) else {}
    if os.path.exists(oyl):
        ad_oy = collections.defaultdict(list)
        for r in json.load(open(oyl, encoding="utf-8"))["oyuncu"]:
            ad_oy[sade(r[1])].append(r)
        ilk_td = {}
        for r in satir:
            ilk_td[r[0]] = min(ilk_td.get(r[0], r[3]), r[3])
        oy_no = {r[0] for l in ad_oy.values() for r in l}
        td_kulup = collections.defaultdict(set)
        for r in satir:
            td_kulup[r[0]].add(r[2])
        for k_, (a_, u_) in kisi.items():
            if u_ and str(u_) in bag_:
                oy_[k_] = bag_[str(u_)]
                continue
            if k_.startswith("a") and k_[1:].isdigit():   # TFF'de antrenör no çoğu zaman oyuncu no'suyla aynı (aynı kişi kaydı)
                n_ = tff_detay.BIRLES.get(int(k_[1:]), int(k_[1:]))
                if n_ in oy_no:
                    oy_[k_] = n_
                    continue
            l = ad_oy.get(sade(a_), [])
            if len(l) == 1 and k_ in ilk_td and l[0][4] <= ilk_td[k_]:
                oy_[k_] = l[0][0]
            elif len(l) > 1 and k_ in ilk_td:   # adaşlar: oyunculuğu teknik direktörlükten önce biten ve son kulübünü çalıştırmış tek kişi
                aday = [r for r in l if r[5] <= ilk_td[k_] and r[6] in td_kulup[k_]]
                once = sorted((r for r in l if r[4] <= ilk_td[k_]), key=lambda r: -r[2])
                if len(aday) == 1:
                    oy_[k_] = aday[0][0]
                elif once and ((len(once) == 1 and once[0][2] >= 10) or (once[0][2] >= 30 and all(r[2] <= 3 for r in once[1:]))):   # teknik direktörlükten önce başlamış tek oyuncu ya da çok maçlı tek oyuncu (ötekiler 1-3 maçlık adaş)
                    oy_[k_] = once[0][0]
    print(f"teknik direktör - oyuncu birleşmesi: {len(oy_)} kişi")
    # TFF görev geçmişi (kisi.db td_gorev): kişi anahtarı -> [[kulüp, görev, başlangıç, bitiş, fesih], ...] en yeni başta
    gorev = {}
    if ant_:
        g_ = tff_detay.td_gorevleri(sqlite3.connect(DB), os.path.join(KOK, "raw", "kisi.db"), okunur, {int(a) for a in ant_ if a.isdigit()})
        for a, k_ in ant_.items():
            if a.isdigit() and int(a) in g_:
                gorev.setdefault(k_, g_[int(a)])
    print(f"teknik direktör görev geçmişi: {len(gorev)} kişi, {sum(map(len, gorev.values()))} görev")
    yaz(os.path.join(CIKTI, "teknik.json"), {"kisi": kisi, "tff": ant_, "oyuncu": oy_, "gorev": gorev, "alanlar": ["kisi", "mac", "kulup", "sezon", "yarisma", "attigi", "yedigi", "tarih"],
                                             "maclar": sorted(satir, key=lambda x: (x[0], x[7] or ""))})


def resmi_tablolar(c, okunur):
    """sezon -> "<yarışma>|<kademe>|<grup>" -> sıralı [kulüp, ad, O, G, B, M, AG, YG, P, puan silme, kaynak]"""
    r = collections.defaultdict(lambda: collections.defaultdict(list))
    for kaynak, y, kd, s, g, k, ad, O, G, B, M, A, Y, P, sil in c.execute(
            "SELECT kaynak, yarisma, kademe, sezon, COALESCE(grup,''), kulup, ad, O, G, B, M, AG, YG, P, puan_silme "
            "FROM puan_durumu WHERE yarisma IN ('lig', 'terfi') ORDER BY sezon, yarisma, kademe, grup, sira"):
        r[s][f"{YAR[y]}|{kd}|{g}"].append([k, okunur(ad), O, G, B, M, A, Y, P, sil or 0, kaynak])
    return r


def main():
    c = sqlite3.connect(DB)
    c.row_factory = sqlite3.Row
    # Ham kaynağı yerelde duran çıktılar (GitHub Actions'ta raw/ yok): kaynak yoksa eski dosyalar korunur
    koru = [a for a, kaynak in (("mac", "uefa_detay.db"), ("oyuncu_uefa.json", "uefa_detay.db"), ("teknik.json", "oyuncu.db"), ("tff", "oyuncu.db"), ("kadin", "kadin.db"), ("mk", "mackolik_detay.jsonl"), ("oyuncu_bag.json", "oyuncu.db"), ("eski.json", "rsssf_eski/eski.json"))
            if not os.path.exists(os.path.join(KOK, "raw", kaynak)) and os.path.exists(os.path.join(CIKTI, a))]
    gecici = CIKTI + ".korunan"
    if os.path.isdir(gecici):
        shutil.rmtree(gecici)
    for a in koru:
        os.makedirs(gecici, exist_ok=True)
        shutil.move(os.path.join(CIKTI, a), os.path.join(gecici, a))
    if os.path.isdir(CIKTI):
        shutil.rmtree(CIKTI)
    for a in koru:
        os.makedirs(CIKTI, exist_ok=True)
        shutil.move(os.path.join(gecici, a), os.path.join(CIKTI, a))
    if os.path.isdir(gecici):
        shutil.rmtree(gecici)
    print("korunan (ham kaynağı yok):", koru or "-")
    maclar = [dict(r) for r in c.execute("SELECT * FROM mac ORDER BY tarih IS NULL, tarih, saat, id")]
    sozluk_kur([m["ev_adi"] for m in maclar] + [m["dep_adi"] for m in maclar])

    def tur(m):
        if m["yarisma"] == "lig" or m["yarisma"] == "terfi":   # play-off: grup yoksa TFF'nin tur adı (Final Maçları...)
            return m["grup"] or (m["tur"] if m["asama"] == "play-off" else "") or ""
        return m["tur"] or m["grup"] or ""   # kupa: tur adi Mackolik'te grup alaninda

    def asama(m):
        return "p" if m["asama"] == "play-off" else "x" if m["asama"] == "gecersiz" else ""

    def gol(m, s, r):   # 'Çifte H': iki takım da 0-3 yenik
        if m["durum"] == "Çifte H":
            return 0, 3
        return m[s + "_gol"], m[r + "_gol"]

    # ---- kulupler
    adlar = collections.defaultdict(list)
    for r in c.execute("SELECT kulup_id, ad, ilk_sezon, son_sezon, mac_sayisi FROM kulup_adi ORDER BY kulup_id, ilk_sezon"):
        ad = okunur(r[1])
        onceki = next((a for a in adlar[r[0]] if a[0] == ad), None)   # buyuk/kucuk harf farkli ayni ad birlesir
        if onceki:
            onceki[1], onceki[2], onceki[3] = min(onceki[1], r[2]), max(onceki[2], r[3]), onceki[3] + r[4]
        else:
            adlar[r[0]].append([ad, r[2], r[3], r[4]])
    ardil = collections.defaultdict(list)
    for r in c.execute("SELECT onceki_kulup, sonraki_kulup, sezon, tur, aciklama FROM kulup_ardil"):
        ardil[r[0]].append({"yon": "sonraki", "kulup": r[1], "sezon": r[2], "tur": r[3], "aciklama": r[4]})
        ardil[r[1]].append({"yon": "onceki", "kulup": r[0], "sezon": r[2], "tur": r[3], "aciklama": r[4]})
    # logo: logo_eslesme.json {"tff:3661": <FM kimligi>, ...} -> docs/logo/<FM kimligi>.png
    logo_es = json.load(open(os.path.join(KOK, "logo_eslesme.json"), encoding="utf-8")) if os.path.exists(os.path.join(KOK, "logo_eslesme.json")) else {}
    wiki_yol = os.path.join(KOK, "logo_wiki.json")   # FM paketinde olmayanlar: Vikipedi arması (wiki_logo.py)
    uefa_yol = os.path.join(KOK, "logo_uefa.json")   # Avrupa rakipleri: UEFA logosu (uefa_logo.py)
    tff_yol = os.path.join(KOK, "logo_tff.json")     # ikisinde de olmayanlar: TFF maç sayfasındaki logo (tff_logo.py)
    ist_yol = os.path.join(KOK, "logo_tffist.json")  # İstanbul amatör kulüpleri: tffistanbul.org grup sayfaları (tffist_logo.py)
    logo_es = {**(json.load(open(uefa_yol, encoding="utf-8")) if os.path.exists(uefa_yol) else {}),
               **(json.load(open(ist_yol, encoding="utf-8")) if os.path.exists(ist_yol) else {}),
               **(json.load(open(tff_yol, encoding="utf-8")) if os.path.exists(tff_yol) else {}),
               **(json.load(open(wiki_yol, encoding="utf-8")) if os.path.exists(wiki_yol) else {}), **logo_es}
    logo = {}
    for r in c.execute("SELECT kulup_id, kaynak || ':' || kaynak_id FROM kulup_kimlik ORDER BY kaynak <> 'tff', son_sezon DESC"):
        fm = logo_es.get(r[1])
        if fm and r[0] not in logo and os.path.exists(os.path.join(KOK, "docs", "logo", f"{fm}.png")):
            logo[r[0]] = fm
    renk = {}
    for f in ("logo_renk.json", "logo_renk_elle.json"):   # elle olan üstüne yazar
        if os.path.exists(os.path.join(KOK, f)):
            renk.update({k: v for k, v in json.load(open(os.path.join(KOK, f), encoding="utf-8")).items() if not k.startswith("_")})
    ulke_es = {}   # Avrupa rakibinin ülkesi (uefa_logo.py esle: kulup_ulke.json; elle: ulke_elle.json)
    for f in ("kulup_ulke.json", "ulke_elle.json"):
        if os.path.exists(os.path.join(KOK, f)):
            ulke_es.update({k: v for k, v in json.load(open(os.path.join(KOK, f), encoding="utf-8")).items() if not k.startswith("_")})
    ulke = {}
    for r in c.execute("SELECT kulup_id, kaynak || ':' || kaynak_id FROM kulup_kimlik"):
        if r[1] in ulke_es:
            ulke.setdefault(r[0], ulke_es[r[1]])
    tff = collections.defaultdict(list)
    for r in c.execute("SELECT kulup_id, kaynak_id FROM kulup_kimlik WHERE kaynak='tff' AND kaynak_id NOT LIKE '%-once' AND kaynak_id NOT LIKE 'yuk:%'"):
        tff[r[0]].append(r[1])

    kulup_mac = collections.defaultdict(list)
    yerli = set()
    for m in maclar:
        for s, r in (("ev", "dep"), ("dep", "ev")):
            k = m[s + "_kulup"]
            if k is None:
                continue
            if m["yarisma"] != "avrupa":
                yerli.add(k)
            kulup_mac[k].append([m["id"], m["tarih"], m["sezon"], YAR[m["yarisma"]], m["lig"], m["kademe"], tur(m), asama(m),
                                 "E" if s == "ev" else "D", okunur(m[s + "_adi"]), m[r + "_kulup"], okunur(m[r + "_adi"]),
                                 *gol(m, s, r), m[s + "_pen"], m[r + "_pen"], m["durum"], m["notlar"]])
    # dönem adına göre logo (kulup_duzeltme.json donem_logo: {"tff:<no>": {ad: logo}}) -> kulupler.json "adlogo"
    dz_ = json.load(open(os.path.join(KOK, "kulup_duzeltme.json"), encoding="utf-8"))
    kim_ = {f"{kn}:{ki}": kid for kid, kn, ki in c.execute("SELECT kulup_id, kaynak, kaynak_id FROM kulup_kimlik")}
    adlogo = {kim_[k]: v for k, v in dz_.get("donem_logo", {}).items() if k in kim_}
    liste = []
    for r in c.execute("SELECT id, ad FROM kulup ORDER BY id"):
        k, ad = r
        ms = kulup_mac.get(k, [])
        if not ms:
            continue
        sezonlar = sorted({x[2] for x in ms})
        en_ust = min((x[5] for x in ms if x[3] == "L" and x[5]), default=None)
        liste.append({"id": k, "ad": gorunen(ad, adlar.get(k, [])), "adlar": adlar.get(k, []), "ilk": sezonlar[0], "son": sezonlar[-1], "mac": len(ms),
                      "yerli": k in yerli, "enust": en_ust, "tff": tff.get(k, []), "ardil": ardil.get(k, []),
                      **({"logo": logo[k]} if k in logo else {}), **({"adlogo": adlogo[k]} if k in adlogo else {}),
                      **({"ulke": ulke[k]} if k in ulke and k not in yerli else {}),
                      **({"renk": [x for x in renk[str(logo[k])] if x]} if k in logo and str(logo[k]) in renk else {})})
        yaz(os.path.join(CIKTI, "kulup", f"{k}.json"), {
            "alanlar": ["id", "tarih", "sezon", "yarisma", "lig", "kademe", "grup_tur", "playoff", "saha", "takim", "rakip_id",
                        "rakip", "attigi", "yedigi", "pen_a", "pen_y", "durum", "not"],
            "maclar": ms})
    yaz(os.path.join(CIKTI, "kulupler.json"), liste)

    # ---- sezonlar
    sez = collections.defaultdict(list)
    for m in maclar:
        sez[m["sezon"]].append([m["id"], m["tarih"], YAR[m["yarisma"]], m["lig"], m["kademe"], tur(m), asama(m),
                                m["ev_kulup"], okunur(m["ev_adi"]), m["dep_kulup"], okunur(m["dep_adi"]), m["ev_gol"], m["dep_gol"],
                                m["ev_pen"], m["dep_pen"], m["durum"], m["notlar"], m["saat"] or None])
    # resmi puan durumları (TFF grup sayfaları, Maçkolik arşivi; birlestir.py resmi_tablolar): site son haftada sıra ve puanı
    # bunlardan alır, puan silmeleri her haftaya uygulanır ve not olarak yazılır
    resmi = resmi_tablolar(c, okunur)
    for s, ms in sez.items():
        yaz(os.path.join(CIKTI, "sezon", f"{s}.json"), {
            "alanlar": ["id", "tarih", "yarisma", "lig", "kademe", "grup_tur", "playoff", "ev_id", "ev", "dep_id", "dep",
                        "ev_gol", "dep_gol", "ev_pen", "dep_pen", "durum", "not", "saat"],
            "maclar": ms,
            # "<yarışma>|<kademe>|<grup>": sıralı [kulüp, ad, O, G, B, M, AG, YG, P, puan silme, kaynak]
            **({"resmi": resmi[s]} if resmi.get(s) else {})})
    import bugun   # ana sayfa "Bugün tarihte": gün başına seçilmiş lig ve kupa maçları
    bugun.main(os.path.join(CIKTI, "sezon"), os.path.join(CIKTI, "bugun.json"))

    # ---- Avrupa maçları (ülkelere göre karşılaştırma için tek dosya)
    yaz(os.path.join(CIKTI, "avrupa.json"), {"ad_ulke": {k[3:]: v for k, v in ulke_es.items() if k.startswith("ad:")},
        "alanlar": ["id", "tarih", "sezon", "lig", "tur", "ev_id", "dep_id", "ev_gol", "dep_gol", "ev_pen", "dep_pen", "durum", "ev", "dep"],
        "maclar": [[m["id"], m["tarih"], m["sezon"], m["lig"], tur(m), m["ev_kulup"], m["dep_kulup"], m["ev_gol"], m["dep_gol"],
                    m["ev_pen"], m["dep_pen"], m["durum"], okunur(m["ev_adi"]), okunur(m["dep_adi"])] for m in maclar if m["yarisma"] == "avrupa"]})

    # ---- maç ayrıntıları (şimdilik Avrupa: UEFA; uefa_detay.py) -> data/mac/<id>.json
    if os.path.exists(os.path.join(KOK, "raw", "uefa_detay.db")):
        detayli = mac_detay(maclar, okunur)
    else:   # GitHub Actions: UEFA ayrıntıları korunan dosyalardan (Avrupa maç numaraları sabit: avrupa_no.json)
        detayli = sorted(int(f[:-5]) for f in os.listdir(os.path.join(CIKTI, "mac"))) if os.path.isdir(os.path.join(CIKTI, "mac")) else []
    # ---- TFF maç ayrıntıları, oyuncular (tff_detay.py; raw/oyuncu.db) -> data/tff/
    tff_ayr = tff_detay.aktar(c, maclar, okunur, CIKTI)
    # ---- Maçkolik maç olayları: Süper Lig 1959-1991, 1. Lig 1990-91 (mackolik_olay.py) -> data/mk/
    import mackolik_olay
    mk_ayr = mackolik_olay.aktar(maclar, CIKTI, yaz, okunur)
    import wiki_mac   # Vikipedi tek maç maddelerinin golcüleri (kupa finalleri, özel kupalar) -> data/wk.json
    mk_ayr = list(mk_ayr) + list(wiki_mac.aktar(maclar, CIKTI, yaz) or [])

    # ---- UEFA oyuncusu -> TFF oyuncusu (oyuncu_bag.py; ad + ortak sezon-kulüp + doğum yılı) -> data/oyuncu_bag.json
    if os.path.exists(os.path.join(KOK, "raw", "oyuncu.db")):
        import oyuncu_bag
        oyuncu_bag.bagla(yaz)

    # ---- A Milli Takım (milli.py; milli_maclar.json depoda) -> data/milli.json, data/milli_detay.json
    import milli
    milli.site(yaz, CIKTI)

    # ---- teknik direktörler: TFF maç sayfaları (lig, kupa) + UEFA (Avrupa) -> data/teknik.json
    if os.path.exists(os.path.join(KOK, "raw", "oyuncu.db")):
        teknik_aktar(maclar, okunur)

    # ---- tüm zamanlar rekorları
    sezon_sira = {s: i for i, s in enumerate(sorted(sez, key=lambda s: (s[:4], s)))}
    import eski_site   # 1959 öncesi bölümü (RSSSF; raw/rsssf_eski yoksa dokunulmaz) -> data/eski.json; rekorlarda "1959 öncesi dahil"
    eski_site.main()
    ep = os.path.join(CIKTI, "eski.json")
    yaz(os.path.join(CIKTI, "rekorlar.json"), rekor.hesapla(maclar, sezon_sira, okunur, json.load(open(ep, encoding="utf-8")) if os.path.exists(ep) else None))

    # ---- Sayılarla Türk futbolu + kulüplerin lig yolculuğu
    sy, yol = sayilar.hesapla(maclar, c)
    yaz(os.path.join(CIKTI, "sayilar.json"), sy)
    yaz(os.path.join(CIKTI, "yolculuk.json"), yol)
    # ---- Elo puanları (elo.py; ayarlar elo_ayar.json)
    c2 = sqlite3.connect(DB)
    yaz(os.path.join(CIKTI, "elo.json"), elo.hesapla(c2))
    # kırmızı kart analizi: kirmizi.py yerelde (TFF maç sayfalarıyla) üretir; depodaki sonuç dosyası siteye kopyalanır
    if os.path.exists(os.path.join(KOK, "kirmizi_kart.json")):
        shutil.copy(os.path.join(KOK, "kirmizi_kart.json"), os.path.join(CIKTI, "kirmizi.json"))
    # TFF kulüp künyeleri (tff_kulup.py ayikla; depodaki tff_kulup.json) -> data/kunye/<TFF kulüp no % 20>.json
    ky = os.path.join(KOK, "tff_kulup.json")
    if os.path.exists(ky):
        kova = collections.defaultdict(dict)
        for no, k in json.load(open(ky, encoding="utf-8")).items():
            kova[int(no) % 20][no] = k
        for b, d in kova.items():
            yaz(os.path.join(CIKTI, "kunye", f"{b}.json"), d)
    # derbilerin resmî olmayan maçları (derbi_resmi_olmayan.py): yalnız karşılaştırma sayfasında, istatistiklere girmez
    if os.path.exists(os.path.join(KOK, "derbi_resmi_olmayan.json")):
        shutil.copy(os.path.join(KOK, "derbi_resmi_olmayan.json"), os.path.join(CIKTI, "resmi_olmayan.json"))

    # ---- kadın ligleri (kadin_site.py; raw/kadin.db) -> data/kadin/ (ayrı bölüm; kulupler.json'dan sonra: ortak kulüp adları)
    if os.path.exists(os.path.join(KOK, "raw", "kadin.db")):
        import kadin_site
        kadin_site.aktar()

    # ---- il amatör ligleri (amator_site.py; depodaki amator_maclar.json, amator_ayrinti.json.gz, amatorfutbol_maclar.json.gz) -> data/amator/ (ayrı bölüm)
    import amator_site
    amator_site.aktar()

    say = {r[0]: r[1] for r in c.execute("SELECT yarisma, COUNT(*) FROM mac GROUP BY 1")}
    kapsam = [list(r) for r in c.execute("SELECT kademe, sezon, grup, takim, bulunan, beklenen FROM kapsam")]
    yaz(os.path.join(CIKTI, "ozet.json"), {
        "mac": len(maclar), "kulup": len(liste), "yarisma": say,
        "surum": datetime.datetime.now().strftime("%Y%m%d%H%M"),   # veri dosyalari icin onbellek anahtari
        "sezonlar": sorted(sez, key=lambda s: (s[:4], s)),
        "ilk_tarih": next((m["tarih"] for m in maclar if m["tarih"]), None),
        "son_tarih": max(m["tarih"] for m in maclar if m["tarih"] and m["ev_gol"] is not None),
        "kapsam": kapsam, "detayli": detayli, "detayli_aralik": araliklar(sorted(set(tff_ayr) | set(mk_ayr))),
        "mk_kadro": tff_detay.MK_ILK,
        **({"mk_alt": [tff_detay.MK_ALT_SEZON[0], tff_detay.MK_ALT_SEZON[-1]]} if tff_detay.MK_ALT_SEZON else {})})

    toplam = sum(os.path.getsize(os.path.join(d, f)) for d, _, fs in os.walk(CIKTI) for f in fs)
    print(f"{len(liste)} kulup, {len(sez)} sezon, {len(maclar)} mac -> {CIKTI} ({toplam / 1e6:.1f} MB)")


if __name__ == "__main__":
    main()
