#!/usr/bin/env python3
"""Tileable textures for the realistic look -> public/textures/*.webp.

    python3 tools/textures/make_textures.py      (needs numpy and pillow)

Every texture is built from periodic noise (random-phase spectra), so it repeats without seams.
Sizes follow docs/02: 1024 px for tiling materials, 512 px for small ones. Deterministic (fixed seeds).
"""
import os
import numpy as np
from PIL import Image

OUT = os.path.join(os.path.dirname(__file__), '..', '..', 'public', 'textures')
os.makedirs(OUT, exist_ok=True)


def noise(n, beta, seed):
    """Periodic fractal noise in 0..1: power spectrum ~ 1/f^beta."""
    rng = np.random.default_rng(seed)
    fx = np.fft.fftfreq(n)[:, None]; fy = np.fft.fftfreq(n)[None, :]
    f = np.sqrt(fx * fx + fy * fy); f[0, 0] = 1
    spec = (rng.normal(size=(n, n)) + 1j * rng.normal(size=(n, n))) / f ** beta
    spec[0, 0] = 0
    a = np.real(np.fft.ifft2(spec))
    return (a - a.min()) / (a.max() - a.min())


def save(name, rgb, q=82):
    img = Image.fromarray(np.clip(rgb * 255, 0, 255).astype(np.uint8), 'RGB')
    path = os.path.join(OUT, name + '.webp')
    img.save(path, 'WEBP', quality=q, method=6)
    print(f'{name}.webp {img.size[0]}px {os.path.getsize(path) // 1024} KB')


def col(hexs):
    h = hexs.lstrip('#'); return np.array([int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)])


n = 1024
yy, xx = np.mgrid[0:n, 0:n] / n

# White marble floor: 2 x 2 tiles of 60 cm per texture repeat, soft grey veins, thin grout.
turb = noise(n, 1.7, 1); turb2 = noise(n, 1.9, 13)
v1 = np.abs(np.sin((xx * 2 + yy * 1 + turb * 1.8) * np.pi * 2))
v2 = np.abs(np.sin((xx * 1 - yy * 3 + turb2 * 2.4) * np.pi * 2))
veins = 1 - 0.22 * np.clip(1 - v1 * 9, 0, 1) - 0.12 * np.clip(1 - v2 * 14, 0, 1)
cloud = noise(n, 1.4, 2)
base = col('#f1efea') * (0.94 + 0.06 * cloud[..., None]) * veins[..., None]
t = (xx * 2) % 1, (yy * 2) % 1
grout = (np.minimum(t[0], 1 - t[0]) < 0.004) | (np.minimum(t[1], 1 - t[1]) < 0.004)
# a slightly different shade per tile so the floor reads as laid tiles
tile_id = (np.floor(xx * 2) + 2 * np.floor(yy * 2)).astype(int)
shade = np.array([1.0, 0.975, 0.985, 0.965])[tile_id % 4]
base = base * shade[..., None]
base[grout] = col('#c9c4b8')
save('marble_floor', base)

# Painted plaster: almost flat, a little roller texture.
p = 0.5 * noise(512, 1.1, 3) + 0.5 * noise(512, 2.0, 4)
save('plaster', col('#f6f3ec')[None, None, :] * (0.93 + 0.07 * p[..., None]))

# Lawn grass: mottled greens with blade-scale grain and a few dry patches.
g1 = noise(n, 1.8, 5); g2 = noise(n, 0.6, 6); g3 = noise(n, 1.2, 7)
grass = col('#4c7a2e') * (0.78 + 0.32 * g1[..., None]) * (0.85 + 0.25 * g2[..., None])
dry = np.clip((g3 - 0.68) * 4, 0, 1)[..., None]
grass = grass * (1 - dry) + col('#8a8f45') * dry * (0.9 + 0.2 * g2[..., None])
save('grass', grass)

# Asphalt: dark grain with lighter aggregate speckles.
a = noise(512, 0.4, 8); a2 = noise(512, 1.5, 9)
grain = np.random.default_rng(14).random((512, 512))
asp = col('#3b3e43') * (0.85 + 0.15 * a2[..., None]) * (0.92 + 0.16 * grain[..., None]) + (grain > 0.97)[..., None] * 0.07
save('asphalt', asp)

