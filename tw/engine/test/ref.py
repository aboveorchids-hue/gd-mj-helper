# 另一套獨立寫法的算台與距離（慢，但照規則文字直接寫），只用來和 C 引擎對照
from itertools import combinations_with_replacement
from functools import lru_cache
import numpy as np

W, B, S = '萬', '筒', '條'
HON = '東南西北中發白'
FL = '春夏秋冬梅蘭菊竹'

def parse(s):
    """'23444筒 北北 中中中' → 張數表"""
    c = [0] * 34
    for part in s.replace('+', ' ').split():
        num = ''
        for ch in part:
            if ch.isdigit(): num += ch
            elif ch in '萬筒條':
                b = '萬筒條'.index(ch) * 9
                for d in num: c[b + int(d) - 1] += 1
                num = ''
            else: c[27 + HON.index(ch)] += 1
        assert not num, s
    return c

def tile(s):
    c = parse(s); assert sum(c) == 1; return c.index(1)

def flowers(s): return sum(1 << FL.index(x) for x in s if x in FL)

# ---------- 距離：列舉一門牌裡所有「j 組＋p 對」的牌型，看最少缺幾張 ----------
@lru_cache(None)
def shapes(j, p, hon=False):
    n = 7 if hon else 9
    sets = [tuple(3 if i == t else 0 for i in range(n)) for t in range(n)]
    if not hon: sets += [tuple(1 if t <= i <= t + 2 else 0 for i in range(n)) for t in range(7)]
    A = np.array(sets, dtype=np.int8)
    if j == 0: base = np.zeros((1, n), np.int8)
    else: base = np.array([A[list(cmb)].sum(0) for cmb in combinations_with_replacement(range(len(sets)), j)], np.int8)
    base = np.unique(base[(base <= 4).all(1)], axis=0) if len(base) else base
    if p:
        prs = np.eye(n, dtype=np.int8) * 2
        base = (base[:, None, :] + prs[None]).reshape(-1, n); base = np.unique(base[(base <= 4).all(1)], axis=0)
    return base

def suit_need(c, j, p, hon=False):
    m = shapes(j, p, hon)
    if len(m) == 0: return 99
    return int(np.maximum(m - np.array(c, np.int8), 0).sum(1).min())

def dist(c, nm):
    need = 5 - nm
    best = {(0, 0): 0}
    for s in range(4):
        part = c[s * 9:s * 9 + 9] if s < 3 else c[27:]
        nxt = {}
        for (j0, p0), d0 in best.items():
            for j in range(need - j0 + 1):
                for p in range(2 - p0):
                    d = d0 + suit_need(tuple(part), j, p, s == 3); key = (j0 + j, p0 + p)
                    if d < nxt.get(key, 99): nxt[key] = d
        best = nxt
    return best[(need, 1)]

# ---------- 拆牌 ----------
def decomps(c, need):
    out = []
    def rec(c, i, sets):
        while i < 34 and c[i] == 0: i += 1
        if i == 34:
            if len(sets) == need: out.append(list(sets))
            return
        if len(sets) == need: return
        if c[i] >= 3:
            c[i] -= 3; sets.append(('t', i)); rec(c, i, sets); sets.pop(); c[i] += 3
        if i < 27 and i % 9 < 7 and c[i + 1] and c[i + 2]:
            for k in range(3): c[i + k] -= 1
            sets.append(('s', i)); rec(c, i, sets); sets.pop()
            for k in range(3): c[i + k] += 1
    res = []
    for p in range(34):
        if c[p] >= 2:
            c[p] -= 2; out.clear(); rec(c, 0, []); c[p] += 2
            res += [(p, d) for d in [list(x) for x in out]]
    return res

def is_win(c, nm): return bool(decomps(list(c), 5 - nm))

def total(c, melds):
    a = list(c)
    for y, t in melds:
        if y == 1:
            for k in range(3): a[t + k] += 1
        else: a[t] += 3 if y == 2 else 4
    return a

def waits(c16, melds):
    a = total(c16, melds); r = []
    for t in range(34):
        if a[t] >= 4: continue
        c = list(c16); c[t] += 1
        if is_win(c, len(melds)): r.append(t)
    return r

