# 自我對打訓練。用法：python train.py 存檔資料夾 [--cfg 96,5,96] [--minutes 180] [--boot 6]（單位：百萬筆）
#   階段一（暖身）：看規則型對手怎麼打、結果如何，學會估價
#   （有 --teacher 時改成：看上一代 AI 怎麼打，跳過規則型暖身）
#   階段二（自我對打）：照自己的估價打，邊打邊修正；對手混入規則型、各種風格、舊版自己
import argparse, time, json, os, sys
from tw import *
ap = argparse.ArgumentParser(); ap.add_argument('out'); ap.add_argument('--cfg', default='96,5,96'); ap.add_argument('--minutes', type=float, default=180); ap.add_argument('--boot', type=float, default=6); ap.add_argument('--lr', type=float, default=1.5e-3); ap.add_argument('--seed', type=int, default=1)
ap.add_argument('--nenv', type=int, default=2048); ap.add_argument('--cap', type=int, default=1200000); ap.add_argument('--chunks', type=int, default=16); ap.add_argument('--evalmin', type=float, default=12); ap.add_argument('--deals', type=int, default=1500); ap.add_argument('--init', default=''); ap.add_argument('--env', type=int, default=3); ap.add_argument('--lamend', type=float, default=.8); ap.add_argument('--eps0', type=float, default=.08); ap.add_argument('--eps1', type=float, default=.03); ap.add_argument('--teacher', default=''); ap.add_argument('--teachmin', type=float, default=15); ap.add_argument('--ref', default=''); ap.add_argument('--oracle', default='', help='全知評分網路的大小，例如 64,4,64；或含全知評分的存檔'); ap.add_argument('--orcmin', type=float, default=5); ap.add_argument('--mix', type=float, default=.75); ap.add_argument('--all', type=float, default=1.); ap.add_argument('--lam0', type=float, default=1.)
a = ap.parse_args(); cfg = tuple(int(v) for v in a.cfg.split(',')); os.makedirs(a.out, exist_ok=True); log = open(a.out + '/log.txt', 'a')
def say(*x): m = ' '.join(str(v) for v in x); print(m, flush=True); log.write(m + '\n'); log.flush()
T = Trainer(*cfg, nenv=a.nenv, cap=a.cap, seed=a.seed); T.hyper(); t0 = time.time(); el = lambda: (time.time() - t0) / 60
def save(name, full=False):
    d = dict(cfg=np.array(cfg), p=T.get(1).astype(np.float32))
    if full: d.update(raw=T.get(0), m=T.get(2), v=T.get(3), step=T.out[17])
    if full and a.oracle: d.update(ocfg=np.array(T.ocfg), op=T.oget(0), om=T.oget(2), ov=T.oget(3))
    np.savez(a.out + '/%s.tmp.npz' % name, **d); os.replace(a.out + '/%s.tmp.npz' % name, a.out + '/%s.npz' % name)
def stat(tag, s, dt): say('%s %5.1f分 步%d 訓練%.2fM/s' % (tag, el(), s['step'], s['n'] / dt / 1e6), 'ce %.4f 台 %.3f ev %.2f/%.2f 偏 %+.3f aux %.3f/%.3f | 胡 %.1f%% 自摸 %.1f%% 流局 %.1f%% 台 %.2f 打牌 %.1f 聽 %.2f 放過 %.3f | 用/產 %.2f' % (s['ce'], s['val'], s['evmse'], s['evvar'], s['bias'], s['auxr'], s['auxw'], 100 * s['win'], 100 * s['zimo'], 100 * s['draw'], s['tai'], s['turns'], s['ting'], s['passron'], s['n'] / max(1, s['samples'])), ('| 全知 ce %.3f 誤差 %.2f（公開 %.2f） 其他選項 %.4f' % (s['oce'], s['oev'], s['pev'], s['all'])) if a.oracle else '')
best = {}
def evalu(tag):
    r = arena(cfg, T.get(1), None, a.deals, seed=12345); say(tag + ' ' + show('對規則型', r))
    if a.ref: z = np.load(a.ref); r = arena(cfg, T.get(1), z['p'], a.deals, seed=54321, cfgB=tuple(int(v) for v in z['cfg'])); say(tag + ' ' + show('對' + a.ref.split('/')[-2], r))
