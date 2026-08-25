#!/usr/bin/env python3
"""Turn a keyed 4x4 pose grid into a uniform sprite sheet.

Usage: slice.py sheet.png outdir [--grid 4x4] [--name character] [--max-cell 600]
The grid is detected from the alpha projections (runs of opaque columns and
rows), since image models never space cells exactly. Each cell is cropped to
its alpha bounding box, all crops are placed bottom-center into cells of one
uniform size, and the result is named {name}_f{count}_{w}x{h}_g{cols}x{rows}.png
so the client can parse the cell size."""
import os
import sys
from PIL import Image


def arg(args, flag, default):
    return args[args.index(flag) + 1] if flag in args else default


def bands(projection, expected, min_gap=12):
    """Runs of opaque columns or rows; gaps narrower than min_gap do not split a run."""
    runs = []
    start = None
    for i, on in enumerate(projection + [0]):
        if on and start is None:
            start = i
        elif not on and start is not None:
            runs.append((start, i))
            start = None
    merged = [list(runs[0])]
    for a, b in runs[1:]:
        if a - merged[-1][1] < min_gap:
            merged[-1][1] = b
        else:
            merged.append([a, b])
    if len(merged) != expected:
        sys.exit(f"found {len(merged)} bands, expected {expected}: {merged}. Poses overlap a gutter or the key left residue.")
    return merged


def cell_boxes(img, cols, rows):
    xs, ys = img.getchannel("A").getprojection()
    boxes = []
    for y0, y1 in bands(list(ys), rows):
        for x0, x1 in bands(list(xs), cols):
            cell = img.crop((x0, y0, x1, y1))
            bbox = cell.getchannel("A").getbbox()
            if bbox is None:
                sys.exit(f"empty cell at x {x0}-{x1}, y {y0}-{y1}")
            boxes.append((cell, bbox))
    return boxes


def assemble(boxes, cols, rows):
    w = max(b[2] - b[0] for _, b in boxes)
    h = max(b[3] - b[1] for _, b in boxes)
    sheet = Image.new("RGBA", (w * cols, h * rows), (0, 0, 0, 0))
    for i, (cell, b) in enumerate(boxes):
        crop = cell.crop(b)
        x = (i % cols) * w + (w - crop.width) // 2
        y = (i // cols) * h + (h - crop.height)
        sheet.paste(crop, (x, y))
    return sheet, w, h


def main():
    args = sys.argv[1:]
    src, outdir = args[0], args[1]
    cols, rows = (int(n) for n in arg(args, "--grid", "4x4").split("x"))
    name = arg(args, "--name", "character")
    max_cell = int(arg(args, "--max-cell", "600"))
    img = Image.open(src).convert("RGBA")
    sheet, w, h = assemble(cell_boxes(img, cols, rows), cols, rows)
    if h > max_cell:
        k = max_cell / h
        w, h = round(w * k), max_cell
        sheet = sheet.resize((w * cols, h * rows), Image.LANCZOS)
    out = os.path.join(outdir, f"{name}_f{cols * rows}_{w}x{h}_g{cols}x{rows}.png")
    sheet.save(out)
    print(out)


if __name__ == "__main__":
    main()
