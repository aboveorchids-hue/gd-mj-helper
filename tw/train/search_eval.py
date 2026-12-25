# 決定時「試打」有沒有用、和網路估價怎麼合併：從自我對打挑局面，照網路的估計補對手的牌、每個選項打一圈；再用對手真正的手牌多打幾輪對答案
# 用法：python search_eval.py 網路.npz [局面數] [試打次數] [對答案次數] [對答案打幾輪，0＝打到底] [種子] [0 自己的回合／1 叫牌]；環境變數 SAVE＝把每個局面的結果存成檔案
import os, sys, time, ctypes as C; from tw import *
z = np.load(sys.argv[1]); cfg = tuple(int(v) for v in z['cfg']); g = lambda i, d: int(sys.argv[i]) if len(sys.argv) > i else d
N, W, V, RT, SD, CL, K = g(2, 4000), g(3, 48), g(4, 8), g(5, 3), g(6, 5), g(7, 0), 4
lib.tr_snap.argtypes = [P, P, I, F, I, I]; lib.tr_snapn.argtypes = [P, I]; lib.tr_roll.argtypes = [P, P, I, I, I]; lib.tr_rollmode.argtypes = [P, I]; lib.tr_snapcl.argtypes = [P, I]; lib.snap_info.argtypes = [P, P, P]; lib.snap_waits.argtypes = [P, P, P]; lib.snap_fill.argtypes = [P, C.c_ulonglong, P, P]; lib.snap_opp.argtypes = [P, P]; SZ = lib.snap_size()
T = Trainer(*cfg, nenv=2048, seed=SD); T.set(0, z['p']); T.set(1, z['p']); per = N // T.nt; N = per * T.nt; buf = np.zeros((N, SZ), np.uint8)
def play(J, seed): res = np.zeros((J, 4), np.float32); rp = np.zeros((J, 4), np.int32); lib.tr_arena(T.t, J, seed, ptr(res), ptr(rp), 0, 0, 0b1111, 1, 0, 0); return res, rp
J0 = max(4000, 2 * N); lib.tr_snapcl(T.t, CL); lib.tr_snap(T.t, ptr(buf), N, 1.35 * N / (J0 * (11 if CL else 42)), 0, 999); play(J0, SD); got = [lib.tr_snapn(T.t, i) for i in range(T.nt)]; lib.tr_snap(T.t, None, 0, 0, 0, 0); assert min(got) == per, got
A = np.zeros((N, 44), np.int32); F_ = np.zeros((N, 24), np.float32); opp = np.zeros((N, 3, 4), np.int32); wb = np.zeros((N, 3, 35), np.float32); wt = np.zeros((N, 3, 34), np.uint8)
for i in range(N): q = ptr(buf[i]); lib.snap_info(q, ptr(A[i]), ptr(F_[i])); lib.snap_opp(q, ptr(opp[i])); lib.snap_waits(q, ptr(wb[i]), ptr(wt[i]))
ev = F_[:, :K]; me = A[:, 0]; nk = np.minimum(A[:, 1], K); dist = A[:, 2]; rk = F_[:, 7:7 + K]; cost = F_[:, 5:6] + F_[:, 12:12 + K]; hit = F_[:, 17:17 + K]; ok = np.arange(K)[None] < nk[:, None]; q = ok & (np.arange(K)[None] > 0)
# 各選項打 W 次：回傳平均，以及和第一名的差的誤差（變異數）。mode 1 補牌＋規則型對手、2 真正的手牌＋網路對手；+4 宣告聽牌後也用網路估；+8 各家摸牌順序固定
def roll(mode, W, seed, rt, nd=1):
    lib.tr_nd(T.t, nd); lib.tr_rollmode(T.t, mode); t = time.time(); m = np.zeros((N, K)); d1 = np.zeros((N, K)); d2 = np.zeros((N, K)); done = 0; st = max(1, 1000000 // (N * K))
    while done < W: w = min(st, W - done); lib.tr_roll(T.t, ptr(buf), w, K, rt); res = play(N * w * K, seed + done * 7919)[0].reshape(N, w, K, 4)[np.arange(N), :, :, me]; d = res - res[:, :, :1]; m += res.sum(1); d1 += d.sum(1); d2 += (d * d).sum(1); done += w
    lib.tr_roll(T.t, None, 0, 0, 0); print('　（%s：%d 局面×%d 次×%d 選項，%.0f 秒）' % ('補牌試打' if mode & 3 == 1 else '真正的手牌', N, W, K, time.time() - t), flush=True); return m / W, np.maximum(d2 / W - (d1 / W) ** 2, 0) / W
def solve(m, y): p, d = P0[m], DS[m]; return np.linalg.solve([[(p * p).sum(), (p * d).sum()], [(p * d).sum(), (d * d).sum() - vs[m].sum()]], [(p * y[m]).sum(), (d * y[m]).sum()])
def boot(m, y):
    R = np.random.default_rng(1); w = lambda a: np.where(m, a, 0).sum(1); S = np.stack([w(P0 * P0), w(P0 * DS), w(DS * DS - vs), w(P0 * y), w(DS * y)], 1); o = []
    for _ in range(200): x = (S * np.bincount(R.integers(0, N, N), minlength=N)[:, None]).sum(0); o.append(np.linalg.solve([[x[0], x[1]], [x[1], x[2]]], x[3:]))
    return 1.96 * np.std(o, 0)
if __name__ == '__main__':
    nd = opp[:, :, 0]; td = opp[:, :, 2]; print('補牌的根據準不準（網路估／真正）：', '｜'.join('打過 %d–%d 張 聽牌 %.3f／%.3f' % (a, b - 1, wb[:, :, 0][m].mean(), (td[m] == 1).mean()) for a, b in ((3, 6), (6, 9), (9, 12), (12, 30)) for m in [(nd >= a) & (nd < b)] if m.sum() > 50))
    print('馬上放槍（網路估／真正）：', '｜'.join('%.4f／%.4f' % (rk[m].mean(), hit[m].mean()) for a, b in ((0, .01), (.01, .03), (.03, .07), (.07, .15), (.15, 1)) for m in [ok & (rk >= a) & (rk < b)] if m.sum() > 50))
    s, vs = roll(13, W, SD * 77 + 1, 1); s = -(rk * cost) + (1 - rk) * s; vs = vs * (1 - rk) ** 2; t, vt = roll(14 if RT else 10, V, SD * 77 + 5000, RT); t = t + (hit - rk) * cost; P0 = ev - ev[:, :1]; DS = s - s[:, :1]; DT = t - t[:, :1]
    os.environ.get('SAVE') and np.savez(os.environ['SAVE'], ev=ev, nk=nk, s=s, vs=vs, t=t, vt=vt, dist=dist, A=A, opp=opp)
    c = (P0[q] * DS[q]).sum() / (P0[q] ** 2).sum(); print('一個選項差的誤差：試打 %.3f、對答案 %.3f；試打差≈%.2f×網路差；只用網路時 真的差＝%.2f×網路差' % (math.sqrt(vs[q].mean()), math.sqrt(vt[q].mean()), c, (P0[q] * DT[q]).sum() / (P0[q] ** 2).sum()))
    x, y = [], []
    for lo, hi in ((0, .03), (.03, .08), (.08, .15), (.15, .3), (.3, .6), (.6, 1.2)):
        m = q & (-P0 >= lo) & (-P0 < hi)
        if m.sum() > 100: r = DS[m] - c * P0[m]; x.append(-P0[m].mean()); y.append((r ** 2).mean() - vs[m].mean()); print('　網路差 %.2f–%.2f：%d 個，試打和它的差 σ² %.4f' % (lo, hi, m.sum(), y[-1]))
    T1, T0 = np.polyfit(x, y, 1, w=1 / (np.array(x) + .1)); T0 = max(T0, .001); f, e = solve(q, DT), boot(q, DT); print('真的差 ≈ %.2f±%.2f × 網路差 ＋ %.2f±%.2f × 試打差；σ² ≈ %.4f ＋ %.3f × 網路差' % (f[0], e[0], f[1], e[1], T0, T1))
    h = np.arange(N) % 2 == 0; G = np.zeros(N); ch = np.zeros(N, bool); own = np.zeros(N) # 一半定比例、另一半量好處
    for a, b in ((h, ~h), (~h, h)):
        f = solve(q & a[:, None], DT); v = T0 + T1 * np.abs(P0); L = (DS * v + P0 * vs) / (v + vs); D = np.where(ok, f[0] * P0 + f[1] * L, -99); j = D.argmax(1); G[b] = DT[np.arange(N), j][b]; ch[b] = (j != 0)[b]; own[b] = D.max(1)[b]
    rep = lambda n, m: print('%-12s %6d 個決定：換掉 %2.0f%%，每次多拿 %+.4f±%.4f 台（自己估 %+.4f）' % (n, m.sum(), 100 * ch[m].mean(), G[m].mean(), 1.96 * G[m].std() / math.sqrt(m.sum()), own[m].mean()))
    al = nk > 1; rep('全部', al); tg = opp[:, :, 3].sum(1) > 0; rep('沒人宣告聽牌', al & ~tg); rep('有人宣告聽牌', al & tg)
    for d in range(1, 6): m = al & (dist == d); m.sum() > 100 and rep('離胡 %d 步' % d, m)
