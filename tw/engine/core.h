// 台灣 16 張麻將（神來也規則）核心：距離表、有用的牌、算台
// 牌：0-8 萬  9-17 筒  18-26 條  27-30 東南西北  31-33 中發白；花 0-3 春夏秋冬 4-7 梅蘭菊竹（花另外用 8 個位元記）
// 「距離」＝還缺幾張才胡：0 已經胡、1 聽牌、2 一進聽……
#ifndef TW_CORE_H
#define TW_CORE_H
typedef unsigned char u8; typedef signed char i8; typedef unsigned short u16; typedef short i16;
typedef unsigned int u32; typedef int i32; typedef unsigned long long u64; typedef long long i64;
#ifdef WASM
typedef unsigned long size_t;
void *memcpy(void *d, const void *s, size_t n);
void *memset(void *d, int c, size_t n);
int memcmp(const void *a, const void *b, size_t n);
#else
#include <string.h>
#include <stdlib.h>
#include <stdio.h>
#endif
#define INL static inline __attribute__((always_inline))
#define BIT(t) (1ULL << (t))
#define POPC(x) __builtin_popcountll(x)
#define CTZ(x) __builtin_ctzll(x)
#define NOTILE 255
#define MIN(a, b) ((a) < (b) ? (a) : (b))
#define MAX(a, b) ((a) > (b) ? (a) : (b))

static const u32 P5[9] = {1, 5, 25, 125, 625, 3125, 15625, 78125, 390625};
#define N9 1953125
#define N7 78125
// 每門牌「湊 j 組（＋p 對將）」最少還缺幾張：12 個 4 位元，位置 6p+j
static u64 TSUIT[N9], THON[N7];

// ---------- 建表 ----------
// 狀態 [a][b][j][p]：a＝上一格起頭的順子數，b＝上上格起頭的順子數
typedef struct { u8 d[3][3][6][2]; } DP;
static void dpStep(const DP *s, DP *o, int i, int ci) {
  memset(o, 15, sizeof *o);
  int maxn = i <= 6 ? 2 : 0;
  for (int a = 0; a < 3; a++) for (int b = 0; b < 3; b++) for (int j = 0; j < 6; j++) for (int p = 0; p < 2; p++) {
    int v = s->d[a][b][j][p]; if (v >= 15) continue;
    for (int n = 0; n <= maxn; n++) for (int t = 0; t <= 1; t++) for (int q = 0; q <= 1 - p; q++) {
      if (j + n + t > 5) continue;
      int need = a + b + n + 3 * t + 2 * q; if (need > 4) continue;
      int c = v + (need > ci ? need - ci : 0); if (c > 14) c = 14;
      u8 *x = &o->d[n][a][j + n + t][p + q]; if (c < *x) *x = c;
    }
  }
}
static u64 dpPack(const DP *s) { u64 r = 0; for (int p = 0; p < 2; p++) for (int j = 0; j < 6; j++) r |= (u64)s->d[0][0][j][p] << (4 * (6 * p + j)); return r; }
static void buildRec(const DP *s, int i, u32 key, int sum) {
  if (i == 9) { TSUIT[key] = dpPack(s); return; }
  for (int c = 0; c <= 4 && sum + c <= 18; c++) { DP o; dpStep(s, &o, i, c); buildRec(&o, i + 1, key + c * P5[i], sum + c); }
}
static int TABLES_READY = 0;
static void buildTables(void) {
  if (TABLES_READY) return;
  DP s; memset(&s, 15, sizeof s); s.d[0][0][0][0] = 0; buildRec(&s, 0, 0, 0);
  for (u32 k = 0; k < N7; k++) {
    u8 d[6][2]; memset(d, 15, sizeof d); d[0][0] = 0; u32 x = k;
    for (int i = 0; i < 7; i++) {
      int c = x % 5; x /= 5; u8 o[6][2]; memcpy(o, d, sizeof d);
      for (int j = 0; j < 6; j++) for (int p = 0; p < 2; p++) if (d[j][p] < 15) {
        int v = d[j][p];
        if (j < 5) { int w = v + (c < 3 ? 3 - c : 0); if (w > 14) w = 14; if (w < o[j + 1][p]) o[j + 1][p] = w; }
        if (!p) { int w = v + (c < 2 ? 2 - c : 0); if (w > 14) w = 14; if (w < o[j][1]) o[j][1] = w; }
      }
      memcpy(d, o, sizeof d);
    }
    u64 r = 0; for (int p = 0; p < 2; p++) for (int j = 0; j < 6; j++) r |= (u64)d[j][p] << (4 * (6 * p + j)); THON[k] = r;
  }
  TABLES_READY = 1;
}

