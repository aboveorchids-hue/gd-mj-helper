// 網路前向的網頁版（wasm SIMD，一次一個局面）。結構和 nn.h 完全相同
#ifndef TW_NETW_H
#define TW_NETW_H
typedef float f4 __attribute__((vector_size(16)));
#define OUTN 32
#define WMAX 1300000   // 一個網路最多幾個參數
#define MXH 160
typedef struct { int N, K; const float *w, *b; } WL; // w：每 16 個輸出一塊，[塊][K][16]；b＝0 沒有偏移量
typedef struct { const float *n, *ng; WL c, g2t, s2t, o, gi, go; } WB;
typedef struct { int H, L, HG, np; WL ti, gi, g2, t1, t1g, t2, v1, v2; const float *nt, *ngf; WB b[12]; float p[WMAX] __attribute__((aligned(16))), q[WMAX] __attribute__((aligned(16))); } WNet; // p：原始排列、q：重排後
static int wp_; static WNet *wn_;
static WL wl(int K, int N, int bias) { WL l; l.N = N; l.K = K; const float *a = wn_->p + wp_; float *o = wn_->q + wp_; for (int n = 0; n < N; n += 16) for (int k = 0; k < K; k++) for (int i = 0; i < 16; i++) o[n * K + k * 16 + i] = a[(n + i) * K + k]; l.w = o; wp_ += N * K; l.b = 0; if (bias) { l.b = wn_->p + wp_; wp_ += N; } return l; }
static const float *wv(int n) { const float *r = wn_->p + wp_; wp_ += n; return r; }
static int netwInit(WNet *n, int H, int L, int HG) { wn_ = n; wp_ = 16; n->H = H; n->L = L; n->HG = HG; n->ti = wl(NC, H, 1); n->gi = wl(NG, HG, 1); n->g2 = wl(HG, H, 0);
  for (int i = 0; i < L; i++) { WB *b = &n->b[i]; b->n = wv(H); b->ng = wv(HG); b->c = wl(3 * H, H, 1); b->g2t = wl(HG, H, 0); b->s2t = wl(H, H, 0); b->o = wl(H, H, 1); b->gi = wl(HG + 2 * H, HG, 1); b->go = wl(HG, HG, 1); }
  n->nt = wv(H); n->ngf = wv(HG); n->t1 = wl(H, H, 1); n->t1g = wl(HG, H, 0); n->t2 = wl(H, OUTN, 1); n->v1 = wl(HG + 2 * H, HG, 1); n->v2 = wl(HG, OUTN, 1); return n->np = wp_; }
// y (+)= W·x；x 裡是 0 的跳過
static void mv(const WL *l, const float *x, float *y, int acc) {
  static int ix[640]; int m = 0, K = l->K; for (int k = 0; k < K; k++) if (x[k] != 0) ix[m++] = k;
  for (int n = 0; n < l->N; n += 16) { const float *w = l->w + n * K; f4 *o = (f4 *)(y + n), a, b, c, d; if (acc) { a = o[0]; b = o[1]; c = o[2]; d = o[3]; } else if (l->b) { const f4 *q = (const f4 *)(l->b + n); __builtin_memcpy(&a, q, 16); __builtin_memcpy(&b, q + 1, 16); __builtin_memcpy(&c, q + 2, 16); __builtin_memcpy(&d, q + 3, 16); } else a = b = c = d = (f4){0};
    if (acc && l->b) { f4 t; __builtin_memcpy(&t, l->b + n, 16); a += t; __builtin_memcpy(&t, l->b + n + 4, 16); b += t; __builtin_memcpy(&t, l->b + n + 8, 16); c += t; __builtin_memcpy(&t, l->b + n + 12, 16); d += t; }
    for (int i = 0; i < m; i++) { const float *r = w + ix[i] * 16; float v = x[ix[i]]; f4 s = {v, v, v, v}, t; __builtin_memcpy(&t, r, 16); a += s * t; __builtin_memcpy(&t, r + 4, 16); b += s * t; __builtin_memcpy(&t, r + 8, 16); c += s * t; __builtin_memcpy(&t, r + 12, 16); d += s * t; }
    o[0] = a; o[1] = b; o[2] = c; o[3] = d; } }
