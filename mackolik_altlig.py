#!/usr/bin/env python3
"""1990 öncesi 2. ve 3. Lig: Maçkolik arşivinde (arsiv.mackolik.com) hangi sezon ve grupların maç kadrosu var?

Arşivde alt liglerin bazı maçlarında kadro ve dakikalı goller var (ör. 1984-85 2. Lig Samsunspor 4-2 Babaeskispor),
bazılarında yok (ör. 1986-87 Çayelispor - Sivas Demirspor). Hepsini denemek ~35.500 istek (~400 saat) olduğu için
önce örnekleme: her grubun sezon ortasındaki bir haftasından (yetmezse sezonun ilk çeyreğinden) ÖRNEK kadar
oynanmış maçın kadro verisi istenir.

  python3 mackolik_altlig.py ornekle   # yarıda kalırsa aynı komut kaldığı yerden sürer
  python3 mackolik_altlig.py rapor     # ağa çıkmadan: sezon / kademe / grup başına örnek sonuçları
  python3 mackolik_altlig.py plan      # ağa çıkmadan: tam indirmede hangi gruplar, kaç maç (tahmini), ne kadar sürer
  python3 mackolik_altlig.py tam       # örneklemede kadro çıkan grupların BÜTÜN maçları; kaldığı yerden sürer

Grup başına ~6 istek (hafta listesi, 1-2 hafta maç listesi, 4 kadro); 40 sn arayla 169 grup ~11 saat.
Maç listeleri: raw/mackolik_altlig/fikstur/<sezon>/ ; kadrolar mackolik_kadro.py ile aynı yere
(raw/mackolik_kadro/mac/<son iki hane>/<maç no>.json), sonraki tam indirmede yeniden istenmez.
Rapor: raw/mackolik_altlig/ornek.tsv
"""
import json, os, random, sys, time

import mackolik as M
import mackolik_kadro as K

KOK = os.path.dirname(os.path.abspath(__file__))
HAM = os.path.join(KOK, "raw", "mackolik_altlig")
FIKSTUR = os.path.join(HAM, "fikstur")
RAPOR = os.path.join(HAM, "ornek.tsv")
ORNEK = 4
BEKLE = M.ARSIV_BEKLE


def bekle():
    time.sleep(BEKLE + random.uniform(0, 5))


def gruplar():
    """[(sezon, sId, ad, kademe)] 1959-60..1990-91, yalnız 2. ve 3. kademe (terfi, baraj, mahalli hariç)."""
    out = []
    for f in sorted(os.listdir(os.path.join(M.ARSIV_HAM, "sezonlar"))):
        e = f[:-4]
        if not ("1959" <= e[:4] <= "1990"):
            continue
        for s, a in M.arsiv_lig_listesi(e) or []:
            kd = M.lig_adi_kademe(a)[1]
            if kd in (2, 3):
                out.append((e, str(s), a, kd))
    return out


def metin(yol, url):
    """Diskte varsa oradan, yoksa indirip kaydeder. (metin, ağa çıkıldı mı)"""
    if os.path.exists(yol):
        return open(yol, encoding="utf-8").read(), False
    t = M.curl_metin(url)
    if t is not None:
        os.makedirs(os.path.dirname(yol), exist_ok=True)
        open(yol, "w", encoding="utf-8").write(t)
    return t, True


