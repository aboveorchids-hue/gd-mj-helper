// 網路的前向與反向（只給訓練機用：AVX-512＋AMX bf16）。網頁用的是 wasm 版（net.h）
#ifndef TW_NN_H
#define TW_NN_H
#include <immintrin.h>
#include <math.h>
#include <stdlib.h>
#include <string.h>
#include <sys/syscall.h>
#include <unistd.h>
#define BC 32           // 一塊 32 個局面
#define MT (BC * 34)    // 1088 列
#define OD 32           // 輸出補到 32
#define MAXL 12
static void *amal(size_t n) { void *p = aligned_alloc(64, (n + 127) & ~(size_t)63); memset(p, 0, (n + 127) & ~(size_t)63); return p; }

// ---- 矩陣核心 ----
typedef struct __attribute__((packed)) { u8 pal, start, r0[14]; u16 colsb[8]; u8 r1[16], rows[8], r2[8]; } TCfg;
static int amxOK = 0;
static void amxInit(void) { if (syscall(SYS_arch_prctl, 0x1023, 18)) { fprintf(stderr, "這台機器不能用 AMX\n"); exit(1); } amxOK = 1; }
static void amxThread(void) { TCfg c __attribute__((aligned(64))); memset(&c, 0, 64); c.pal = 1; for (int i = 0; i < 8; i++) { c.colsb[i] = 64; c.rows[i] = 16; } _tile_loadconfig(&c); }
// C[M×N] (+)= A[M×K]·B[K×N]；M、K、N 都是 32 的倍數。A：bf16 逐列；B：每 16 行一塊，[K/2][16][2]
static void mm(float *C, size_t ldc, const u16 *A, size_t lda, const u16 *B, int M, int K, int N, int acc) {
  for (int n = 0; n < N; n += 32) { const u16 *b0 = B + (size_t)n * K, *b1 = b0 + (size_t)16 * K;
    for (int m = 0; m < M; m += 32) { float *c = C + (size_t)m * ldc + n, *d = c + 16 * ldc; const u16 *a0 = A + (size_t)m * lda, *a1 = a0 + 16 * lda;
      if (acc) { _tile_loadd(0, c, ldc * 4); _tile_loadd(1, c + 16, ldc * 4); _tile_loadd(2, d, ldc * 4); _tile_loadd(3, d + 16, ldc * 4); } else { _tile_zero(0); _tile_zero(1); _tile_zero(2); _tile_zero(3); }
      for (int k = 0; k < K; k += 32) { _tile_loadd(4, a0 + k, lda * 2); _tile_loadd(6, b0 + (size_t)k * 16, 64); _tile_loadd(7, b1 + (size_t)k * 16, 64); _tile_loadd(5, a1 + k, lda * 2);
        _tile_dpbf16ps(0, 4, 6); _tile_dpbf16ps(1, 4, 7); _tile_dpbf16ps(2, 5, 6); _tile_dpbf16ps(3, 5, 7); }
      _tile_stored(0, c, ldc * 4); _tile_stored(1, c + 16, ldc * 4); _tile_stored(2, d, ldc * 4); _tile_stored(3, d + 16, ldc * 4); } } }
INL void toB(const float *a, u16 *o, size_t n) { for (size_t i = 0; i < n; i += 32) _mm512_storeu_si512(o + i, (__m512i)_mm512_cvtne2ps_pbh(_mm512_loadu_ps(a + i + 16), _mm512_loadu_ps(a + i))); }
INL void tr16(__m512i *r) { // 16×16 的 32 位元轉置
  __m512i t[16]; for (int i = 0; i < 8; i++) { t[2 * i] = _mm512_unpacklo_epi32(r[2 * i], r[2 * i + 1]); t[2 * i + 1] = _mm512_unpackhi_epi32(r[2 * i], r[2 * i + 1]); }
  for (int i = 0; i < 4; i++) { r[4 * i] = _mm512_unpacklo_epi64(t[4 * i], t[4 * i + 2]); r[4 * i + 1] = _mm512_unpackhi_epi64(t[4 * i], t[4 * i + 2]); r[4 * i + 2] = _mm512_unpacklo_epi64(t[4 * i + 1], t[4 * i + 3]); r[4 * i + 3] = _mm512_unpackhi_epi64(t[4 * i + 1], t[4 * i + 3]); }
  for (int i = 0; i < 4; i++) { t[i] = _mm512_shuffle_i32x4(r[i], r[i + 4], 0x88); t[i + 4] = _mm512_shuffle_i32x4(r[i], r[i + 4], 0xdd); t[i + 8] = _mm512_shuffle_i32x4(r[i + 8], r[i + 12], 0x88); t[i + 12] = _mm512_shuffle_i32x4(r[i + 8], r[i + 12], 0xdd); }
  for (int i = 0; i < 4; i++) { r[i] = _mm512_shuffle_i32x4(t[i], t[i + 8], 0x88); r[i + 8] = _mm512_shuffle_i32x4(t[i], t[i + 8], 0xdd); r[i + 4] = _mm512_shuffle_i32x4(t[i + 4], t[i + 12], 0x88); r[i + 12] = _mm512_shuffle_i32x4(t[i + 4], t[i + 12], 0xdd); } }
