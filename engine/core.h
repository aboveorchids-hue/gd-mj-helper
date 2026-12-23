// 廣東麻雀（新章）高速核心：向聽表、算番、聽牌資訊
// 牌：0-8 萬 9-17 筒 18-26 索 27-30 東南西北 31-33 中發白
#ifndef CORE_H
#define CORE_H
typedef unsigned char u8; typedef signed char i8; typedef unsigned short u16; typedef short i16;
typedef unsigned int u32; typedef int i32; typedef unsigned long long u64; typedef long long i64;
#ifdef WASM
typedef unsigned long size_t;
void *memcpy(void *d, const void *s, size_t n);
void *memset(void *d, int c, size_t n);
#else
#include <string.h>
#include <stdlib.h>
#include <stdio.h>
#endif
#include "fan_tab.h"
#define INL static inline __attribute__((always_inline))
#define BIT(t) (1ULL << (t))
#define POPC(x) __builtin_popcountll(x)
#define CTZ(x) __builtin_ctzll(x)

static const u32 P5[9] = {1, 5, 25, 125, 625, 3125, 15625, 78125, 390625};
#define N9 1953125
#define N7 78125
#define N6 15625
static u64 TSTD[N9], TSEQ[N9], TTY[N7], TYJ[N6], THON[N7];
static const u64 NULLV = 0xFFFFFFFFF0ULL; // 只有 (0 組,無將)=0，其他 15（不可能）

INL int suitOf(int t) { return t < 27 ? t / 9 : 3; }
INL int rk(int t) { return t < 27 ? t % 9 : t - 27; }
INL int isYao(int t) { return t >= 27 || t % 9 == 0 || t % 9 == 8; }
static const u64 YAOM = (1ULL << 0) | (1ULL << 8) | (1ULL << 9) | (1ULL << 17) | (1ULL << 18) | (1ULL << 26) | (127ULL << 27);

// ---------- 表：每門牌「湊 j 組(＋將)」最少還缺幾張 ----------
// 狀態 [a][b][j][p]：a=上一格開始的順子數、b=上上格開始的順子數
typedef struct { u8 d[3][3][5][2]; } DP;
static void dpInit(DP *s) { memset(s, 15, sizeof *s); s->d[0][0][0][0] = 0; }
static void dpStep(const DP *s, DP *o, int i, int ci, int mode) { // mode 0 一般 1 只有順子(平和) 2 斷么 3 帶么
  memset(o, 15, sizeof *o);
  for (int a = 0; a < 3; a++) for (int b = 0; b < 3; b++) for (int j = 0; j < 5; j++) for (int p = 0; p < 2; p++) {
    int v = s->d[a][b][j][p]; if (v >= 15) continue;
    int maxn = i <= 6 ? 2 : 0, tr = 1, pr = 1;
    if (mode == 1) tr = 0;
    if (mode == 2) { if (i == 0 || i == 6) maxn = 0; if (i == 0 || i == 8) tr = pr = 0; }
    if (mode == 3) { if (i != 0 && i != 6) maxn = 0; if (i != 0 && i != 8) tr = pr = 0; }
    for (int n = 0; n <= maxn; n++) for (int t = 0; t <= tr; t++) for (int q = 0; q <= pr; q++) {
      if (p + q > 1 || j + n + t > 4) continue;
      int need = a + b + n + 3 * t + 2 * q; if (need > 4) continue;
      int c = v + (need > ci ? need - ci : 0); if (c > 14) c = 14;
      u8 *x = &o->d[n][a][j + n + t][p + q]; if (c < *x) *x = c;
    }
  }
}
static u64 dpPack(const DP *s) { u64 r = 0; for (int p = 0; p < 2; p++) for (int j = 0; j < 5; j++) r |= (u64)s->d[0][0][j][p] << (4 * (5 * p + j)); return r; }
static void buildRec(u64 *T, const DP *s, int i, u32 key, int sum, int mode) {
  if (i == 9) { T[key] = dpPack(s); return; }
  for (int c = 0; c <= 4 && sum + c <= 14; c++) { DP o; dpStep(s, &o, i, c, mode); buildRec(T, &o, i + 1, key + c * P5[i], sum + c, mode); }
}
static void buildTables(void) {
  DP s; dpInit(&s); buildRec(TSTD, &s, 0, 0, 0, 0); buildRec(TSEQ, &s, 0, 0, 0, 1);
  // 斷么：只看 2-8
  for (u32 k = 0; k < N7; k++) {
    DP a, b; dpInit(&a); dpStep(&a, &b, 0, 0, 2); a = b; u32 x = k;
    for (int i = 1; i <= 7; i++) { dpStep(&a, &b, i, x % 5, 2); a = b; x /= 5; }
    dpStep(&a, &b, 8, 0, 2); TTY[k] = dpPack(&b);
  }
  // 全帶么：只看 1,2,3,7,8,9
  for (u32 k = 0; k < N6; k++) {
    DP a, b; dpInit(&a); u32 x = k; int c[9] = {0}; c[0] = x % 5; x /= 5; c[1] = x % 5; x /= 5; c[2] = x % 5; x /= 5; c[6] = x % 5; x /= 5; c[7] = x % 5; x /= 5; c[8] = x % 5;
    for (int i = 0; i < 9; i++) { dpStep(&a, &b, i, c[i], 3); a = b; }
    TYJ[k] = dpPack(&a);
  }
  // 字牌：只有刻子、對子
  for (u32 k = 0; k < N7; k++) {
    u8 d[5][2]; memset(d, 15, sizeof d); d[0][0] = 0; u32 x = k;
    for (int i = 0; i < 7; i++) {
      int c = x % 5; x /= 5; u8 o[5][2]; memcpy(o, d, sizeof d);
      for (int j = 0; j < 5; j++) for (int p = 0; p < 2; p++) if (d[j][p] < 15) {
        int v = d[j][p];
        if (j < 4) { int w = v + (c < 3 ? 3 - c : 0); if (w > 14) w = 14; if (w < o[j + 1][p]) o[j + 1][p] = w; }
        if (!p) { int w = v + (c < 2 ? 2 - c : 0); if (w > 14) w = 14; if (w < o[j][1]) o[j][1] = w; }
      }
      memcpy(d, o, sizeof d);
    }
    u64 r = 0; for (int p = 0; p < 2; p++) for (int j = 0; j < 5; j++) r |= (u64)d[j][p] << (4 * (5 * p + j)); THON[k] = r;
  }
}

