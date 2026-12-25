# 用法：python3 test_core.py <libtest.so> [隨機種子]
import ctypes as C, random, sys, time
from ref import *
lib = C.CDLL(sys.argv[1]); lib.t_waits.restype = C.c_ulonglong; lib.t_name.restype = C.c_char_p; lib.t_init()
FB = {'聽牌': 1, '地聽': 2, '槓上開花': 4, '海底撈月': 8, '搶槓': 16, '天胡': 32, '地胡': 64, '人胡': 128, '八仙過海': 256, '七搶一': 512}
def arr(x): return (C.c_ubyte * len(x))(*x)
def cscore(c, melds, win, sd, seat, rnd, fl=0, flags=()):
    ids, vals, n = (C.c_int * 32)(), (C.c_int * 32)(), C.c_int()
    r = lib.t_score(arr(c), arr([m[0] for m in melds] + [0]), arr([m[1] for m in melds] + [0]), len(melds), win, int(sd), seat, rnd, fl, sum(FB[f] for f in flags), ids, vals, C.byref(n))
    if r < 0: return None
    return r, {lib.t_name(ids[i]).decode(): vals[i] for i in range(n.value)}
def mask(m): return [t for t in range(34) if m >> t & 1]

# ---------- 截圖裡的例子 ----------
E, SO, WE, N = 0, 1, 2, 3
def ex(name, hand, win, want, melds=(), sd=False, seat=N, rnd=E, fl='', flags=(), tot=None):
    c = parse(hand); w = tile(win); c[w] += 1; ms = [(y, tile(t)) for y, t in melds]
    a, b = cscore(c, ms, w, sd, seat, rnd, flowers(fl), flags), score(c, ms, w, sd, seat, rnd, flowers(fl), flags)
    ok = a and b and a[0] == b[0] and a[1] == b[1] and all(a[1].get(k, 0) == v for k, v in want.items()) and (tot is None or a[0] == tot)
    print('OK ' if ok else '錯 ', name, a, '' if a == b else ('對照版', b)); return bool(ok)
