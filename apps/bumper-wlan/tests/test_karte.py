"""karte.py: the robot's pieces decoded into rectangles in Home Assistant's frame. The pieces are made here as
ecovacs-deebot.js describes them (LZMA with a 9-byte header, base64); a real T9 answer is not known yet."""
import base64
import lzma
import struct
import unittest

import karte


def ecovacs(pixel: bytes) -> str:
    """the robot's packing: LZMA's header with 4 bytes of size instead of 8"""
    a = lzma.compress(pixel, format=lzma.FORMAT_ALONE)
    return base64.b64encode(a[:5] + struct.pack("<I", len(pixel)) + a[13:]).decode()


class Stufen(unittest.TestCase):
    def test_the_levels_of_the_values(self):  # Ablauf A-23
        self.assertEqual([karte.stufe(v) for v in (0, 1, 2, 3, 4, 7, 11, 30, 31, 40, 41, 55, 255)],
                         [None, None, None, None, None, None, "gut", "gut", "mittel", "mittel", "schwach", "schwach", "schwach"])


class Entpacken(unittest.TestCase):
    def test_the_header_is_mended(self):
        raw = bytes(range(60)) * 7
        self.assertEqual(karte.entpacken(ecovacs(raw)), raw)

    def test_zstd_is_said_not_guessed(self):
        with self.assertRaisesRegex(karte.Unlesbar, "zstd"):
            karte.entpacken(base64.b64encode(karte.ZSTD + b"\0" * 20).decode())

    def test_garbage_is_unreadable(self):
        with self.assertRaises(karte.Unlesbar):
            karte.entpacken(base64.b64encode(b"\x5d\0\0\x80\0" + b"\x01" * 30).decode())
        with self.assertRaises(karte.Unlesbar):
            karte.entpacken("")


class Rechtecke(unittest.TestCase):
    def test_runs_join_across_columns_in_has_frame(self):
        # a 4 × 3 raster (x outer, y inner) at (400, 400) in an 800 × 800 grid: columns 0 and 1 good in y 0–1,
        # column 2 weak in y 2, column 3 floor only
        spalten = [[15, 15, 1], [15, 15, 1], [1, 1, 45], [1, 1, 1]]
        pixel = bytes(v for s in spalten for v in s)
        r = karte.rechtecke(pixel, 400, 400, 4, 3, 800, 800, 50)
        # x = 400 + gx − 400; the run y 0–1 has its top at 800 − 1 − (400 + 1) − 400 = −2
        self.assertEqual(r["gut"], [[0, -2, 2, 2]])
        self.assertEqual(r["schwach"], [[2, -3, 1, 1]])
        self.assertEqual(r["mittel"], [])

    def test_another_pixel_size_scales(self):
        r = karte.rechtecke(bytes([15]), 400, 399, 1, 1, 800, 800, 100)
        self.assertEqual(r["gut"], [[0, 0, 2, 2]])


class Stuecke(unittest.TestCase):
    def kopf(self, wert, **mehr):
        return {"mid": "7", "type": "st", "totalWidth": 800, "totalHeight": 800, "pixel": 50, "startX": 400,
                "startY": 400, "width": 2, "height": 2, "crc": "99", "totalCount": 1, "index": 0, "value": wert} | mehr

    def test_pieces_join_in_order(self):
        wert = ecovacs(bytes([15, 35, 45, 4]))
        teil1 = self.kopf(wert[:10], totalCount=2, index=0)
        teil2 = self.kopf(wert[10:], totalCount=2, index=1)
        s = karte.Stuecke(teil2)
        self.assertFalse(s.dazu(teil2))
        self.assertTrue(s.dazu(teil1))
        e = s.ebene()
        self.assertEqual(e["pixel"], {"gut": 1, "mittel": 1, "schwach": 1})
        self.assertEqual(e["werte"], [4, 15, 35, 45])

    def test_too_few_pixels_are_unreadable(self):
        s = karte.Stuecke(self.kopf(ecovacs(bytes([15]))))
        s.dazu(s.kopf)
        with self.assertRaisesRegex(karte.Unlesbar, "1 Pixel statt 4"):
            s.ebene()

    def test_a_head_without_its_size_is_unreadable(self):
        k = self.kopf(ecovacs(bytes([15] * 4)))
        del k["width"]
        s = karte.Stuecke(k)
        s.dazu(k)
        with self.assertRaisesRegex(karte.Unlesbar, "Kopf ohne"):
            s.ebene()
