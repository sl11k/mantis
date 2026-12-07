"""Mock-ups of the real components, in assembled (global) coordinates, for renders only."""
from pathlib import Path
import cadquery as cq
O = Path(__file__).parent / 'mock'; O.mkdir(exist_ok=True)
def box(x, y, z, at=(0, 0, 0)): return cq.Workplane('XY').box(x, y, z, centered=(True, True, False)).translate(at)
def cyl(r, h, at=(0, 0, 0)): return cq.Workplane('XY').circle(r).extrude(h).translate(at)
def rod(p, q, r):
    p, q = cq.Vector(*p), cq.Vector(*q); d = q - p
    return cq.Workplane('XY').add(cq.Solid.makeCylinder(r, d.Length, p, d.normalized()))
def wire(pts, r=.75):
    w = rod(pts[0], pts[1], r)
    for a, b in zip(pts[1:], pts[2:]): w = w.union(rod(a, b, r)).union(cq.Workplane('XY').add(cq.Solid.makeSphere(r, cq.Vector(*a))))
    return w
M = {}
# TEC tiles: ceramic, 1.5 mm proud of the base
M['tec'] = box(40, 40, 3.8, (-21, 10, -1.5)).union(box(40, 40, 3.8, (21, 10, -1.5)))
# 18650 x2
cells = None
for y in (-33.5, 36.5):
    c = cq.Workplane('YZ').center(y, 17.8).circle(9.3).extrude(35, both=True)
    cells = c if cells is None else cells.union(c)
M['cell'] = cells
M['cellcap'] = cq.Workplane('YZ').center(-33.5, 17.8).circle(9.35).extrude(1).translate((34, 0, 0)).union(
               cq.Workplane('YZ').center(36.5, 17.8).circle(9.35).extrude(1).translate((34, 0, 0)))
# GY-906: PCB in floor pocket, can pointing down
M['pcb_blue'] = box(16.5, 11.5, 1.6, (0, -18, 6))
M['metal'] = cyl(4.6, 4.5, (0, -18, 1.5))
for i in range(4): M['metal'] = M['metal'].union(box(.6, .6, 7, (6.9, -18 - 3.81 + i * 2.54, 7.6)))
# SD30CRMA hanging under the tray, components down
M['pcb_black'] = box(45, 20, 1.6, (0, 8, 36.4)).union(box(10, 10, 6, (-8, 8, 30.4))).union(box(8, 6, 3, (12, 8, 33.4)))
M['terminal'] = box(7, 8, 9, (-19, 8, 27.4)).union(box(7, 8, 9, (19, 8, 27.4)))
# USB-C charge-input breakout on its cradle behind the right-wall port
M['pcb_usbc'] = box(14, 16, 1.6, (39, 0, 35.7))
M['metal'] = M['metal'].union(box(7.5, 9, 3.2, (45, 0, 37.3)))
# Nano 33 BLE Sense on carrier + spacers
M['pcb_nano'] = box(45, 18, 1.6, (-20, -15, 49.2))
M['metal'] = M['metal'].union(box(10, 15, 2.2, (-30, -15, 50.8))).union(box(5, 7.5, 2.8, (-41, -15, 50.8)))
# fan under lid
M['fan'] = box(30, 30, 10, (0, 12, 52)).cut(cyl(14, 12, (0, 12, 51))).union(cyl(6, 10, (0, 12, 52)))
for a in range(7):
    M['fan'] = M['fan'].union(box(12, 2, 8, (6, 12, 53)).rotate((0, 12, 0), (0, 12, 1), a * 51.4 + 10))
# rear toggle, front button, LEDs
M['switch'] = box(8, 10, 13, (0, 41.5, 28.5)).union(cq.Workplane('XZ').center(0, 35).circle(3).extrude(-6).translate((0, 46.5, 0)))
M['lever'] = cq.Workplane('XZ').center(0, 35).circle(1.2).extrude(-9).translate((0, 52, 0))
M['button'] = cq.Workplane('XZ').center(25, 34).circle(6).extrude(12).translate((0, -34.5, 0))
M['btncap'] = cq.Workplane('XZ').center(25, 34).circle(4.6).extrude(2.6).translate((0, -51, 0))
M['led_r'] = cq.Workplane('XZ').center(-27, 34).circle(1.5).extrude(6.5).translate((0, -46.5, 0))
M['led_b'] = cq.Workplane('XZ').center(-14, 34).circle(1.5).extrude(6.5).translate((0, -46.5, 0))
M['led_g'] = cq.Workplane('XZ').center(-1, 34).circle(1.5).extrude(6.5).translate((0, -46.5, 0))
# harness (red = power, black = gnd, yellow = I2C/signal)
M['w_red'] = wire([(-21, -9, 3), (-21, -12, 8), (-12, -6, 20), (-19, 8, 27)]).union(
             wire([(21, -9, 3), (21, -12, 8), (24, -6, 20), (19, 8, 27)])).union(
             wire([(19, 4, 30), (30, -18, 12), (34, -30, 12)])).union(
             wire([(19, 12, 30), (30, 33, 12), (34, 36.5, 14)])).union(
             wire([(34, 30, 20), (6, 40, 28), (0, 41.5, 30)])).union(
             wire([(-3, 41.5, 30), (-10, 20, 34), (5, -14, 34)]))
M['w_ylw'] = wire([(7, -18, 9), (12, -18, 5.8), (43, -18, 5.8), (43.5, -20, 12), (43.5, -20, 38), (43, -20, 46), (5, -10, 52)], .6).union(
             wire([(-27, -45, 34), (-43.5, -21, 30), (-43.5, -21, 14), (-43.5, -21, 46), (-38, -15, 52)], .6))
M['w_blk'] = wire([(-14, -45, 33), (-43, -22, 28), (-43, -22, 44), (-36, -10, 52)], .6).union(
             wire([(-8, 10, 61), (-12, 33, 46), (-14, 20, 40), (-30, -6, 52)], .6))
M['w_red'] = M['w_red'].union(wire([(33, 2, 37), (20, 6, 30), (-19, 8, 27)]))
for k, v in M.items(): cq.exporters.export(v, str(O / f'{k}.stl'), tolerance=.08)
print(list(M))
