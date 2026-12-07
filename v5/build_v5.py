"""MANTIS V5 - parametric enclosure, 3 printed parts.

  A_BODY  : base + walls in one print (floor on the bed). Everything that touches
            the machine lives here: 2 TEC tiles, MLX90614 (GY-906) looking down,
            6 magnets, 2 x 18650 saddles, front controls, USB field, grille seat.
  B_TRAY  : internal deck on 4 shoulders. Nano carrier on top, SD30CRMA hangs
            underneath right next to the TEC wiring.
  C_LID   : lid with the carry handle fused in (self-supporting arch), fan + guard.

Already-printed small parts keep their exact hole patterns:
  05/06 corner armor (+-45.5), 07 grille (+-19), 08 fan guard (+-12),
  09 bezel, 10 USB cover (+-15), 13 magnet caps (+-9), 15 Nano carrier,
  16 V3 badge, 18 Nano spacers. (14 probe straps / 17 battery spacers: obsolete.)

Edit the PARAMETERS block, then:  python build_v5.py
Global frame: origin = bottom centre, -Y = front (logo), +X = right (USB).
"""
from pathlib import Path
import json, math
import cadquery as cq

OUT = Path(__file__).parent

# ============================== PARAMETERS ==================================
SIZE   = 99.0     # body footprint (armor adds 3 mm each side -> 105)
FLOOR  = 7.0      # floor thickness
WALL   = 3.0
BODY_H = 62.0     # floor bottom -> lid seat
LID_H  = 8.0

# TEC1-12706 harvesting tiles (hot side on the machine)
TEC_SIZE, TEC_T   = 40.0, 3.8
TEC_PROTRUDE      = 1.5     # must exceed MAG_CAP_T so the tile touches the surface
TEC_CLEAR         = 0.6
TEC_POS           = [(-21, 10), (21, 10)]

# Magnets: pocket fits any magnet up to MAG_D x MAG_H; printed cap (13) holds it
MAG_D, MAG_H      = 15.5, 5.3
MAG_CAP_T         = 1.2
MAG_CAP_SCREW_DX  = 9.0     # cap screw spacing (printed caps)
MAG_POS           = [(-33, -41), (0, -41), (33, -41), (-33, 41), (0, 41), (33, 41)]

# GY-906 / MLX90614 board, can pointing down through the floor
MLX_POS           = (0, -18)
MLX_PCB           = (16.5, 11.5, 1.6)   # x (pins at +x end), y, thickness
MLX_CAN_D, MLX_CAN_H = 9.2, 4.5
MLX_FOV           = 90.0                # BAA version
MLX_HOLE_DX       = -5.6                # board mount holes, from board centre
MLX_HOLE_DY       = 2.9

# 2 x 18650 lying along X, front and rear of the TEC zone
CELL_D, CELL_L    = 18.6, 70.0
CELL_Y            = [-33.5, 36.5]
CELL_SADDLE_X     = [-22, 22]
CELL_LIFT         = 1.5                 # cell bottom above floor top

# Internal tray
TRAY_Z            = 41.0
TRAY_T            = 2.5
TRAY_SIZE         = (91, 70)
SHOULDERS         = [(-41, -30), (41, -30), (-41, 30), (41, 30)]
NANO_CARRIER_AT   = (-20, -15)          # printed carrier 15, holes (-22,+-7),(21,+-7)
USBC_BOARD        = (16, 14)            # USB-C charge-input breakout: max W(y) x L(x) the cradle takes
USBC_PORT_Z       = 39                  # centre height of the USB-C opening (right wall)
RISER_R_Y         = -20                 # vertical cable risers on the side walls
RISER_L_Y         = -21
SD30              = dict(size=(45, 20), holes=(39, 14), at=(0, 8), boss=3.0)

# Front panel controls (global Z)
BTN_Z, BTN_X      = 34, 25
LED_Z, LED_X      = 34, [-27, -14, -1]
BADGE_Z           = 50
SWITCH_Z          = 35
FAN_AT            = (0, 12)
HANDLE_Y          = -27
# ============================================================================

