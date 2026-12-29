"""Turns the pictures of record.js into images/demo.gif. Needs Pillow and NumPy."""

import json
import os
import pathlib

import numpy
from PIL import Image

WIDTH = 618
FPS = 15

here = pathlib.Path(__file__).parent
frames = pathlib.Path(os.environ.get("TEST_OUTPUT", here / "output")) / "frames"
times = json.loads((frames / "times.json").read_text())
files = sorted(frames.glob("*.png"))


def load(index):
    picture = Image.open(files[index]).convert("RGB")
    return picture.resize((WIDTH, round(picture.height * WIDTH / picture.width)), Image.LANCZOS)


# The picture on the screen at each moment.
moments = [times[0] + i / FPS for i in range(int((times[-1] - times[0]) * FPS))]
shown, index = [], 0
for moment in moments:
    while index + 1 < len(files) and times[index + 1] <= moment:
        index += 1
    shown.append(index)

# Each picture holds only what changed, with its own 255 colors. The last one means "as before".
pictures, lengths, before, last = [], [], None, None
for i in shown:
    if i == last:
        lengths[-1] += 1
        continue
    last = i
    now = numpy.asarray(load(i)).astype("int16")
    changed = numpy.ones(now.shape[:2], bool) if before is None else (now != before).any(axis=2)
    if not changed.any():
        lengths[-1] += 1
        continue
    # The colors are chosen for the changed points only.
    points = Image.fromarray(now[changed].astype("uint8")[None])
    few = points.quantize(255, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE)
    colors = few.getpalette()[:765]
    numbers = numpy.full(changed.shape, 255, "uint8")
    numbers[changed] = numpy.asarray(few)[0]
    picture = Image.fromarray(numbers, "P")
    picture.putpalette(colors + [0] * (768 - len(colors)))
    pictures.append(picture)
    lengths.append(1)
    before = now

target = here.parent / "images" / "demo.gif"
# GIF counts in hundredths of a second, so spread what rounding would lose.
ends = [round(sum(lengths[: n + 1]) * 100 / FPS) for n in range(len(lengths))]
durations = [10 * (end - start) for start, end in zip([0, *ends], ends)]
pictures[0].save(target, save_all=True, append_images=pictures[1:], duration=durations, loop=0,
                 transparency=255, disposal=1, optimize=False)
print(f"{target}: {len(pictures)} pictures, {sum(durations) / 1000:.1f} s, {target.stat().st_size / 1e6:.1f} MB")
