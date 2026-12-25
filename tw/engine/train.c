// 自我對打＋訓練（一個程式做完，Python 只負責排程和記錄）
#include "env.c"
#include "nn.h"
#include <pthread.h>
#include <time.h>
static double nowS(void) { struct timespec t; clock_gettime(CLOCK_MONOTONIC, &t); return t.tv_sec + t.tv_nsec * 1e-9; }
#define MAXT 8
typedef struct { u8 *X[2], *G[2]; short *pol; float *oT, *oV; int k, mr; WS *ws; float *gr; u8 *cx, *cg; } TW;
// 全知評分網路：看得到三家手牌，只在訓練時用。它替每個選項打分數，當作真正 AI 的學習目標（比單一盤的輸贏穩定得多）
typedef struct { Net net; float *m, *v, *ema, *gr[MAXT]; WS *ws[MAXT]; long step; double gn[MAXT]; u8 *cx[MAXT], *cg[MAXT]; float mix, all, tau, lrk; int only; } Orc;
typedef struct TR { Orc *O; int tta[4], ens[4]; // ens[k]：打法 k 除了網路 k，還要平均哪幾個網路（位元）
  int nt, H, L, HG; Net net[4]; int has[4]; float *m, *v, *ema; long step; Shard *sh[MAXT]; TW tw[MAXT]; u8 *RX, *RG, *RF; float *RQ, *RM; short *RH; u64 *RW; int cap; pthread_barrier_t bar;
  int envSteps, chunks, noInfer; float lr, wd, clip, emaD, auxW, evW; double st[MAXT][20]; double gn[MAXT]; float brW, tgW; int brC; long rows[MAXT]; double tE, tN, tT; } TR;
typedef void (*PF)(TR *, int); typedef struct { TR *T; int id; PF f; } PA;
static void *pth(void *a) { PA *p = a; amxThread(); _mm_setcsr(_mm_getcsr() | 0x8040); p->f(p->T, p->id); _tile_release(); return 0; }
static void par(TR *T, PF f) { pthread_t th[MAXT]; PA a[MAXT]; for (int i = 0; i < T->nt; i++) { a[i] = (PA){T, i, f}; pthread_create(&th[i], 0, pth, &a[i]); } for (int i = 0; i < T->nt; i++) pthread_join(th[i], 0); }

INL int flT(int t, int f) { return t < 27 && (f >> (t / 9) & 1) ? t / 9 * 9 + 8 - t % 9 : t; } // f：哪幾門左右翻轉（1 和 9 對調）
static void inferRows(TR *T, TW *w, int n, const u8 *X, const u8 *G) {
  for (int k = 0; k < 4; k++) { if (!T->has[k]) continue; int nf = MAX(1, T->tta[k]), ix[BC], c = 0, na = 1 + __builtin_popcount(T->ens[k]); for (int r = 0; r <= n; r++) { if (r < n && w->pol[r] == k) ix[c++] = r; if (c == BC || (r == n && c)) {
      for (int e = 0, y = 0; e < 4; e++) if (e == k || (T->ens[k] >> e & 1)) for (int z = 0; z < nf; z++, y++) { int f = nf == 2 ? z * 7 : z; // 翻轉平均：1、2 或 8 種
        for (int i = 0; i < c; i++) { const u8 *x = X + (size_t)ix[i] * 34 * NC; if (!f) memcpy(w->cx + i * 34 * NC, x, 34 * NC); else for (int t = 0; t < 34; t++) memcpy(w->cx + (i * 34 + flT(t, f)) * NC, x + t * NC, NC); memcpy(w->cg + i * NG, G + (size_t)ix[i] * NG, NG); } forward(&T->net[e], w->ws, w->cx, w->cg);
        for (int i = 0; i < c; i++) { float *a = w->oT + (size_t)ix[i] * 34 * OST, *b = w->oV + (size_t)ix[i] * OST; const float *p = w->ws->oT + (size_t)i * 34 * OD, *q = w->ws->oV + (size_t)i * OD; if (nf * na == 1) { memcpy(a, p, 34 * OD * 4); memcpy(b, q, OD * 4); } else { float s = 1.0f / (nf * na); if (!y) { memset(a, 0, 34 * OD * 4); memset(b, 0, OD * 4); } for (int t = 0; t < 34; t++) { const float *u = p + flT(t, f) * OD; for (int j = 0; j < OD; j++) a[t * OD + j] += s * u[j]; } for (int j = 0; j < OD; j++) b[j] += s * q[j]; } } } c = 0; } } } }
static void playSteps(TR *T, int id) { TW *w = &T->tw[id]; for (int s = 0; s < T->envSteps; s++) { int a = w->k, b = 1 - a; double t0 = nowS(); int n = shard_step(T->sh[id], w->oT, w->oV, w->X[a], w->G[a], w->X[b], w->G[b], w->pol); double t1 = nowS(); if (n > w->mr) { fprintf(stderr, "列數超過 %d\n", n); exit(1); } w->k = b; if (!T->noInfer) inferRows(T, w, n, w->X[b], w->G[b]); T->st[id][14] += t1 - t0; T->st[id][15] += nowS() - t1; T->rows[id] += n; if (!n) break; } }