// 權重 W[N][K]（和 PyTorch 同排法）→ 前向用的 B（K 對、每 16 個輸出一塊）
static void packF(const float *W, int N, int K, u16 *o) { for (int n = 0; n < N; n += 16) for (int k = 0; k < K; k += 32) { __m512i r[16]; for (int i = 0; i < 16; i++) { const float *w = W + (size_t)(n + i) * K + k; r[i] = (__m512i)_mm512_cvtne2ps_pbh(_mm512_loadu_ps(w + 16), _mm512_loadu_ps(w)); } tr16(r); u16 *q = o + (size_t)n * K + (size_t)k * 16; for (int i = 0; i < 16; i++) _mm512_storeu_si512(q + i * 32, r[i]); } }
// R×C 的矩陣，把上下兩列交錯成一對（反向用的權重）
static void packPairs(const float *W, int R, int Cn, u16 *o) { for (int c = 0; c < Cn; c += 16) { u16 *q = o + (size_t)c * R; for (int r = 0; r < R; r += 2) { __m512i a = _mm512_cvtepu16_epi32((__m256i)_mm512_cvtneps_pbh(_mm512_loadu_ps(W + (size_t)r * Cn + c))), b = _mm512_cvtepu16_epi32((__m256i)_mm512_cvtneps_pbh(_mm512_loadu_ps(W + (size_t)(r + 1) * Cn + c))); _mm512_storeu_si512(q + (size_t)r * 16, _mm512_or_si512(a, _mm512_slli_epi32(b, 16))); } } }
static void packPairsB(const u16 *W, int R, int Cn, u16 *o) { for (int c = 0; c < Cn; c += 16) { u16 *q = o + (size_t)c * R; for (int r = 0; r < R; r += 2) { __m512i a = _mm512_cvtepu16_epi32(_mm256_loadu_si256((const __m256i *)(W + (size_t)r * Cn + c))), b = _mm512_cvtepu16_epi32(_mm256_loadu_si256((const __m256i *)(W + (size_t)(r + 1) * Cn + c))); _mm512_storeu_si512(q + (size_t)r * 16, _mm512_or_si512(a, _mm512_slli_epi32(b, 16))); } } }
// Y[M][N] → 轉置成 bf16 的 [N][M]
static void transB(const float *Y, int M, int N, u16 *o) { for (int m = 0; m < M; m += 32) for (int n = 0; n < N; n += 16) { __m512i r[16], s[16]; for (int i = 0; i < 16; i++) { r[i] = _mm512_loadu_si512(Y + (size_t)(m + i) * N + n); s[i] = _mm512_loadu_si512(Y + (size_t)(m + 16 + i) * N + n); } tr16(r); tr16(s); for (int i = 0; i < 16; i++) _mm512_storeu_si512(o + (size_t)(n + i) * M + m, (__m512i)_mm512_cvtne2ps_pbh((__m512)s[i], (__m512)r[i])); } }

