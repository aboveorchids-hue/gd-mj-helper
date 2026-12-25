# AI 還有多少進步空間：從自己打的牌局挑局面，看不到的牌隨機重發 W 次，前 K 個選項各打到底，比較「AI 估的差」和「真的打出來的差」
# 用法：python regret.py 網路.npz [局面數] [重發次數] [最早第幾張] [最晚第幾張] [選項數] [種子] [打幾輪就改用 AI 估價，0＝打到底]
import sys, time, ctypes as C; from tw import *
z = np.load(sys.argv[1]); cfg = tuple(int(v) for v in z['cfg']); g = lambda i, d: int(sys.argv[i]) if len(sys.argv) > i else d
N, W, T0, T1, K, SD, RT = g(2, 200), g(3, 300), g(4, 0), g(5, 16), g(6, 3), g(7, 5), g(8, 0)
lib.tr_snap.argtypes = [P, P, I, F, I, I]; lib.tr_snapn.argtypes = [P, I]; lib.tr_roll.argtypes = [P, P, I, I, I]; lib.snap_info.argtypes = [P, P, P]; SZ = lib.snap_size()
T = Trainer(*cfg, nenv=2048, seed=SD); T.set(0, z['p']); T.set(1, z['p']); per = N // T.nt; N = per * T.nt; buf = np.zeros(N * SZ, np.uint8)
def play(J, seed): res = np.zeros((J, 4), np.float32); rp = np.zeros((J, 4), np.int32); lib.tr_arena(T.t, J, seed, ptr(res), ptr(rp), 0, 0, 0b1111, 1, 0, 0); return res, rp
lib.tr_snap(T.t, ptr(buf), N, .02, T0, T1); play(max(2000, N * 6), SD); got = [lib.tr_snapn(T.t, i) for i in range(T.nt)]; lib.tr_snap(T.t, None, 0, 0, 0, 0); assert min(got) == per, got
info = []
for i in range(N): a = np.zeros(44, np.int32); f = np.zeros(24, np.float32); lib.snap_info(ptr(buf) + i * SZ, ptr(a), ptr(f)); info.append((a, f))
t = time.time(); lib.tr_roll(T.t, ptr(buf), W, K, RT); res, rp = play(N * W * K, SD * 77 + 1); R = res.reshape(N, W, K, 4); me = np.array([a[0] for a, f in info]); R = R[np.arange(N), :, :, me]; print('%d 個局面 × %d 次 × %d 選項，%.0f 秒（%.0f 盤/秒）' % (N, W, K, time.time() - t, N * W * K / (time.time() - t)))
nk = np.array([a[1] for a, f in info]); ev = np.array([f[:5] for a, f in info])[:, :K]; dist = np.array([a[2] for a, f in info]); turn = np.array([a[3] for a, f in info])
m0 = R.mean(1); D = m0 - m0[:, :1]; se = (R - R[:, :, :1]).std(1) / math.sqrt(W); P0 = ev - ev[:, :1]; ok = (np.arange(K)[None] < nk[:, None]) & (np.arange(K)[None] > 0)
print('AI 估的平均 %.3f，實際 %.3f；選項差的標準誤 %.3f；單盤標準差 %.2f，同一副牌兩個選項差的標準差 %.2f；用估價收尾的 %.0f%%' % (ev[:, 0].mean(), m0[:, 0].mean(), se[ok].mean(), R[:, :, 0].std(1).mean(), (R - R[:, :, :1]).std(1)[ok].mean(), 100 * (rp >> 30 & 1).any(1).mean()))
def rep(name, sel):
    q = ok & sel[:, None]; x, y, s = P0[q], D[q], se[q]
    if len(x) < 20: return
    w = 1 / s ** 2; b = (w * x * y).sum() / (w * x * x).sum(); bse = 1 / math.sqrt((w * x * x).sum()); r = y - x; tv = (r ** 2).mean() - (s ** 2).mean(); tvs = (r ** 2).std() / math.sqrt(len(r))
    # 對半驗證：前半選最好的，後半量好處
    g = []
    for A, B in ((slice(0, W // 2), slice(W // 2, W)), (slice(W // 2, W), slice(0, W // 2))):
        a = np.where(np.arange(K)[None] < nk[:, None], R[:, A].mean(1), -99); j = a.argmax(1); g.append((R[:, B].mean(1)[np.arange(N), j] - R[:, B].mean(1)[:, 0])[sel])
    g = np.concatenate(g); n = sel.sum()
    # 估計誤差大小→如果知道真值，平均能多拿多少
    sg = math.sqrt(max(0, tv)); rg = np.random.default_rng(1); q2 = np.where(np.arange(K)[None] < nk[:, None], P0, -99)[sel]; gain = 0
    if sg > 0: e = rg.normal(0, sg / math.sqrt(2), (400,) + q2.shape); vv = q2[None] + e; gain = (vv.max(2) - vv[:, :, 0]).mean()
    print('%-14s 局面 %4d  差距斜率 %.2f±%.2f  估計誤差 σ %.3f（σ² %+.4f±%.4f）→ 每手最多可再拿約 %.3f 台；對半驗證 %+.3f±%.3f' % (name, n, b, 1.96 * bse, sg, tv, 1.96 * tvs, gain, g.mean(), 1.96 * g.std() / math.sqrt(n)))
rep('全部', nk > 1)
for d in range(1, 7): rep('打完距離 %d' % d, (nk > 1) & (dist == d))