// 損失：結果的交叉熵＋台數（依發生機率加權）＋期望值＋輔助（三家聽哪些牌、是否聽牌）
static void lossGrad(TR *T, WS *w, const int *hd, const float (*Q)[6], const float (*M)[4], const u64 (*W)[3], const Rate *rt, double *st) {
  static const int ZERO = 0; (void)ZERO; float *oT = w->oT, *oV = w->oV; static __thread float gT[MT * OD] __attribute__((aligned(64))), gV[BC * OD] __attribute__((aligned(64))); memset(gT, 0, sizeof gT); memset(gV, 0, sizeof gV);
  for (int b = 0; b < BC; b++) { int h = hd[b]; const float *o = h < 68 ? oT + (size_t)(b * 34 + h % 34) * OD + (h >= 34 ? 10 : 0) : oV + b * OD; float *g = h < 68 ? gT + (size_t)(b * 34 + h % 34) * OD + (h >= 34 ? 10 : 0) : gV + b * OD; const float *q = Q[b];
    float p[6], mx = o[0], s = 0; for (int i = 1; i < 6; i++) if (o[i] > mx) mx = o[i]; for (int i = 0; i < 6; i++) s += p[i] = expf(o[i] - mx); double l = 0; for (int i = 0; i < 6; i++) { p[i] /= s; g[i] = p[i] - q[i]; if (q[i] > 0) l -= q[i] * logf((p[i] + 1e-9f) / (q[i] + 1e-9f)); } st[0] += l;
    float val[4]; for (int i = 0; i < 4; i++) { float y = q[i]; val[i] = o[6 + i] * TSC; if (y > 1e-3f) { float t = M[b][i] / y / TSC, d = o[6 + i] - t; st[1] += y * d * d; if (d > 1) d = 1; if (d < -1) d = -1; g[6 + i] = 0.5f * y * d; } }
    // 期望值差（只看數字準不準，權重小）
    Rate R = rt[b]; float cf[6] = {(1 - R.rake) * 3 * (R.r + val[0]), (1 - R.rake) * (R.r + val[1]), -(R.r + val[2]), -(R.r + val[3]), 0, 0}, ev = 0, tv = (1 - R.rake) * (3 * (R.r * q[0] + M[b][0]) + R.r * q[1] + M[b][1]) - (R.r * q[2] + M[b][2]) - (R.r * q[3] + M[b][3]); for (int i = 0; i < 4; i++) ev += p[i] * cf[i];
    float d = ev - tv; st[2] += d * d; st[3] += tv * tv; st[4] += d; if (T->evW > 0) { float e = d > 6 ? 6 : d < -6 ? -6 : d; e *= T->evW; for (int i = 0; i < 6; i++) g[i] += e * p[i] * (cf[i] - ev); }
    if (T->auxW > 0) { for (int j = 0; j < 3; j++) { u64 m = W[b][j]; float y = (m >> 40) & 1, z = 1 / (1 + expf(-oV[b * OD + 10 + j])); gV[b * OD + 10 + j] = T->auxW * 4 * (z - y); st[5] -= logf((y > 0 ? z : 1 - z) + 1e-9f); for (int t = 0; t < 34; t++) { float yt = (m >> t) & (m >> 40) & 1, a = oT[(size_t)(b * 34 + t) * OD + 20 + j], zt = 1 / (1 + expf(-a)); gT[(size_t)(b * 34 + t) * OD + 20 + j] = T->auxW * (zt - yt); st[6] -= logf((yt > 0 ? zt : 1 - zt) + 1e-9f); } } }
    st[7] += 1; }
  memcpy(oT, gT, sizeof gT); memcpy(oV, gV, sizeof gV); }
// 一個輸出頭（6 種結果＋4 個台數）的損失與梯度；q：結果機率、m：機率×台數、k：權重
static double lossHead(const float *o, float *g, const float *q, const float *m, float k, double *vl) { float p[6], mx = o[0], s = 0; for (int i = 1; i < 6; i++) if (o[i] > mx) mx = o[i]; for (int i = 0; i < 6; i++) s += p[i] = expf(o[i] - mx); double l = 0; for (int i = 0; i < 6; i++) { p[i] /= s; g[i] += k * (p[i] - q[i]); if (q[i] > 0) l -= q[i] * logf((p[i] + 1e-9f) / (q[i] + 1e-9f)); }
  for (int i = 0; i < 4; i++) { float y = q[i]; if (y > 1e-3f) { float d = o[6 + i] - m[i] / y / TSC; *vl += y * d * d; if (d > 1) d = 1; if (d < -1) d = -1; g[6 + i] += k * 0.5f * y * d; } } return l; }
static void headQ(const float *o, float *q, float *m) { float mx = o[0], s = 0; for (int i = 1; i < 6; i++) if (o[i] > mx) mx = o[i]; for (int i = 0; i < 6; i++) s += q[i] = expf(o[i] - mx); for (int i = 0; i < 6; i++) q[i] /= s; for (int i = 0; i < 4; i++) m[i] = q[i] * MAX(0, o[6 + i] * TSC); }
static float evQ(const float *q, const float *m, Rate R) { return (1 - R.rake) * (3 * (R.r * q[0] + m[0]) + R.r * q[1] + m[1]) - (R.r * q[2] + m[2]) - (R.r * q[3] + m[3]); }
INL size_t headAt(int b, int h, int *V) { *V = h >= 68; return h < 68 ? (size_t)(b * 34 + h % 34) * OD + (h >= 34 ? 10 : 0) : (size_t)b * OD; }
// 全知評分自己的學習：只看實際走的那一步
static void lossOrc(WS *w, const int *hd, const float (*Q)[6], const float (*M)[4], const Rate *rt, double *st) { static __thread float gT[MT * OD] __attribute__((aligned(64))), gV[BC * OD] __attribute__((aligned(64))); memset(gT, 0, sizeof gT); memset(gV, 0, sizeof gV); double vl = 0;
  for (int b = 0; b < BC; b++) { int V; size_t k = headAt(b, hd[b], &V); const float *o = (V ? w->oV : w->oT) + k; st[9] += lossHead(o, (V ? gV : gT) + k, Q[b], M[b], 1, &vl); float q[6], m[4]; headQ(o, q, m); float d = evQ(q, m, rt[b]) - evQ(Q[b], M[b], rt[b]); st[10] += d * d; } memcpy(w->oT, gT, sizeof gT); memcpy(w->oV, gV, sizeof gV); }