// ---------- 距離 ----------
typedef u8 v16 __attribute__((vector_size(16)));
typedef union { v16 v; u8 b[16]; u64 q[2]; } V; // b[0..5]＝沒有將的 j 組；b[8..13]＝有將的 j 組；其餘 15 以上
INL u64 spread(u64 t) { // 低 32 位元的 8 個 4 位元 → 8 個位元組
  t = (t | t << 16) & 0x0000ffff0000ffffULL; t = (t | t << 8) & 0x00ff00ff00ff00ffULL; t = (t | t << 4) & 0x0f0f0f0f0f0f0f0fULL; return t; }
INL V unp(u64 x) { V r; r.q[0] = spread(x & 0xffffffULL) | 0x4040000000000000ULL; r.q[1] = spread((x >> 24) & 0xffffffULL) | 0x4040000000000000ULL; return r; }
static V comb(V a, V b, int need) {
  V o; o.q[0] = o.q[1] = 0x4040404040404040ULL;
  for (int j = 0; j <= need; j++) { int x = 64, y = 64;
    for (int i = 0; i <= j; i++) { int u = a.b[i] + b.b[j - i]; if (u < x) x = u; u = a.b[8 + i] + b.b[j - i]; if (u < y) y = u; u = a.b[i] + b.b[8 + j - i]; if (u < y) y = u; }
    o.b[j] = x; o.b[8 + j] = y; }
  return o;
}
// 反過來排，方便和另一邊直接相加：r[j]＝e[8+need-j]，r[8+j]＝e[need-j]
INL V rev(V e, int need) { V r; r.q[0] = r.q[1] = 0x4040404040404040ULL; for (int j = 0; j <= need; j++) { r.b[j] = e.b[8 + need - j]; r.b[8 + j] = e.b[need - j]; } return r; }
INL int hmin(V x) {
  v16 a = x.v, b;
#define MNV(p, q) ({ v16 _p = (p), _q = (q); v16 _m = (v16)(_p < _q); (_p & _m) | (_q & ~_m); })
  b = __builtin_shufflevector(a, a, 8, 9, 10, 11, 12, 13, 14, 15, 0, 1, 2, 3, 4, 5, 6, 7); a = MNV(a, b);
  b = __builtin_shufflevector(a, a, 4, 5, 6, 7, 0, 1, 2, 3, 12, 13, 14, 15, 8, 9, 10, 11); a = MNV(a, b);
  b = __builtin_shufflevector(a, a, 2, 3, 0, 1, 6, 7, 4, 5, 10, 11, 8, 9, 14, 15, 12, 13); a = MNV(a, b);
  b = __builtin_shufflevector(a, a, 1, 0, 3, 2, 5, 4, 7, 6, 9, 8, 11, 10, 13, 12, 15, 14); a = MNV(a, b);
  return a[0];
}
INL int finR(V w, V re) { V s; s.v = w.v + re.v; return hmin(s); }
INL int fin(V a, V b, int need) { return finR(a, rev(b, need)); }

INL void mkKeys(const u8 *c, u32 *k) {
  for (int s = 0; s < 3; s++) { u32 x = 0; for (int i = 8; i >= 0; i--) x = x * 5 + c[s * 9 + i]; k[s] = x; }
  u32 x = 0; for (int i = 6; i >= 0; i--) x = x * 5 + c[27 + i]; k[3] = x; }
