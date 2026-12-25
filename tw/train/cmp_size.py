# 同一批（規則型）資料、同樣樣本數，不同大小的網路學得多好；用同一份保留的牌局當考題
import sys, time
from tw import *
N = float(sys.argv[1]) * 1e6
def held(cfg):
    E = Trainer(*cfg, nenv=2048, cap=500000, seed=99); E.params(.12, .4, 1, boot=1); E.hyper(wd=0); E.start()
    for _ in range(36): E.iter(10, 1, 0, 0)
    return E
for a in sys.argv[2:]:
    cfg = tuple(int(v) for v in a.split(',')); E = held(cfg); T = Trainer(*cfg, nenv=2048, cap=600000, seed=7); T.params(.12, .4, 1, boot=1); T.hyper(); T.start()
    for _ in range(20): T.iter(10, 1, 0, 0)
    n = 0; t = time.time(); k = 0; tot = N / 1024
    while n < N:
        lr = 2e-3 * min(1, (k + 1) / 200) * (0.5 * (1 + math.cos(math.pi * min(1, k / tot))) * .98 + .02); s = T.iter(100, 1, 8, lr); n += s['n']; k += 100
    dt = time.time() - t; E.set(0, T.get(1)); s = E.iter(300, 0, 8, 0.0)
    print(cfg, '參數 %d %.2fM筆 %.0f秒' % (T.np, n / 1e6, dt), '考題：ce %.4f val %.4f evmse %.3f/%.3f aux %.3f/%.4f' % (s['ce'], s['val'], s['evmse'], s['evvar'], s['auxr'], s['auxw']), flush=True)
