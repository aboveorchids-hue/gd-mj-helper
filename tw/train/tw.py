# 自我對打／訓練函式庫（C）的 Python 介面
import os, ctypes as C, numpy as np, math
LIBPATH = os.environ.get('TWLIB', os.path.join(os.path.dirname(os.path.abspath(__file__)), '../engine/libtw.so'))
lib = C.CDLL(LIBPATH); P = C.c_void_p; F = C.c_float; I = C.c_int
lib.tr_new.restype = P; lib.tr_new.argtypes = [I, I, I, I, I, C.c_ulonglong, I]
lib.tr_np.restype = C.c_long; lib.tr_np.argtypes = [P]
lib.tr_get.argtypes = [P, I, P]; lib.tr_set.argtypes = [P, I, P]; lib.tr_setopt.argtypes = [P, P, P, C.c_long]; lib.tr_unset.argtypes = [P, I]; lib.tr_start.argtypes = [P]
lib.tr_params.argtypes = [P] + [F] * 7; lib.tr_hyper.argtypes = [P] + [F] * 5; lib.tr_iter.argtypes = [P, I, I, I, F, P]
lib.tr_arena.argtypes = [P, C.c_long, C.c_ulonglong, P, P, I, I, I, I, F, F]; lib.tr_fwd.argtypes = [P] * 5; lib.tr_bwd.argtypes = [P] * 4; lib.tr_offsets.argtypes = [P, P]
lib.tr_net.argtypes = [P, I, I, I, I, P]; lib.tr_tta.argtypes = [P, I, I]; lib.tr_ens.argtypes = [P, I, I]; lib.tr_teach.argtypes = [P, I]
lib.tr_oracle.restype = C.c_long; lib.tr_oracle.argtypes = [P, I, I, I, C.c_ulonglong]; lib.tr_ohyper.argtypes = [P, F, F, F, I, F, F]; lib.tr_oget.argtypes = [P, I, P]; lib.tr_oset.argtypes = [P, P, P, P, C.c_long]
lib.tr_branch.argtypes = [P, I, F, F, F, I]; lib.tr_sync.argtypes = [P]; lib.tr_self.argtypes = [P, I]; lib.tr_bw.argtypes = [P, F, F]; lib.tr_fixd.argtypes = [P, I]; lib.tr_nd.argtypes = [P, I]; lib.tr_bstats.argtypes = [P, P]
NC = lib.dims(0); NG = lib.dims(1); NT = 4
def ptr(a): return a.ctypes.data

class Trainer:
    def __init__(s, H=96, L=5, HG=96, nenv=1024, cap=0, seed=1, nt=NT): s.cfg = (H, L, HG); s.t = lib.tr_new(H, L, HG, nenv, cap, seed, nt); s.np = lib.tr_np(s.t); s.nt = nt; s.out = np.zeros(32)
    def get(s, which=0): a = np.zeros(s.np, np.float32); lib.tr_get(s.t, which, ptr(a)); return a
    def set(s, k, p): p = np.ascontiguousarray(p, np.float32); assert p.size == s.np; lib.tr_set(s.t, k, ptr(p))
    def net(s, k, cfg, p): lib.tr_net(s.t, k, *cfg, ptr(np.ascontiguousarray(p, np.float32))) # 別的大小的網路（不能比自己大）
    def tta(s, k, n): lib.tr_tta(s.t, k, n)
    def teach(s, on): lib.tr_teach(s.t, on)
    # 全知評分網路（只在訓練時用）
    def oracle(s, cfg, seed=7): s.ocfg = cfg; s.onp = lib.tr_oracle(s.t, *cfg, seed)
    def ohyper(s, mix, all, tau=.3, only=0, lrk=1., lam=1.): lib.tr_ohyper(s.t, mix, all, tau, only, lrk, lam)
    def oget(s, which=0): a = np.zeros(s.onp, np.float32); lib.tr_oget(s.t, which, ptr(a)); return a
    def oset(s, p, m=None, v=None, step=0): c = lambda x: ptr(np.ascontiguousarray(x, np.float32)); lib.tr_oset(s.t, c(p), c(m) if m is not None else None, c(v) if v is not None else None, step)
    # 分岔訓練：nmain 每個執行緒幾桌正常打；frac 回放區分多少給分岔；brw 分岔樣本每個選項的權重
    def branch(s, nmain, pb=.3, frac=.5, brw=1., center=1): lib.tr_branch(s.t, nmain, pb, frac, brw, center)
    def bw(s, brw, evw): lib.tr_bw(s.t, brw, evw)
    def fixd(s, on): lib.tr_fixd(s.t, on) # 1：各家摸牌順序固定；2：馬上放槍用機率算
    def nd(s, n): lib.tr_nd(s.t, n) # 分岔回到我時，換 n 張不同的摸牌平均
    def sync(s): lib.tr_sync(s.t) # 打牌的人換成最新的平均版權重
    def self(s, k): lib.tr_self(s.t, k)
    def bstats(s): o = np.zeros(8); lib.tr_bstats(s.t, ptr(o)); n = max(1, o[3]); return dict(done=o[0], queue=o[1], ce=o[2] / n, dmse=o[4] / n, dvar=o[5] / n, n=o[3])
    def setopt(s, m, v, step): lib.tr_setopt(s.t, ptr(np.ascontiguousarray(m, np.float32)), ptr(np.ascontiguousarray(v, np.float32)), step)
    def unset(s, k): lib.tr_unset(s.t, k)
    def params(s, eps=0, tau=.4, lam=1, pheur=0, pstyle=0, pold=0, boot=0): lib.tr_params(s.t, eps, tau, lam, pheur, pstyle, pold, boot)
    def hyper(s, wd=0.01, clip=1., ema=.999, aux=.05, ev=0.): lib.tr_hyper(s.t, wd, clip, ema, aux, ev)
    def start(s): lib.tr_start(s.t)
    def iter(s, iters, env, chunks, lr):
        lib.tr_iter(s.t, iters, env, chunks, lr, ptr(s.out)); o = s.out; n = max(1, o[7]); h = max(1, o[20])
        return dict(ce=o[0] / n, val=o[1] / n, evmse=o[2] / n, evvar=o[3] / n, bias=o[4] / n, auxr=o[5] / n, auxw=o[6] / n, n=o[7], gn=o[8] / max(1, iters), tE=o[14], tN=o[15], tT=o[13], rows=o[16], step=int(o[17]), hands=o[20], win=o[21] / h, zimo=o[22] / h, draw=o[23] / h, tai=o[24] / max(1, o[21]), turns=o[25] / h, samples=o[26], ting=o[27] / h, passron=o[28] / max(1, o[29]), oce=o[9] / n, oev=o[10] / n, pev=o[11] / n, all=o[12] / n)

