# 兩個存檔對打：python vs.py A.npz B.npz [副數] [種子] [A 翻轉平均數 1/2/8] [B 翻轉平均數]（B 寫 heur＝規則型）；大小可以不同
import sys; from tw import *
def ld(f): z = np.load(f); return tuple(int(x) for x in z['cfg']), z['p']
g = lambda i, d: int(sys.argv[i]) if len(sys.argv) > i else d
cA, pA = ld(sys.argv[1]); D = g(3, 3000); sd = g(4, 777); cB, pB = (None, None) if sys.argv[2] == 'heur' else ld(sys.argv[2])
r = arena(cA, pA, pB, D, seed=sd, cfgB=cB, ttaA=g(5, 1), ttaB=g(6, 1)); n = lambda f: '/'.join(f.split('/')[-2:])
print(show(n(sys.argv[1]) + ' vs ' + n(sys.argv[2]), r))