// 真正 AI 的學習：實際走的那一步（全知評分與實際結果混合）＋每一個可打的選項（全知評分）
static void lossAll(TR *T, WS *w, const float *tT, const float *tV, const u8 *cx, const int *hd, const float (*Q)[6], const float (*M)[4], const float (*Q2)[6], const float (*M2)[4], const u64 (*W)[3], const Rate *rt, double *st) {
  float *oT = w->oT, *oV = w->oV; static __thread float gT[MT * OD] __attribute__((aligned(64))), gV[BC * OD] __attribute__((aligned(64))); memset(gT, 0, sizeof gT); memset(gV, 0, sizeof gV); const Orc *O = T->O;
  for (int b = 0; b < BC; b++) { int V; size_t k = headAt(b, hd[b], &V); const float *o = (V ? oV : oT) + k; float q[6], m[4], x = O->mix; headQ((V ? tV : tT) + k, q, m); for (int i = 0; i < 6; i++) q[i] = x * q[i] + (1 - x) * Q[b][i]; for (int i = 0; i < 4; i++) m[i] = x * m[i] + (1 - x) * M[b][i];
    st[0] += lossHead(o, (V ? gV : gT) + k, q, m, 1, &st[1]); float q1[6], m1[4]; headQ(o, q1, m1); float ev = evQ(q1, m1, rt[b]), tv = evQ(Q[b], M[b], rt[b]), d = ev - tv; st[2] += d * d; st[3] += tv * tv; st[4] += d; { float z = ev - evQ(Q2[b], M2[b], rt[b]); st[11] += z * z; }
    if (!V && O->all > 0) { int hs[68], n = 0; float qa[68][6], ma[68][4], e[68], mx = -1e9f, s = 0; for (int t = 0; t < 34; t++) { const u8 *z = cx + (size_t)(b * 34 + t) * NC; if (!z[36]) continue; for (int c = 0; c <= (z[43] > 0); c++) { hs[n] = t + 34 * c; headQ(tT + (size_t)(b * 34 + t) * OD + 10 * c, qa[n], ma[n]); e[n] = evQ(qa[n], ma[n], rt[b]); if (e[n] > mx) mx = e[n]; n++; } }
      for (int i = 0; i < n; i++) s += e[i] = expf((e[i] - mx) / O->tau); double vl = 0; for (int i = 0; i < n; i++) { float wt = O->all * (0.5f * e[i] / s + 0.5f / n); int v2; size_t kk = headAt(b, hs[i], &v2); st[12] += wt * lossHead(oT + kk, gT + kk, qa[i], ma[i], wt, &vl); } }
    if (T->auxW > 0) for (int j = 0; j < 3; j++) { u64 z = W[b][j]; float y = (z >> 40) & 1, p = 1 / (1 + expf(-oV[b * OD + 10 + j])); gV[b * OD + 10 + j] = T->auxW * 4 * (p - y); st[5] -= logf((y > 0 ? p : 1 - p) + 1e-9f); for (int t = 0; t < 34; t++) { float yt = (z >> t) & (z >> 40) & 1, a = oT[(size_t)(b * 34 + t) * OD + 20 + j], zt = 1 / (1 + expf(-a)); gT[(size_t)(b * 34 + t) * OD + 20 + j] = T->auxW * (zt - yt); st[6] -= logf((yt > 0 ? zt : 1 - zt) + 1e-9f); } }
    st[7] += 1; }
  memcpy(oT, gT, sizeof gT); memcpy(oV, gV, sizeof gV); }
// 把「自己看得到的」特徵改成全知的：三家手牌、聽什麼（或缺什麼）、牌山裡真正剩幾張
static void toOracle(u8 *x, u8 *g, const u8 *rc, const u64 *rw) { const u8 *lv = rc + 102; for (int t = 0; t < 34; t++) for (int i = 0; i < 4; i++) x[t * NC + 8 + i] = lv[t] > i ? 64 : 0;
  for (int j = 0; j < 3; j++) { const u8 *c = rc + 34 * j; u64 m = rw[j]; int b = 18 + 6 * j, rd = (m >> 40) & 1, d = (m >> 48) & 15, n = 0; for (int t = 0; t < 34; t++) { int u = (m >> t) & 1; u8 *y = x + t * NC + b; y[1] = c[t] ? 64 : 0; y[2] = c[t] * 16; y[4] = u && rd ? 64 : 0; y[5] = u && !rd ? 64 : 0; if (u) n += lv[t]; } u8 *q = g + 36 + 9 * j; q[2] = rd ? 64 : 0; q[5] = d > 1 ? MIN(255, (d - 1) * 16) : 0; q[8] = MIN(255, n * 5); } }