_arenas = {}
def arena(cfg, pA, pB, deals, seed=1, seats=0b0101, r=0, rake=0, nenv=2048, cfgB=None, ttaA=1, ttaB=1, moreA=(), moreB=()):
    """同一副牌輪流換位子打；pA／pB：權重（None＝規則型對手）；moreA／moreB：再一起平均的網路 [(大小, 權重)]（兩邊合計最多 2 個）。回傳 A 每盤平均比 B 多贏幾台"""
    cfgB = cfgB or cfg; big = tuple(max(x) for x in zip(cfg, cfgB, *[c for c, _ in [*moreA, *moreB]])); key = (big, nenv)
    if key not in _arenas: _arenas[key] = Trainer(*big, nenv=nenv)
    T = _arenas[key]; A = B = -1; T.tta(0, ttaA); T.tta(1, ttaB); k = 2; assert len(moreA) + len(moreB) <= 2
    for w, more in ((0, moreA), (1, moreB)):
        m = 0
        for c, p in more: T.net(k, c, p); m |= 1 << k; k += 1
        lib.tr_ens(T.t, w, m)
    if pA is not None: T.net(0, cfg, pA); A = 0
    if pB is not None: T.net(1, cfgB, pB); B = 1
    mirror = 2 if seats == 0b0101 else 4; J = deals * mirror; res = np.zeros((J, 4), np.float32); rp = np.zeros((J, 4), np.int32)
    lib.tr_arena(T.t, J, seed, ptr(res), ptr(rp), A, B, seats, mirror, r, rake)
    a = (rp & 255).astype(np.int8) == A; per = np.where(a, res, 0).sum(1) / a.sum(1); oth = np.where(~a, res, 0).sum(1) / (~a).sum(1); d = (per - oth).reshape(deals, mirror).mean(1); own = per.reshape(deals, mirror).mean(1)
    def st(m): w = rp[m]; return dict(win=(w >> 8 & 1).mean(), zimo=(w >> 9 & 1).mean(), deal=(w >> 10 & 1).mean(), tai=(w >> 16)[(w >> 8 & 1) == 1].mean(), ting=(w >> 11 & 1).mean(), meld=(w >> 12 & 7).mean())
    return dict(diff=d.mean(), se=d.std() / math.sqrt(deals), own=own.mean(), own_se=own.std() / math.sqrt(deals), oth=oth.mean(), A=st(a), B=st(~a))
def show(name, r):
    f = lambda s: '胡%4.1f%% 自摸%4.1f%% 放槍%4.1f%% 台%.2f 聽%2.0f%% 副露%.2f' % (100 * s['win'], 100 * s['zimo'], 100 * s['deal'], s['tai'], 100 * s['ting'], s['meld'])
    return '%s 差 %+.3f±%.3f 台/盤（自己 %+.3f±%.3f）| A %s | B %s' % (name, r['diff'], 1.96 * r['se'], r['own'], 1.96 * r['own_se'], f(r['A']), f(r['B']))