typedef u8 V10[10];
INL void unp(u64 x, u8 *v) { for (int i = 0; i < 10; i++) { v[i] = x & 15; x >>= 4; } }
INL u8 mn(int a, int b) { return a < b ? a : b; }
static void comb(const u8 *a, const u8 *b, u8 *o, int need) {
  for (int j = 0; j <= need; j++) {
    int x = 15, y = 15;
    for (int i = 0; i <= j; i++) { x = mn(x, a[i] + b[j - i]); y = mn(y, mn(a[5 + i] + b[j - i], a[i] + b[5 + j - i])); }
    o[j] = x; o[5 + j] = y;
  }
}
INL int fin(const u8 *a, const u8 *b, int need) { int x = 15; for (int j = 0; j <= need; j++) x = mn(x, mn(a[j] + b[5 + need - j], a[5 + j] + b[need - j])); return x; }

enum { L_STD, L_SEQ, L_TY, L_YJ, L_HON, L_NULL };
INL u64 look(int ty, u32 k) {
  switch (ty) {
    case L_STD: return TSTD[k]; case L_SEQ: return TSEQ[k]; case L_TY: return TTY[(k / 5) % N7];
    case L_YJ: return TYJ[(k % 125) + (k / 15625) * 125]; case L_HON: return THON[k]; default: return NULLV;
  }
}
// 一條路線的距離（還缺幾張）＋有用的牌
static int routeD(const u8 *ty, const u32 *k, int need) {
  V10 v[4], a, b; for (int s = 0; s < 4; s++) unp(look(ty[s], k[s]), v[s]);
  comb(v[0], v[1], a, need); comb(v[2], v[3], b, need); return fin(a, b, need);
}
static int routeM(const u8 *ty, const u32 *k, int need, const u8 *c, u64 *add) {
  V10 v[4], a01, a23, e[4]; for (int s = 0; s < 4; s++) unp(look(ty[s], k[s]), v[s]);
  comb(v[0], v[1], a01, need); comb(v[2], v[3], a23, need); int d = fin(a01, a23, need);
  if (d == 0 || d >= 15) { *add = 0; return d; }
  comb(v[1], a23, e[0], need); comb(v[0], a23, e[1], need); comb(v[3], a01, e[2], need); comb(v[2], a01, e[3], need);
  u64 m = 0;
  for (int s = 0; s < 4; s++) { if (ty[s] == L_NULL) continue; int n = s < 3 ? 9 : 7;
    for (int i = 0; i < n; i++) { int t = s * 9 + i; if (c[t] >= 4) continue; V10 w; unp(look(ty[s], k[s] + P5[i]), w); if (fin(w, e[s], need) < d) m |= BIT(t); } }
  *add = m; return d;
}
// 14 張：打掉哪些牌之後距離 ≤ lim
static u64 routeRem(const u8 *ty, const u32 *k, int need, const u8 *c, int lim) {
  V10 v[4], a01, a23, e[4]; for (int s = 0; s < 4; s++) unp(look(ty[s], k[s]), v[s]);
  comb(v[0], v[1], a01, need); comb(v[2], v[3], a23, need);
  comb(v[1], a23, e[0], need); comb(v[0], a23, e[1], need); comb(v[3], a01, e[2], need); comb(v[2], a01, e[3], need);
  u64 m = 0;
  for (int s = 0; s < 4; s++) { int n = s < 3 ? 9 : 7;
    for (int i = 0; i < n; i++) { int t = s * 9 + i; if (!c[t]) continue; V10 w; unp(look(ty[s], k[s] - P5[i]), w); if (fin(w, e[s], need) <= lim) m |= BIT(t); } }
  return m;
}
static const u8 RT_STD[4] = {L_STD, L_STD, L_STD, L_HON};
INL void mkKeys(const u8 *c, u32 *k) { for (int s = 0; s < 3; s++) { u32 x = 0; for (int i = 8; i >= 0; i--) x = x * 5 + c[s * 9 + i]; k[s] = x; } u32 x = 0; for (int i = 6; i >= 0; i--) x = x * 5 + c[27 + i]; k[3] = x; }