static u64 flipM(u64 m, int f) { u64 r = m & ~((1ULL << 27) - 1); for (int t = 0; t < 27; t++) if (m >> t & 1) r |= BIT(flT(t, f)); return r; }
static void flipX(u8 *y, const u8 *x, int f) { if (!f) memcpy(y, x, 34 * NC); else for (int t = 0; t < 34; t++) memcpy(y + flT(t, f) * NC, x + t * NC, NC); }
// 一筆樣本可以有好幾個輸出頭（分岔的樣本：同一局面的幾個選項）；選項之間的期望值差另外加一項損失（權重 evW）
static void lossMix(TR *T, WS *w, const u8 *cx, const u8 *cg, const int *nh, const int (*hs)[KB], const float (*Q)[KB][6], const float (*M)[KB][4], const u8 *isB, const u64 (*W)[3], const Rate *rt, double *st) {
  float *oT = w->oT, *oV = w->oV; static __thread float gT[MT * OD] __attribute__((aligned(64))), gV[BC * OD] __attribute__((aligned(64))); memset(gT, 0, sizeof gT); memset(gV, 0, sizeof gV);
  for (int b = 0; b < BC; b++) { int n = nh[b]; float ev[KB], tv[KB], wt[KB], sw = 0, me = 0, mt = 0, gg[KB][10] = {{0}}; double ce = 0, vl = 0; float qq[KB][6], mm[KB][4]; Rate Ra = rt[b];
    for (int i = 0; i < n; i++) { int V; size_t k = headAt(b, hs[b][i], &V); const float *o = (V ? oV : oT) + k; ce += lossHead(o, gg[i], Q[b][i], M[b][i], 1, &vl); headQ(o, qq[i], mm[i]); ev[i] = evQ(qq[i], mm[i], Ra); tv[i] = evQ(Q[b][i], M[b][i], Ra); wt[i] = isB[b] && hs[b][i] >= 34 && hs[b][i] < 68 ? T->tgW : 1; sw += wt[i]; me += wt[i] * ev[i]; mt += wt[i] * tv[i]; } if (!n) sw = 1; me /= sw; mt /= sw; // tgW：宣告聽牌的選項的權重
    if (!isB[b]) { float d = ev[0] - tv[0]; st[0] += ce; st[1] += vl; st[2] += d * d; st[3] += tv[0] * tv[0]; st[4] += d; st[7] += 1; int h = hs[b][0];
      if (h >= 68 || !T->brC) { int V; size_t k = headAt(b, h, &V); float *g = (V ? gV : gT) + k; for (int c = 0; c < 10; c++) g[c] += gg[0][c]; } // 整盤輸贏只決定整體水準：平均分給每個可打的選項
      else { int l[68], m = 0; for (int t = 0; t < 34; t++) { const u8 *x = cx + (size_t)(b * 34 + t) * NC; if (x[36]) { l[m++] = t; if (x[43] && !cg[b * NG + 16]) l[m++] = 34 + t; } } float f = 1.0f / m; for (int i = 0; i < m; i++) { int V; float *g = gT + headAt(b, l[i], &V); for (int c = 0; c < 10; c++) g[c] += f * gg[0][c]; } } }
    else { st[16] += ce; st[17] += n; int cen = n > 1 && T->brC && isB[b] == 1; float mg[10] = {0}; if (cen) for (int i = 0; i < n; i++) for (int c = 0; c < 10; c++) mg[c] += wt[i] * gg[i][c] / sw; // 分岔只教「選項之間差多少」（不然估價會越來越樂觀）；叫牌後的局面平常走不到，才連水準一起教
      for (int i = 0; i < n; i++) { int V; size_t k = headAt(b, hs[b][i], &V); const float *o = (V ? oV : oT) + k; float *g = (V ? gV : gT) + k; for (int c = 0; c < 10; c++) g[c] += T->brW * wt[i] * (gg[i][c] - mg[c]);
        if (n > 1) { float d = (ev[i] - me) - (tv[i] - mt); if (wt[i] > 0) { st[18] += d * d * n / (n - 1); st[19] += (tv[i] - mt) * (tv[i] - mt) * n / (n - 1); }
          if (T->evW > 0) { float e = (d > 4 ? 4 : d < -4 ? -4 : d) * T->evW * wt[i]; float K1 = 1 - Ra.rake, v[4]; for (int c = 0; c < 4; c++) v[c] = MAX(0, o[6 + c] * TSC); float cf[6] = {K1 * 3 * (Ra.r + v[0]), K1 * (Ra.r + v[1]), -(Ra.r + v[2]), -(Ra.r + v[3]), 0, 0}, sg[4] = {K1 * 3, K1, -1, -1}; for (int c = 0; c < 6; c++) g[c] += e * qq[i][c] * (cf[c] - ev[i]); for (int c = 0; c < 4; c++) if (o[6 + c] > 0) g[6 + c] += e * qq[i][c] * sg[c] * TSC; } } } }
    if (T->auxW > 0) for (int j = 0; j < 3; j++) { u64 z = W[b][j]; float y = (z >> 40) & 1, p = 1 / (1 + expf(-oV[b * OD + 10 + j])); gV[b * OD + 10 + j] = T->auxW * 4 * (p - y); st[5] -= logf((y > 0 ? p : 1 - p) + 1e-9f); for (int t = 0; t < 34; t++) { float yt = (z >> t) & (z >> 40) & 1, a = oT[(size_t)(b * 34 + t) * OD + 20 + j], zt = 1 / (1 + expf(-a)); gT[(size_t)(b * 34 + t) * OD + 20 + j] = T->auxW * (zt - yt); st[6] -= logf((yt > 0 ? zt : 1 - zt) + 1e-9f); } } }
  memcpy(oT, gT, sizeof gT); memcpy(oV, gV, sizeof gV); }
