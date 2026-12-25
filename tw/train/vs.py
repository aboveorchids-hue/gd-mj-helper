# 兩個存檔對打：python vs.py A.npz B.npz [副數] [種子] [A 翻轉平均數 1/2/8] [B 翻轉平均數]（B 寫 heur＝規則型）；大小可以不同；a.npz+b.npz＝幾個網路平均
import sys; from tw import *
def ld(f): z = np.load(f); return tuple(int(x) for x in z['cfg']), z['p']
g = lambda i, d: int(sys.argv[i]) if len(sys.argv) > i else d
L = [[ld(f) for f in a.split('+')] if a != 'heur' else [(None, None)] for a in sys.argv[1:3]]; (cA, pA), (cB, pB) = L[0][0], L[1][0]
r = arena(cA, pA, pB, g(3, 3000), seed=g(4, 777), cfgB=cB, ttaA=g(5, 1), ttaB=g(6, 1), moreA=L[0][1:], moreB=L[1][1:]); n = lambda f: '+'.join('/'.join(x.split('/')[-2:]) for x in f.split('+'))
print(show(n(sys.argv[1]) + ' vs ' + n(sys.argv[2]), r))