INL u64 look(int s, u32 k) { return s < 3 ? TSUIT[k] : THON[k]; }
// need＝還要湊的組數（5－已吃碰槓的組數）
static int distK(const u32 *k, int need) { V v[4]; for (int s = 0; s < 4; s++) v[s] = unp(look(s, k[s])); return fin(comb(v[0], v[1], need), comb(v[2], v[3], need), need); }
static int distC(const u8 *c, int nm) { u32 k[4]; mkKeys(c, k); return distK(k, 5 - nm); }
// 距離＋能讓距離變小的牌。own：自己（暗牌＋副露）已經拿了幾張，滿 4 張的不算
static int distM(const u32 *k, int need, const u8 *own, u64 *add) {
  V v[4], re[4]; for (int s = 0; s < 4; s++) v[s] = unp(look(s, k[s]));
  V a01 = comb(v[0], v[1], need), a23 = comb(v[2], v[3], need); int d = fin(a01, a23, need); if (!d) { *add = 0; return 0; }
  re[0] = rev(comb(v[1], a23, need), need); re[1] = rev(comb(v[0], a23, need), need); re[2] = rev(comb(v[3], a01, need), need); re[3] = rev(comb(v[2], a01, need), need);
  u64 m = 0;
  for (int s = 0; s < 4; s++) { int n = s < 3 ? 9 : 7; for (int i = 0; i < n; i++) { int t = s * 9 + i; if (own[t] >= 4) continue; if (finR(unp(look(s, k[s] + P5[i])), re[s]) < d) m |= BIT(t); } }
  *add = m; return d;
}
// 手上 17 張（或吃碰後 3n+2 張）：每一種牌打掉之後的距離；回傳最小的
static int distRem(const u32 *k, int need, const u8 *c, u8 *out) {
  V v[4], re[4]; for (int s = 0; s < 4; s++) v[s] = unp(look(s, k[s]));
  V a01 = comb(v[0], v[1], need), a23 = comb(v[2], v[3], need);
  re[0] = rev(comb(v[1], a23, need), need); re[1] = rev(comb(v[0], a23, need), need); re[2] = rev(comb(v[3], a01, need), need); re[3] = rev(comb(v[2], a01, need), need);
  int b = 99;
  for (int s = 0; s < 4; s++) { int n = s < 3 ? 9 : 7; for (int i = 0; i < n; i++) { int t = s * 9 + i; if (!c[t]) { out[t] = 99; continue; } int d = finR(unp(look(s, k[s] - P5[i])), re[s]); out[t] = d; if (d < b) b = d; } }
  return b;
}

// ---------- 算台 ----------
typedef struct { u8 type, tile; } Meld; // 吃：tile＝最小那張
enum { M_CHI = 1, M_PON, M_MK, M_AK }; // M_MK：明槓或補槓；M_AK：暗槓
enum { F_TING = 1, F_DITING = 2, F_RINSHAN = 4, F_HAITEI = 8, F_ROB = 16, F_TIAN = 32, F_DI = 64, F_REN = 128, F_BAXIAN = 256, F_QIQIANG = 512, F_PEIHUA = 1024 };
enum { T_ZHUANG, T_LIAN, T_TING, T_ZIMO, T_MENQING, T_MQZM, T_QUAN, T_MENFENG, T_SANYUAN, T_HUA, T_HUAGANG, T_PEIHUA, T_BAXIAN, T_QIQIANG, T_TIAN, T_DI, T_REN, T_DITING,
  T_DSX, T_XSX, T_DSY, T_XSY, T_ZYS, T_QYS, T_CYS, T_AK5, T_AK4, T_AK3, T_PPH, T_PINGHU, T_QQR, T_BQR, T_ZHONGDONG, T_BIAN, T_DANDIAO, T_QIANGGANG, T_GSKH, T_HAIDI, NTAI };
