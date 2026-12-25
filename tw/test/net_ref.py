# 用 numpy（單精度）照網路定義重算一次，和 wasm 的輸出比。用法：python net_ref.py 網路.npz 資料夾（fx.bin、fg.bin、w_t.bin、w_v.bin）
import sys, numpy as np
z = np.load(sys.argv[1]); d = sys.argv[2]; H, L, HG = (int(v) for v in z['cfg']); p = z['p'].astype(np.float32); k = [16]
def lin(N, K, b=True):
    a = p[k[0]:k[0] + N * K].reshape(N, K); k[0] += N * K; c = np.zeros(N, np.float32)
    if b: c = p[k[0]:k[0] + N]; k[0] += N
    return a, c
def vec(n): a = p[k[0]:k[0] + n]; k[0] += n; return a
R = lambda x: np.maximum(x, 0); A = lambda l, x: x @ l[0].T + l[1]; nrm = lambda x, n: x * n / np.sqrt((x * x).mean(-1, keepdims=True) + 1e-5)
ti = lin(H, 64); gi = lin(HG, 64); g2 = lin(H, HG, False); B = []
for _ in range(L): B.append(dict(n=vec(H), ng=vec(HG), c=lin(H, 3 * H), g2t=lin(H, HG, False), s2t=lin(H, H, False), o=lin(H, H), gi=lin(HG, HG + 2 * H), go=lin(HG, HG)))
nt = vec(H); ngf = vec(HG); t1 = lin(H, H); t1g = lin(H, HG, False); t2 = lin(32, H); v1 = lin(HG, HG + 2 * H); v2 = lin(32, HG); assert k[0] == len(p), (k[0], len(p))
X = np.fromfile(d + '/fx.bin', np.uint8).reshape(-1, 34, 64) / np.float32(64); G = np.fromfile(d + '/fg.bin', np.uint8).reshape(-1, 64) / np.float32(64)
g = R(A(gi, G)); x = R(A(ti, X) + A(g2, g)[:, None]); grp = [slice(0, 9), slice(9, 18), slice(18, 27), slice(27, 34)]
for b in B:
    y = nrm(x, b['n']); gn = nrm(g, b['ng']); Lf = np.zeros_like(y); Rt = np.zeros_like(y); sp = np.zeros_like(y)
    for i, s in enumerate(grp):
        sp[:, s] = y[:, s].mean(1, keepdims=True)
        if i < 3: Lf[:, s.start + 1:s.stop] = y[:, s.start:s.stop - 1]; Rt[:, s.start:s.stop - 1] = y[:, s.start + 1:s.stop]
    h = R(A(b['c'], np.concatenate([y, Lf, Rt], -1)) + A(b['g2t'], gn)[:, None] + A(b['s2t'], sp)); g = g + A(b['go'], R(A(b['gi'], np.concatenate([gn, y.mean(1), y.max(1)], -1)))); x = x + A(b['o'], h)
y = nrm(x, nt); gn = nrm(g, ngf); oT = A(t2, R(A(t1, y) + A(t1g, gn)[:, None])); oV = A(v2, R(A(v1, np.concatenate([gn, y.mean(1), y.max(1)], -1))))
a = np.fromfile(d + '/w_t.bin', np.float32).reshape(oT.shape); c = np.fromfile(d + '/w_v.bin', np.float32).reshape(oV.shape); print('wasm 對 numpy 最大差：每張牌 %.2e、整體 %.2e（輸出大小約 %.1f）' % (np.abs(a - oT).max(), np.abs(c - oV).max(), np.abs(oT).mean()))
