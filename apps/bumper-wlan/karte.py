"""The robot's Wi-Fi map (getMapInfo type "st"), decoded into the rectangles of three levels.

What the robot sends (ecovacs-deebot.js library/mapTemplate.js and managers/mapManager.js handleMapImage):
onMapInfo messages, each one piece of one compressed string (index 0 … totalCount-1, joined in order), the raster's
place (startX, startY, width, height) in a grid of totalWidth × totalHeight map pixels of `pixel` mm. The string is
base64 of LZMA with a 9-byte header (5 bytes properties, 4 bytes size); LZMA's own header has 8 bytes of size, so
four zero bytes go after byte 9. Newer robots send zstd instead (magic 28 b5 2f fd): Python 3.13 cannot read it,
and this says so. One byte per pixel: the outer loop is x (width), the inner y (height).

The values (ecovacs-deebot.js resolvePixel and MAP_COLORS): 0 nothing, 1 floor, 2 wall, 3 carpet, 4 „wifi not
covered“, 11–20 the strongest signal (wifi_1) up to above 50 the weakest (wifi_5). Not measured on this robot:
which values a T9 sends is the first thing its log says.

The frame is deebot-client's (src/map/mod.rs, background_image.rs): Home Assistant's map picture of the robot has
the viewBox (min_x − 400, min_y − 400, w, h) of its 800 × 800 grid, y flipped. A rectangle here is in that frame,
so Homes lays it over HA's picture with HA's own viewBox."""
import base64
import lzma

ZSTD = b"\x28\xb5\x2f\xfd"
STUFEN = ("gut", "mittel", "schwach")
MAP_PIXEL_MM = 50            # deebot-client's PIXEL_WIDTH: one unit of HA's picture


class Unlesbar(Exception):
    """the robot's map could not be read; the sentence says why"""


def stufe(wert: int) -> str | None:
    """the level of one pixel's value: gut (wifi_1, wifi_2), mittel (wifi_3), schwach (wifi_4, wifi_5); none for
    floor, wall, carpet, not covered and what is unknown"""
    if 10 < wert <= 30:
        return "gut"
    if 30 < wert <= 40:
        return "mittel"
    if wert > 40:
        return "schwach"
    return None


def entpacken(wert: str) -> bytes:
    """the pixels of the joined pieces"""
    try:
        roh = base64.b64decode(wert, validate=False)
    except ValueError as e:
        raise Unlesbar(f"kein base64: {e}") from e
    if roh[:4] == ZSTD:
        raise Unlesbar("zstd: dieser Roboter packt seine Karte anders, als das Programm lesen kann")
    if len(roh) < 9:
        raise Unlesbar(f"zu kurz: {len(roh)} Bytes")
    d = lzma.LZMADecompressor(format=lzma.FORMAT_ALONE)
    try:
        return d.decompress(roh[:9] + b"\0\0\0\0" + roh[9:])
    except lzma.LZMAError as e:
        raise Unlesbar(f"LZMA: {e}") from e


def laeufe(spalte: bytes) -> set[tuple[str, int, int]]:
    """one column's runs of one level: (level, first y, last y)"""
    out, y = set(), 0
    while y < len(spalte):
        k, y1 = stufe(spalte[y]), y
        while y1 + 1 < len(spalte) and stufe(spalte[y1 + 1]) == k:
            y1 += 1
        if k:
            out.add((k, y, y1))
        y = y1 + 1
    return out


def rechtecke(pixel: bytes, start_x: int, start_y: int, breite: int, hoehe: int, gesamt_b: int, gesamt_h: int,
              mm: int) -> dict[str, list[list[float]]]:
    """each level's rectangles [x, y, w, h] in HA's frame: runs of one level along y, then the same run in the next
    column joined; at mm ≠ 50 scaled around the grid's middle"""
    s = (mm or MAP_PIXEL_MM) / MAP_PIXEL_MM
    offen: dict[tuple[str, int, int], list[float]] = {}   # (level, y0, y1) → the rectangle still growing in x
    fertig: dict[str, list[list[float]]] = {k: [] for k in STUFEN}
    for gx in range(breite):
        jetzt = laeufe(pixel[gx * hoehe:(gx + 1) * hoehe])
        for key in [k for k in offen if k not in jetzt]:
            fertig[key[0]].append(offen.pop(key))
        for key in jetzt:
            if key in offen:
                offen[key][2] += s
                continue
            k, y0, y1 = key
            x = start_x + gx - gesamt_b // 2
            oben = gesamt_h - 1 - (start_y + y1) - gesamt_h // 2   # y flipped: the run's last row is its top
            offen[key] = [x * s, oben * s, s, (y1 - y0 + 1) * s]
    for key, r in offen.items():
        fertig[key[0]].append(r)
    for k in STUFEN:
        fertig[k].sort()
    return fertig


class Stuecke:
    """the pieces of one getMapInfo answer, until all are there"""

    def __init__(self, kopf: dict):
        self.kopf = kopf
        self.teile: dict[int, str] = {}

    def dazu(self, daten: dict) -> bool:
        """one piece; True when the last one arrived"""
        self.teile[int(daten.get("index", 0))] = str(daten.get("value") or daten.get("pieceValue") or "")
        return len(self.teile) >= max(1, int(self.kopf.get("totalCount") or 1))

    def ebene(self) -> dict:
        k = self.kopf
        try:
            b, h = int(k["width"]), int(k["height"])
            werte = dict(start_x=int(k.get("startX", 0)), start_y=int(k.get("startY", 0)), breite=b, hoehe=h,
                         gesamt_b=int(k.get("totalWidth") or b), gesamt_h=int(k.get("totalHeight") or h),
                         mm=int(k.get("pixel") or MAP_PIXEL_MM))
        except (KeyError, TypeError, ValueError) as e:
            raise Unlesbar(f"Kopf ohne {e}") from e
        pixel = entpacken("".join(self.teile[i] for i in sorted(self.teile)))
        if len(pixel) < b * h:
            raise Unlesbar(f"{len(pixel)} Pixel statt {b * h}")
        zaehl = {k2: 0 for k2 in STUFEN}
        for p in pixel[:b * h]:
            if (s := stufe(p)) is not None:
                zaehl[s] += 1
        return {"stufen": rechtecke(pixel[:b * h], **werte), "pixel": zaehl, "werte": sorted(set(pixel[:b * h]))}