typedef struct { int tai, n; u8 id[24], v[24]; } ScOut;
INL void addT(ScOut *o, int id, int v) { if (v <= 0) return; o->tai += v; o->id[o->n] = id; o->v[o->n++] = v; }
typedef struct { const u8 *c; const Meld *m; int nm, win, sd, sw, rw, fl, flags, uniq; } ScIn; // c 含胡的那張；uniq：只聽一種（-1＝自己算）
typedef struct { u8 trip, tile; } SetT;

INL int hasOpen(const Meld *m, int nm) { for (int i = 0; i < nm; i++) if (m[i].type != M_AK) return 1; return 0; }
INL void ownCount(const u8 *c, const Meld *m, int nm, u8 *a) { memcpy(a, c, 34); for (int i = 0; i < nm; i++) { int t = m[i].tile, y = m[i].type; if (y == M_CHI) { a[t]++; a[t + 1]++; a[t + 2]++; } else a[t] += y == M_PON ? 3 : 4; } }
static u64 waitsOf(const u8 *c16, const Meld *m, int nm) { u8 own[34]; ownCount(c16, m, nm, own); u32 k[4]; mkKeys(c16, k); u64 a; int d = distM(k, 5 - nm, own, &a); return d == 1 ? a : 0; }

// 花牌台數：與門風相符每張 1；春夏秋冬（或梅蘭菊竹）收齊改計 2
INL int flowerTai(int fl, int sw) { int r = 0; for (int s = 0; s < 2; s++) { int x = (fl >> (4 * s)) & 15; r += x == 15 ? 2 : (x >> sw) & 1; } return r; }