// ---------- 特殊牌型 ----------
static u64 KNITM[6];
static void initKnit(void) {
  static const u8 K[6][3] = {{0, 1, 2}, {0, 2, 1}, {1, 0, 2}, {1, 2, 0}, {2, 0, 1}, {2, 1, 0}};
  for (int q = 0; q < 6; q++) { u64 m = 0; for (int s = 0; s < 3; s++) for (int k = 0; k < 3; k++) m |= BIT(s * 9 + K[q][s] + k * 3); KNITM[q] = m; }
}
INL u64 haveM(const u8 *c) { u64 m = 0; for (int i = 0; i < 34; i++) if (c[i]) m |= BIT(i); return m; }
#define HONM (127ULL << 27)
static int d7p(const u8 *c, u64 *add) { int p = 0, kd = 0; u64 one = 0, zero = 0; for (int i = 0; i < 34; i++) { if (c[i]) kd++; else zero |= BIT(i); if (c[i] >= 2) p++; if (c[i] == 1) one |= BIT(i); }
  if (add) *add = one | (kd < 7 ? zero : 0); return 7 - (p > 7 ? 7 : p) + (kd < 7 ? 7 - kd : 0); }
static int dBK(u64 have, u64 *add) { int b = -1, bq = 0; for (int q = 0; q < 6; q++) { int n = POPC(have & (KNITM[q] | HONM)); if (n > b) { b = n; bq = q; } }
  if (add) { *add = 0; for (int q = 0; q < 6; q++) if (POPC(have & (KNITM[q] | HONM)) == b) *add |= (KNITM[q] | HONM) & ~have; } (void)bq; return 14 - b; }
static int dSSY(const u8 *c, u64 *add) { int k = 0, p = 0; u64 miss = 0; for (int i = 0; i < 34; i++) if (isYao(i)) { if (c[i]) k++; else miss |= BIT(i); if (c[i] >= 2) p = 1; }
  if (add) *add = miss | (p ? 0 : YAOM & ~miss); return 14 - k - p; }
static int dKLq(const u8 *c, int m, int q, u8 *rest) { // 組合龍：九張組合龍＋(1-m)組＋將
  u64 kn = KNITM[q]; int miss = 0; memcpy(rest, c, 34); for (u64 x = kn; x; x &= x - 1) { int t = CTZ(x); if (rest[t]) rest[t]--; else miss++; } return miss; }
static int dKL(const u8 *c, u64 have, int m, u64 *add) {
  if (m > 1) { if (add) *add = 0; return 15; }
  int best = 15, D[6]; u8 R6[6][34];
  for (int q = 0; q < 6; q++) { D[q] = 15; if (POPC(have & KNITM[q]) < 6) continue; int miss = dKLq(c, m, q, R6[q]); u32 k[4]; mkKeys(R6[q], k); D[q] = miss + routeD(RT_STD, k, 1 - m); if (D[q] < best) best = D[q]; }
  if (add) { *add = 0; if (best < 15) for (int q = 0; q < 6; q++) if (D[q] == best) { u32 k[4]; mkKeys(R6[q], k); u64 a; routeM(RT_STD, k, 1 - m, R6[q], &a); *add |= a | (KNITM[q] & ~have); } }
  return best; }
// 任何牌型的最短距離（0＝已經胡）
static int distAny(const u8 *c, const u32 *k, int m) {
  int d = routeD(RT_STD, k, 4 - m);
  if (m == 0) { u64 h = haveM(c); d = mn(d, d7p(c, 0)); d = mn(d, dBK(h, 0)); d = mn(d, dSSY(c, 0)); d = mn(d, dKL(c, h, 0, 0)); }
  else if (m == 1) d = mn(d, dKL(c, haveM(c), 1, 0));
  return d; }