// ---- 結構 ----
typedef struct { int N, K; size_t w, b, po; } Lin; // b==0 表示沒有偏移量
typedef struct { size_t n, ng; Lin c, g2t, s2t, o, gi, go; } Blk;
typedef struct { int H, L, HG; size_t np, npk; Lin ti, gi, g2, t1, t1g, t2, v1, v2; size_t nt, ngf; Blk b[MAXL]; float *p; u16 *pf, *pb; } Net;
static size_t npar, npack;
static Lin mkL(int K, int N, int bias) { Lin l; l.N = N; l.K = K; l.w = npar; npar += (size_t)N * K; l.b = 0; if (bias) { l.b = npar; npar += N; } l.po = npack; npack += (size_t)N * K; return l; }
static size_t mkV(int n) { size_t r = npar; npar += n; return r; }
static void netInit(Net *n, int H, int L, int HG) { npar = 16; npack = 0; memset(n, 0, sizeof *n); n->H = H; n->L = L; n->HG = HG; n->ti = mkL(NC, H, 1); n->gi = mkL(NG, HG, 1); n->g2 = mkL(HG, H, 0);
  for (int i = 0; i < L; i++) { Blk *b = &n->b[i]; b->n = mkV(H); b->ng = mkV(HG); b->c = mkL(3 * H, H, 1); b->g2t = mkL(HG, H, 0); b->s2t = mkL(H, H, 0); b->o = mkL(H, H, 1); b->gi = mkL(HG + 2 * H, HG, 1); b->go = mkL(HG, HG, 1); }
  n->nt = mkV(H); n->ngf = mkV(HG); n->t1 = mkL(H, H, 1); n->t1g = mkL(HG, H, 0); n->t2 = mkL(H, OD, 1); n->v1 = mkL(HG + 2 * H, HG, 1); n->v2 = mkL(HG, OD, 1); n->np = npar; n->npk = npack; n->p = amal(npar * 4); n->pf = amal(npack * 2); n->pb = amal(npack * 2); }
typedef void (*LinFn)(Net *, const Lin *, void *);
static void eachLin(Net *n, LinFn f, void *u) { f(n, &n->ti, u); f(n, &n->gi, u); f(n, &n->g2, u); for (int i = 0; i < n->L; i++) { Blk *b = &n->b[i]; f(n, &b->c, u); f(n, &b->g2t, u); f(n, &b->s2t, u); f(n, &b->o, u); f(n, &b->gi, u); f(n, &b->go, u); } f(n, &n->t1, u); f(n, &n->t1g, u); f(n, &n->t2, u); f(n, &n->v1, u); f(n, &n->v2, u); }
typedef struct { int id, nt, i, back; } PkA;
static void pk1(Net *n, const Lin *l, void *u) { PkA *a = u; if (a->i++ % a->nt != a->id) return; packF(n->p + l->w, l->N, l->K, n->pf + l->po); if (a->back) packPairs(n->p + l->w, l->N, l->K, n->pb + l->po); }
static void netPack(Net *n, int id, int nt, int back) { PkA a = {id, nt, 0, back}; eachLin(n, pk1, &a); }

typedef struct { float *x, *ri, *y, *h, *gn, *gri, *g, *gh; u16 *A1, *hb, *gnb, *spb, *Gi, *ghb; u8 *am; } BC_;
typedef struct { BC_ b[MAXL + 1]; float *x, *g, *t, *t2, *yT, *oT, *oV, *vh, *g0; u16 *Xb, *Gb, *yb, *g0b, *tb, *vhb, *hb; float *dx, *dg, *dy, *dh, *dX1, *dgn, *dG, *dsp; u16 *d1, *d2, *d3; } WS;
static WS *wsNew(const Net *n) { WS *w = calloc(1, sizeof *w); int H = n->H, HG = n->HG; size_t m = MT; int GI = HG + 2 * H;
  for (int i = 0; i <= n->L; i++) { BC_ *b = &w->b[i]; b->x = amal(m * H * 4); b->ri = amal(m * 4); b->y = amal(m * H * 4); b->h = amal(m * H * 4); b->gn = amal(BC * HG * 4); b->gri = amal(BC * 4); b->g = amal(BC * HG * 4); b->gh = amal(BC * HG * 4); b->A1 = amal(m * 3 * H * 2); b->hb = amal(m * H * 2); b->gnb = amal(BC * HG * 2); b->spb = amal(BC * 4 * H * 2); b->Gi = amal(BC * GI * 2); b->ghb = amal(BC * HG * 2); b->am = amal(BC * H); }
  int mx = MAX(3 * H, MAX(GI, 64)); w->x = amal(m * H * 4); w->g = amal(BC * HG * 4); w->t = amal(m * MAX(H, HG) * 4); w->t2 = amal(m * MAX(H, HG) * 4); w->oT = amal(m * OD * 4); w->oV = amal(BC * OD * 4); w->vh = amal(BC * HG * 4); w->g0 = amal(BC * HG * 4); w->Xb = amal(m * NC * 2); w->Gb = amal(BC * NG * 2); w->yb = amal(m * H * 2); w->g0b = amal(BC * HG * 2); w->vhb = amal(BC * HG * 2);
  w->dx = amal(m * H * 4); w->dg = amal(BC * HG * 4); w->dy = amal(m * H * 4); w->dh = amal(m * H * 4); w->dX1 = amal(m * mx * 4); w->dgn = amal(BC * HG * 4); w->dG = amal(BC * GI * 4); w->dsp = amal(BC * 4 * H * 4); w->d1 = amal(m * mx * 2); w->d2 = amal(m * mx * 2); w->d3 = amal(m * mx * 2); return w; }

