#!/usr/bin/env python3
"""Erzeugt die Extension-Icons (Timer-Ring auf ruhigem Teal) ohne externe Abhängigkeiten.

Aufruf:  python3 tools/make_icons.py
"""
import math
import struct
import zlib
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "icons"
BG = (47, 111, 106)  # #2f6f6a
FG = (255, 255, 255)
SS = 4  # Supersampling für weiche Kanten


def png(path, w, h, rgba):
    raw = b"".join(b"\x00" + bytes(rgba[y * w * 4:(y + 1) * w * 4]) for y in range(h))

    def chunk(tag, data):
        c = tag + data
        return struct.pack(">I", len(data)) + c + struct.pack(">I", zlib.crc32(c) & 0xFFFFFFFF)

    data = (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0))
        + chunk(b"IDAT", zlib.compress(raw, 9))
        + chunk(b"IEND", b"")
    )
    path.write_bytes(data)


def sample(x, y):
    """x, y in [0,1]. Liefert (rgb, alpha) für einen Punkt."""
    # abgerundetes Quadrat
    r = 0.22
    cx, cy = min(max(x, r), 1 - r), min(max(y, r), 1 - r)
    if (x - cx) ** 2 + (y - cy) ** 2 > r * r:
        return None
    dx, dy = x - 0.5, y - 0.5
    d = math.hypot(dx, dy)
    # Winkel ab 12 Uhr im Uhrzeigersinn, 0..1
    ang = (math.atan2(dx, -dy) / (2 * math.pi)) % 1.0
    ring = 0.255 <= d <= 0.335
    # Ring zu 3/4 gefüllt = verbleibendes Budget
    if ring and ang <= 0.75:
        return FG
    if ring:
        return tuple(int(b + (f - b) * 0.28) for b, f in zip(BG, FG))
    # Mittelpunkt
    if d <= 0.07:
        return FG
    return BG


def render(size):
    n = size * SS
    px = bytearray(size * size * 4)
    for y in range(size):
        for x in range(size):
            acc = [0, 0, 0]
            hits = 0
            for sy in range(SS):
                for sx in range(SS):
                    c = sample((x * SS + sx + 0.5) / n, (y * SS + sy + 0.5) / n)
                    if c:
                        hits += 1
                        for i in range(3):
                            acc[i] += c[i]
            i = (y * size + x) * 4
            if hits:
                px[i:i + 3] = bytes(int(a / hits) for a in acc)
                px[i + 3] = int(255 * hits / (SS * SS))
    return px


if __name__ == "__main__":
    OUT.mkdir(exist_ok=True)
    for s in (16, 32, 48, 128):
        png(OUT / f"icon{s}.png", s, s, render(s))
        print(f"icons/icon{s}.png")