static int distAnyM(const u8 *c, const u32 *k, int m, u64 *add) {
  u64 a, A; int d = routeM(RT_STD, k, 4 - m, c, &A);
  if (m == 0) { u64 h = haveM(c); int e;
    e = d7p(c, &a); if (e < d) { d = e; A = a; } else if (e == d) A |= a;
    e = dBK(h, &a); if (e < d) { d = e; A = a; } else if (e == d) A |= a;
    e = dSSY(c, &a); if (e < d) { d = e; A = a; } else if (e == d) A |= a;
    e = dKL(c, h, 0, &a); if (e < d) { d = e; A = a; } else if (e == d) A |= a;
  } else if (m == 1) { int e = dKL(c, haveM(c), 1, &a); if (e < d) { d = e; A = a; } else if (e == d) A |= a; }
  for (u64 x = A; x; x &= x - 1) { int t = CTZ(x); if (c[t] >= 4) A &= ~BIT(t); }
  *add = A; return d; }

// ---------- 算番（照現有 core.js 逐條移植） ----------
typedef struct { u8 type, tile; } Meld; // 1 吃 2 碰 3 明槓 4 暗槓
enum { M_CHI = 1, M_PON, M_MK, M_AK };
enum { W_LAST = 1, W_HAITEI = 2, W_RINSHAN = 4, W_CHANKAN = 8, W_TIAN = 16, W_DI = 32, W_REN = 64 };
typedef struct { u8 id[48], n[48]; int cnt; } FL;
INL void addf(FL *f, int id, int k) { for (int i = 0; i < f->cnt; i++) if (f->id[i] == id) { f->n[i] += k; return; } f->id[f->cnt] = id; f->n[f->cnt++] = k; }
typedef struct { int fan; int cnt; u8 id[32], n[32]; } ScoreOut;
static int finalizeF(const FL *f, ScoreOut *o) {
  u8 ord[48], al[NFAN]; memset(al, 0, sizeof al); int n = f->cnt;
  for (int i = 0; i < n; i++) { int j = i; ord[i] = i; while (j > 0 && FANV[f->id[ord[j - 1]]] < FANV[f->id[i]]) { ord[j] = ord[j - 1]; j--; } ord[j] = i; if (f->n[i]) al[f->id[i]] = 1; }
  for (int q = 0; q < n; q++) { int id = f->id[ord[q]]; if (!al[id]) continue; for (const i8 *e = EXL[id]; *e >= 0; e++) al[(int)*e] = 0; }
  int tot = 0, k = 0; u8 I[48], N[48];
  for (int q = 0; q < n; q++) { int i = ord[q]; if (al[f->id[i]]) { tot += FANV[f->id[i]] * f->n[i]; I[k] = f->id[i]; N[k++] = f->n[i]; } }
  if (!tot) { tot = 5; k = 1; I[0] = F_WFH; N[0] = 1; }
  if (o && tot > o->fan) { o->fan = tot; o->cnt = k > 32 ? 32 : k; for (int i = 0; i < o->cnt; i++) { o->id[i] = I[i]; o->n[i] = N[i]; } }
  return tot; }
static void tileFans(const u8 *a, FL *f, int kl) { // a：全部牌（含副露）張數
  int ns = 0, hon = 0, yaoOnly = 1, termOnly = 1, noYao = 1, green = 1, tbd = 1, lo = 10, hi = 0, mid = 1;
  static const u64 GREEN = BIT(19) | BIT(20) | BIT(21) | BIT(23) | BIT(25) | BIT(32);
  static const u64 TB = BIT(9) | BIT(10) | BIT(11) | BIT(12) | BIT(13) | BIT(16) | BIT(17) | BIT(19) | BIT(21) | BIT(22) | BIT(23) | BIT(25) | BIT(26) | BIT(33);
  int su[3] = {0, 0, 0};
  for (int t = 0; t < 34; t++) if (a[t]) {
    if (t >= 27) { hon = 1; termOnly = 0; } else { su[t / 9] = 1; int n = t % 9 + 1; if (n < lo) lo = n; if (n > hi) hi = n; if (n < 4 || n > 6) mid = 0; }
    if (!isYao(t)) { yaoOnly = 0; termOnly = 0; } else noYao = 0;
    if (!(GREEN & BIT(t))) green = 0; if (!(TB & BIT(t))) tbd = 0; }
  ns = su[0] + su[1] + su[2];
#define T(x) addf(f, x, 1)
  if (!kl) { if (!hon && ns == 1) T(F_QYS); if (hon && ns == 1) T(F_HYS); }
  if (hon && ns == 0) T(F_ZYS);
  if (green) T(F_LYS);
  if (!kl && ns == 2) T(F_QYM);
  if (!hon) T(F_WZ);
  if (!kl && noYao) T(F_DYAO);
  if (termOnly) T(F_QYJ); else if (yaoOnly && hon && ns > 0) T(F_HYJ);
  if (!hon) { if (lo >= 7) T(F_QDA); else if (mid) T(F_QZH); else if (hi <= 3) T(F_QXI); if (lo >= 6) T(F_DY5); else if (hi <= 4) T(F_XY5); }
  if (tbd) T(F_TBD);
#undef T
}
static void situational(FL *f, int sd, int fl, int menzen) {
  if (sd) { if (menzen) addf(f, F_BQR, 1); addf(f, F_ZM, 1); if (fl & W_HAITEI) addf(f, F_MSHC, 1); if (fl & W_RINSHAN) addf(f, F_GSKH, 1); }
  else { if (menzen) addf(f, F_MQQ, 1); if (fl & W_HAITEI) addf(f, F_HDLY, 1); if (fl & W_CHANKAN) addf(f, F_QGH, 1); }
  if (fl & W_LAST) addf(f, F_HJZ, 1); if (fl & W_TIAN) addf(f, F_TIANH, 1); if (fl & W_DI) addf(f, F_DIH, 1); if (fl & W_REN) addf(f, F_RENH, 1); }