H = SIZE / 2
def box(x, y, z, at=(0, 0, 0)): return cq.Workplane('XY').box(x, y, z, centered=(True, True, False)).translate(at)
def cyl(r, h, at=(0, 0, 0)):    return cq.Workplane('XY').circle(r).extrude(h).translate(at)
def ycyl(x, z, r, y, L=10):     return cq.Workplane('XZ').center(x, z).circle(r).extrude(L / 2, both=True).translate((0, y, 0))
def xcyl(y, z, r, x, L=10):     return cq.Workplane('YZ').center(y, z).circle(r).extrude(L / 2, both=True).translate((x, 0, 0))
def octpanel(w, h, d, y, z, c=5):
    a, b = w / 2, h / 2
    pts = [(-a+c, -b), (a-c, -b), (a, -b+c), (a, b-c), (a-c, b), (-a+c, b), (-a, b-c), (-a, -b+c)]
    return cq.Workplane('XZ').polyline(pts).close().extrude(d).translate((0, y, z))
def keep_largest(w):
    return cq.Workplane('XY').newObject([max(w.solids().vals(), key=lambda s: s.Volume())])

# ---------------------------------------------------------------- corner shoe
# Identical to the printed 05+06 pair (armor + orange insert), used as a seat cutter.
shoe = box(18, 18, 14, (43.5, 43.5, 0)).edges('|Z').chamfer(3)
shoe = shoe.cut(box(17, 17, 16, (39, 39, -1))).union(cyl(4.5, 14, (45.5, 45.5, 0)))
SHOE_Z = [0, BODY_H - 6]                # bottom shoes / top shoes (as assembled before)
def shoes(z):
    return [shoe.rotate((0, 0, 0), (0, 0, 1), a).translate((0, 0, z)) for a in (0, 90, 180, 270)]

# =================================================================== A_BODY ==
body = box(SIZE, SIZE, BODY_H).edges('|Z').chamfer(4)
body = body.cut(box(SIZE - 2*WALL, SIZE - 2*WALL, BODY_H, (0, 0, FLOOR)))
for sx in (-1, 1):
    for sy in (-1, 1):  # corner columns carry the lid screws
        body = body.union(box(11, 11, BODY_H - FLOOR, (sx*42, sy*42, FLOOR)))
        body = body.cut(cyl(1.3, 12, (sx*42, sy*42, BODY_H - 12)))

# front fascia (raised octagon + recessed field), controls moved up above the front cell
body = body.union(octpanel(83, 47, 2.5, -H, 34))
body = body.cut(ycyl(BTN_X, BTN_Z, 5.2, -H))
for x in LED_X: body = body.cut(ycyl(x, LED_Z, 1.8, -H))
brand = cq.Workplane('XZ').center(-8, 44).text('MANTIS', 10, .8, font='Arial', kind='bold').translate((0, -H - 2.5, 0))
body = body.union(brand)
for x, t in zip(LED_X, ('PWR', 'BLE', 'CHG')):
    body = body.union(cq.Workplane('XZ').center(x, LED_Z - 4.4).text(t, 3, .6, font='Arial').translate((0, -H - 2.5, 0)))
badge = cq.Workplane('XZ').text('V3', 8, 1.3, font='Arial', kind='bold')
badge = badge.union(cq.Workplane('XZ').center(0, -2.5).rect(12, 1.5).extrude(.6).translate((0, .1, 0)))
body = body.cut(badge.translate((BTN_X, -H - 1.2, BADGE_Z)))

# left: grille opening + 4 pilots for printed grille 07 (holes +-19, z 17/55)
body = body.cut(box(8, 35, 35, (-H, 0, 18)))
for y in (-19, 19):
    for z in (17, 55): body = body.cut(xcyl(y, z, .95, -H))

# right: recessed USB field, port, cover pilots (printed cover 10, +-15)
body = body.union(box(2.5, 76, 45, (H, 0, 12)).edges('|X').chamfer(3))
body = body.cut(box(10, 55, 31, (H + 1.5, 0, 19))).union(box(2, 55, 31, (H - .5, 0, 19)))
body = body.cut(box(10, 10, 4.6, (H, 0, USBC_PORT_Z - 2.3)).edges('|X').fillet(1.5))   # USB-C receptacle 9x3.3
for y in (-15, 15): body = body.cut(xcyl(y, 24, 1.3, H))