R = []
R.append(ex('八仙過海（手牌也胡）', '23444555777筒 北北 中中中', '1筒', {'槓上開花': 1, '自摸': 1, '三元牌': 1, '湊一色': 4, '四暗刻': 5, '八仙過海': 8}, sd=True, seat=E, rnd=E, fl=FL, flags=['槓上開花', '八仙過海'], tot=20))
R.append(ex('七搶一（一）南風圈上家開門', '11444555777萬 發發', '發', {'槓上開花': 1, '三元牌': 1, '圈風': 1, '門風': 1, '碰碰胡': 4, '湊一色': 4, '四暗刻': 5, '七搶一': 8}, melds=[(2, '南')], sd=True, seat=SO, rnd=SO, fl=FL, flags=['槓上開花', '七搶一'], tot=25))
R.append(ex('七搶一（二）西風圈對家開門：各家 9 台', '34567條 88899萬 西西西 白白白', '2條', {'槓上開花': 1, '門清自摸': 3, '三元牌': 1, '圈風': 1, '門風': 1, '三暗刻': 2}, sd=True, seat=WE, rnd=WE, flags=['槓上開花'], tot=9))
R.append(ex('　同上，另二家再加 秋1＋花槓2', '34567條 88899萬 西西西 白白白', '2條', {'花牌': 1, '花槓': 2}, sd=True, seat=WE, rnd=WE, fl='春秋冬梅蘭菊竹', flags=['槓上開花'], tot=12))
R.append(ex('大四喜', '678萬 33筒 東東東 南南南 西西西 北北', '北', {'大四喜': 16}, seat=E, rnd=SO))
R.append(ex('小四喜', '77筒 444條 東東東 南南 西西西 北北北', '7筒', {'小四喜': 8, '圈風': 1, '門風': 1}, seat=N, rnd=E))
R.append(ex('大三元', '23條 56799萬 中中中 發發發 白白白', '1條', {'大三元': 8}))
R.append(ex('小三元', '456777條 789筒 中中中 發發 白白', '白', {'小三元': 4}))
R.append(ex('字一色', '東東東 西西西 中中中 白白白 發發 北北', '北', {'字一色': 8}, seat=SO, rnd=SO))
R.append(ex('清一色', '1112334456667788條', '9條', {'清一色': 8}))
R.append(ex('湊一色', '34567888筒 中中中 南南南 西西', '2筒', {'湊一色': 4, '三元牌': 1}))
R.append(ex('五暗刻', '111666筒 3338條 777萬 中中中', '8條', {'五暗刻': 8, '碰碰胡': 4, '單吊': 1}))
R.append(ex('四暗刻', '222筒 888條 11123萬 東東東 白白', '4萬', {'四暗刻': 5}))
R.append(ex('三暗刻', '444678筒 555條 78萬 中中 發發發', '6萬', {'三暗刻': 2}))
R.append(ex('碰碰胡', '222666筒 555條 11666萬 南南', '1萬', {'碰碰胡': 4, '四暗刻': 5}))
R.append(ex('平胡', '123345萬 45789筒 23499條', '3筒', {'平胡': 2, '門清': 1}, tot=3))
R.append(ex('平胡例外 1：12345 胡 3', '12345萬 345789筒 23499條', '3萬', {'平胡': 0, '邊張': 0, '門清': 1}, tot=1))
R.append(ex('　同一副胡 6 就是平胡', '12345萬 345789筒 23499條', '6萬', {'平胡': 2}, tot=3))
R.append(ex('平胡例外 2：56789 胡 7', '56789萬 345789筒 23499條', '7萬', {'平胡': 0, '邊張': 0}, tot=1))
R.append(ex('平胡例外 3：4566 胡 3', '4566萬 345789筒 234789條', '3萬', {'平胡': 0}, tot=1))
R.append(ex('平胡例外 3：4566 胡 6', '4566萬 345789筒 234789條', '6萬', {'平胡': 0}, tot=1))
R.append(ex('平胡例外 4：2345 胡 5', '345567萬 234567筒 2345條', '5條', {'平胡': 0, '單吊': 0}, tot=1))
R.append(ex('中洞', '333567789筒 23444條 46萬', '5萬', {'中洞': 1}))
R.append(ex('邊張', '111筒 1244567條 234678萬', '3條', {'邊張': 1}))
R.append(ex('單吊', '234456筒 667788條 222萬 中', '中', {'單吊': 1}))
M5 = [(1, '1條'), (1, '4筒'), (2, '9筒'), (1, '7條'), (2, '2萬')]
R.append(ex('全求人（官網台數表：不計單釣）', '5萬', '5萬', {'全求人': 2, '單吊': 0}, melds=M5, tot=2))
R.append(ex('半求人（官網台數表：不計單釣）', '5萬', '5萬', {'半求人': 1, '自摸': 1, '單吊': 0}, melds=M5, sd=True, tot=2))
R.append(ex('五組外露但有一組暗槓：不是全求人，照算單吊', '5萬', '5萬', {'全求人': 0, '單吊': 1}, melds=M5[:4] + [(4, '2萬')], tot=1))
c = parse('1112334456667788條'); w = waits(c, []); w2 = mask(lib.t_waits(arr(c), arr([0]), arr([0]), 0)); print('清一色例子聽', len(w), '洞', w == w2); R.append(len(w) == 7 and w == w2)
# ---------- 六段錄影裡真的發生過的胡牌（不含莊家、連莊） ----------
R.append(ex('錄影1 下家自摸 2筒（畫面 4 台含莊家）', '567萬 13筒 66筒 123條', '2筒', {'中洞': 1, '聽牌': 1, '自摸': 1}, melds=[(2, '南'), (1, '6萬')], sd=True, seat=E, rnd=E, flags=['聽牌'], tot=3))
R.append(ex('錄影2 對家胡 2筒（帳面 2 台）', '1113筒 123456條', '2筒', {'聽牌': 1, '花牌': 1}, melds=[(1, '1萬'), (3, '南')], seat=WE, rnd=E, fl='夏冬梅菊', flags=['聽牌'], tot=2))
R.append(ex('錄影5 我胡七萬（畫面 2 台含莊家）', '89萬 123筒 55筒', '7萬', {'邊張': 1}, melds=[(1, '3條'), (1, '7筒'), (1, '7條')], seat=WE, rnd=E, tot=1))
# ---------- 六段錄影的結算（第 6 段沒錄到結算畫面，不列） ----------
R.append(ex('錄影 1：下家自摸 2筒（畫面 4 台＝中洞、聽牌、自摸、莊家）', '567萬 1366筒 123條', '2筒', {'中洞': 1, '聽牌': 1, '自摸': 1}, melds=[(2, '南'), (1, '6萬')], sd=True, seat=E, rnd=E, fl='菊', flags=['聽牌'], tot=3))
R.append(ex('錄影 2：對家胡 2筒（付 200＝底＋2 台）', '1113筒 123456條', '2筒', {'聽牌': 1, '花牌': 1}, melds=[(1, '1萬'), (3, '南')], seat=WE, rnd=E, fl='夏冬梅菊', flags=['聽牌'], tot=2))
R.append(ex('錄影 3：上家胡 7筒（莊家付 250＝底＋3 台，含莊家 1）', '567萬 68筒 88條', '7筒', {'中洞': 1, '花牌': 1}, melds=[(1, '1條'), (1, '1筒'), (1, '5條')], seat=WE, rnd=E, fl='菊', tot=2))
R.append(ex('錄影 4：下家胡 8條（畫面 2 台＝聽牌、花牌）', '234萬 6799條', '8條', {'聽牌': 1, '花牌': 1}, melds=[(2, '北'), (2, '9筒'), (1, '1條')], seat=WE, rnd=E, fl='秋冬', flags=['聽牌'], tot=2))
R.append(ex('錄影 5：我胡 7萬（畫面 2 台＝邊張、莊家）', '89萬 12355筒', '7萬', {'邊張': 1}, melds=[(1, '3條'), (1, '7筒'), (1, '7條')], seat=WE, rnd=E, tot=1))
print('例子', sum(R), '/', len(R))