// 有分岔時：每塊一半正常樣本、一半分岔樣本
static void trainMix(TR *T, int id) { TW *w = &T->tw[id]; Shard *S = T->sh[id]; memset(w->gr, 0, T->net[0].np * 4); Rng *R = &S->R; double t0 = nowS();
  for (int c = 0; c < T->chunks; c++) { int nh[BC], hs[BC][KB]; static __thread float Q[BC][KB][6], M[BC][KB][4]; u8 isB[BC]; u64 W[BC][3]; Rate rt[BC];
    for (int b = 0; b < BC; b++) { int i = -1, tr = 0, B = b & 1; if (B) { do i = S->b0 + rndi(R, S->bcap); while (S->RF[i] != 2 && ++tr < 3000); if (S->RF[i] != 2) B = 0; } if (!B) { tr = 0; do i = rndi(R, S->cap); while (S->RF[i] != 2 && ++tr < 100000); if (S->RF[i] != 2) { fprintf(stderr, "沒有可用的樣本\n"); exit(1); } }
      int f = rnd32(R) & 7; const u64 *rw = S->RW + (size_t)i * 3; flipX(w->cx + b * 34 * NC, S->RX + (size_t)i * 34 * NC, f); memcpy(w->cg + b * NG, S->RG + (size_t)i * NG, NG); isB[b] = B;
      if (B) { int t = i - S->b0; nh[b] = S->BN[t] & 15; if (S->BN[t] & 16) isB[b] = 2; int n0 = nh[b], n1 = 0; for (int k = 0; k < n0; k++) { const float *q0 = S->BQ + ((size_t)t * KB + k) * 6; if (q0[0] < -.5f) continue; int h = S->BH[t * KB + k]; if (f && h < 68) h = h / 34 * 34 + flT(h % 34, f); hs[b][n1] = h; memcpy(Q[b][n1], q0, 24); memcpy(M[b][n1], S->BM + ((size_t)t * KB + k) * 4, 16); n1++; } nh[b] = n0 > 1 && n1 < 2 ? 0 : n1; }
      else { int h = S->RH[i]; if (f && h < 68) h = h / 34 * 34 + flT(h % 34, f); nh[b] = 1; hs[b][0] = h; memcpy(Q[b][0], S->RQ + (size_t)i * 6, 24); memcpy(M[b][0], S->RM + (size_t)i * 4, 16); }
      for (int j = 0; j < 3; j++) W[b][j] = f ? flipM(rw[j], f) : rw[j]; rt[b] = (Rate){w->cg[b * NG + 25] * 3 / 64.0f, w->cg[b * NG + 26] / 64.0f / 5}; }
    forward(&T->net[0], w->ws, w->cx, w->cg); lossMix(T, w->ws, w->cx, w->cg, nh, hs, Q, M, isB, W, rt, T->st[id]); backward(&T->net[0], w->ws, w->gr); }
  T->st[id][13] += nowS() - t0; }
static void trainChunks(TR *T, int id) { if (T->sh[id]->bq) { trainMix(T, id); return; } TW *w = &T->tw[id]; Shard *S = T->sh[id]; Orc *O = T->O; memset(w->gr, 0, T->net[0].np * 4); if (O) memset(O->gr[id], 0, O->net.np * 4); Rng *R = &S->R; int c0 = T->cap / T->nt; double t0 = nowS();
  static __thread float tT[MT * OD] __attribute__((aligned(64))), tV[BC * OD] __attribute__((aligned(64)));
  for (int c = 0; c < T->chunks; c++) { int hd[BC]; float Q[BC][6], M[BC][4], Q2[BC][6], M2[BC][4]; u64 W[BC][3]; Rate rt[BC];
    for (int b = 0; b < BC; b++) { int i, tr = 0; do i = rndi(R, c0); while (S->RF[i] != 2 && ++tr < 100000); if (S->RF[i] != 2) { fprintf(stderr, "沒有可用的樣本\n"); exit(1); } const u8 *x = S->RX + (size_t)i * 34 * NC, *g = S->RG + (size_t)i * NG; int f = rnd32(R) & 7; const u64 *rw = S->RW + (size_t)i * 3;
      flipX(w->cx + b * 34 * NC, x, f); memcpy(w->cg + b * NG, g, NG); if (O) { u8 ox[34 * NC]; memcpy(ox, x, sizeof ox); memcpy(O->cg[id] + b * NG, g, NG); toOracle(ox, O->cg[id] + b * NG, S->RC + (size_t)i * 136, rw); flipX(O->cx[id] + b * 34 * NC, ox, f); memcpy(Q2[b], S->RQ2 + (size_t)i * 6, 24); memcpy(M2[b], S->RM2 + (size_t)i * 4, 16); }
      int h = S->RH[i]; if (f && h < 68) h = h / 34 * 34 + flT(h % 34, f); hd[b] = h; memcpy(Q[b], S->RQ + (size_t)i * 6, 24); memcpy(M[b], S->RM + (size_t)i * 4, 16); for (int j = 0; j < 3; j++) W[b][j] = f ? flipM(rw[j], f) : rw[j]; rt[b] = (Rate){w->cg[b * NG + 25] * 3 / 64.0f, w->cg[b * NG + 26] / 64.0f / 5}; }
    if (O) { WS *v = O->ws[id]; forward(&O->net, v, O->cx[id], O->cg[id]); memcpy(tT, v->oT, sizeof tT); memcpy(tV, v->oV, sizeof tV); lossOrc(v, hd, Q2, M2, rt, T->st[id]); backward(&O->net, v, O->gr[id]); if (O->only) { T->st[id][7] += BC; continue; } }
    forward(&T->net[0], w->ws, w->cx, w->cg); if (O) lossAll(T, w->ws, tT, tV, w->cx, hd, Q, M, Q2, M2, W, rt, T->st[id]); else lossGrad(T, w->ws, hd, Q, M, W, rt, T->st[id]); backward(&T->net[0], w->ws, w->gr); }
  T->st[id][13] += nowS() - t0; }