# back: louvers + toggle switch
body = body.union(octpanel(83, 47, 2.5, -H, 34).rotate((0, 0, 0), (0, 0, 1), 180))
for x in (-21, 21):
    for z in (19, 25, 31, 37, 43): body = body.cut(box(17, 9, 2.5, (x, H, z)))
body = body.cut(ycyl(0, SWITCH_Z, 3.4, H))

# tray shoulders with 45 deg gussets (no support needed)
for x, y in SHOULDERS:
    s = 1 if x > 0 else -1
    body = body.union(box(14, 10, 3, (x, y, TRAY_Z - 3)))
    g = cq.Workplane('XZ').polyline([(38.5, TRAY_Z - 3), (H - WALL + .5, TRAY_Z - 3), (H - WALL + .5, TRAY_Z - 11)]).close() \
          .extrude(5, both=True).translate((0, y, 0))
    body = body.union(g if s > 0 else g.mirror('YZ'))
    body = body.cut(cyl(1.25, 8, (x, y, TRAY_Z - 7)))

# ---- floor: TEC tiles (pocket from below + cold-side window to the inside)
tec_pocket = TEC_T - TEC_PROTRUDE
for x, y in TEC_POS:
    body = body.cut(box(TEC_SIZE + TEC_CLEAR, TEC_SIZE + TEC_CLEAR, tec_pocket, (x, y, -.01)))
    body = body.cut(box(TEC_SIZE - 1.4, TEC_SIZE - 1.4, FLOOR + 2, (x, y, -1)))

# ---- floor: magnets + cap screw pilots
for x, y in MAG_POS:
    body = body.cut(cyl(MAG_D / 2, MAG_H, (x, y, -.01)))
    for dx in (-MAG_CAP_SCREW_DX, MAG_CAP_SCREW_DX): body = body.cut(cyl(.95, 4, (x + dx, y, -.01)))

# ---- floor: MLX90614 looking down. PCB pocket from inside, can bore, 90 deg cone
mx, my = MLX_POS
pcb_z = MLX_CAN_H + 1.5                     # can tip ends 1.5 mm above the bottom face
body = body.cut(box(MLX_PCB[0] + .6, MLX_PCB[1] + .6, FLOOR, (mx, my, pcb_z)))
body = body.cut(cyl(MLX_CAN_D / 2 + .3, pcb_z, (mx, my, .5)))
r_tip = MLX_CAN_D / 2 + .3; r_out = r_tip + 1.5 * math.tan(math.radians(MLX_FOV / 2))
cone = cq.Solid.makeCone(r_out, r_tip, 1.5, cq.Vector(mx, my, -.01))
body = body.cut(cq.Workplane('XY').add(cone))
for sy in (-1, 1):                          # M2 self-tap slots for the board holes
    body = body.cut(box(2.0, 3.0, 4, (mx + MLX_HOLE_DX, my + sy * MLX_HOLE_DY, pcb_z - 4)).edges('|Z').fillet(.9))
body = body.cut(box(4, 8, 6, (mx + MLX_PCB[0] / 2 + 2, my, FLOOR - 1)))   # header / wire relief

# ---- 18650 saddles (zip-tie slots through each saddle)
cz = FLOOR + CELL_LIFT + CELL_D / 2
for y in CELL_Y:
    for x in CELL_SADDLE_X:
        sad = box(6, CELL_D + 4, cz - FLOOR, (x, y, FLOOR))
        sad = sad.cut(xcyl(y, cz, CELL_D / 2 + .3, x, 8))
        sad = sad.cut(box(8, 3.2, 1.8, (x, y - CELL_D / 2 - .2, FLOOR + 1.5)))
        body = body.union(sad)
    for x in (-CELL_L / 2 - 2.5, CELL_L / 2 + 2.5):    # end stops
        body = body.union(box(2.5, 10, 6, (x, y, FLOOR)))

# ---- corner armor seats + armor screw pilots (printed 05/06 unchanged)
for z in SHOE_Z:
    for s in shoes(z): body = body.cut(s)
for sx in (-45.5, 45.5):
    for sy in (-45.5, 45.5):
        body = body.cut(cyl(1.15, 20, (sx, sy, -1))).cut(cyl(1.15, 16, (sx, sy, BODY_H - 15)))