INL void fwd(const Net *n, const Lin *l, const u16 *X, int M, float *Y, int acc) { mm(Y, l->N, X, l->K, n->pf + l->po, M, l->K, l->N, acc); }
INL void addBias(const Net *n, const Lin *l, float *Y, int M) { const float *b = n->p + l->b; int N = l->N; for (int m = 0; m < M; m++) { float *y = Y + (size_t)m * N; for (int i = 0; i < N; i++) y[i] += b[i]; } }
INL void relu(float *Y, size_t n) { for (size_t i = 0; i < n; i++) Y[i] = Y[i] > 0 ? Y[i] : 0; }
INL void norm(const float *x, const float *w, float *y, float *ri, int M, int H) { for (int m = 0; m < M; m++) { const float *a = x + (size_t)m * H; float *o = y + (size_t)m * H; float s = 0; for (int i = 0; i < H; i++) s += a[i] * a[i]; float r = 1 / sqrtf(s / H + 1e-5f); ri[m] = r; for (int i = 0; i < H; i++) o[i] = a[i] * w[i] * r; } }
static const signed char LF[34] = {-1, 0, 1, 2, 3, 4, 5, 6, 7, -1, 9, 10, 11, 12, 13, 14, 15, 16, -1, 18, 19, 20, 21, 22, 23, 24, 25, -1, -1, -1, -1, -1, -1, -1};
static const signed char RT[34] = {1, 2, 3, 4, 5, 6, 7, 8, -1, 10, 11, 12, 13, 14, 15, 16, 17, -1, 19, 20, 21, 22, 23, 24, 25, 26, -1, -1, -1, -1, -1, -1, -1, -1};
static void poolGi(const float *y, const float *gn, int H, int HG, float *Gi, u8 *am) { int GI = HG + 2 * H; // [全局, 平均, 最大]
  for (int b = 0; b < BC; b++) { float *o = Gi + (size_t)b * GI, *me = o + HG, *mx = me + H; memcpy(o, gn + (size_t)b * HG, HG * 4); const float *q = y + (size_t)b * 34 * H; memcpy(me, q, H * 4); memcpy(mx, q, H * 4); u8 *a = am + (size_t)b * H; memset(a, 0, H);
    for (int t = 1; t < 34; t++) { const float *r = q + (size_t)t * H; for (int i = 0; i < H; i++) { me[i] += r[i]; } for (int i = 0; i < H; i++) { a[i] = r[i] > mx[i] ? t : a[i]; } for (int i = 0; i < H; i++) mx[i] = r[i] > mx[i] ? r[i] : mx[i]; } for (int i = 0; i < H; i++) me[i] *= 1 / 34.0f; } }
