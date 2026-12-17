# Brewed to Perfection: A Sleepy Owl Barista's First Latte Art

[![make.fun](https://img.shields.io/badge/make.fun-u--anhtan7d123--brewed--to--perfection--a--sleepy--owl--ce6116db-2e7f78)](https://make.fun/competitions/u-anhtan7d123-brewed-to-perfection-a-sleepy-owl-ce6116db)
[![repo](https://img.shields.io/badge/github-jehan771%2Fsleepy--owl--barista--1217-181717)](https://github.com/jehan771/sleepy-owl-barista-1217)
[![license](https://img.shields.io/badge/license-MIT-e86a5b)](https://github.com/jehan771/sleepy-owl-barista-1217/blob/main/LICENSE)

One picture for the make.fun competition
[`u-anhtan7d123-brewed-to-perfection-a-sleepy-owl-ce6116db`](https://make.fun/competitions/u-anhtan7d123-brewed-to-perfection-a-sleepy-owl-ce6116db):
a tiny, sleepy owl barista in a teal cafe apron — one eye half-shut under a
heavy lid, feathers ruffled, Zzz drifting up — carefully pouring steamed
milk from a steel pitcher into a big coral ceramic mug. The latte art is a
hilariously crooked heart: one lobe swollen, one shy, the tip flopped
sideways, foam blobs escaping across the coffee.

## How it is made

`main.ts` is a self-contained programmatic illustration — no image assets,
no libraries. A tiny rasterizer (ellipses, polygons, capsules, Catmull-Rom
curves, a parametric heart with adjustable lobe asymmetry and tip skew)
draws the scene into a 2x supersampled buffer, box-downsamples it to
1024x1024, and encodes the PNG by hand (CRC32 + zlib deflate). The output is
fully deterministic: every run writes byte-identical `/output/entry.png`.

## Run

```sh
node main.ts   # writes /output/entry.png (1024x1024)
```