def ornek_maclar(e, s):
    """Grubun örnek maçları [(maç no, ad)]; gerekirse hafta listesini ve 1-2 haftanın maçlarını indirir."""
    k = os.path.join(FIKSTUR, e)
    t, ag = metin(os.path.join(k, f"g{s}_haftalar.txt"),
                  f"{M.ARSIV}/AjaxHandlers/FixtureHandler.aspx?command=getWeeks&id={s}")
    if ag: bekle()
    if not t:
        return None
    hf = M.js_dizi(t)
    if not hf:
        return []
    secilen = []
    for i in dict.fromkeys([len(hf) // 2, len(hf) // 4]):
        h = hf[i][0]
        t, ag = metin(os.path.join(k, f"g{s}_h{h}.txt"),
                      f"{M.ARSIV}/AjaxHandlers/FixtureHandler.aspx?command=getMatches&id={s}&week={h}")
        if ag: bekle()
        for x in M.js_dizi(t or "[]"):
            if str(x[8]) in K.BITTI and len(secilen) < ORNEK:
                secilen.append((str(x[0]), f"{x[4]} - {x[6]}"))
        if len(secilen) >= ORNEK:
            break
    return secilen


def sonuc(mid):
    """None: inmedi; yoksa (kadrolu mu, olay sayısı)"""
    if not os.path.exists(K.mac_yol(mid)):
        return None
    d = json.load(open(K.mac_yol(mid), encoding="utf-8"))
    return bool(d.get("h") or d.get("a")), len(d.get("e") or [])


def ornekle():
    gr = gruplar()
    print(f"{len(gr)} grup (2. Lig {sum(g[3] == 2 for g in gr)}, 3. Lig {sum(g[3] == 3 for g in gr)}) {time.strftime('%H:%M')}", flush=True)
    for n, (e, s, a, kd) in enumerate(gr, 1):
        ms = ornek_maclar(e, s)
        if ms is None:
            print(f"  {e} {a}: hafta listesi alınamadı (sonraki çalıştırmada yeniden denenir)", flush=True)
            continue
        for mid, ad in ms:
            if sonuc(mid) is None:
                K.mac_indir(mid, ad)
                bekle()
        r = [sonuc(m) for m, _ in ms]
        kad = sum(1 for x in r if x and x[0])
        print(f"  [{n}/{len(gr)}] {e} {a}: {len(ms)} örnek, {kad} kadrolu {time.strftime('%H:%M')}", flush=True)
    rapor()
    print("Bitti.", flush=True)


def grup_durum(e, s):
    """(inen örnek, kadrolu, olaylı, durum) — diskte o an hangi haftalar varsa onlara bakar."""
    k = os.path.join(FIKSTUR, e)
    if not os.path.exists(os.path.join(k, f"g{s}_haftalar.txt")):
        return "", "", "", "denenmedi"
    ms = [m for m, _ in grup_maclari(e, s)]
    r = [x for x in (sonuc(m) for m in ms) if x is not None]
    kad = sum(1 for x in r if x[0]); olay = sum(1 for x in r if x[1])
    durum = "boş" if r and not kad else "dolu" if r and kad == len(r) else "karışık" if r else "örnek yok"
    return len(r), kad, olay, durum


def grup_maclari(e, s):
    """Diskteki hafta dosyalarından grubun bitmiş maçları [(maç no, ad)], hafta sırasıyla."""
    k = os.path.join(FIKSTUR, e)
    hyol = os.path.join(k, f"g{s}_haftalar.txt")
    if not os.path.exists(hyol):
        return []
    out, gorulen = [], set()
    for hf in M.js_dizi(open(hyol, encoding="utf-8").read()):
        yol = os.path.join(k, f"g{s}_h{hf[0]}.txt")
        if os.path.exists(yol):
            for x in M.js_dizi(open(yol, encoding="utf-8").read()):
                if str(x[8]) in K.BITTI and str(x[0]) not in gorulen:
                    gorulen.add(str(x[0])); out.append((str(x[0]), f"{x[4]} - {x[6]}"))
    return out


def rapor():
    satir = [(e, kd, a, *grup_durum(e, s)) for e, s, a, kd in gruplar()]
    os.makedirs(HAM, exist_ok=True)
    with open(RAPOR, "w", encoding="utf-8") as f:
        f.write("sezon\tkademe\tgrup\törnek\tkadrolu\tolaylı\tdurum\n")
        f.writelines("\t".join(map(str, x)) + "\n" for x in satir)
    for x in satir:
        print(f"{x[0]}  {x[1]}. kademe  {x[2]:<38} {x[3]!s:>2} örnek  {x[4]!s:>2} kadrolu  {x[5]!s:>2} olaylı  {x[6]}")
    say = {}
    for x in satir: say[x[6]] = say.get(x[6], 0) + 1
    print(" · ".join(f"{k}: {v}" for k, v in say.items()), f"-> {RAPOR}")


# ---- Tam indirme ------------------------------------------------------------------------------------------------
# Seçim: örneklemede en az bir kadrolu maç çıkan gruplar (dolu / karışık). Ayrıca "boş" çıkan ama aynı kademede hem bir
# önceki hem bir sonraki sezonu dolu olan gruplara (ör. 1987-88 2. Lig) sezonun son çeyreğinden ikinci bir örnek
# bakılır; orada kadro çıkarsa onlar da indirilir. Sıra: 1990-91'den geriye. İnmiş maçlar yeniden istenmez.

def secim(ag=False):
    """[(sezon, sId, ad, kademe, neden)] tam indirilecek gruplar. ag=True: şüpheli boş gruplara ikinci örnek bakılır."""
    gr = gruplar()
    dd = {(e, s): grup_durum(e, s)[3] for e, s, a, kd in gr}
    dolu_sezon = {(e, kd) for e, s, a, kd in gr if dd[(e, s)] in ("dolu", "karışık")}
    def komsu(e, kd):
        y = int(e[:4])
        return (f"{y - 1}-{y}", kd) in dolu_sezon and (f"{y + 1}-{y + 2}", kd) in dolu_sezon
    out = []
    for e, s, a, kd in gr:
        if dd[(e, s)] in ("dolu", "karışık"):
            out.append((e, s, a, kd, dd[(e, s)]))
        elif dd[(e, s)] == "boş" and komsu(e, kd):
            if ag:
                ikinci_ornek(e, s, a)
                if grup_durum(e, s)[1]:
                    out.append((e, s, a, kd, "ikinci örnekte kadro var")); continue
                print(f"  {e} {a}: ikinci örnek de boş, atlanıyor", flush=True)
            else:
                out.append((e, s, a, kd, "şüpheli boş (ikinci örneğe bakılacak)"))
    return sorted(out, key=lambda x: (x[0], x[3]), reverse=True)


def ikinci_ornek(e, s, a):
    """Sezonun son çeyreğindeki haftadan ÖRNEK kadar maç."""
    k = os.path.join(FIKSTUR, e)
    hf = M.js_dizi(open(os.path.join(k, f"g{s}_haftalar.txt"), encoding="utf-8").read())
    if not hf:
        return
    h = hf[len(hf) * 3 // 4][0]
    t, ag = metin(os.path.join(k, f"g{s}_h{h}.txt"),
                  f"{M.ARSIV}/AjaxHandlers/FixtureHandler.aspx?command=getMatches&id={s}&week={h}")
    if ag: bekle()
    ms = [(str(x[0]), f"{x[4]} - {x[6]}") for x in M.js_dizi(t or "[]") if str(x[8]) in K.BITTI][:ORNEK]
    for mid, ad in ms:
        if sonuc(mid) is None:
            K.mac_indir(mid, ad); bekle()
    print(f"  {e} {a}: ikinci örnek (hafta {h}) {sum(1 for m, _ in ms if (sonuc(m) or (0,))[0])}/{len(ms)} kadrolu", flush=True)


def tahmin(e, s):
    """(hafta sayısı, tahmini maç, inen maç listesi haftası, inmiş kadro)"""
    k = os.path.join(FIKSTUR, e)
    hf = M.js_dizi(open(os.path.join(k, f"g{s}_haftalar.txt"), encoding="utf-8").read())
    inen = [f for f in os.listdir(k) if f.startswith(f"g{s}_h") and not f.endswith("haftalar.txt")]
    ms = grup_maclari(e, s)
    ort = len(ms) / max(1, len(inen))
    return len(hf), round(ort * len(hf)), len(inen), sum(1 for m, _ in ms if os.path.exists(K.mac_yol(m)))


def plan():
    sec = secim()
    top_istek = 0
    print(f"{'sezon':<10} kd  {'grup':<34} {'hafta':>5} {'~maç':>5} {'kalan istek':>11}  neden")
    for e, s, a, kd, neden in sec:
        h, m, inen_h, inen_m = tahmin(e, s)
        kalan = (h - inen_h) + max(0, m - inen_m)
        top_istek += kalan
        print(f"{e:<10} {kd}.  {a:<34} {h:>5} {m:>5} {kalan:>11}  {neden}")
    sure = top_istek * (BEKLE + 2.5) / 3600
    print(f"{len(sec)} grup, ~{top_istek} istek -> ~{sure:.0f} saat (~{sure / 24:.1f} gün)")


def tam():
    sec = secim(ag=True)
    print(f"{len(sec)} grup tam indirilecek {time.strftime('%d.%m %H:%M')}", flush=True)
    for n, (e, s, a, kd, _) in enumerate(sec, 1):
        k = os.path.join(FIKSTUR, e)
        M.arsiv_gruplari_indir(k, [(s, a)])              # hafta hafta maç listeleri (inmişler atlanır)
        ms = grup_maclari(e, s)
        eksik = [x for x in ms if not os.path.exists(K.mac_yol(x[0]))]
        print(f"[{n}/{len(sec)}] {e} {a}: {len(ms)} maç, {len(eksik)} indirilecek {time.strftime('%d.%m %H:%M')}", flush=True)
        for i, (mid, ad) in enumerate(eksik, 1):
            K.mac_indir(mid, ad)
            if i % 50 == 0:
                print(f"  {i}/{len(eksik)} {time.strftime('%H:%M')}", flush=True)
            bekle()
        r = [sonuc(m) for m, _ in ms]
        print(f"  {e} {a}: bitti, {sum(1 for x in r if x and x[0])}/{len(ms)} kadrolu, "
              f"{sum(1 for x in r if x is None)} inmedi {time.strftime('%H:%M')}", flush=True)
    print("Bitti.", flush=True)


if __name__ == "__main__":
    komut = sys.argv[1] if len(sys.argv) > 1 else ""
    {"ornekle": ornekle, "rapor": rapor, "plan": plan, "tam": tam}.get(komut, lambda: print(__doc__))()