typedef struct { u8 trip, tile, conc, kong, akong; } SetT;
typedef struct { u8 id, val, mask, n; } Cand;
typedef struct { Cand c[40]; int n; u8 chosen[16]; int nc; int best; u8 bl[16]; int nb; } CombS;
INL void cadd(CombS *s, int id, int mask) { s->c[s->n].id = id; s->c[s->n].val = FANV[id]; s->c[s->n].mask = mask; s->c[s->n].n = POPC(mask); s->n++; }
static void cdfs(CombS *s, int used, int tot) {
  if (tot > s->best) { s->best = tot; s->nb = s->nc; memcpy(s->bl, s->chosen, s->nc); }
  for (int i = 0; i < s->n; i++) { int dup = 0; for (int j = 0; j < s->nc; j++) if (s->chosen[j] == i) dup = 1; if (dup) continue;
    int mk = s->c[i].mask, old = POPC(mk & used), fresh = s->c[i].n - old; if (!fresh || old > 1) continue;
    int bad = 0; for (int j = 0; j < s->nc; j++) { int o = s->c[s->chosen[j]].mask; if ((mk & o) == mk || (mk & o) == o) { bad = 1; break; } } if (bad) continue;
    s->chosen[s->nc++] = i; cdfs(s, used | mk, tot + s->c[i].val); s->nc--; } }