// 更新一個網路（Adam＋權重衰減＋平均版）
static void optNet(TR *T, int id, Net *net, float **G, float *m, float *v, float *e, long step, float lr0, double *gn) { size_t np = net->np, a = np * id / T->nt / 16 * 16, b = id == T->nt - 1 ? np : np * (id + 1) / T->nt / 16 * 16; float *g = G[0]; float k = 1.0f / ((float)T->chunks * T->nt * BC); double s = 0;
  for (int t = 1; t < T->nt; t++) { const float *q = G[t]; for (size_t i = a; i < b; i++) g[i] += q[i]; } for (size_t i = a; i < b; i++) { g[i] *= k; s += g[i] * g[i]; } gn[id] = s; pthread_barrier_wait(&T->bar);
  double n = 0; for (int t = 0; t < T->nt; t++) n += gn[t]; n = sqrt(n); if (id == 0 && net == &T->net[0]) T->st[0][8] += n; float cl = n > T->clip ? T->clip / n : 1; long st = step + 1; float c1 = 1 - powf(0.9f, st), c2 = 1 - powf(0.999f, st), lr = lr0 * sqrtf(c2) / c1; float *p = net->p; float wd = lr0 * T->wd, ed = T->emaD;
  for (size_t i = a; i < b; i++) { float x = g[i] * cl; m[i] = 0.9f * m[i] + 0.1f * x; v[i] = 0.999f * v[i] + 0.001f * x * x; p[i] -= lr * m[i] / (sqrtf(v[i]) + 1e-8f) + wd * p[i]; e[i] += (1 - ed) * (p[i] - e[i]); } pthread_barrier_wait(&T->bar); netPack(net, id, T->nt, 1); }
static void optimize(TR *T, int id) { float *G[MAXT]; for (int t = 0; t < T->nt; t++) G[t] = T->tw[t].gr; Orc *O = T->O; if (!O || !O->only) optNet(T, id, &T->net[0], G, T->m, T->v, T->ema, T->step, T->lr, T->gn); if (O) { pthread_barrier_wait(&T->bar); optNet(T, id, &O->net, O->gr, O->m, O->v, O->ema, O->step, T->lr * O->lrk, O->gn); } }
static void iterTh(TR *T, int id) { playSteps(T, id); if (T->chunks) { trainChunks(T, id); pthread_barrier_wait(&T->bar); optimize(T, id); } }
static void packAll(TR *T, int id) { for (int k = 0; k < 4; k++) if (T->has[k]) netPack(&T->net[k], id, T->nt, k == 0); }

static void iniW(float *w, int N, int K, float g, Rng *r) { float s = g * sqrtf(2.0f / K); for (size_t i = 0; i < (size_t)N * K; i++) { float u = 0; for (int q = 0; q < 6; q++) u += rndf(r) - 0.5f; w[i] = u * 1.414f * s; } }
static void initP(Net *n, u64 seed) { Rng r = {mix64(seed)}; float *p = n->p; memset(p, 0, n->np * 4);
#define I(l, g) iniW(p + (l).w, (l).N, (l).K, g, &r)
#define ONE(o, k) for (int i = 0; i < (k); i++) p[(o) + i] = 1
  I(n->ti, 1); I(n->gi, 1); I(n->g2, .7f); for (int l = 0; l < n->L; l++) { Blk *b = &n->b[l]; ONE(b->n, n->H); ONE(b->ng, n->HG); I(b->c, 1); I(b->g2t, .5f); I(b->s2t, .5f); I(b->gi, 1); I(b->o, .1f); I(b->go, .1f); }
  ONE(n->nt, n->H); ONE(n->ngf, n->HG); I(n->t1, 1); I(n->t1g, .7f); I(n->t2, .1f); I(n->v1, 1); I(n->v2, .1f); static const float B0[10] = {-1, -.4f, -.8f, -.4f, 0, -.4f, .6f, .5f, .6f, .6f}; for (int i = 0; i < 10; i++) p[n->t2.b + i] = p[n->t2.b + 10 + i] = p[n->v2.b + i] = B0[i]; for (int i = 0; i < 3; i++) p[n->t2.b + 20 + i] = -3; }
