#!/usr/bin/env python3
"""Reconoce los dígitos de una lámina batimétrica de la ANP (imagen del PDF) con moldes de dígito (grande = metros, chico = decimetros).
Separa los pegados (entero tocando el decimal): lo que queda por debajo de la base del entero es el decimal.
Uso: anp_glifos.py PLANO.png moldes.json salida_glifos.json ALTO_GRANDE
  moldes.json: {"big": {"d": [vector...]}, "small": {...}} (se generan desde un primer paso validado a ojo)"""
import json, sys
import numpy as np
from PIL import Image
from scipy import ndimage
png, mold, sal, HB = sys.argv[1], sys.argv[2], sys.argv[3], int(sys.argv[4])
g = np.array(Image.open(png).convert('L')); m = g < 110
lab, n = ndimage.label(m, structure=np.ones((3, 3))); sl = ndimage.find_objects(lab)
M = json.load(open(mold)); T = {(b == 'big', int(d)): np.array(v) for b in M for d, v in M[b].items()}
def vec(mask):
    ys, xs = np.nonzero(mask)
    if len(ys) == 0: return None, None
    c = mask[ys.min():ys.max() + 1, xs.min():xs.max() + 1].astype(np.uint8) * 255
    v = np.array(Image.fromarray(c).resize((10, 14), Image.BILINEAR), float).ravel(); v -= v.mean()
    return v / (np.linalg.norm(v) + 1e-9), (ys.min(), xs.min(), ys.max() - ys.min() + 1, xs.max() - xs.min() + 1)
def clas(mask, big, oy, ox):
    v, bb = vec(mask)
    if v is None: return None
    sc, d = max(((v @ t, d) for (b, d), t in T.items() if b == big))
    if sc < 0.75: return None
    y, x, h, w = bb
    return dict(y=int(y + oy), x=int(x + ox), h=int(h), w=int(w), big=big, d=int(d), sc=round(float(sc), 3))
out = []
SH = HB * 0.7  # alto típico del decimal
for k, s in enumerate(sl, 1):
    h = s[0].stop - s[0].start; w = s[1].stop - s[1].start
    mk = lab[s] == k
    if w <= 16 and HB - 2 <= h <= HB + 2: r = clas(mk, True, s[0].start, s[1].start); out += [r] if r else []
    elif w <= 12 and SH - 2 <= h <= SH + 2: r = clas(mk, False, s[0].start, s[1].start); out += [r] if r else []
    elif HB + 2 <= h <= HB + 8 and 14 <= w <= 30:  # entero + decimal pegados
        abajo = np.nonzero(mk[HB:].any(0))[0]
        if not len(abajo): continue
        xs = max(abajo.min() - 1, 4)
        big = mk.copy(); big[:, xs:] = False; big[HB + 1:] = False
        sm = mk.copy(); sm[:, :xs] = False; sm[:HB - int(SH) + 1] = False
        for mm, bg in ((big, True), (sm, False)):
            r = clas(mm, bg, s[0].start, s[1].start)
            if r: out.append(r)
json.dump(out, open(sal, 'w'))
print(len(out), 'dígitos')
