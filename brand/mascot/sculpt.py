"""Sculpt Piko as a signed-distance field and turn it into meshes. Units: 1 = 10 cm, y up, facing +z.

    pip install numpy scipy scikit-image
    python brand/mascot/sculpt.py && node brand/mascot/glb.mjs     # writes apps/site/public/models/piko.glb

apps/site/src/world/jelly.js samples the same body again, coarsely, to let light travel through it:
change a number here and change it there. apps/site/test/jelly.test.js compares the two.
"""
import json
import sys
from pathlib import Path

import numpy as np
from scipy.ndimage import map_coordinates
from skimage.measure import marching_cubes

OUT = Path(__file__).with_name(".build")

RW, H, YW, DEPTH = 0.645, 1.26, 0.44, 0.90      # body: half width, height, widest height, z squash

def smin(a, b, k):
    h = np.clip(0.5 + 0.5 * (b - a) / k, 0, 1)
    return b * (1 - h) + a * h - k * h * (1 - h)


def smax(a, b, k):
    return -smin(-a, -b, k)

def grad_norm(f, step):
    g = np.gradient(f, step)
    return f / np.maximum(np.sqrt(g[0]**2 + g[1]**2 + g[2]**2), 1e-3)

def body_implicit(x, y, z):
    rho = np.sqrt(x**2 + (z / DEPTH)**2) / RW
    up = np.clip((y - YW) / (H - YW), 0, None)
    dn = np.clip((YW - y) / YW, 0, None)
    top = rho**2.35 + up**2.55 - 1
    bot = rho**3.0 + dn**3.4 - 1
    return np.where(y >= YW, top, bot)

def ell(x, y, z, c, r):
    p = np.sqrt(((x-c[0])/r[0])**2 + ((y-c[1])/r[1])**2 + ((z-c[2])/r[2])**2)
    return (p - 1) * min(r)

def capsule(x, y, z, a, b, ra, rb=None):
    rb = ra if rb is None else rb
    a, b = np.array(a, float), np.array(b, float)
    ab = b - a
    t = np.clip(((x-a[0])*ab[0] + (y-a[1])*ab[1] + (z-a[2])*ab[2]) / (ab @ ab), 0, 1)
    d = np.sqrt((x-a[0]-t*ab[0])**2 + (y-a[1]-t*ab[1])**2 + (z-a[2]-t*ab[2])**2)
    return d - (ra + (rb - ra) * t)

def grid(lo, hi, step):
    ax = [np.arange(l, h + step, step, dtype=np.float64) for l, h in zip(lo, hi)]
    return ax, np.meshgrid(*ax, indexing='ij')

def body(step):
    ax, (x, y, z) = grid((-0.86, -0.14, -0.72), (0.86, 1.42, 0.78), step)
    b = grad_norm(body_implicit(x, y, z), step)
    for s in (-1, 1):
        b = smin(b, ell(x, y, z, (s*0.245, 0.030, 0.115), (0.180, 0.100, 0.245)), 0.09)   # feet
        b = smin(b, ell(x, y, z, (s*0.622, 0.530, 0.0), (0.100, 0.115, 0.115)), 0.11)    # shoulders
    # sole: flat enough to stand on
    b = smax(b, -(y + 0.045), 0.03)
    return ax, b

def hand_open(step):
    """Right hand, palm facing +z, fingers up, thumb towards -x. Wrist at the origin."""
    ax, (x, y, z) = grid((-0.24, -0.10, -0.13), (0.22, 0.40, 0.13), step)
    d = ell(x, y, z, (0.0, 0.085, 0.0), (0.092, 0.100, 0.056))
    for a, b_, r in (((-0.052, 0.13, 0), (-0.082, 0.248, 0.004), 0.037),
                     ((0.0, 0.14, 0), (0.0, 0.282, 0.004), 0.039),
                     ((0.052, 0.13, 0), (0.084, 0.246, 0.004), 0.037)):
        d = smin(d, capsule(x, y, z, a, b_, r, r*0.96), 0.030)
    d = smin(d, capsule(x, y, z, (-0.055, 0.055, 0.0), (-0.148, 0.118, 0.018), 0.036, 0.034), 0.034)
    d = smin(d, capsule(x, y, z, (0, -0.05, 0), (0, 0.03, 0), 0.050, 0.056), 0.030)
    cuff = np.sqrt((np.sqrt(x**2 + z**2) - 0.050)**2 + (y + 0.030)**2) - 0.021
    return ax, smin(d, cuff, 0.016)

def hand_point(step):
    """Index finger out (+y), other fingers curled. Wrist at the origin."""
    ax, (x, y, z) = grid((-0.20, -0.10, -0.15), (0.20, 0.42, 0.17), step)
    d = ell(x, y, z, (0.0, 0.085, 0.0), (0.088, 0.096, 0.062))
    d = smin(d, capsule(x, y, z, (-0.040, 0.13, 0.0), (-0.044, 0.318, 0.004), 0.038, 0.036), 0.028)
    for cx in (0.018, 0.066):
        d = smin(d, capsule(x, y, z, (cx, 0.135, 0.018), (cx, 0.120, 0.066), 0.036, 0.034), 0.022)
    d = smin(d, capsule(x, y, z, (-0.050, 0.06, 0.03), (0.010, 0.095, 0.086), 0.034, 0.032), 0.026)
    d = smin(d, capsule(x, y, z, (0, -0.05, 0), (0, 0.03, 0), 0.050, 0.056), 0.030)
    cuff = np.sqrt((np.sqrt(x**2 + z**2) - 0.050)**2 + (y + 0.030)**2) - 0.021
    return ax, smin(d, cuff, 0.016)

def mesh(name, fn, step):
    ax, f = fn(step)
    v, faces, _, _ = marching_cubes(f, 0.0, spacing=(step,)*3)
    lo = np.array([a[0] for a in ax])
    g = np.stack(np.gradient(f, step), -1)

    def sample(field, p):
        return map_coordinates(field, (p / step).T, order=1, mode='nearest')

    for _ in range(3):                                      # pull vertices onto the true surface
        n = np.stack([sample(g[..., i], v) for i in range(3)], -1)
        n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-6)
        v = v - n * np.clip(sample(f, v), -step, step)[:, None] * 0.9
    n = np.stack([sample(g[..., i], v) for i in range(3)], -1)
    n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-6)
    faces = faces[:, ::-1]
    # winding check against the gradient
    fn_ = np.cross(v[faces[:, 1]]-v[faces[:, 0]], v[faces[:, 2]]-v[faces[:, 0]])
    if np.mean(np.sum(fn_ * n[faces[:, 0]], 1)) < 0:
        faces = faces[:, ::-1]
    v = v + lo
    parts[name] = {'v': v.astype(np.float32), 'n': n.astype(np.float32), 'f': faces.astype(np.uint32)}
    print(name, v.shape, faces.shape, v.min(0).round(3), v.max(0).round(3))

parts = {}
step = float(sys.argv[1]) if len(sys.argv) > 1 else 0.0105
mesh('body', body, step)
mesh('handOpen', hand_open, step * 0.42)
mesh('handPoint', hand_point, step * 0.42)

OUT.mkdir(exist_ok=True)
index = {}
with open(OUT / 'mesh.bin', 'wb') as out:
    for name, arrays in parts.items():
        index[name] = {}
        for key, array in arrays.items():
            index[name][key] = {'off': out.tell(), 'len': int(array.size), 'dtype': str(array.dtype)}
            out.write(array.tobytes())
(OUT / 'mesh.json').write_text(json.dumps(index))