# Concrete pavers: 4 x 8 running bond, warm grey with edge darkening.
m = 512; py, px = np.mgrid[0:m, 0:m] / m
row = np.floor(py * 8); off = (row % 2) * 0.125
u = (px + off) * 4 % 1; v = py * 8 % 1
edge = np.minimum(np.minimum(u, 1 - u) * 4, np.minimum(v, 1 - v) * 8)
edge = np.clip(edge * 6, 0, 1)
pn = noise(m, 1.3, 10)
pav = col('#b3aa9b') * (0.85 + 0.15 * pn[..., None]) * (0.55 + 0.45 * edge[..., None])
save('paver', pav)

# Sandstone-peach brick for the block walls: 1 texture = 1 storey high (3.5 m), 6 m wide.
bh, bw = 0.075, 0.23
by = np.floor(py * 3.5 / bh); bx = (px * 6 / bw + (by % 2) * 0.5)
bu = bx % 1; bv = (py * 3.5 / bh) % 1
mortar = (np.minimum(bu, 1 - bu) < 0.035) | (np.minimum(bv, 1 - bv) < 0.08)
rng = np.random.default_rng(11)
tint = rng.uniform(0.9, 1.06, size=(200, 200))
bt = tint[(by % 200).astype(int), (np.floor(bx) % 200).astype(int)]
bn = noise(m, 1.2, 12)
brick = col('#d9a07c') * bt[..., None] * (0.9 + 0.1 * bn[..., None])
brick[mortar] = col('#e9dccb')
save('brick', brick)

# Cinematic look: polished beige granite (the PSG lobby floor), 2 x 2 tiles of 60 cm per repeat, with
# dark mica grains, pale quartz and a little reddish feldspar; joints almost invisible (polished stone).
g1 = noise(n, 0.55, 21); g2 = noise(n, 0.7, 22); g3 = noise(n, 0.6, 24); mott = noise(n, 1.6, 23)
gran = col('#d6c09b')[None, None, :] * (0.9 + 0.13 * mott[..., None])
dark = np.clip((g1 - 0.64) * 6, 0, 1)[..., None]
lite = np.clip((0.3 - g2) * 5, 0, 1)[..., None]
red = np.clip((g3 - 0.72) * 5, 0, 1)[..., None]
gran = gran * (1 - 0.62 * dark)
gran = gran * (1 - 0.8 * lite) + col('#f1e7d2') * 0.8 * lite
gran = gran * (1 - 0.55 * red) + col('#b88a63') * 0.55 * red
shade_g = np.array([1.0, 0.982, 0.99, 0.972])[tile_id % 4]
gran = gran * shade_g[..., None]
joint = (np.minimum(t[0], 1 - t[0]) < 0.0025) | (np.minimum(t[1], 1 - t[1]) < 0.0025)
gran[joint] = gran[joint] * 0.86
save('granite_floor', gran)

# Cinematic look: sandstone-peach cladding panels (the long PSG wings), 4 x 3 panels per repeat with
# recessed joints and a little weathering towards the bottom of each panel.
m = 512
sy, sx = np.mgrid[0:m, 0:m] / m
grain = noise(m, 1.2, 31); fine = noise(m, 0.6, 32)
pid = (np.floor(sx * 4) + 4 * np.floor(sy * 3)).astype(int)
tone = (0.94 + 0.06 * ((pid * 7919) % 13) / 12.0)
sand = col('#e1b68c')[None, None, :] * tone[..., None] * (0.9 + 0.1 * grain[..., None]) * (0.96 + 0.06 * fine[..., None])
fy = (sy * 3) % 1
sand = sand * (1 - 0.06 * np.clip((fy - 0.75) * 4, 0, 1))[..., None]       # weathering at each panel's foot
jx = np.minimum((sx * 4) % 1, 1 - (sx * 4) % 1) < 0.008
jy = np.minimum((sy * 3) % 1, 1 - (sy * 3) % 1) < 0.01
sand[jx | jy] = sand[jx | jy] * 0.62
save('sandstone', sand)
