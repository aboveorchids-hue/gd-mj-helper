# 用 PyTorch 自動微分核對 C 版網路的前向、反向
import sys, time
from tw import *
import torch, torch.nn.functional as F
H, L, HG = 64, 2, 32
T = Trainer(H, L, HG, nenv=64); p = T.get(0); rng = np.random.default_rng(1); p = p + rng.normal(0, .02, p.size).astype(np.float32); T.set(0, p)
off = np.zeros(400, np.int64); lib.tr_offsets(T.t, ptr(off)); q = torch.tensor(p, dtype=torch.float64, requires_grad=True); k = [0]
def r16(x): return x + (x.detach().float().to(torch.bfloat16).double() - x.detach())
def nx(): k[0] += 1; return int(off[k[0] - 1])
def lin(K, N, bias=True): w, b = nx(), nx(); return q[w:w + N * K].reshape(N, K), (q[b:b + N] if bias else 0)
def ap(l, x): return r16(x) @ r16(l[0]).T + l[1]
def rms(x, w): return x * w / torch.sqrt(x.square().mean(-1, keepdim=True) + 1e-5)
X = rng.integers(0, 90, (32, 34, NC), np.uint8); G = rng.integers(0, 90, (32, NG), np.uint8); x = torch.tensor(X / 64.); g = torch.tensor(G / 64.)
ti, gi, g2 = lin(NC, H), lin(NG, HG), lin(HG, H, False); g = F.relu(ap(gi, g)); x = F.relu(ap(ti, x) + ap(g2, g)[:, None]); GI = HG + 2 * H
L_ = [t - 1 if t < 27 and t % 9 else 34 for t in range(34)]; R_ = [t + 1 if t < 27 and t % 9 < 8 else 34 for t in range(34)]; S_ = [t // 9 if t < 27 else 3 for t in range(34)]
for l in range(L):
    n, ng = nx(), nx(); n, ng = q[n:n + H], q[ng:ng + HG]; c, g2t, s2t, o, gi_, go = lin(3 * H, H), lin(HG, H, False), lin(H, H, False), lin(H, H), lin(GI, HG), lin(HG, HG)
    y, gn = rms(x, n), rms(g, ng); yp = torch.cat([y, torch.zeros(32, 1, H, dtype=y.dtype)], 1); sp = torch.stack([y[:, a:b].mean(1) for a, b in ((0, 9), (9, 18), (18, 27), (27, 34))], 1)
    h = F.relu(ap(c, torch.cat([y, yp[:, L_], yp[:, R_]], -1)) + ap(g2t, gn)[:, None] + ap(s2t, sp)[:, S_]); g = g + ap(go, F.relu(ap(gi_, torch.cat([gn, y.mean(1), y.amax(1)], -1)))); x = x + ap(o, h)
nt, ngf = nx(), nx(); y, gn = rms(x, q[nt:nt + H]), rms(g, q[ngf:ngf + HG]); t1, t1g, t2, v1, v2 = lin(H, H), lin(HG, H, False), lin(H, 32), lin(GI, HG), lin(HG, 32)
oT = ap(t2, F.relu(ap(t1, y) + ap(t1g, gn)[:, None])); oV = ap(v2, F.relu(ap(v1, torch.cat([gn, y.mean(1), y.amax(1)], -1))))
cT = np.zeros((32, 34, 32), np.float32); cV = np.zeros((32, 32), np.float32); lib.tr_fwd(T.t, ptr(X), ptr(G), ptr(cT), ptr(cV))
# 前向
rel = lambda a, b: float(np.abs(a - b).max() / np.abs(b).max()); print('前向最大相對誤差', rel(cT, oT.detach().numpy()), rel(cV, oV.detach().numpy()))
gT = rng.normal(0, 1, cT.shape).astype(np.float32); gV = rng.normal(0, 1, cV.shape).astype(np.float32); (oT * torch.tensor(gT)).sum().add((oV * torch.tensor(gV)).sum()).backward(); cg = np.zeros(T.np, np.float32); lib.tr_bwd(T.t, ptr(gT), ptr(gV), ptr(cg)); tg = q.grad.numpy()
print('反向：相關係數 %.6f，相對誤差（L2）%.5f' % (np.corrcoef(cg, tg)[0, 1], np.linalg.norm(cg - tg) / np.linalg.norm(tg)))
i = 0
for a in sorted(set(int(v) for v in off[:k[0]] if v)): b = min([int(v) for v in off[:k[0]] if v > a] + [T.np]); e = np.linalg.norm(cg[a:b] - tg[a:b]) / (np.linalg.norm(tg[a:b]) + 1e-12); i += e > .03; (e > .03) and print('  區塊', a, b, '誤差 %.4f' % e)
print('誤差超過 3% 的區塊：', i)
