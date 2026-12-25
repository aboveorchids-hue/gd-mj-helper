# 速度：對打＋訓練同時跑
import sys, time
from tw import *
for cfg in ((64, 4, 64), (96, 5, 96), (128, 6, 128)):
    T = Trainer(*cfg, nenv=1024, cap=80000); T.params(.1, .4, 1, boot=1); T.hyper(); T.start(); T.iter(60, 1, 0, 0); t = time.time(); s = T.iter(8, 4, 32, 1e-3); dt = time.time() - t
    print(cfg, '參數', T.np, '每秒：列 %.0f 樣本 %.0f 訓練 %.0f 盤 %.0f' % (s['rows'] / dt, s['samples'] / dt, s['n'] / dt, s['hands'] / dt), '時間（核心秒）環境 %.1f 網路 %.1f 訓練 %.1f，牆鐘 %.1f' % (s['tE'], s['tN'], s['tT'], dt))
