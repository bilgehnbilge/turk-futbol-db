#!/usr/bin/env python3
"""1990 öncesi 2. ve 3. Lig: Maçkolik arşivinde (arsiv.mackolik.com) hangi sezon ve grupların maç kadrosu var?

Arşivde alt liglerin bazı maçlarında kadro ve dakikalı goller var (ör. 1984-85 2. Lig Samsunspor 4-2 Babaeskispor),
bazılarında yok (ör. 1986-87 Çayelispor - Sivas Demirspor). Hepsini denemek ~35.500 istek (~400 saat) olduğu için
önce örnekleme: her grubun sezon ortasındaki bir haftasından (yetmezse sezonun ilk çeyreğinden) ÖRNEK kadar
oynanmış maçın kadro verisi istenir.

  python3 mackolik_altlig.py ornekle   # yarıda kalırsa aynı komut kaldığı yerden sürer
  python3 mackolik_altlig.py rapor     # ağa çıkmadan: sezon / kademe / grup başına örnek sonuçları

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


def rapor():
    satir = []
    for e, s, a, kd in gruplar():
        k = os.path.join(FIKSTUR, e)
        if not os.path.exists(os.path.join(k, f"g{s}_haftalar.txt")):
            satir.append((e, kd, a, "", "", "", "denenmedi")); continue
        ms = []
        for f in sorted(os.listdir(k)):
            if f.startswith(f"g{s}_h") and f != f"g{s}_haftalar.txt":
                ms += [str(x[0]) for x in M.js_dizi(open(os.path.join(k, f), encoding="utf-8").read()) if str(x[8]) in K.BITTI]
        r = [x for x in (sonuc(m) for m in ms) if x is not None]
        kad = sum(1 for x in r if x[0]); olay = sum(1 for x in r if x[1])
        durum = "boş" if r and not kad else "dolu" if r and kad == len(r) else "karışık" if r else "örnek yok"
        satir.append((e, kd, a, len(r), kad, olay, durum))
    os.makedirs(HAM, exist_ok=True)
    with open(RAPOR, "w", encoding="utf-8") as f:
        f.write("sezon\tkademe\tgrup\törnek\tkadrolu\tolaylı\tdurum\n")
        f.writelines("\t".join(map(str, x)) + "\n" for x in satir)
    for x in satir:
        print(f"{x[0]}  {x[1]}. kademe  {x[2]:<38} {x[3]!s:>2} örnek  {x[4]!s:>2} kadrolu  {x[5]!s:>2} olaylı  {x[6]}")
    say = {}
    for x in satir: say[x[6]] = say.get(x[6], 0) + 1
    print(" · ".join(f"{k}: {v}" for k, v in say.items()), f"-> {RAPOR}")


if __name__ == "__main__":
    komut = sys.argv[1] if len(sys.argv) > 1 else ""
    {"ornekle": ornekle, "rapor": rapor}.get(komut, lambda: print(__doc__))()