# ---- USB-C charge input: cradle shelf behind the right-wall port (45 deg gusset)
uw, ul = USBC_BOARD; xi = H - WALL - .5
shelf_z = USBC_PORT_Z - 3.3                  # board top face ~1.6 below port centre
body = body.union(box(ul + 2, uw + 4, 2, (xi - ul / 2 - 1, 0, shelf_z - 2)))
g = cq.Workplane('XZ').polyline([(xi - ul - 2, shelf_z - 2), (xi, shelf_z - 2), (xi, shelf_z - 2 - ul - 2)]).close().extrude(2, both=True)
for y in (-uw / 2 - 1, uw / 2 + 1): body = body.union(g.translate((0, y, 0)))
for y in (-uw / 2 - 1, uw / 2 + 1): body = body.union(box(ul + 2, 2, 3, (xi - ul / 2 - 1, y, shelf_z)))
body = body.cut(box(3, uw + 8, 2.4, (xi - ul + 3, 0, shelf_z - 2.2)))      # zip-tie slot across the board

# ================================================== CABLE MANAGEMENT (body) ==
# Harness map:
#   TEC x2 leads -> up through cold windows -> tie bars -> SD30 VIN (under tray)
#   SD30 BAT    -> tie bars -> both 18650 (front + rear)
#   cells -> rear toggle -> 5V board (under tray, front-right) -> Nano VIN
#   MLX 4 wires -> floor trench -> RIGHT riser -> tray notch -> Nano I2C
#   LEDs/button -> LEFT riser -> tray notch -> Nano
def wall_clip(side, y, z, w=6):
    """Open-top U hook on a side wall, 45 deg underside = no support."""
    prof = [(0, -7), (7, 0), (7, 6), (5.5, 6), (5.5, 1.5), (0, 1.5)]
    c = cq.Workplane('XZ').polyline(prof).close().extrude(w / 2, both=True)
    x0 = H - WALL + .3
    c = c.mirror('YZ').translate((x0, 0, 0)) if side > 0 else c.translate((-x0, 0, 0))
    return c.translate((0, y, z))
def tie_bar(x, y, rot=0):
    """Zip-tie anchor: 8x6x4 block with a 4.2 x 2 tunnel (short bridge)."""
    t = box(8, 6, 4).edges('|Z').chamfer(1).cut(box(10, 4.2, 2, (0, 0, 1)))
    return t.rotate((0, 0, 0), (0, 0, 1), rot).translate((x, y, FLOOR))
for z in (12, 22):  body = body.union(wall_clip(+1, RISER_R_Y, z))
for z in (14, 24, 33): body = body.union(wall_clip(-1, RISER_L_Y, z))
# MLX trench in the floor top -> right riser
body = body.cut(box(H - WALL - (mx + MLX_PCB[0] / 2) + 1, 5, 2.2, ((mx + MLX_PCB[0] / 2 + H - WALL) / 2, my, FLOOR - 2.2)))
for x, y, r in [(-21, -12, 0), (21, -12, 0), (-30, 33, 90), (30, 33, 90), (-30, -21.5, 0), (30, -21.5, 0)]:
    body = body.union(tie_bar(x, y, r))

body = keep_largest(body)

# =================================================================== B_TRAY ==
tw, td = TRAY_SIZE
tray = box(tw, td, TRAY_T).edges('|Z').chamfer(3)
for x, y in SHOULDERS: tray = tray.cut(cyl(1.7, 6, (x, y, -1)))
cx, cy = NANO_CARRIER_AT
for x, y in [(-22, -7), (-22, 7), (21, -7), (21, 7)]: tray = tray.cut(cyl(1.7, 6, (cx + x, cy + y, -1)))
tray = tray.cut(box(30, 14, 6, (FAN_AT[0], 25, -1)).edges('|Z').fillet(3))       # fan intake
for x in (-30, 30): tray = tray.cut(box(10, 22, 6, (x, 22, -1)).edges('|Z').fillet(2))  # wire / air
tray = tray.cut(box(12, 5, 6, (cx, cy, -1)))                                      # Nano wires
sx_, sy_ = SD30['at']; hx, hy = SD30['holes'][0] / 2, SD30['holes'][1] / 2
for dx in (-hx, hx):                    # SD30CRMA hangs under the tray (bosses printed up)
    for dy in (-hy, hy):
        tray = tray.union(cyl(SD30['boss'], 3, (sx_ + dx, sy_ + dy, TRAY_T)))
        tray = tray.cut(cyl(1.15, 8, (sx_ + dx, sy_ + dy, -1)))