# ---------- 隨機對照 ----------
rng = random.Random(int(sys.argv[2]) if len(sys.argv) > 2 else 1)
def rand_melds(c, nm):
    ms = []
    while len(ms) < nm:
        y = rng.choice([1, 1, 2, 2, 3, 4])
        if y == 1:
            t = rng.randrange(3) * 9 + rng.randrange(7)
            if all(c[t + k] < 4 for k in range(3)):
                for k in range(3): c[t + k] += 1
                ms.append((1, t))
        else:
            t = rng.randrange(34); n = 3 if y == 2 else 4
            if c[t] + n <= 4: c[t] += n; ms.append((y, t))
    return ms
t0 = time.time(); bad = 0; nd = 0
while nd < 260:
    used = [0] * 34; nm = rng.choice([0, 0, 0, 1, 2, 3, 4, 5]); ms = rand_melds(used, nm); mode = rng.random(); suits = rng.sample(range(3), rng.choice([1, 2, 3]))
    pool = [t for t in range(34) for _ in range(4 - used[t]) if t >= 27 and mode < .7 or t < 27 and t // 9 in suits]
    n = 16 - 3 * nm + rng.randrange(2)
    if len(pool) < n: continue
    c = [0] * 34
    for t in rng.sample(pool, n): c[t] += 1
    nd += 1
    if lib.t_dist(arr(c), nm) != dist(c, nm): bad += 1; print('距離不同', c, nm, lib.t_dist(arr(c), nm), dist(c, nm))
print('距離隨機對照', nd, '不同', bad, '%.1fs' % (time.time() - t0)); tot_bad = bad
# 胡牌：先隨機組出能胡的牌，再比台數和每一項
t0 = time.time(); n = bad = 0
while time.time() - t0 < 10 and n < 60000:
    used = [0] * 34; nm = rng.choice([0, 0, 0, 1, 2, 3, 4, 5]); ms = rand_melds(used, nm); c = [0] * 34; ok = True
    bias = rng.random(); suits = rng.sample(range(3), rng.choice([1, 1, 2, 3])); kinds = [t for t in range(34) if (t >= 27 and bias < .6) or (t < 27 and t // 9 in suits)] or list(range(27))
    for _ in range(5 - nm):
        t = rng.choice(kinds)
        if rng.random() < (.75 if bias > .3 else .25) and t < 27:
            t -= max(0, t % 9 - 6); s = (t, t + 1, t + 2)
        else: s = (t, t, t)
        for x in s: c[x] += 1
    p = rng.choice(kinds); c[p] += 2
    if any(c[t] + used[t] > 4 for t in range(34)): continue
    win = rng.choice([t for t in range(34) if c[t]]); sd = rng.random() < .5; seat, rnd = rng.randrange(4), rng.randrange(4); fl = rng.choice([0, 0, rng.randrange(256)]); fs = [f for f in ('聽牌', '槓上開花') if rng.random() < .2 and (f == '聽牌' or sd)]
    if rng.random() < .1: fs = [rng.choice(['天胡', '地胡', '人胡', '地聽', '搶槓', '海底撈月', '八仙過海', '七搶一'])]
    if '搶槓' in fs or '人胡' in fs: sd = False
    if '天胡' in fs or '地胡' in fs or '海底撈月' in fs or '八仙過海' in fs or '七搶一' in fs: sd = True
    a = cscore(c, ms, win, sd, seat, rnd, fl, fs); b = score(c, ms, win, sd, seat, rnd, fl, fs); n += 1
    if a is None or a[0] != b[0] or sum(a[1].values()) != a[0]:
        bad += 1
        if bad < 6: print('台數不同', c, ms, win, sd, seat, rnd, fl, fs, a, b)
    c16 = list(c); c16[win] -= 1
    if n % 5 == 0:
        if waits(c16, ms) != mask(lib.t_waits(arr(c16), arr([m[0] for m in ms] + [0]), arr([m[1] for m in ms] + [0]), nm)): bad += 1; print('聽牌不同', c16, ms)
print('胡牌隨機對照', n, '不同', bad, '%.1fs' % (time.time() - t0)); tot_bad += bad
sys.exit(0 if all(R) and not tot_bad else 1)
