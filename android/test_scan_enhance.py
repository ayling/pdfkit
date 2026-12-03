#!/usr/bin/env python3
"""Sanity-check scan enhance: dark/uneven paper becomes near-white."""
from pathlib import Path
import struct
import zlib

def write_png(path, w, h, rgb):
    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xffffffff)
    raw = b"".join(b"\x00" + rgb[y * w * 3:(y + 1) * w * 3] for y in range(h))
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b"")
    Path(path).write_bytes(png)

def enhance_bytes(rgb, w, h):
    n = w * h
    lum = [(rgb[i * 3] * 30 + rgb[i * 3 + 1] * 59 + rgb[i * 3 + 2] * 11) // 100 for i in range(n)]
    cell = max(32, min(96, min(w, h) // 16))
    sw, sh = max(8, w // cell), max(8, h // cell)
    small = []
    for sy in range(sh):
        y0, y1 = sy * h // sh, (sy + 1) * h // sh
        for sx in range(sw):
            x0, x1 = sx * w // sw, (sx + 1) * w // sw
            mx = 0
            for y in range(y0, max(y1, y0 + 1)):
                row = y * w
                for x in range(x0, max(x1, x0 + 1)):
                    mx = max(mx, lum[row + x])
            small.append(mx)
    # skip blur for this tiny synthetic test
    bg = []
    for y in range(h):
        fy = int((y + 0.5) * sh / h)
        fy = min(sh - 1, max(0, fy))
        for x in range(w):
            fx = int((x + 0.5) * sw / w)
            fx = min(sw - 1, max(0, fx))
            bg.append(small[fy * sw + fx])
    out = bytearray(len(rgb))
    for i in range(n):
        orig_l = lum[i]
        bgi = max(16, bg[i])
        norm = min(255, orig_l * 255 // bgi)
        if norm < 150:
            r, g, b = rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2]
        else:
            paper = min(1.0, max(0.0, (norm - 150) / 105))
            paper = 0.75 + 0.25 * paper
            r = min(255, rgb[i * 3] * 255 // bgi)
            g = min(255, rgb[i * 3 + 1] * 255 // bgi)
            b = min(255, rgb[i * 3 + 2] * 255 // bgi)
            r = min(255, int(r + (255 - r) * paper))
            g = min(255, int(g + (255 - g) * paper))
            b = min(255, int(b + (255 - b) * paper))
        out[i * 3:i * 3 + 3] = bytes((r, g, b))
    return bytes(out)

def main():
    w, h = 320, 240
    rgb = bytearray()
    for y in range(h):
        shade = 90 + y * 70 // h  # darker at top, like a shadow
        for x in range(w):
            if 88 <= y <= 98 and 40 <= x <= 280:
                rgb += bytes((28, 28, 28))  # text
            else:
                v = min(190, shade + x // 10)
                rgb += bytes((v, max(0, v - 8), max(0, v - 16)))  # yellowish paper
    before = bytes(rgb)
    after = enhance_bytes(before, w, h)
    def avg_paper(buf):
        s = n = 0
        for y in range(h):
            for x in range(w):
                if 88 <= y <= 98 and 40 <= x <= 280:
                    continue
                i = (y * w + x) * 3
                s += (buf[i] + buf[i + 1] + buf[i + 2]) / 3
                n += 1
        return s / n
    def avg_text(buf):
        s = n = 0
        for y in range(88, 99):
            for x in range(40, 281):
                i = (y * w + x) * 3
                s += (buf[i] + buf[i + 1] + buf[i + 2]) / 3
                n += 1
        return s / n
    pb, pa = avg_paper(before), avg_paper(after)
    tb, ta = avg_text(before), avg_text(after)
    print(f"paper {pb:.1f} -> {pa:.1f}")
    print(f"text  {tb:.1f} -> {ta:.1f}")
    if pa < 200:
        raise SystemExit("paper not white enough")
    if ta > 40:
        raise SystemExit("text got washed out")
    print("OK")

if __name__ == "__main__":
    main()
