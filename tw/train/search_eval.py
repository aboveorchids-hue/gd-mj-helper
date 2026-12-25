# 決定時「實際打一圈」有沒有用：從自我對打挑局面，照網路的估計補對手的牌、每個選項打一圈選最好的，再用對手真正的手牌檢查有沒有變好
# 用法：python search_eval.py 網路.npz [局面數] [試打次數] [檢查次數] [種子] [試打方式 1 規則型對手／3 網路對手／0 完全隨機] [0 自己的回合／1 叫牌] [4 宣告聽牌後用網路收尾＋8 各家摸牌順序固定]；環境變數 SAVE＝把每個局面的結果存成檔案
import os, sys, time, ctypes as C; from tw import *
z = np.load(sys.argv[1]); cfg = tuple(int(v) for v in z['cfg']); g = lambda i, d: int(sys.argv[i]) if len(sys.argv) > i else d
N, W, V, SD, MD, CL, TL, K = g(2, 4000), g(3, 48), g(4, 4), g(5, 5), g(6, 1), g(7, 0), g(8, 12), 4 # CL=1：叫牌的決定；TL=4：宣告聽牌後用網路收尾
lib.tr_snap.argtypes = [P, P, I, F, I, I]; lib.tr_snapn.argtypes = [P, I]; lib.tr_roll.argtypes = [P, P, I, I, I]; lib.tr_rollmode.argtypes = [P, I]; lib.tr_snapcl.argtypes = [P, I]; lib.snap_info.argtypes = [P, P, P]; lib.snap_waits.argtypes = [P, P, P]; lib.snap_fill.argtypes = [P, C.c_ulonglong, P, P]; lib.snap_opp.argtypes = [P, P]; SZ = lib.snap_size()
T = Trainer(*cfg, nenv=2048, seed=SD); T.set(0, z['p']); T.set(1, z['p']); per = N // T.nt; N = per * T.nt; buf = np.zeros(N * SZ, np.uint8)
def play(J, seed): res = np.zeros((J, 4), np.float32); rp = np.zeros((J, 4), np.int32); lib.tr_arena(T.t, J, seed, ptr(res), ptr(rp), 0, 0, 0b1111, 1, 0, 0); return res, rp
J0 = max(4000, 2 * N); lib.tr_snapcl(T.t, CL); lib.tr_snap(T.t, ptr(buf), N, 1.35 * N / (J0 * (42 if not CL else 11)), 0, 999); play(J0, SD); got = [lib.tr_snapn(T.t, i) for i in range(T.nt)]; lib.tr_snap(T.t, None, 0, 0, 0, 0); assert min(got) == per, got
info = []; opp = np.zeros((N, 3, 4), np.int32); wb = np.zeros((N, 3, 35), np.float32); wt = np.zeros((N, 3, 34), np.uint8)
for i in range(N): a = np.zeros(44, np.int32); f = np.zeros(24, np.float32); lib.snap_info(ptr(buf) + i * SZ, ptr(a), ptr(f)); info.append((a, f)); lib.snap_opp(ptr(buf) + i * SZ, ptr(opp[i])); lib.snap_waits(ptr(buf) + i * SZ, ptr(wb[i]), ptr(wt[i]))
A = np.array([a for a, f in info]); ev = np.array([f[:5] for a, f in info])[:, :K]; nk = np.minimum(A[:, 1], K); F = np.array([f for a, f in info]); rk = F[:, 7:7 + K]; cost = F[:, 5:6] + F[:, 12:12 + K]; hit = F[:, 17:17 + K]; me = A[:, 0]; dist = A[:, 2]; turn = A[:, 3]
def roll(mode, W, seed): lib.tr_rollmode(T.t, mode | TL); lib.tr_roll(T.t, ptr(buf), W, K, 1); t = time.time(); res, rp = play(N * W * K, seed); lib.tr_roll(T.t, None, 0, 0, 0); print('方式 %d：%d 局面×%d 次×%d 選項 %.0f 秒' % (mode, N, W, K, time.time() - t), flush=True); return res.reshape(N, W, K, 4)[np.arange(N), :, :, me]
if __name__ == '__main__':
    # 補牌像不像：三家的距離、聽牌機率、聽某張的機率
    o = np.zeros(3, np.int32); w = np.zeros((3, 34), np.uint8); D = np.zeros((N, 3), int); Wf = np.zeros((N, 3, 34)); R2 = 4
    for i in range(N):
        for r in range(R2): lib.snap_fill(ptr(buf) + i * SZ, i * 97 + r, ptr(o), ptr(w)); D[i] = o; Wf[i] += w / R2
    nd = opp[:, :, 0]; nm = opp[:, :, 1]; td = opp[:, :, 2]
    for a, b in ((0, 3), (3, 6), (6, 9), (9, 12), (12, 30)):
        m = (nd >= a) & (nd < b)
        if m.sum() < 50: continue
        print('打過 %2d-%2d 張：真正平均距離 %.2f 聽牌 %.3f｜補牌 %.2f 聽牌 %.3f｜網路估聽牌 %.3f' % (a, b - 1, td[m].mean(), (td[m] == 1).mean(), D[m].mean(), (D[m] == 1).mean(), wb[:, :, 0][m].mean()), ' 未聽時依副露 0-4 組的平均距離', ' '.join('%.2f/%.2f' % (td[m & (nm == k) & (td > 1)].mean(), D[m & (nm == k) & (D > 1)].mean()) for k in range(5) if (m & (nm == k) & (td > 1)).sum() > 20 and (m & (nm == k) & (D > 1)).sum() > 20))
    x = wb[:, :, 1:].reshape(-1); y = wt.reshape(-1); q = Wf.reshape(-1); print('聽某張牌：真正 %.4f 網路估 %.4f 補牌 %.4f；相關 網路 %.3f 補牌 %.3f' % (y.mean(), x.mean(), q.mean(), np.corrcoef(x, y)[0, 1], np.corrcoef(q, y)[0, 1]))
    S = roll(MD, W, SD * 77 + 1); Tr = roll(2, V, SD * 77 + 2); ok = np.arange(K)[None] < nk[:, None]
    for a, b in ((0, .003), (.003, .01), (.01, .03), (.03, .07), (.07, .15), (.15, 1)): m = ok & (rk >= a) & (rk < b); m.sum() > 50 and print('馬上放槍 估 %.4f 真 %.4f（%d）' % (rk[m].mean(), hit[m].mean(), m.sum()), end='  ')
    print(); S = -(rk * cost)[:, None] + (1 - rk)[:, None] * S; Tr = Tr + ((hit - rk) * cost)[:, None]; ms = S.mean(1); mt = Tr.mean(1); vs = (S - S[:, :, :1]).var(1) / W; vt = (Tr - Tr[:, :, :1]).var(1) / V
    P0 = ev - ev[:, :1]; DS = ms - ms[:, :1]; DT = mt - mt[:, :1]; q = ok & (np.arange(K)[None] > 0)
    print('選項差：網路與真的 斜率 %.2f，試打與真的 斜率 %.2f；試打一次的標準差 %.2f，真的 %.2f' % ((P0[q] * DT[q]).sum() / (P0[q] ** 2).sum(), (DS[q] * DT[q]).sum() / (DS[q] ** 2).sum(), math.sqrt((vs[q] * W).mean()), math.sqrt((vt[q] * V).mean())))
    X = np.stack([P0[q], DS[q]], 1); c = np.linalg.lstsq(X, DT[q], rcond=None)[0]; print('最好的混合：網路 %.2f 試打 %.2f' % tuple(c))
    if os.environ.get('SAVE'): np.savez(os.environ['SAVE'], ev=ev, nk=nk, ms=ms, mt=mt, vs=vs, turn=turn, dist=dist, A=A, opp=opp)
    def rep(name, sel):
        if sel.sum() < 30: return
        out = []
        for a in (0, .25, .5, .75, 1.):
            sc = np.where(ok, (1 - a) * P0 + a * DS, -99); j = sc.argmax(1); g = DT[np.arange(N), j][sel]; out.append('%.2f:%+.4f±%.4f(換%2.0f%%)' % (a, g.mean(), 1.96 * g.std() / math.sqrt(len(g)), 100 * (j[sel] != 0).mean()))
        print('%-10s %5d ' % (name, sel.sum()), ' '.join(out))
    al = nk > 1; rep('全部', al); tg = opp[:, :, 3].sum(1); rep('沒人宣告', al & (tg == 0)); rep('有人宣告', al & (tg > 0))
    for d in range(1, 6): rep('距離 %d' % d, al & (dist == d))
    for a, b in ((0, 12), (12, 24), (24, 36), (36, 99)): rep('第%d-%d張' % (a, b - 1), al & (turn >= a) & (turn < b))