tray = tray.cut(box(8, 4, 6, (sx_ + 26, sy_, -1)))                                # SD30 wires
# riser notches (rounded, no sharp edge on insulation) + top-side tie slots
for x, y in [(tw / 2 - 2, RISER_R_Y), (-tw / 2 + 2, RISER_L_Y)]:
    tray = tray.cut(box(7, 9, 8, (x, y, -1)).edges('|Z').fillet(2))
for x, y in [(cx - 6, cy + 14), (cx + 6, cy + 14), (cx - 28, cy - 4), (cx - 28, cy + 6)]:
    tray = tray.cut(box(3, 5, 6, (x, y, -1)))
for x in (-12, 12):  # fan lead tie point next to intake
    tray = tray.cut(box(5, 3, 6, (x, 33, -1)))
tray_out = tray.mirror('XY').translate((0, 0, TRAY_T))   # assembled: bosses down
# =================================================================== C_LID ===
lid = box(SIZE, SIZE, LID_H).edges('|Z').chamfer(4).edges('>Z').chamfer(1)
for sx in (-42, 42):
    for sy in (-42, 42): lid = lid.cut(cyl(1.7, 12, (sx, sy, -1))).cut(cyl(3.1, 3, (sx, sy, LID_H - 3)))
fx, fy = FAN_AT
lid = lid.cut(cyl(14, 12, (fx, fy, -1))).cut(box(37, 37, 1.8, (fx, fy, LID_H - 1.7)))
for dx in (-12, 12):
    for dy in (-12, 12): lid = lid.cut(cyl(1.65, 12, (fx + dx, fy + dy, -1)))
for x in (-33, 33):
    for y in (-2, 4, 10, 16, 22, 28): lid = lid.cut(box(10, 2.5, 12, (x, y, -1)))
# handle: 45-deg inner arch so it prints on the lid without support
outer = [(-38, 0), (-38, 11), (-29, 24), (29, 24), (38, 11), (38, 0)]
inner = [(29, 0), (29, 4), (17, 16), (-17, 16), (-29, 4), (-29, 0)]
handle = cq.Workplane('XZ').polyline(outer + inner).close().extrude(6, both=True)
handle = handle.edges('|Y').fillet(1.5)
for x in (-16, -8, 0, 8, 16): handle = handle.cut(box(2, 14, 1.2, (x, 0, 22.8)))
lid = lid.union(handle.translate((0, HANDLE_Y, LID_H - .01)))
for z in SHOE_Z:
    for s in shoes(z): lid = lid.cut(s.translate((0, 0, -BODY_H)))
for sx in (-45.5, 45.5):
    for sy in (-45.5, 45.5): lid = lid.cut(cyl(1.4, 12, (sx, sy, -1)))
lid = keep_largest(lid)

# ================================================================== EXPORT ===
parts = {'A_BODY': body, 'B_TRAY': tray, 'C_LID': lid}
report = {}
for name, p in parts.items():
    v = p.val(); assert v.isValid(), name
    cq.exporters.export(p, str(OUT / f'{name}.stl'), tolerance=.05, angularTolerance=.1)
    bb = v.BoundingBox()
    report[name] = dict(size_mm=[round(bb.xlen, 2), round(bb.ylen, 2), round(bb.zlen, 2)], volume_cm3=round(v.Volume() / 1000, 1))

# interference checks (assembled)
lid_g = lid.translate((0, 0, BODY_H)); tray_g = tray_out.translate((0, 0, TRAY_Z))
checks = {}
for n, a, b in [('body_lid', body, lid_g), ('body_tray', body, tray_g), ('tray_lid', tray_g, lid_g)]:
    checks[n] = round(sum(s.Volume() for s in a.intersect(b).solids().vals()), 4)
report['interference_mm3'] = checks
(OUT / 'report.json').write_text(json.dumps(report, indent=2))
cq.exporters.export(tray_g, str(OUT / '_tray_assembled.stl'))
cq.exporters.export(lid_g, str(OUT / '_lid_assembled.stl'))
print(json.dumps(report, indent=2))
