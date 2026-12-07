"""Renders the real exported STLs (3 new parts + already-printed small parts) to PNG."""
from pathlib import Path
import struct, math, numpy as np
from PIL import Image, ImageDraw, ImageFont
from matplotlib.colors import to_rgb
P = Path(__file__).parent; PP = P / 'printed_parts'
def load(f):
    raw = f.read_bytes(); n = struct.unpack_from('<I', raw, 80)[0]
    d = np.frombuffer(raw, offset=84, dtype=np.dtype([('n', '<f4', (3,)), ('v', '<f4', (3, 3)), ('a', '<u2')]), count=n)
    v = d['v'].astype(float); nn = np.cross(v[:, 1] - v[:, 0], v[:, 2] - v[:, 0])
    return v, nn / (np.linalg.norm(nn, axis=1)[:, None] + 1e-12)
def rotz(v, a):
    a = math.radians(a); R = np.array([[math.cos(a), -math.sin(a), 0], [math.sin(a), math.cos(a), 0], [0, 0, 1]]); return v @ R.T
M = {f.stem: load(f) for f in list(P.glob('*.stl')) + list(PP.glob('*.stl'))}
BLK, DRK, ORG, GRY, MID = '#3a4148', '#20252b', '#f47b20', '#5c6670', '#4d5862'
def inst(key, at=(0, 0, 0), rot=0, col=BLK, grp='ext'):
    v, n = M[key]; return (rotz(v, rot) + np.array(at), rotz(n, rot), col, grp, key)
I = [inst('A_BODY', col=BLK, grp='body'), inst('_tray_assembled', col=MID, grp='in'), inst('_lid_assembled', col='#454d55', grp='lid')]
for a in (0, 90, 180, 270):
    for z in (0, 56):
        x = 43.5 * math.cos(math.radians(a)) - 43.5 * math.sin(math.radians(a)); y = 43.5 * math.sin(math.radians(a)) + 43.5 * math.cos(math.radians(a))
        g = 'lid' if z else 'ext'
        I += [inst('05_corner_armor_PRINT_8', (x, y, z), a, DRK, g), inst('06_orange_corner_INSERT_PRINT_8', (x, y, z), a, ORG, g)]
I += [inst('07_side_diagonal_grille', (-51, 0, 14), 0, DRK), inst('08_top_fan_guard', (0, 12, 68.3), 0, DRK, 'lid'),
      inst('09_power_bezel', (25, -50.8, 34), 0, ORG), inst('16_V3_badge', (25, -50.7, 50), 0, ORG),
      inst('10_usb_cover', (51.5, 0, 14), 0, BLK), inst('15_nano_carrier', (-20, -15, 48), 0, GRY, 'in')]
for x, y in [(-42, -22), (-42, -8), (1, -22), (1, -8)]: I.append(inst('18_nano_spacer_PRINT_4', (x, y, 43.5), 0, GRY, 'in'))
for x in (-33, 0, 33):
    for y in (-41, 41): I.append(inst('13_magnet_cap_PRINT_6', (x, y, -1.2), 0, GRY, 'ext'))
def draw(sel, elev, azim, explode=None, W=1100, Hh=950):
    el, az = math.radians(elev), math.radians(azim)
    eye = np.array([math.cos(el) * math.cos(az), math.cos(el) * math.sin(az), math.sin(el)])
    right = np.cross([0, 0, 1], eye); right /= np.linalg.norm(right); up = np.cross(eye, right)
    light = eye * .5 + np.array([-.4, -.3, .8]); light /= np.linalg.norm(light)
    vs, cs = [], []
    for v, n, col, g, k in I:
        if g not in sel: continue
        dz = (explode or {}).get(g, 0); vs.append(v + [0, 0, dz])
        sh = .55 + .45 * np.clip(n @ light, 0, 1); fc = np.array(to_rgb(col))[None] * sh[:, None]
        if k == 'A_BODY':
            c = v.mean(1); paint = (c[:, 1] < -52.05)
            fc[paint] = np.array([.92, .94, .96]) * sh[paint, None]
        cs.append(np.clip(fc, 0, 1) * 255)
    v = np.concatenate(vs); col = np.concatenate(cs).astype(np.uint8)
    p = np.stack([v @ right, v @ up, v @ eye], -1); lo = p[:, :, :2].min((0, 1)); hi = p[:, :, :2].max((0, 1)); c0 = (hi + lo) / 2
    s = min((W - 80) / (hi[0] - lo[0]), (Hh - 80) / (hi[1] - lo[1])); p[:, :, 0] = (p[:, :, 0] - c0[0]) * s + W / 2; p[:, :, 1] = Hh / 2 - (p[:, :, 1] - c0[1]) * s
    img = np.full((Hh, W, 3), [236, 241, 247], np.uint8); zb = np.full((Hh, W), -np.inf)
    for t, cc in zip(p, col):
        (x0, y0, z0), (x1, y1, z1), (x2, y2, z2) = t; den = (y1 - y2) * (x0 - x2) + (x2 - x1) * (y0 - y2)
        if abs(den) < 1e-9: continue
        xa, xb = max(0, int(t[:, 0].min())), min(W - 1, int(t[:, 0].max()) + 1); ya, yb = max(0, int(t[:, 1].min())), min(Hh - 1, int(t[:, 1].max()) + 1)
        if xb < xa or yb < ya: continue
        yy, xx = np.mgrid[ya:yb + 1, xa:xb + 1] + .5
        a = ((y1 - y2) * (xx - x2) + (x2 - x1) * (yy - y2)) / den; b = ((y2 - y0) * (xx - x2) + (x0 - x2) * (yy - y2)) / den; c = 1 - a - b
        d = a * z0 + b * z1 + c * z2; tg = zb[ya:yb + 1, xa:xb + 1]; m = (a >= -1e-6) & (b >= -1e-6) & (c >= -1e-6) & (d > tg)
        tg[m] = d[m]; img[ya:yb + 1, xa:xb + 1][m] = cc
    def proj(pt):
        q=np.array(pt,float); return ((q@right-c0[0])*s+W/2, Hh/2-(q@up-c0[1])*s)
    return Image.fromarray(img), proj
ALL = {'body', 'ext', 'lid', 'in'}
if __name__ == '__main__':
    views = [('hero', ALL, 24, -120, None), ('front', ALL, 5, -90, None), ('bottom', {'body', 'ext'}, -60, -70, None),
             ('inside', {'body', 'ext', 'in'}, 62, -115, None), ('floor', {'body'}, 70, -100, None),
             ('exploded', ALL, 22, -120, {'lid': 70, 'in': 35})]
    f = ImageFont.truetype('C:/Windows/Fonts/arialbd.ttf', 34)
    sheet = Image.new('RGB', (2200, 2950), '#eef3f8'); d = ImageDraw.Draw(sheet)
    for i, (n, sel, e, a, ex) in enumerate(views):
        im, _ = draw(sel, e, a, ex); im.save(P / f'view_{n}.png')
        x, y = (i % 2) * 1100, 50 + (i // 2) * 960; sheet.paste(im, (x, y)); d.text((x + 30, y + 10), n.upper(), font=f, fill='#18304a'); print(n, flush=True)
    d.text((30, 5), 'MANTIS V5 - 3 parts, rendered from the exported STLs', font=f, fill='#18304a')
    sheet.save(P / 'MANTIS_V5_sheet.png')