API TR *tr_new(int H, int L, int HG, int nenv, int cap, u64 seed, int nt) { init_all(); amxInit(); TR *T = calloc(1, sizeof *T); T->nt = nt; T->H = H; T->L = L; T->HG = HG; for (int k = 0; k < 4; k++) netInit(&T->net[k], H, L, HG); initP(&T->net[0], seed); size_t np = T->net[0].np; T->m = amal(np * 4); T->v = amal(np * 4); T->ema = amal(np * 4); memcpy(T->ema, T->net[0].p, np * 4); T->has[0] = 1; T->clip = 1; T->emaD = 0.999f; T->auxW = 0.05f; T->evW = 0; T->cap = cap / nt * nt; int c0 = T->cap / nt; pthread_barrier_init(&T->bar, 0, nt);
  for (int i = 0; i < nt; i++) { TW *w = &T->tw[i]; int m = nenv / nt; w->mr = m * 8 + 256; for (int k = 0; k < 2; k++) { w->X[k] = amal((size_t)w->mr * 34 * NC); w->G[k] = amal((size_t)w->mr * NG); } w->pol = amal(w->mr * 2); w->oT = amal((size_t)w->mr * 34 * OST * 4); w->oV = amal((size_t)w->mr * OST * 4); w->ws = wsNew(&T->net[0]); w->gr = amal(np * 4); w->cx = amal(BC * 34 * NC); w->cg = amal(BC * NG); T->sh[i] = shard_new(m, seed, i);
    if (cap) shard_replay(T->sh[i], amal((size_t)c0 * 34 * NC), amal((size_t)c0 * NG), amal((size_t)c0 * 24), amal((size_t)c0 * 16), amal((size_t)c0 * 2), amal((size_t)c0 * 24), amal(c0), c0); }
  par(T, packAll); return T; }