INL void sort3(int *n) { int t; if (n[0] > n[1]) { t = n[0]; n[0] = n[1]; n[1] = t; } if (n[1] > n[2]) { t = n[1]; n[1] = n[2]; n[2] = t; } if (n[0] > n[1]) { t = n[0]; n[0] = n[1]; n[1] = t; } }
static void combos(const SetT *st, int n, int pair, FL *f) {
  CombS s; s.n = s.nc = s.nb = s.best = 0; int sq[4], ns = 0, tr[4], nt = 0;
  for (int i = 0; i < n; i++) { if (!st[i].trip) sq[ns++] = i; else if (st[i].tile < 27) tr[nt++] = i; }
#define SS(i) (st[i].tile / 9)
#define NN(i) (st[i].tile % 9 + 1)
  if (ns == 4) { int q[4]; for (int i = 0; i < 4; i++) q[i] = NN(sq[i]); for (int i = 0; i < 4; i++) for (int j = i + 1; j < 4; j++) if (q[j] < q[i]) { int t = q[i]; q[i] = q[j]; q[j] = t; }
    int same = SS(sq[0]) == SS(sq[1]) && SS(sq[1]) == SS(sq[2]) && SS(sq[2]) == SS(sq[3]), d = q[1] - q[0], ar = q[2] - q[1] == d && q[3] - q[2] == d, dl = q[0] == 1 && q[1] == 1 && q[2] == 7 && q[3] == 7;
    if (same) { if (ar && d == 0) cadd(&s, F_YSSTS, 15); else if (ar && (d == 1 || d == 2)) cadd(&s, F_YSSBG4, 15); if (dl && pair < 27 && pair / 9 == SS(sq[0]) && pair % 9 == 4) cadd(&s, F_YSSLH, 15); }
    if (dl && pair < 27 && pair % 9 == 4) { int c[3][2] = {{0}}, us = 0; for (int i = 0; i < 4; i++) c[SS(sq[i])][NN(sq[i]) == 7]++; int ok = 1; for (int x = 0; x < 3; x++) { if (c[x][0] + c[x][1]) { us++; if (c[x][0] != 1 || c[x][1] != 1 || x == pair / 9) ok = 0; } } if (us == 2 && ok) cadd(&s, F_SSSLH, 15); } }
  for (int a = 0; a < ns; a++) for (int b = a + 1; b < ns; b++) for (int c = b + 1; c < ns; c++) { int i = sq[a], j = sq[b], k = sq[c], q[3] = {NN(i), NN(j), NN(k)}, mk = (1 << i) | (1 << j) | (1 << k); sort3(q); int d = q[1] - q[0], ar = q[2] - q[1] == d, dr = q[0] == 1 && q[1] == 4 && q[2] == 7;
    if (SS(i) == SS(j) && SS(j) == SS(k)) { if (ar && d == 0) cadd(&s, F_YSSTS3, mk); else if (ar && (d == 1 || d == 2)) cadd(&s, F_YSSBG3, mk); if (dr) cadd(&s, F_QL, mk); }
    else if (SS(i) != SS(j) && SS(j) != SS(k) && SS(i) != SS(k)) { if (dr) cadd(&s, F_HL, mk); if (ar && d == 0) cadd(&s, F_SSSTS, mk); if (ar && d == 1) cadd(&s, F_SSSBG, mk); } }
  for (int a = 0; a < ns; a++) for (int b = a + 1; b < ns; b++) { int i = sq[a], j = sq[b], mk = (1 << i) | (1 << j);
    if (SS(i) == SS(j)) { int d = NN(i) - NN(j); if (d < 0) d = -d; if (d == 0) cadd(&s, F_YBG, mk); if (d == 3) cadd(&s, F_LL, mk); if (d == 6) cadd(&s, F_LSF, mk); } else if (NN(i) == NN(j)) cadd(&s, F_XXF, mk); }
  if (nt == 4 && SS(tr[0]) == SS(tr[1]) && SS(tr[1]) == SS(tr[2]) && SS(tr[2]) == SS(tr[3])) { int q[4]; for (int i = 0; i < 4; i++) q[i] = NN(tr[i]); for (int i = 0; i < 4; i++) for (int j = i + 1; j < 4; j++) if (q[j] < q[i]) { int t = q[i]; q[i] = q[j]; q[j] = t; } if (q[1] == q[0] + 1 && q[2] == q[1] + 1 && q[3] == q[2] + 1) cadd(&s, F_YSSJG4, 15); }
  for (int a = 0; a < nt; a++) for (int b = a + 1; b < nt; b++) for (int c = b + 1; c < nt; c++) { int i = tr[a], j = tr[b], k = tr[c], q[3] = {NN(i), NN(j), NN(k)}, mk = (1 << i) | (1 << j) | (1 << k); sort3(q); int same = SS(i) == SS(j) && SS(j) == SS(k), diff = SS(i) != SS(j) && SS(j) != SS(k) && SS(i) != SS(k), d = q[1] - q[0], ar = q[2] - q[1] == d;
    if (same && ar && d == 1) cadd(&s, F_YSSJG3, mk); if (diff && ar && d == 1) cadd(&s, F_SSSJG, mk); if (diff && ar && d == 0) cadd(&s, F_STK, mk); }
  for (int a = 0; a < nt; a++) for (int b = a + 1; b < nt; b++) { int i = tr[a], j = tr[b]; if (SS(i) != SS(j) && NN(i) == NN(j)) cadd(&s, F_STK2, (1 << i) | (1 << j)); }
#undef SS
#undef NN
  if (!s.n) return; cdfs(&s, 0, 0); for (int i = 0; i < s.nb; i++) addf(f, s.c[s.bl[i]].id, 1); }