INL void rl(float *y, int n) { for (int i = 0; i < n; i++) y[i] = y[i] > 0 ? y[i] : 0; }
INL void nrm(const float *x, const float *w, float *y, int n) { float s = 0; for (int i = 0; i < n; i++) s += x[i] * x[i]; float r = 1 / __builtin_sqrtf(s / n + 1e-5f); for (int i = 0; i < n; i++) y[i] = x[i] * w[i] * r; }
static float wx[34][MXH] __attribute__((aligned(16))), wy[36][MXH] __attribute__((aligned(16))), wh[MXH] __attribute__((aligned(16))), wsp[4][MXH] __attribute__((aligned(16))), wt4[4][MXH] __attribute__((aligned(16))), wtg[MXH] __attribute__((aligned(16))), wgb[3 * MXH] __attribute__((aligned(16))), wc3[3 * MXH] __attribute__((aligned(16))), wg[MXH] __attribute__((aligned(16))), wgn[MXH] __attribute__((aligned(16))), wgh[MXH] __attribute__((aligned(16)));
static void poolw(int H, int HG) { float *me = wgb + HG, *mx = me + H; memcpy(wgb, wgn, HG * 4); for (int i = 0; i < H; i++) { me[i] = wy[0][i]; mx[i] = wy[0][i]; } for (int t = 1; t < 34; t++) for (int i = 0; i < H; i++) { float v = wy[t][i]; me[i] += v; mx[i] = v > mx[i] ? v : mx[i]; } for (int i = 0; i < H; i++) me[i] *= 1 / 34.0f; }
static void forwardW(const WNet *n, const u8 *X, const u8 *G, float *oT, float *oV) { // oT[34][32]、oV[32]
  int H = n->H, HG = n->HG; float in[64] __attribute__((aligned(16)));
  for (int i = 0; i < NG; i++) in[i] = G[i] * (1 / 64.0f); mv(&n->gi, in, wg, 0); rl(wg, HG); mv(&n->g2, wg, wtg, 0);
  for (int t = 0; t < 34; t++) { for (int i = 0; i < NC; i++) in[i] = X[t * NC + i] * (1 / 64.0f); mv(&n->ti, in, wx[t], 0); for (int i = 0; i < H; i++) { float v = wx[t][i] + wtg[i]; wx[t][i] = v > 0 ? v : 0; } }
  for (int l = 0; l < n->L; l++) { const WB *b = &n->b[l]; for (int t = 0; t < 34; t++) nrm(wx[t], b->n, wy[t], H); nrm(wg, b->ng, wgn, HG); mv(&b->g2t, wgn, wtg, 0);
    for (int s = 0; s < 4; s++) { int a = s * 9, e = s < 3 ? a + 9 : 34; float k = 1.0f / (e - a); for (int i = 0; i < H; i++) wsp[s][i] = wy[a][i]; for (int t = a + 1; t < e; t++) for (int i = 0; i < H; i++) wsp[s][i] += wy[t][i]; for (int i = 0; i < H; i++) wsp[s][i] *= k; mv(&b->s2t, wsp[s], wt4[s], 0); for (int i = 0; i < H; i++) wt4[s][i] += wtg[i]; }
    for (int t = 0; t < 34; t++) { int r = t % 9; memcpy(wc3, wy[t], H * 4); if (t < 27 && r > 0) memcpy(wc3 + H, wy[t - 1], H * 4); else memset(wc3 + H, 0, H * 4); if (t < 27 && r < 8) memcpy(wc3 + 2 * H, wy[t + 1], H * 4); else memset(wc3 + 2 * H, 0, H * 4); mv(&b->c, wc3, wh, 0); const float *a = wt4[t < 27 ? t / 9 : 3]; for (int i = 0; i < H; i++) { float v = wh[i] + a[i]; wh[i] = v > 0 ? v : 0; } mv(&b->o, wh, wx[t], 1); }
    poolw(H, HG); mv(&b->gi, wgb, wgh, 0); rl(wgh, HG); mv(&b->go, wgh, wg, 1); }
  for (int t = 0; t < 34; t++) nrm(wx[t], n->nt, wy[t], H); nrm(wg, n->ngf, wgn, HG); mv(&n->t1g, wgn, wtg, 0);
  for (int t = 0; t < 34; t++) { mv(&n->t1, wy[t], wh, 0); for (int i = 0; i < H; i++) { float v = wh[i] + wtg[i]; wh[i] = v > 0 ? v : 0; } mv(&n->t2, wh, oT + t * OUTN, 0); }
  poolw(H, HG); mv(&n->v1, wgb, wgh, 0); rl(wgh, HG); mv(&n->v2, wgh, oV, 0); }
#endif