// 加上全知評分網路。mix：實際那一步的目標裡全知評分占多少；all：其他選項的總權重；only：先只教全知評分
static void initP(Net *n, u64 seed); static void packO(TR *T, int id) { netPack(&T->O->net, id, T->nt, 1); }
API long tr_oracle(TR *T, int H, int L, int HG, u64 seed) { Orc *O = T->O = calloc(1, sizeof *O); netInit(&O->net, H, L, HG); initP(&O->net, seed); size_t np = O->net.np; O->m = amal(np * 4); O->v = amal(np * 4); O->ema = amal(np * 4); memcpy(O->ema, O->net.p, np * 4); O->mix = 0; O->all = 0; O->tau = .3f; O->lrk = 1; int c0 = T->cap / T->nt; for (int i = 0; i < T->nt; i++) { O->gr[i] = amal(np * 4); O->ws[i] = wsNew(&O->net); O->cx[i] = amal(BC * 34 * NC); O->cg[i] = amal(BC * NG); shard_oracle(T->sh[i], amal((size_t)c0 * 136), amal((size_t)c0 * 24), amal((size_t)c0 * 16), 1); } par(T, packO); return np; }
API void tr_ohyper(TR *T, float mix, float all, float tau, int only, float lrk, float lamO) { Orc *O = T->O; O->mix = mix; O->all = all; O->tau = tau; O->only = only; O->lrk = lrk; for (int i = 0; i < T->nt; i++) shard_oracle(T->sh[i], 0, 0, 0, lamO); }
API void tr_oget(TR *T, int which, float *o) { Orc *O = T->O; memcpy(o, which == 0 ? O->net.p : which == 1 ? O->ema : which == 2 ? O->m : O->v, O->net.np * 4); }
API void tr_oset(TR *T, const float *p, const float *m, const float *v, long step) { Orc *O = T->O; size_t n = O->net.np * 4; memcpy(O->net.p, p, n); memcpy(O->ema, p, n); if (m) { memcpy(O->m, m, n); memcpy(O->v, v, n); O->step = step; } par(T, packO); }
API long tr_np(TR *T) { return T->net[0].np; }
API void tr_get(TR *T, int which, float *o) { memcpy(o, which == 0 ? T->net[0].p : which == 1 ? T->ema : which == 2 ? T->m : T->v, T->net[0].np * 4); }
API void tr_set(TR *T, int k, const float *p) { memcpy(T->net[k].p, p, T->net[0].np * 4); T->has[k] = 1; if (k == 0) memcpy(T->ema, p, T->net[0].np * 4); par(T, packAll); }
API void tr_setopt(TR *T, const float *m, const float *v, long step) { memcpy(T->m, m, T->net[0].np * 4); memcpy(T->v, v, T->net[0].np * 4); T->step = step; }
API void tr_unset(TR *T, int k) { T->has[k] = 0; }
// 分岔訓練：每個執行緒前 nMain 桌正常打，其餘跑分岔；打牌的人用平均版權重（2 號），tr_sync 更新它
static void pack2(TR *T, int id) { netPack(&T->net[2], id, T->nt, 0); }
API void tr_self(TR *T, int k) { for (int i = 0; i < T->nt; i++) shard_self(T->sh[i], k); }
API void tr_sync(TR *T) { if (T->net[2].np != T->net[0].np) netInit(&T->net[2], T->H, T->L, T->HG); memcpy(T->net[2].p, T->ema, T->net[0].np * 4); T->has[2] = 1; par(T, pack2); for (int i = 0; i < T->nt; i++) shard_self(T->sh[i], 2); }
API void tr_branch(TR *T, int nMain, float pB, float frac, float brW, int brC) { int c0 = T->cap / T->nt, bc = (int)(c0 * frac); T->brW = brW; T->brC = brC; T->tgW = 1; for (int i = 0; i < T->nt; i++) shard_branch(T->sh[i], nMain, pB, c0 - bc, bc); }
API void tr_bw(TR *T, float brW, float evW) { T->brW = brW; T->evW = evW; }
API void tr_bstats(TR *T, double *o) { memset(o, 0, 64); for (int i = 0; i < T->nt; i++) { double q[2]; shard_bstats(T->sh[i], q); o[0] += q[0]; o[1] += q[1]; for (int k = 0; k < 4; k++) o[2 + k] += T->st[i][16 + k]; } }
// 第 k 號換成別的大小的網路（不能比 0 號大）；tta：翻轉平均幾種；teach：老師模式
API void tr_net(TR *T, int k, int H, int L, int HG, const float *p) { netInit(&T->net[k], H, L, HG); memcpy(T->net[k].p, p, T->net[k].np * 4); T->has[k] = 1; par(T, packAll); }
API void tr_tta(TR *T, int k, int n) { T->tta[k] = n; }
API void tr_ens(TR *T, int k, int mask) { T->ens[k] = mask; }
API void tr_teach(TR *T, int on) { for (int i = 0; i < T->nt; i++) shard_teach(T->sh[i], on); }
API void tr_start(TR *T) { for (int i = 0; i < T->nt; i++) shard_start(T->sh[i]); }
API void tr_params(TR *T, float eps, float tau, float lam, float pheur, float pstyle, float pold, float boot) { T->noInfer = boot > 0 && lam >= 1; for (int i = 0; i < T->nt; i++) shard_params(T->sh[i], eps, tau, lam, pheur, pstyle, pold, boot); }
API void tr_hyper(TR *T, float wd, float clip, float emaD, float auxW, float evW) { T->wd = wd; T->clip = clip; T->emaD = emaD; T->auxW = auxW; T->evW = evW; }
// 跑 iters 輪：每輪各執行緒推進 envSteps 步，再各算 chunks 塊梯度，更新一次。o：統計
API void tr_iter(TR *T, int iters, int envSteps, int chunks, float lr, double *o) { memset(T->st, 0, sizeof T->st); memset(T->rows, 0, sizeof T->rows); T->envSteps = envSteps; T->chunks = chunks; T->lr = lr; for (int i = 0; i < iters; i++) { par(T, iterTh); if (chunks) { if (!T->O || !T->O->only) T->step++; if (T->O) T->O->step++; } } for (int k = 0; k < 16; k++) { o[k] = 0; for (int t = 0; t < T->nt; t++) o[k] += T->st[t][k]; } o[16] = 0; for (int t = 0; t < T->nt; t++) o[16] += T->rows[t]; o[17] = T->step; for (int k = 0; k < 10; k++) o[20 + k] = 0; for (int t = 0; t < T->nt; t++) { double q[10]; shard_stats(T->sh[t], q); for (int k = 0; k < 10; k++) o[20 + k] += q[k]; } }
static void arenaTh(TR *T, int id) { T->envSteps = 1 << 30; T->noInfer = 0; playSteps(T, id); }
API void tr_arena(TR *T, long jobs, u64 seed, float *res, int *rp, int polA, int polB, int seats, int mirror, float r, float rake) { for (int i = 0; i < T->nt; i++) { shard_arena(T->sh[i], i, T->nt, jobs, seed, res, rp, polA, polB, seats, mirror, r, rake); shard_start(T->sh[i]); } par(T, arenaTh); }
// 對答案用：單塊前向／反向
API void tr_fwd(TR *T, const u8 *X, const u8 *G, float *oT, float *oV) { amxThread(); WS *w = T->tw[0].ws; forward(&T->net[0], w, X, G); memcpy(oT, w->oT, MT * OD * 4); memcpy(oV, w->oV, BC * OD * 4); }
API void tr_bwd(TR *T, const float *gT, const float *gV, float *g) { amxThread(); WS *w = T->tw[0].ws; memcpy(w->oT, gT, MT * OD * 4); memcpy(w->oV, gV, BC * OD * 4); memset(T->tw[0].gr, 0, T->net[0].np * 4); backward(&T->net[0], w, T->tw[0].gr); memcpy(g, T->tw[0].gr, T->net[0].np * 4); }
API void tr_offsets(TR *T, long *o) { Net *n = &T->net[0]; int k = 0;
#define O(l) o[k++] = (l).w; o[k++] = (l).b;
  O(n->ti) O(n->gi) O(n->g2) for (int i = 0; i < n->L; i++) { Blk *b = &n->b[i]; o[k++] = b->n; o[k++] = b->ng; O(b->c) O(b->g2t) O(b->s2t) O(b->o) O(b->gi) O(b->go) } o[k++] = n->nt; o[k++] = n->ngf; O(n->t1) O(n->t1g) O(n->t2) O(n->v1) O(n->v2) }
// 進步空間檢查：存局面、從局面重打
API void tr_snap(TR *T, void *buf, int cap, float prob, int t0, int t1) { int c = cap / T->nt; for (int i = 0; i < T->nt; i++) shard_snap(T->sh[i], buf ? (Snap *)buf + (long)i * c : 0, buf ? c : 0, prob, t0, t1); }
API int tr_snapn(TR *T, int i) { return shard_snapn(T->sh[i]); }
API void tr_rollmode(TR *T, int m) { for (int i = 0; i < T->nt; i++) shard_rollmode(T->sh[i], m); }
API void tr_nd(TR *T, int n) { for (int i = 0; i < T->nt; i++) shard_nd(T->sh[i], n); }
API void tr_fixd(TR *T, int on) { for (int i = 0; i < T->nt; i++) shard_fixd(T->sh[i], on); }
API void tr_snapcl(TR *T, int on) { for (int i = 0; i < T->nt; i++) shard_snapcl(T->sh[i], on); }
API void tr_roll(TR *T, const void *r, int W, int K, int rt) { for (int i = 0; i < T->nt; i++) shard_roll(T->sh[i], r, W, K, rt); }