static void forward(const Net *n, WS *w, const u8 *X, const u8 *G) {
  int H = n->H, HG = n->HG, GI = HG + 2 * H; const float *P = n->p;
  for (size_t i = 0; i < (size_t)MT * NC; i += 32) { __m512 a = _mm512_mul_ps(_mm512_cvtepi32_ps(_mm512_cvtepu8_epi32(_mm_loadu_si128((const __m128i *)(X + i)))), _mm512_set1_ps(1 / 64.0f)), b = _mm512_mul_ps(_mm512_cvtepi32_ps(_mm512_cvtepu8_epi32(_mm_loadu_si128((const __m128i *)(X + i + 16)))), _mm512_set1_ps(1 / 64.0f)); _mm512_storeu_si512(w->Xb + i, (__m512i)_mm512_cvtne2ps_pbh(b, a)); }
  for (size_t i = 0; i < (size_t)BC * NG; i += 32) { __m512 a = _mm512_mul_ps(_mm512_cvtepi32_ps(_mm512_cvtepu8_epi32(_mm_loadu_si128((const __m128i *)(G + i)))), _mm512_set1_ps(1 / 64.0f)), b = _mm512_mul_ps(_mm512_cvtepi32_ps(_mm512_cvtepu8_epi32(_mm_loadu_si128((const __m128i *)(G + i + 16)))), _mm512_set1_ps(1 / 64.0f)); _mm512_storeu_si512(w->Gb + i, (__m512i)_mm512_cvtne2ps_pbh(b, a)); }
  float *x = w->x, *g = w->g; fwd(n, &n->gi, w->Gb, BC, g, 0); addBias(n, &n->gi, g, BC); relu(g, BC * HG); memcpy(w->g0, g, BC * HG * 4); toB(g, w->g0b, BC * HG);
  fwd(n, &n->ti, w->Xb, MT, x, 0); addBias(n, &n->ti, x, MT); fwd(n, &n->g2, w->g0b, BC, w->t, 0);
  for (int b = 0; b < BC; b++) for (int t = 0; t < 34; t++) { float *o = x + (size_t)(b * 34 + t) * H; const float *a = w->t + (size_t)b * H; for (int i = 0; i < H; i++) { float v = o[i] + a[i]; o[i] = v > 0 ? v : 0; } }
  for (int l = 0; l < n->L; l++) { const Blk *B = &n->b[l]; BC_ *c = &w->b[l]; memcpy(c->x, x, (size_t)MT * H * 4); memcpy(c->g, g, BC * HG * 4); norm(x, P + B->n, c->y, c->ri, MT, H); norm(g, P + B->ng, c->gn, c->gri, BC, HG); toB(c->y, w->yb, (size_t)MT * H); toB(c->gn, c->gnb, BC * HG);
    for (int b = 0; b < BC; b++) for (int t = 0; t < 34; t++) { u16 *o = c->A1 + (size_t)(b * 34 + t) * 3 * H; const u16 *q = w->yb + (size_t)b * 34 * H; memcpy(o, q + (size_t)t * H, H * 2); if (LF[t] >= 0) memcpy(o + H, q + (size_t)LF[t] * H, H * 2); else memset(o + H, 0, H * 2); if (RT[t] >= 0) memcpy(o + 2 * H, q + (size_t)RT[t] * H, H * 2); else memset(o + 2 * H, 0, H * 2); }
    fwd(n, &B->c, c->A1, MT, c->h, 0); fwd(n, &B->g2t, c->gnb, BC, w->t, 0);
    float *sp = w->dsp; for (int b = 0; b < BC; b++) for (int s = 0; s < 4; s++) { float *o = sp + (size_t)(b * 4 + s) * H; int a = s * 9, e = s < 3 ? a + 9 : 34; const float *q = c->y + (size_t)b * 34 * H; memcpy(o, q + (size_t)a * H, H * 4); for (int t = a + 1; t < e; t++) for (int i = 0; i < H; i++) o[i] += q[(size_t)t * H + i]; float k = 1.0f / (e - a); for (int i = 0; i < H; i++) o[i] *= k; }
    toB(sp, c->spb, BC * 4 * H); fwd(n, &B->s2t, c->spb, BC * 4, w->t2, 0); const float *bi = P + B->c.b;
    for (int b = 0; b < BC; b++) for (int t = 0; t < 34; t++) { float *o = c->h + (size_t)(b * 34 + t) * H; const float *a = w->t + (size_t)b * H, *s = w->t2 + (size_t)(b * 4 + (t < 27 ? t / 9 : 3)) * H; for (int i = 0; i < H; i++) { float v = o[i] + a[i] + s[i] + bi[i]; o[i] = v > 0 ? v : 0; } }
    toB(c->h, c->hb, (size_t)MT * H); fwd(n, &B->o, c->hb, MT, x, 1); addBias(n, &B->o, x, MT);
    poolGi(c->y, c->gn, H, HG, w->dG, c->am); toB(w->dG, c->Gi, BC * GI); fwd(n, &B->gi, c->Gi, BC, c->gh, 0); addBias(n, &B->gi, c->gh, BC); relu(c->gh, BC * HG); toB(c->gh, c->ghb, BC * HG); fwd(n, &B->go, c->ghb, BC, g, 1); addBias(n, &B->go, g, BC); }
  BC_ *c = &w->b[n->L]; memcpy(c->x, x, (size_t)MT * H * 4); memcpy(c->g, g, BC * HG * 4); norm(x, P + n->nt, c->y, c->ri, MT, H); norm(g, P + n->ngf, c->gn, c->gri, BC, HG); toB(c->y, c->A1, (size_t)MT * H); toB(c->gn, c->gnb, BC * HG);
  fwd(n, &n->t1, c->A1, MT, c->h, 0); fwd(n, &n->t1g, c->gnb, BC, w->t, 0); const float *bi = P + n->t1.b;
  for (int b = 0; b < BC; b++) for (int t = 0; t < 34; t++) { float *o = c->h + (size_t)(b * 34 + t) * H; const float *a = w->t + (size_t)b * H; for (int i = 0; i < H; i++) { float v = o[i] + a[i] + bi[i]; o[i] = v > 0 ? v : 0; } }
  toB(c->h, c->hb, (size_t)MT * H); fwd(n, &n->t2, c->hb, MT, w->oT, 0); addBias(n, &n->t2, w->oT, MT);
  poolGi(c->y, c->gn, H, HG, w->dG, c->am); toB(w->dG, c->Gi, BC * GI); fwd(n, &n->v1, c->Gi, BC, c->gh, 0); addBias(n, &n->v1, c->gh, BC); relu(c->gh, BC * HG); toB(c->gh, c->ghb, BC * HG); fwd(n, &n->v2, c->ghb, BC, w->oV, 0); addBias(n, &n->v2, w->oV, BC); }

