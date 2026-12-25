# 把訓練好的網路壓成網頁用的檔案：每 256 個數共用一個比例、存成 16 位元整數。用法：python pack.py 輸出.json 網路1.npz [網路2.npz …]
import sys, json, base64, numpy as np
b = lambda a: base64.b64encode(a.tobytes()).decode(); out = []
for f in sys.argv[2:]:
    z = np.load(f); p = z['p'].astype(np.float32); n = len(p); q = np.zeros((n + 255) // 256 * 256, np.float32); q[:n] = p; q = q.reshape(-1, 256); s = np.abs(q).max(1) / 32767; s[s == 0] = 1
    i = np.rint(q / s[:, None]).astype(np.int16); err = np.abs(i * s[:, None] - q).max(); out.append(dict(cfg=[int(v) for v in z['cfg']], n=n, s=b(s.astype(np.float32)), q=b(i.reshape(-1)[:n]))); print(f, '參數', n, '最大誤差 %.2e' % err)
json.dump(out, open(sys.argv[1], 'w'), separators=(',', ':')); import os; print('檔案', os.path.getsize(sys.argv[1]) // 1024, 'KB')