batch = a.chunks * 4 * 32
if a.oracle:
    if a.oracle.endswith('.npz'): oz = np.load(a.oracle); T.oracle(tuple(int(v) for v in oz['ocfg'])); T.oset(oz['op'], oz['om'], oz['ov'], int(oz['step']))
    else: oz = None; T.oracle(tuple(int(v) for v in a.oracle.split(',')))
    T.ohyper(a.mix, a.all)
if a.init: z = np.load(a.init); T.set(0, z['raw'] if 'raw' in z else z['p']); 'm' in z and T.setopt(z['m'], z['v'], int(z['step']))
elif a.teacher: # 跟上一代學：照老師打（帶一點亂打），用老師的估價當後續
    z = np.load(a.teacher); T.net(1, tuple(int(v) for v in z['cfg']), z['p']); T.teach(1); T.params(.1, .35, .9, pheur=.15, pstyle=.08); T.start(); k = 0
    for _ in range(20): T.iter(10, 1, 0, 0)
    lastP = 0
    while el() < a.teachmin:
        f = el() / a.teachmin; lr = 2.5e-3 * min(1, (k + 1) / 200) * (.5 * (1 + math.cos(math.pi * f)) * .6 + .4); t = time.time(); s = T.iter(60, 1, a.chunks, lr); k += 60
        if el() - lastP > 1: lastP = el(); stat('跟老師', s, time.time() - t)
    T.teach(0); save('boot', True); evalu('跟老師學完')
else:
    T.params(.12, .4, 1, boot=1, pheur=.0, pstyle=0); T.start()
    for _ in range(20): T.iter(10, 1, 0, 0)
    n = 0; k = 0; tot = a.boot * 1e6 / batch
    while n < a.boot * 1e6:
        lr = 2.5e-3 * min(1, (k + 1) / 200) * (.5 * (1 + math.cos(math.pi * min(1, k / tot))) * .7 + .3); t = time.time(); s = T.iter(100, 1, a.chunks, lr); n += s['n']; k += 100
        if k % 400 == 0: stat('暖身', s, time.time() - t)
    save('boot', True); evalu('暖身完')
# 自我對打
if not a.teacher: T.set(1, T.get(1)) # 有老師時，一開始的「舊版對手」就是老師
frac = 0; T.params(a.eps0, .4, 1, pheur=.2, pstyle=.08, pold=.1); T.start()
for _ in range(15): T.iter(20, 1, 0, 0) # 換掉回放區裡的舊資料
if a.oracle and oz is None and a.orcmin > 0: # 先只教全知評分（真正的 AI 不動）
    T.params(a.eps0, .3, a.lamend, pheur=.2, pstyle=.08, pold=.1); T.ohyper(a.mix, a.all, only=1); t1 = time.time(); k = 0; lastP = 0
    while (time.time() - t1) / 60 < a.orcmin:
        f = (time.time() - t1) / 60 / a.orcmin; t = time.time(); s = T.iter(60, 1, a.chunks, 2.5e-3 * min(1, (k + 1) / 100) * (1 - .6 * f)); k += 60
        if time.time() - lastP > 60: lastP = time.time(); say('全知暖身 %.1f分 ce %.4f 誤差 %.2f %.1fK/s' % (el(), s['oce'], s['oev'], s['n'] / (time.time() - t) / 1e3))
    T.ohyper(a.mix, a.all)
start = el(); lastE = el(); k = 0; ver = 0; lastS = time.time(); acc = []
while el() < a.minutes:
    frac = min(1, (el() - start) / max(1e-9, a.minutes - start)); lr = a.lr * (.5 * (1 + math.cos(math.pi * frac)) * .96 + .04) * min(1, (k + 1) / 100); lam = a.lam0 - (a.lam0 - a.lamend) * min(1, frac * 2.5); eps = a.eps0 + (a.eps1 - a.eps0) * frac
    T.params(eps, .4 - .15 * frac, lam, pheur=.2, pstyle=.08, pold=.1); t = time.time(); s = T.iter(60, a.env, a.chunks, lr); k += 60
    if time.time() - lastS > 60: lastS = time.time(); stat('自打 λ%.2f lr%.1e' % (lam, lr), s, time.time() - t)
    if el() - lastE > a.evalmin: lastE = el(); ver += 1; save('last', True); save('v%03d' % ver); evalu('第%d版 %.0f分' % (ver, el())); T.set(1, T.get(1))
save('last', True); save('final'); a.deals *= 3; evalu('完成 %.0f分' % el())