typedef struct { const Meld *melds; int nm, win, sd, sw, rw, flags, openM, menzen, uniq; u8 all[34]; const u8 *c; ScoreOut *out; int best; } SC;
static void considerF(SC *x, const FL *f) { int v = finalizeF(f, x->out); if (v > x->best) x->best = v; }
static void evalDec(SC *x, const SetT *ds, int nds, int pair) {
  int oW[6], oS[6], no = 0; // where：-1 將；shape 0 刻 1 坎 2 邊 3 兩面
  if (pair == x->win) { oW[no] = -1; oS[no++] = 0; }
  for (int i = 0; i < nds; i++) { if (ds[i].trip) { if (ds[i].tile == x->win) { oW[no] = i; oS[no++] = 0; } } else if (x->win >= ds[i].tile && x->win <= ds[i].tile + 2) { int pos = x->win - ds[i].tile, n0 = ds[i].tile % 9 + 1; oW[no] = i; oS[no++] = pos == 1 ? 1 : ((pos == 2 && n0 == 1) || (pos == 0 && n0 == 7)) ? 2 : 3; } }
  for (int o = 0; o < no; o++) {
    SetT st[4]; int n = 0; for (int i = 0; i < nds; i++) { st[n] = ds[i]; st[n].conc = !(ds[i].trip && oW[o] == i && !x->sd); st[n].kong = st[n].akong = 0; n++; }
    for (int i = 0; i < x->nm; i++) { int ty = x->melds[i].type; st[n].trip = ty != M_CHI; st[n].tile = x->melds[i].tile; st[n].conc = ty == M_AK; st[n].kong = ty >= M_MK; st[n].akong = ty == M_AK; n++; }
    FL f; f.cnt = 0; tileFans(x->all, &f, 0);
    int nt = 0, qys = 0; for (int i = 0; i < n; i++) nt += st[i].trip; for (int i = 0; i < f.cnt; i++) if (f.id[i] == F_QYS) qys = 1;
#define T(q) addf(&f, q, 1)
    if (x->nm == 0 && qys) { int s9 = x->win / 9, ok = 1; static const u8 pat[9] = {3, 1, 1, 1, 1, 1, 1, 1, 3}; for (int q = 0; q < 9; q++) if (x->c[s9 * 9 + q] - (s9 * 9 + q == x->win) != pat[q]) ok = 0; if (ok) T(F_JLBD); }
    if (nt == 4) T(F_PPH);
    int a = isYao(pair); for (int i = 0; i < n && a; i++) { int m = st[i].tile % 9; a = st[i].trip ? isYao(st[i].tile) : (m == 0 || m == 6); } if (a) T(F_QDY);
    a = pair < 27 && pair % 9 == 4; for (int i = 0; i < n && a; i++) { int m = st[i].tile % 9; a = st[i].tile < 27 && (st[i].trip ? m == 4 : (m >= 2 && m <= 4)); } if (a) T(F_QDW);
    a = nt == 4 && pair < 27 && pair % 9 % 2 == 1; for (int i = 0; i < n && a; i++) a = st[i].tile < 27 && st[i].tile % 9 % 2 == 1; if (a) T(F_QSK);
    int ty = 0; for (int i = 0; i <= n; i++) { int t = i < n ? st[i].tile : pair; ty |= 1 << (t < 27 ? t / 9 : t < 31 ? 3 : 4); } if (ty == 31) T(F_WMQ);
    if (nt == 0 && pair < 27) T(F_PH);
    if (x->openM == 4 && !x->sd && oW[o] == -1) T(F_QQR);
    for (int t = 0; t < 34; t++) if (x->all[t] == 4) { int kg = 0; for (int i = 0; i < n; i++) if (st[i].kong && st[i].tile == t) kg = 1; if (!kg) T(F_SGY); }
    int an = 0, mk = 0, ak = 0; for (int i = 0; i < n; i++) { if (st[i].trip && st[i].conc) an++; if (st[i].kong) { if (st[i].akong) ak++; else mk++; } }
    if (an == 4) T(F_SAK4); else if (an == 3) T(F_SAK3); else if (an == 2) T(F_SAK2);
    if (mk + ak == 4) T(F_SIGANG); else if (mk + ak == 3) T(F_SANG); else if (ak == 2) T(F_SAG); else if (mk == 2) T(F_SMG); else { if (ak) addf(&f, F_ANG, ak); if (mk) addf(&f, F_MG, mk); }
    int wt = 0, dt = 0; for (int i = 0; i < n; i++) if (st[i].trip) { if (st[i].tile >= 31) dt++; else if (st[i].tile >= 27) wt++; }
    int pw = pair >= 27 && pair <= 30, pd = pair >= 31;
    if (wt == 4) T(pair == 32 ? F_SFDF : F_DSX); else if (wt == 3 && pw) T(F_XSX); else if (wt == 3) T(F_SFK);
    if (dt == 3) T(F_DSY); else if (dt == 2 && pd) T(F_XSY); else if (dt == 2) T(F_SJK); else if (dt == 1) T(F_JK);
    int yj = 0; for (int i = 0; i < n; i++) if (st[i].trip) { int t = st[i].tile, rw = 27 + x->rw, sw = 27 + x->sw; if (t == rw) T(F_QFK); if (t == sw) T(F_MFK); if (t < 27 && (t % 9 == 0 || t % 9 == 8)) yj++; else if (t >= 27 && t <= 30 && t != rw && t != sw && wt < 3) yj++; }
    if (yj) addf(&f, F_YJK, yj);
    combos(st, n, pair, &f);
    if (x->uniq) { if (oW[o] == -1) T(F_DDJ); else if (oS[o] == 1) T(F_KZ); else if (oS[o] == 2) T(F_BZ); }
    situational(&f, x->sd, x->flags, x->menzen); considerF(x, &f);
#undef T
  } }
static void decRec(SC *x, u8 *cc, int i, SetT *st, int n, int need, int pair, void (*cb)(SC *, const SetT *, int, int)) {
  while (i < 34 && !cc[i]) i++;
  if (i >= 34) { if (n == need) cb(x, st, n, pair); return; }
  if (n >= need) return;
  if (cc[i] >= 3) { cc[i] -= 3; st[n].trip = 1; st[n].tile = i; decRec(x, cc, i, st, n + 1, need, pair, cb); cc[i] += 3; }
  if (i < 27 && i % 9 <= 6 && cc[i + 1] && cc[i + 2]) { cc[i]--; cc[i + 1]--; cc[i + 2]--; st[n].trip = 0; st[n].tile = i; decRec(x, cc, i, st, n + 1, need, pair, cb); cc[i]++; cc[i + 1]++; cc[i + 2]++; } }