typedef struct { const ScIn *in; int openTrip, akT, chi, anyHonOrTripMeld, pinghuOK, tanki, zys, best, bAk, bPph, bPing, bWait; } SX;
// 一種拆法的台數（只算和拆法有關的：暗刻、碰碰胡、平胡、中洞／邊張／單吊）
static void evalDec(SX *x, const SetT *st, int n, int pair) {
  const ScIn *in = x->in; int w = in->win, trip = 0, seq = x->chi;
  for (int i = 0; i < n; i++) { if (st[i].trip) trip++; else seq++; }
  int pph = seq == 0 && !x->zys;
  // 胡的那張放在哪裡：將、刻子、順子（中間＝中洞、12_ 或 _89＝邊張、其他＝兩面）
  u32 pos = 0; // 1 將 2 刻 4 中洞 8 邊張 16 兩面
  if (pair == w) pos |= 1;
  for (int i = 0; i < n; i++) { if (st[i].trip) { if (st[i].tile == w) pos |= 2; } else if (w >= st[i].tile && w <= st[i].tile + 2) { int q = w - st[i].tile, r = st[i].tile % 9; pos |= q == 1 ? 4 : ((q == 2 && r == 0) || (q == 0 && r == 6)) ? 8 : 16; } }
  for (u32 y = pos; y; y &= y - 1) { int o = CTZ(y);
    int ak = x->akT + trip - (o == 1 && !in->sd), ta = ak >= 5 ? 8 : ak == 4 ? 5 : ak == 3 ? 2 : 0, wt = in->uniq && (o == 0 || o == 2 || o == 3) ? 1 : 0;
    int ping = x->pinghuOK && trip == 0 && pair < 27 && o == 4 ? 2 : 0;
    // 四暗刻以上不另計門清（照截圖八仙過海的例子：門清自摸只算自摸 1）
    int open = hasOpen(in->m, in->nm), mq = ak >= 4 && !open ? (in->sd && !(in->flags & F_QIQIANG) ? -2 : -1) : 0;
    if (in->flags & (F_DITING | F_TIAN | F_DI)) mq = 0;
    int tot = ta + (pph ? 4 : 0) + ping + wt + mq;
    if (tot > x->best) { x->best = tot; x->bAk = ak; x->bPph = pph; x->bPing = ping; x->bWait = wt ? (o == 0 ? 1 : o == 2 ? 2 : 3) : 0; } }
}
static void decRec(SX *x, u8 *cc, int i, SetT *st, int n, int need, int pair) {
  while (i < 34 && !cc[i]) i++;
  if (i >= 34) { if (n == need) evalDec(x, st, n, pair); return; }
  if (n >= need) return;
  if (cc[i] >= 3) { cc[i] -= 3; st[n].trip = 1; st[n].tile = i; decRec(x, cc, i, st, n + 1, need, pair); cc[i] += 3; }
  if (i < 27 && i % 9 <= 6 && cc[i + 1] && cc[i + 2]) { cc[i]--; cc[i + 1]--; cc[i + 2]--; st[n].trip = 0; st[n].tile = i; decRec(x, cc, i, st, n + 1, need, pair); cc[i]++; cc[i + 1]++; cc[i + 2]++; }
}
// 回傳台數（不含莊家、連莊；那兩項要看是誰付錢）；-1＝沒胡
static int scoreHand(const ScIn *in0, ScOut *out) {
  ScIn in = *in0; const u8 *c = in.c; int nm = in.nm, need = 5 - nm, w = in.win; u32 k[4]; mkKeys(c, k); if (distK(k, need)) return -1;
  ScOut z; if (!out) out = &z; out->tai = 0; out->n = 0;
  u8 all[34]; ownCount(c, in.m, nm, all); int open = hasOpen(in.m, nm);
  u8 c16[34]; memcpy(c16, c, 34); c16[w]--;
  if (in.uniq < 0) in.uniq = POPC(waitsOf(c16, in.m, nm)) == 1;
  int su = 0, hon = 0; for (int t = 0; t < 34; t++) if (all[t]) { if (t < 27) su |= 1 << (t / 9); else hon = 1; }
  SX x; memset(&x, 0, sizeof x); x.in = &in; x.best = -99; x.zys = su == 0;
  int chi = 0, mTrip = 0, ak = 0; for (int i = 0; i < nm; i++) { if (in.m[i].type == M_CHI) chi++; else { mTrip++; if (in.m[i].type == M_AK) ak++; } }
  x.chi = chi; x.akT = ak;
  // 平胡：全順子、序數將、無花、無字、不是自摸、不是聽將眼（拿掉胡的那張後不能拆成五組＋單張）、不是中洞或邊張
  x.pinghuOK = !in.sd && !hon && !in.fl && !mTrip && w < 27;
  if (x.pinghuOK) {
    // 聽將眼：16 張裡拿掉任一張後剩下剛好五組 → 有單吊的聽法，不算平胡
    for (int t = 0; t < 27 && x.pinghuOK; t++) if (c16[t]) { u32 q[4]; memcpy(q, k, sizeof q); q[w / 9] -= P5[w % 9]; q[t / 9] -= P5[t % 9]; V v[4]; for (int s = 0; s < 4; s++) v[s] = unp(look(s, q[s])); V a = comb(v[0], v[1], need), b = comb(v[2], v[3], need); for (int j = 0; j <= need; j++) if (a.b[j] + b.b[need - j] == 0) { x.pinghuOK = 0; break; } }
    // 12345 胡 3、56789 胡 7：可以看成邊張，不算平胡
    int r = w % 9, b = w - r; if (x.pinghuOK && (r == 2 || r == 6)) { int p = r == 2 ? b : b + 7; if (c16[p] && c16[p + 1]) { u32 q[4]; memcpy(q, k, sizeof q); q[w / 9] -= P5[w % 9] + P5[p % 9] + P5[(p + 1) % 9]; if (distK(q, need - 1) == 0) x.pinghuOK = 0; } }
  }
  u8 cc[34]; memcpy(cc, c, 34); SetT st[5];
  for (int p = 0; p < 34; p++) if (cc[p] >= 2) { cc[p] -= 2; decRec(&x, cc, 0, st, 0, need, p); cc[p] += 2; }
  // ---- 特殊 ----
  if (in.flags & F_TIAN) addT(out, T_TIAN, 24); if (in.flags & F_DI) addT(out, T_DI, 16); if (in.flags & F_REN) addT(out, T_REN, 8);
  int noMQ = in.flags & (F_TIAN | F_DI);
  // ---- 聽牌、門清、自摸 ----
  int dt = (in.flags & F_DITING) && !(in.flags & F_REN);
  if (dt) { addT(out, T_DITING, 4); if (in.sd) addT(out, T_ZIMO, 2); }
  else { if ((in.flags & (F_TING | F_DITING)) && !noMQ) addT(out, T_TING, 1);
    int mq = !open && !noMQ && x.bAk < 4, zm = in.sd && !(in.flags & F_QIQIANG); // 七搶一：補進的牌算自己摸的，但不計自摸
    if (mq && zm) addT(out, T_MQZM, 3); else if (mq) addT(out, T_MENQING, 1); else if (zm && !noMQ) addT(out, T_ZIMO, 1); }
  if (in.flags & F_RINSHAN) addT(out, T_GSKH, 1); if (in.flags & F_HAITEI) addT(out, T_HAIDI, 1); if (in.flags & F_ROB) addT(out, T_QIANGGANG, 1);
  // ---- 字牌 ----
  int wt = 0, dg = 0, wp = 0, dp = 0; for (int i = 27; i < 31; i++) { if (all[i] >= 3) wt++; else if (all[i] == 2) wp = 1; } for (int i = 31; i < 34; i++) { if (all[i] >= 3) dg++; else if (all[i] == 2) dp = 1; }
  if (wt == 4) addT(out, T_DSX, 16);
  else { if (wt == 3 && wp) addT(out, T_XSX, 8); if (all[27 + in.rw] >= 3) addT(out, T_QUAN, 1); if (all[27 + in.sw] >= 3) addT(out, T_MENFENG, 1); }
  if (dg == 3) addT(out, T_DSY, 8); else if (dg == 2 && dp) addT(out, T_XSY, 4); else addT(out, T_SANYUAN, dg);
  // ---- 花 ----
  if (in.flags & F_BAXIAN) addT(out, T_BAXIAN, 8); else if (in.flags & F_QIQIANG) addT(out, T_QIQIANG, 8);
  else { int f = 0, g = 0; for (int s = 0; s < 2; s++) { int q = (in.fl >> (4 * s)) & 15; if (q == 15) g += 2; else f += (q >> in.sw) & 1; } addT(out, T_HUA, f); addT(out, T_HUAGANG, g); }
  if (in.flags & F_PEIHUA) addT(out, T_PEIHUA, 4);
  // ---- 色 ----
  if (su == 0) addT(out, T_ZYS, 8); else if (POPC(su) == 1) { if (hon) addT(out, T_CYS, 4); else addT(out, T_QYS, 8); }
  // ---- 拆法 ----
  if (x.bAk >= 5) addT(out, T_AK5, 8); else if (x.bAk == 4) addT(out, T_AK4, 5); else if (x.bAk == 3) addT(out, T_AK3, 2);
  if (x.bPph) addT(out, T_PPH, 4); if (x.bPing) addT(out, T_PINGHU, 2);
  if (nm == 5 && !ak) { if (in.sd) addT(out, T_BQR, 1); else addT(out, T_QQR, 2); x.bWait = 0; } // 官網台數表：全求人、半求人「不計單釣」
  if (x.bWait == 1) addT(out, T_DANDIAO, 1); else if (x.bWait == 2) addT(out, T_ZHONGDONG, 1); else if (x.bWait == 3) addT(out, T_BIAN, 1);
  return out->tai;
}
static const char *TAINAME[NTAI] = {"莊家", "連莊", "聽牌", "自摸", "門清", "門清自摸", "圈風", "門風", "三元牌", "花牌", "花槓", "配牌花胡", "八仙過海", "七搶一", "天胡", "地胡", "人胡", "地聽",
  "大四喜", "小四喜", "大三元", "小三元", "字一色", "清一色", "湊一色", "五暗刻", "四暗刻", "三暗刻", "碰碰胡", "平胡", "全求人", "半求人", "中洞", "邊張", "單吊", "搶槓", "槓上開花", "海底撈月"};
#endif
