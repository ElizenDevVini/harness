#!/usr/bin/env python3
"""Chroma-key a bright green background to alpha.

Usage: key.py in.png out.png [--paper] [--keep-from X,Y]
Every saturated bright green pixel becomes transparent, including enclosed
holes. --paper also removes near-white paper connected to the image border
(for generations where the key color only covers part of the canvas).
--keep-from keeps only the opaque region connected to that pixel, which drops
stray fringe fragments. The alpha edge is eroded by one pixel and despilled.
Assumes the subject itself has no bright saturated green."""
import sys
from PIL import Image, ImageChops, ImageDraw, ImageFilter

# Pillow HSV hue runs 0..255, so pure green (120 degrees) is 85.
KEY_HUE, HUE_TOL, MIN_SAT, MIN_VAL = 85, 12, 150, 150
PAPER_MAX_SAT, PAPER_MIN_VAL = 45, 200


def threshold(band, test):
    return band.point(lambda p: 255 if test(p) else 0)


def green_mask(hue, sat, val):
    hue_ok = threshold(hue, lambda p: abs(p - KEY_HUE) <= HUE_TOL)
    sat_ok = threshold(sat, lambda p: p >= MIN_SAT)
    val_ok = threshold(val, lambda p: p >= MIN_VAL)
    return ImageChops.multiply(ImageChops.multiply(hue_ok, sat_ok), val_ok)


def border_connected(mask):
    """Return the part of a 0/255 mask reachable from the image border."""
    filled = mask.copy()
    w, h = mask.size
    edges = [(x, y) for y in (0, h - 1) for x in range(w)] + [(x, y) for x in (0, w - 1) for y in range(h)]
    for xy in edges:
        if filled.getpixel(xy) == 255:
            ImageDraw.floodfill(filled, xy, 128)
    return threshold(filled, lambda p: p == 128)


def paper_mask(sat, val, green):
    paper = ImageChops.multiply(
        threshold(sat, lambda p: p <= PAPER_MAX_SAT), threshold(val, lambda p: p >= PAPER_MIN_VAL))
    paper = ImageChops.subtract(paper, green)
    return border_connected(paper)


def component_at(alpha, xy):
    filled = alpha.copy()
    if filled.getpixel(xy) != 255:
        sys.exit(f"--keep-from {xy} is transparent; pick a pixel on the subject")
    ImageDraw.floodfill(filled, xy, 128)
    return threshold(filled, lambda p: p == 128)


def despill(img, edge):
    r, g, b, a = img.split()
    clamped = ImageChops.darker(g, ImageChops.lighter(r, b))
    return Image.merge("RGBA", (r, Image.composite(clamped, g, edge), b, a))


def main():
    args = sys.argv[1:]
    src, dst = args[0], args[1]
    img = Image.open(src).convert("RGBA")
    hue, sat, val = img.convert("HSV").split()
    green = green_mask(hue, sat, val)
    remove = ImageChops.lighter(green, paper_mask(sat, val, green)) if "--paper" in args else green
    alpha = ImageChops.invert(remove).filter(ImageFilter.MinFilter(3))
    if "--keep-from" in args:
        x, y = (int(n) for n in args[args.index("--keep-from") + 1].split(","))
        alpha = component_at(alpha, (x, y))
    edge = ImageChops.subtract(alpha, alpha.filter(ImageFilter.MinFilter(5)))
    img.putalpha(alpha)
    despill(img, edge).save(dst)
    print(f"{dst}: {alpha.histogram()[255]} of {img.width * img.height} pixels kept")


if __name__ == "__main__":
    main()
