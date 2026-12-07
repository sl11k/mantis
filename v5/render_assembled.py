"""Renders the enclosure with every real component mocked in place, with labels."""
from render_v5 import *
MK = P / 'mock'
COL = dict(tec='#e9e6dc', cell='#2f6fd0', cellcap='#c9ced4', pcb_blue='#1f5fa8', pcb_usbc='#1b1b1b', metal='#b9c0c8', pcb_black='#141414',
           terminal='#2c9b4a', pcb_nano='#0f8a8a', fan='#151719', switch='#202020', lever='#c9ced4', button='#262626',
           btncap='#d33', led_r='#ff3030', led_b='#3080ff', led_g='#30d040', w_red='#e02020', w_ylw='#f2c200', w_blk='#101010')
GRP = dict(fan='lid', pcb_black='in', terminal='in', pcb_nano='in')
for k, c in COL.items():
    v, n = load(MK / f'{k}.stl'); I.append((v, n, c, GRP.get(k, 'parts'), k))
# pcb_blue / metal hold both floor (MLX) and tray (5V board) items: split by height
J = []
for v, n, c, g, k in I:
    if k in ('pcb_blue', 'metal', 'w_red'):
        hi = v[:, :, 2].mean(1) > 29
        J += [(v[hi], n[hi], c, 'in' if k != 'w_red' else 'parts', k), (v[~hi], n[~hi], c, 'parts', k)]
    else: J.append((v, n, c, g, k))
I[:] = J
F = ImageFont.truetype('C:/Windows/Fonts/arialbd.ttf', 26); T = ImageFont.truetype('C:/Windows/Fonts/arialbd.ttf', 36)
def labelled(name, title, sel, e, a, ex, labels):
    im, pr = draw(sel, e, a, ex, 1300, 1050); d = ImageDraw.Draw(im)
    for txt, pt, off in labels:
        x, y = pr(pt); tx, ty = x + off[0], y + off[1]
        d.line([(x, y), (tx, ty)], fill='#ff7a00', width=3); d.ellipse([x - 6, y - 6, x + 6, y + 6], fill='#ff7a00')
        w = d.textlength(txt, font=F); bx = tx - (w + 16 if off[0] < 0 else 0)
        d.rounded_rectangle([bx, ty - 18, bx + w + 16, ty + 18], 8, fill='#16283a'); d.text((bx + 8, ty - 15), txt, font=F, fill='white')
    d.text((24, 16), title, font=T, fill='#16283a'); im.save(P / f'asm_{name}.png'); print(name, flush=True); return im
lift = {'lid': 75, 'in': 0}
shots = [
 ('open', 'ASSEMBLED - LID OFF', {'body', 'ext', 'in', 'parts'}, 58, -115, None,
  [('Nano 33 BLE Sense', (-20, -15, 51), (-220, -120)), ('Tray', (30, 25, 43.5), (160, -150)),
   ('Front LEDs + button', (-14, -48, 36), (-150, 150)), ('USB-C', (49.5, 0, 39), (150, 40))]),
 ('lower', 'LOWER BAY (tray hidden) - CHARGING + POWER', {'body', 'ext', 'parts'}, 62, -60, None,
  [('18650 #1', (-10, -33.5, 27), (-200, 120)), ('18650 #2', (-10, 36.5, 27), (-220, -110)),
   ('TEC cold-side window', (-21, 10, 7), (-260, 60)), ('MLX90614 (GY-906)', (0, -18, 8), (-120, 210)),
   ('Rear power switch', (0, 44, 42), (140, -140)), ('Right riser (I2C)', (43.5, -20, 22), (190, 40)),
   ('Left riser (LEDs/btn)', (-43.5, -21, 28), (40, -330))]),
 ('charging', 'TRAY FROM BELOW - SD30CRMA CHARGER', {'in'}, -38, -60, None,
  [('SD30CRMA charger (MPPT)', (0, 8, 36.4), (-330, -150)), ('VIN <- TEC tiles', (-19, 8, 30), (-300, 120)),
   ('BAT -> 2x 18650', (19, 8, 30), (120, 190)), ('Jumper 18/12/9V (MPPT)', (-5, 15, 36.4), (-200, 260)),
   ('USB-C in -> VIN', (30, 4, 36), (150, -150))]),
 ('usbc', 'USB-C CHARGE INPUT - inside view (tray hidden)', {'body', 'ext', 'parts'}, 48, 195, None,
  [('USB-C board on cradle', (39, 0, 37.3), (200, -150)), ('wire -> SD30 VIN', (20, 6, 30), (-330, 120))]),
 ('usbc_out', 'USB-C PORT - outside, right wall', {'body', 'ext', 'parts', 'in', 'lid'}, 8, 5, None,
  [('USB-C charge in', (51, 0, 39), (170, -170))]),
 ('bottom', 'BOTTOM - TEC TILES, SENSOR, MAGNETS', {'body', 'ext', 'parts'}, -62, -70, None,
  [('TEC #1', (-21, 10, -1.5), (-200, -90)), ('TEC #2', (21, 10, -1.5), (180, -120)),
   ('MLX90614 window', (0, -18, 0), (-180, 150)), ('Magnet caps x6', (33, -41, -1.2), (180, 120))]),
 ('hero', 'MANTIS V5 - CLOSED', {'body', 'ext', 'in', 'parts', 'lid'}, 24, -120, None, []),
 ('exploded', 'EXPLODED WITH COMPONENTS', {'body', 'ext', 'in', 'parts', 'lid'}, 20, -120, {'lid': 80, 'in': 40},
  [('Fan 30x30', (0, 12, 57 + 80), (-260, -40)), ('Nano', (-20, -15, 51 + 40), (-220, -40))]),
]
ims = [labelled(*s) for s in shots]
sheet = Image.new('RGB', (2600, 5250), '#eef3f8')
for i, im in enumerate(ims): sheet.paste(im, ((i % 2) * 1300, (i // 2) * 1050))
sheet.save(P / 'MANTIS_V5_assembled.png')
