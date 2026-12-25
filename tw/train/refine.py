# 第二階段：分岔訓練。從同一個局面把前幾名的選項用同一副牌各打一圈，拿 AI 自己的估價收尾當目標（雜訊比整盤輸贏小幾十倍）
# 用法：python refine.py 存檔資料夾 --init 起點.npz [--cfg 96,5,96（和起點不同大小時，先跟起點學 --teachmin 分鐘）] [--minutes 20] [--ref 對照.npz]
import argparse, time, os; from tw import *
ap = argparse.ArgumentParser(); A = ap.add_argument; A('out'); A('--init', required=True); A('--cfg', default=''); A('--minutes', type=float, default=20); A('--teachmin', type=float, default=10); A('--lr', type=float, default=8e-4); A('--lrt', type=float, default=2.5e-3); A('--lam0', type=float, default=.85); A('--lamend', type=float, default=.7); A('--eps0', type=float, default=.08); A('--eps1', type=float, default=.04); A('--evw', type=float, default=.1); A('--brw', type=float, default=1.); A('--center', type=int, default=1); A('--fixd', type=int, default=3); A('--nd', type=int, default=4); A('--pre', type=float, default=2.5, help='先只用整盤輸贏學幾分鐘（宣告聽牌後的局面以前沒學過）')
A('--nenv', type=int, default=2048); A('--nmain', type=int, default=128); A('--pb', type=float, default=.3); A('--frac', type=float, default=.5); A('--cap', type=int, default=1000000); A('--chunks', type=int, default=16); A('--env', type=int, default=3); A('--seed', type=int, default=3); A('--ref', default=''); A('--deals', type=int, default=3000); A('--evalmin', type=float, default=10); A('--ema', type=float, default=.999); A('--cont', type=int, default=0, help='1＝接著上次的存檔（含最佳化狀態）')
a = ap.parse_args(); os.makedirs(a.out, exist_ok=True); log = open(a.out + '/log.txt', 'a'); t0 = time.time(); el = lambda: (time.time() - t0) / 60
def say(*x): m = ' '.join(str(v) for v in x); print(m, flush=True); log.write(m + '\n'); log.flush()
z = np.load(a.init); c0 = tuple(int(v) for v in z['cfg']); cfg = tuple(int(v) for v in a.cfg.split(',')) if a.cfg else c0; T = Trainer(*cfg, nenv=a.nenv, cap=a.cap, seed=a.seed); T.hyper(ev=a.evw, ema=a.ema); T.branch(a.nmain, a.pb, a.frac, a.brw, a.center); T.fixd(a.fixd); T.nd(a.nd); teach = cfg != c0
if teach: T.net(2, c0, z['p']); T.self(2)
else: T.set(0, z['raw'] if a.cont and 'raw' in z else z['p']); a.cont and T.setopt(z['m'], z['v'], int(z['step'])); T.sync()
T.net(1, c0, z['p'])
def save(name, full=False):
    d = dict(cfg=np.array(cfg), p=T.get(1).astype(np.float32)); full and d.update(raw=T.get(0), m=T.get(2), v=T.get(3), step=T.out[17]); np.savez(a.out + '/%s.tmp.npz' % name, **d); os.replace(a.out + '/%s.tmp.npz' % name, a.out + '/%s.npz' % name)
def evalu(tag, deals):
    for f in a.ref.split(',') if a.ref else ['heur']:
        if f == 'heur': r = arena(cfg, T.get(1), None, deals, seed=12345)
        else: y = np.load(f); r = arena(cfg, T.get(1), y['p'], deals, seed=54321, cfgB=tuple(int(v) for v in y['cfg']))
        say(tag, show('對' + '/'.join(f.split('/')[-2:]), r))
T.params(a.eps0, .4, a.lam0, pheur=.2, pstyle=.08, pold=.1); T.start()
for _ in range(12): T.iter(20, 1, 0, 0) # 先存一些樣本
k = 0; lastS = lastE = time.time(); synced = not teach
if a.pre > 0 and not teach:
    T.bw(0, 0); T.params(a.eps0, .4, 1., pheur=.2, pstyle=.08, pold=.1); t1 = time.time()
    while time.time() - t1 < a.pre * 60: s = T.iter(40, a.env, a.chunks, 4e-4 * min(1, (k + 1) / 100)); k += 40; T.sync()
    say('先學 %.1f分 ev %.2f/%.2f 偏 %+.3f' % (el(), s['evmse'], s['evvar'], s['bias'])); T.bw(a.brw, a.evw)
while el() < a.minutes:
    if teach and el() < a.teachmin: f = el() / a.teachmin; lr = a.lrt * min(1, (k + 1) / 200) * (.5 * (1 + math.cos(math.pi * f)) * .6 + .4); lam = a.lam0; eps = a.eps0
    else:
        b = a.teachmin if teach else 0; f = min(1, (el() - b) / max(1e-9, a.minutes - b)); lr = a.lr * (.5 * (1 + math.cos(math.pi * f)) * .97 + .03) * min(1, (k + 1) / 100); lam = a.lam0 + (a.lamend - a.lam0) * f; eps = a.eps0 + (a.eps1 - a.eps0) * f
        if not synced: synced = True; save('teach', True); evalu('跟老師學完 %.0f分' % el(), a.deals)
        T.sync()
    T.params(eps, .4 - .15 * f, lam, pheur=.2, pstyle=.08, pold=.1); t = time.time(); s = T.iter(40, a.env, a.chunks, lr); q = T.bstats(); k += 40; dt = time.time() - t
    if time.time() - lastS > 45: lastS = time.time(); say('%s %5.1f分 步%d λ%.2f lr%.1e | 正常 %.1fK/s ce %.4f ev %.2f/%.2f 偏 %+.3f | 分岔 產%.1fK/s 用%.1fK/s 佇列%d ce %.4f 選項差誤差 %.4f/%.4f | 胡 %.1f%% 台 %.2f 打牌 %.1f 聽 %.2f' % ('跟老師' if not synced else '分岔', el(), s['step'], lam, lr, s['n'] / dt / 1e3, s['ce'], s['evmse'], s['evvar'], s['bias'], q['done'] / dt / 1e3, q['n'] / dt / 1e3, q['queue'], q['ce'], q['dmse'], q['dvar'], 100 * s['win'], s['tai'], s['turns'], s['ting']))
    if time.time() - lastE > a.evalmin * 60: save('last', True); evalu('%.0f分' % el(), a.deals); lastE = time.time()
save('last', True); save('final'); evalu('完成 %.0f分' % el(), a.deals * 2)