# melds: [(類型 1吃 2碰 3明槓 4暗槓, 牌)]；flags: 集合
def score(c, melds, win, sd, seat, rnd, fl=0, flags=()):
    flags = set(flags); c = list(c); D = decomps(c, 5 - len(melds))
    if not D: return None
    c16 = list(c); c16[win] -= 1; ws = waits(c16, melds); only = len(ws) == 1
    A = total(c, melds); open_ = any(y != 4 for y, _ in melds); best = None
    suits = {t // 9 for t in range(27) if A[t]}; honor = any(A[t] for t in range(27, 34))
    # 平胡用：聽將眼＝16 張裡有五組＋一張單吊
    def eyewait():
        for t in range(34):
            if c16[t]:
                x = list(c16); x[t] -= 1; x2 = list(x)
                # 加一對不可能的將來檢查「剛好五組」：直接遞迴
                def rec(i, n):
                    while i < 34 and x2[i] == 0: i += 1
                    if i == 34: return n == 5 - len(melds)
                    if x2[i] >= 3:
                        x2[i] -= 3; ok = rec(i, n + 1); x2[i] += 3
                        if ok: return True
                    if i < 27 and i % 9 < 7 and x2[i + 1] and x2[i + 2]:
                        for k in range(3): x2[i + k] -= 1
                        ok = rec(i, n + 1)
                        for k in range(3): x2[i + k] += 1
                        if ok: return True
                    return False
                if rec(0, 0): return True
        return False
    for pair, sets in D:
        for role in range(-1, len(sets)):
            if role == -1:
                if pair != win: continue
                kind = '單吊'
            else:
                y, t = sets[role]
                if y == 't':
                    if t != win: continue
                    kind = '刻'
                else:
                    if not t <= win <= t + 2: continue
                    q = win - t; r = t % 9
                    kind = '中洞' if q == 1 else '邊張' if (q == 2 and r == 0) or (q == 0 and r == 6) else '兩面'
            it = {}
            if '天胡' in flags: it['天胡'] = 24
            if '地胡' in flags: it['地胡'] = 16
            if '人胡' in flags: it['人胡'] = 8
            blessed = '天胡' in flags or '地胡' in flags
            ak = sum(1 for y, _ in melds if y == 4) + sum(1 for i, (y, _) in enumerate(sets) if y == 't' and not (i == role and not sd))
            conc = not open_; zimo = sd and '七搶一' not in flags
            if '地聽' in flags and '人胡' not in flags:
                it['地聽'] = 4
                if zimo: it['自摸'] = 2
            else:
                if ('聽牌' in flags or '地聽' in flags) and not blessed: it['聽牌'] = 1
                if not blessed:
                    if conc and ak < 4: it['門清自摸' if zimo else '門清'] = 3 if zimo else 1
                    elif zimo: it['自摸'] = 1
            if '槓上開花' in flags: it['槓上開花'] = 1
            if '海底撈月' in flags: it['海底撈月'] = 1
            if '搶槓' in flags: it['搶槓'] = 1
            wt = [t for t in range(27, 31) if A[t] >= 3]; dg = [t for t in range(31, 34) if A[t] >= 3]
            if len(wt) == 4: it['大四喜'] = 16
            else:
                if len(wt) == 3 and 27 <= pair <= 30: it['小四喜'] = 8
                if 27 + rnd in wt: it['圈風'] = 1
                if 27 + seat in wt: it['門風'] = 1
            if len(dg) == 3: it['大三元'] = 8
            elif len(dg) == 2 and pair >= 31: it['小三元'] = 4
            elif dg: it['三元牌'] = len(dg)
            if '八仙過海' in flags: it['八仙過海'] = 8
            elif '七搶一' in flags: it['七搶一'] = 8
            else:
                f = g = 0
                for s in range(2):
                    q = (fl >> 4 * s) & 15
                    if q == 15: g += 2
                    elif q >> seat & 1: f += 1
                if f: it['花牌'] = f
                if g: it['花槓'] = g
            trips = all(y == 't' for y, _ in sets) and all(y != 1 for y, _ in melds)
            seqs = all(y == 's' for y, _ in sets) and all(y == 1 for y, _ in melds)
            if not suits: it['字一色'] = 8
            elif len(suits) == 1: it['湊一色' if honor else '清一色'] = 4 if honor else 8
            if ak >= 3: it[{3: '三暗刻', 4: '四暗刻', 5: '五暗刻'}[ak]] = {3: 2, 4: 5, 5: 8}[ak]
            if trips and suits: it['碰碰胡'] = 4
            if len(melds) == 5 and all(y != 4 for y, _ in melds): it['半求人' if sd else '全求人'] = 1 if sd else 2
            if only and kind in ('單吊', '中洞', '邊張') and '全求人' not in it and '半求人' not in it: it[kind] = 1  # 官網：全求人、半求人不計單釣
            if seqs and not honor and pair < 27 and not fl and not sd and kind == '兩面':
                r = win % 9; bad = False
                for lo, w in ((0, 2), (7, 6)):
                    if r == w:
                        x = list(c); p = win - r + lo
                        if x[p] and x[p + 1] and x[win]:
                            x[p] -= 1; x[p + 1] -= 1; x[win] -= 1
                            if decomps(x, 4 - len(melds)): bad = True
                if not bad and not eyewait(): it['平胡'] = 2
            tot = sum(it.values())
            if best is None or tot > best[0]: best = (tot, it)
    return best
