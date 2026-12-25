# AI 的估價準不準：自己和自己打，拿每一手估的平均輸贏對照整盤真正的輸贏。用法：python calib.py 網路.npz [秒數]
import sys, time; from tw import *
z = np.load(sys.argv[1]); cfg = tuple(int(v) for v in z['cfg']); sec = float(sys.argv[2]) if len(sys.argv) > 2 else 25
T = Trainer(*cfg, nenv=2048, cap=600000, seed=11); T.hyper(wd=0); T.set(0, z['p']); T.params(0, .4, 1); T.start()
for _ in range(10): T.iter(20, 1, 0, 0)
t = time.time(); n = b = v = 0; H = dict(win=0, ting=0, tai=0, turns=0, hands=0)
while time.time() - t < sec: s = T.iter(10, 6, 8, 0); n += s['n']; b += s['bias'] * s['n']; v += s['evmse'] * s['n']; h = s['hands']; H['hands'] += h; [H.__setitem__(k, H[k] + s[k] * h) for k in ('win', 'ting', 'tai', 'turns')]
h = H['hands']; print('%s：估價－真實 = %+.3f 台（±%.3f）；%d 筆、%d 盤；有人胡 %.1f%% 平均 %.2f 台 每盤宣告聽牌 %.2f 次' % ('/'.join(sys.argv[1].split('/')[-2:]), b / n, 1.96 * math.sqrt(v / n / (h * 4)), n, h, 100 * H['win'] / h, H['tai'] / h, H['ting'] / h))