static void decomp(SC *x, const u8 *c, int need, void (*cb)(SC *, const SetT *, int, int)) { u8 cc[34]; memcpy(cc, c, 34); SetT st[4]; for (int p = 0; p < 34; p++) if (cc[p] >= 2) { cc[p] -= 2; decRec(x, cc, 0, st, 0, need, p, cb); cc[p] += 2; } }
static void klCb(SC *x, const SetT *ds, int nds, int pair) {
  FL f; f.cnt = 0; addf(&f, F_ZHL, 1); tileFans(x->all, &f, 1);
  int trip = nds ? ds[0].trip : x->melds[0].type != M_CHI; if (!trip && pair < 27) addf(&f, F_PH, 1);
  int ty = 0; for (int t = 0; t < 34; t++) if (x->all[t]) ty |= 1 << (t < 27 ? t / 9 : t < 31 ? 3 : 4); if (ty == 31) addf(&f, F_WMQ, 1);
  situational(&f, x->sd, x->flags, x->menzen); considerF(x, &f); }
static u64 waitsM(const u8 *c13, int m) { u32 k[4]; mkKeys(c13, k); u64 a; int d = distAnyM(c13, k, m, &a); return d == 1 ? a : 0; }
// c：暗牌（含胡的那張）；回傳番數，-1＝沒胡。uniq：-1 自己算是不是單吊一種
static int scoreHand(const u8 *c, const Meld *melds, int nm, int win, int sd, int sw, int rw, int flags, int uniq, ScoreOut *out) {
  u32 k[4]; mkKeys(c, k); if (out) { out->fan = -1; out->cnt = 0; }
  SC x; x.melds = melds; x.nm = nm; x.win = win; x.sd = sd; x.sw = sw; x.rw = rw; x.flags = flags; x.c = c; x.out = out; x.best = -1; x.openM = 0; memcpy(x.all, c, 34);
  for (int i = 0; i < nm; i++) { int t = melds[i].tile, ty = melds[i].type; if (ty != M_AK) x.openM++; if (ty == M_CHI) { x.all[t]++; x.all[t + 1]++; x.all[t + 2]++; } else x.all[t] += ty == M_PON ? 3 : 4; }
  x.menzen = x.openM == 0; int std = routeD(RT_STD, k, 4 - nm) == 0;
  if (!std && nm > 1) return -1;
  if (uniq < 0) { u8 c13[34]; memcpy(c13, c, 34); c13[win]--; uniq = POPC(waitsM(c13, nm)) == 1; } x.uniq = uniq;
  int any = std;
  if (nm == 0) {
    if (dSSY(c, 0) == 0) { any = 1; FL f; f.cnt = 0; addf(&f, F_SSY, 1); situational(&f, sd, flags, 1); considerF(&x, &f); }
    int p7 = 1, np = 0, n14 = 0; for (int i = 0; i < 34; i++) { if (c[i] & 1) p7 = 0; np += c[i] / 2; n14 += c[i]; }
    if (p7 && np == 7 && (std || d7p(c, 0) == 0)) { any = 1; FL f; f.cnt = 0; addf(&f, F_QD, 1); tileFans(x.all, &f, 0); int g = 0; for (int i = 0; i < 34; i++) if (c[i] == 4) g++; if (g) addf(&f, F_SGY, g);
      for (int s = 0; s < 3; s++) for (int st = 0; st <= 2; st++) { int ok = 1; for (int q = 0; q < 7; q++) if (c[s * 9 + st + q] != 2) ok = 0; if (ok) { int h = 0; for (int i = 0; i < f.cnt; i++) if (f.id[i] == F_LQD) h = 1; if (!h) addf(&f, F_LQD, 1); } }
      situational(&f, sd, flags, 1); considerF(&x, &f); }
    int one = 1; for (int i = 0; i < 34; i++) if (c[i] > 1) one = 0;
    if (one && n14 == 14) { u64 h = haveM(c); for (int q = 0; q < 6; q++) if (!(h & ~(KNITM[q] | HONM))) { any = 1; FL f; f.cnt = 0; addf(&f, POPC(h & HONM) == 7 ? F_QXBK : F_SSBK, 1); if (POPC(h & KNITM[q]) == 9) addf(&f, F_ZHL, 1); situational(&f, sd, flags, 1); considerF(&x, &f); } } }
  if (nm <= 1) { u64 h = haveM(c); for (int q = 0; q < 6; q++) if ((h & KNITM[q]) == KNITM[q]) { u8 r[34]; dKLq(c, nm, q, r); u32 k2[4]; mkKeys(r, k2); if (routeD(RT_STD, k2, 1 - nm) == 0) { any = 1; decomp(&x, r, 1 - nm, klCb); } } }
  if (!any) return -1;
  if (std) decomp(&x, c, 4 - nm, evalDec);
  return x.best; }
#endif
