# 把訓練好的小網路放大成比較大的網路，輸出幾乎不變（多出來的部分先不影響結果），接著訓練就不用從頭學
# 用法：python grow.py 小.npz 96,5,96 大.npz
import sys, numpy as np
def layout(H, L, HG, NC=64, NG=64, OUT=32):
    r = [('ti', H, NC), ('ti.b', H), ('gi', HG, NG), ('gi.b', HG), ('g2', H, HG)]
    for i in range(L): r += [('b%d.%s' % (i, n),) + s for n, s in (('n', (H,)), ('ng', (HG,)), ('c', (H, 3 * H)), ('c.b', (H,)), ('g2t', (H, HG)), ('s2t', (H, H)), ('o', (H, H)), ('o.b', (H,)), ('gi', (HG, HG + 2 * H)), ('gi.b', (HG,)), ('go', (HG, HG)), ('go.b', (HG,)))]
    return r + [('nt', H), ('ngf', HG), ('t1', H, H), ('t1.b', H), ('t1g', H, HG), ('t2', OUT, H), ('t2.b', OUT), ('v1', HG, HG + 2 * H), ('v1.b', HG), ('v2', OUT, HG), ('v2.b', OUT)]
def load(p, cfg):
    d, k = {}, 16
    for n, *s in layout(*cfg): m = int(np.prod(s)); d[n] = p[k:k + m].reshape(s).astype(np.float64); k += m
    assert k == len(p), (k, len(p)); return d
def grow(p, c0, c1, seed=1, small=.2):
    H, L, G = c0; H1, L1, G1 = c1; a = load(p, c0); R = np.random.default_rng(seed); out = [np.zeros(16)]
    cat = lambda parts: np.concatenate([np.arange(b, b + n) for b, n in parts])  # 舊的欄位在新矩陣的位置
    HH = cat([(0, H)]); GG = cat([(0, G)]); C3 = cat([(0, H), (H1, H), (2 * H1, H)]); GP = cat([(0, G), (G1, H), (G1 + H1, H)])
    new = {}; sd = lambda w: w.std()
    def lin(n, N, K, rows, cols, extra): w0 = a[n]; w = np.zeros((N, K)); w[np.ix_(rows, cols)] = w0; e = np.setdiff1d(np.arange(N), rows); w[np.ix_(e, cols)] = R.normal(0, sd(w0) * extra, (len(e), len(cols))) if extra else 0; new[n] = w
    def bias(n, N, rows): b = np.zeros(N); b[rows] = a[n]; new[n] = b
    def norm(n, N, rows, k): w = np.full(N, np.abs(a[n]).mean() * k); w[rows] = a[n] * k; new[n] = w
    kH, kG = np.sqrt(H / H1), np.sqrt(G / G1); ident = np.arange
    lin('ti', H1, 64, HH, ident(64), small); bias('ti.b', H1, HH); lin('gi', G1, 64, GG, ident(64), small); bias('gi.b', G1, GG); lin('g2', H1, G1, HH, GG, 0)
    for i in range(L1):
        q = 'b%d.' % i
        if i >= L:  # 新的一層：輸出先是 0
            z = 'b%d.' % (L - 1)
            for n in ('n', 'ng'): new[q + n] = np.full(H1 if n == 'n' else G1, np.abs(a[z + n]).mean() * (kH if n == 'n' else kG))
            for n, N, K in (('c', H1, 3 * H1), ('g2t', H1, G1), ('s2t', H1, H1), ('gi', G1, G1 + 2 * H1)): new[q + n] = R.normal(0, sd(a[z + n]), (N, K))
            for n, N in (('c.b', H1), ('o.b', H1), ('gi.b', G1), ('go.b', G1)): new[q + n] = np.zeros(N)
            new[q + 'o'] = np.zeros((H1, H1)); new[q + 'go'] = np.zeros((G1, G1)); continue
        norm(q + 'n', H1, HH, kH); norm(q + 'ng', G1, GG, kG); lin(q + 'c', H1, 3 * H1, HH, C3, 1); bias(q + 'c.b', H1, HH); lin(q + 'g2t', H1, G1, HH, GG, 1); lin(q + 's2t', H1, H1, HH, HH, 1); lin(q + 'o', H1, H1, HH, HH, 0); bias(q + 'o.b', H1, HH); lin(q + 'gi', G1, G1 + 2 * H1, GG, GP, 1); bias(q + 'gi.b', G1, GG); lin(q + 'go', G1, G1, GG, GG, 0); bias(q + 'go.b', G1, GG)
    norm('nt', H1, HH, kH); norm('ngf', G1, GG, kG); lin('t1', H1, H1, HH, HH, 1); bias('t1.b', H1, HH); lin('t1g', H1, G1, HH, GG, 1); lin('t2', 32, H1, ident(32), HH, 0); bias('t2.b', 32, ident(32)); lin('v1', G1, G1 + 2 * H1, GG, GP, 1); bias('v1.b', G1, GG); lin('v2', 32, G1, ident(32), GG, 0); bias('v2.b', 32, ident(32))
    for n, *s in layout(*c1): assert new[n].shape == tuple(s), (n, new[n].shape, s); out.append(new[n].ravel())
    return np.concatenate(out).astype(np.float32)
if __name__ == '__main__':
    z = np.load(sys.argv[1]); c0 = tuple(int(v) for v in z['cfg']); c1 = tuple(int(v) for v in sys.argv[2].split(',')); q = grow(z['p'], c0, c1); np.savez(sys.argv[3], cfg=np.array(c1), p=q); print(c0, len(z['p']), '→', c1, len(q))