// ---- 反向 ----
// dY[M][N]、當時的輸入 X（bf16）→ 權重梯度累加到 g；dX 不為 0 時算輸入的梯度（acc＝累加）
static void back(const Net *n, const Lin *l, const float *dY, const u16 *X, int M, float *g, float *dX, int acc, WS *w) {
  int N = l->N, K = l->K; if (dX) { toB(dY, w->d1, (size_t)M * N); mm(dX, K, w->d1, N, n->pb + l->po, M, N, K, acc); }
  transB(dY, M, N, w->d2); packPairsB(X, M, K, w->d3); mm(g + l->w, K, w->d2, M, w->d3, N, M, K, 1);
  if (l->b) { float *b = g + l->b; for (int m = 0; m < M; m++) { const float *y = dY + (size_t)m * N; for (int i = 0; i < N; i++) b[i] += y[i]; } } }
INL void normB(const float *x, const float *wt, const float *ri, const float *dy, int M, int H, float *dx, float *gw, int acc) { for (int m = 0; m < M; m++) { const float *a = x + (size_t)m * H, *d = dy + (size_t)m * H; float *o = dx + (size_t)m * H, r = ri[m], s = 0; for (int i = 0; i < H; i++) { float q = d[i] * a[i]; gw[i] += q * r; s += q * wt[i]; } float k = r * r * r / H * s; if (acc) for (int i = 0; i < H; i++) o[i] += r * wt[i] * d[i] - k * a[i]; else for (int i = 0; i < H; i++) o[i] = r * wt[i] * d[i] - k * a[i]; } }
INL void maskR(float *d, const float *h, size_t n) { for (size_t i = 0; i < n; i++) d[i] = h[i] > 0 ? d[i] : 0; }
INL void sum34(const float *d, float *o, int H) { for (int b = 0; b < BC; b++) { float *q = o + (size_t)b * H; memset(q, 0, H * 4); for (int t = 0; t < 34; t++) { const float *r = d + (size_t)(b * 34 + t) * H; for (int i = 0; i < H; i++) q[i] += r[i]; } } }
static void unpool(const float *dG, int H, int HG, const u8 *am, float *dy, float *dgn) { int GI = HG + 2 * H; for (int b = 0; b < BC; b++) { const float *o = dG + (size_t)b * GI, *me = o + HG, *mx = me + H; float *g = dgn + (size_t)b * HG; for (int i = 0; i < HG; i++) g[i] += o[i]; float *q = dy + (size_t)b * 34 * H; for (int t = 0; t < 34; t++) { float *r = q + (size_t)t * H; for (int i = 0; i < H; i++) r[i] += me[i] * (1 / 34.0f); } const u8 *a = am + (size_t)b * H; for (int i = 0; i < H; i++) q[(size_t)a[i] * H + i] += mx[i]; } }
// w->oT、w->oV 換成損失對輸出的梯度後呼叫；梯度累加到 gr
static void backward(const Net *n, WS *w, float *gr) {
  int H = n->H, HG = n->HG; const float *P = n->p; BC_ *c = &w->b[n->L]; size_t mh = (size_t)MT * H;
  back(n, &n->t2, w->oT, c->hb, MT, gr, w->dh, 0, w); maskR(w->dh, c->h, mh); back(n, &n->t1, w->dh, c->A1, MT, gr, w->dy, 0, w); sum34(w->dh, w->t, H); back(n, &n->t1g, w->t, c->gnb, BC, gr, w->dgn, 0, w);
  back(n, &n->v2, w->oV, c->ghb, BC, gr, w->t2, 0, w); maskR(w->t2, c->gh, BC * HG); back(n, &n->v1, w->t2, c->Gi, BC, gr, w->dG, 0, w); unpool(w->dG, H, HG, c->am, w->dy, w->dgn);
  normB(c->x, P + n->nt, c->ri, w->dy, MT, H, w->dx, gr + n->nt, 0); normB(c->g, P + n->ngf, c->gri, w->dgn, BC, HG, w->dg, gr + n->ngf, 0);
  for (int l = n->L - 1; l >= 0; l--) { const Blk *B = &n->b[l]; c = &w->b[l];
    back(n, &B->go, w->dg, c->ghb, BC, gr, w->t2, 0, w); maskR(w->t2, c->gh, BC * HG); back(n, &B->gi, w->t2, c->Gi, BC, gr, w->dG, 0, w);
    back(n, &B->o, w->dx, c->hb, MT, gr, w->dh, 0, w); maskR(w->dh, c->h, mh); sum34(w->dh, w->t, H); back(n, &B->g2t, w->t, c->gnb, BC, gr, w->dgn, 0, w);
    float *ds = w->t2; memset(ds, 0, (size_t)BC * 4 * H * 4); for (int b = 0; b < BC; b++) for (int t = 0; t < 34; t++) { float *o = ds + (size_t)(b * 4 + (t < 27 ? t / 9 : 3)) * H; const float *q = w->dh + (size_t)(b * 34 + t) * H; for (int i = 0; i < H; i++) o[i] += q[i]; }
    back(n, &B->s2t, ds, c->spb, BC * 4, gr, w->dsp, 0, w); back(n, &B->c, w->dh, c->A1, MT, gr, w->dX1, 0, w);
    for (int b = 0; b < BC; b++) { float *q = w->dy + (size_t)b * 34 * H; const float *d = w->dX1 + (size_t)b * 34 * 3 * H; for (int t = 0; t < 34; t++) { const float *s = w->dsp + (size_t)(b * 4 + (t < 27 ? t / 9 : 3)) * H; float k = t < 27 ? 1 / 9.0f : 1 / 7.0f, *o = q + (size_t)t * H; const float *a = d + (size_t)t * 3 * H; for (int i = 0; i < H; i++) o[i] = a[i] + k * s[i]; }
      for (int t = 0; t < 34; t++) { const float *a = d + (size_t)t * 3 * H; if (LF[t] >= 0) { float *o = q + (size_t)LF[t] * H; for (int i = 0; i < H; i++) o[i] += a[H + i]; } if (RT[t] >= 0) { float *o = q + (size_t)RT[t] * H; for (int i = 0; i < H; i++) o[i] += a[2 * H + i]; } } }
    unpool(w->dG, H, HG, c->am, w->dy, w->dgn); normB(c->x, P + B->n, c->ri, w->dy, MT, H, w->dx, gr + B->n, 1); normB(c->g, P + B->ng, c->gri, w->dgn, BC, HG, w->dg, gr + B->ng, 1); }
  maskR(w->dx, w->b[0].x, mh); back(n, &n->ti, w->dx, w->Xb, MT, gr, 0, 0, w); sum34(w->dx, w->t, H); back(n, &n->g2, w->t, w->g0b, BC, gr, w->dg, 1, w); maskR(w->dg, w->g0, BC * HG); back(n, &n->gi, w->dg, w->Gb, BC, gr, 0, 0, w); }
#endif
