// 從一家看得到的資訊抽特徵（訓練、對打、網頁共用同一份程式）
#ifndef TW_FEAT_H
#define TW_FEAT_H
#include "game.h"
#define NC 64  // 每種牌的特徵數（目前用到 60，其餘補 0，方便矩陣運算）
#define NG 64  // 全局特徵數
enum { MD_TURN, MD_WAIT, MD_KONG }; // 要打牌（3n+2 張）／別人打出一張而我不叫（3n+1 張）／我剛槓、等補牌
typedef struct { u64 key; u64 mask; u8 d; } CEnt;
#ifdef WASM
#define CBITS 14
#else
#define CBITS 16
#endif
typedef struct { CEnt e[1 << CBITS]; } Cache;
static u64 HK[34], HN[6];
static void initHash(void) { u64 s = 12345; for (int i = 0; i < 34; i++) HK[i] = mix64(s += 77) | 1; for (int i = 0; i < 6; i++) HN[i] = mix64(s += 77); }
INL u64 hashC(const u8 *c, int nm) { u64 h = HN[nm]; for (int i = 0; i < 34; i++) h += HK[i] * c[i]; return h; }
// 3n+1 張：距離與有用的牌（不管還剩幾張）
INL const CEnt *ana16(Cache *C, const u8 *c, int nm, u64 h) { CEnt *e = &C->e[(h ^ (h >> 29)) & ((1 << CBITS) - 1)]; if (e->key != h) { u32 k[4]; mkKeys(c, k); u64 m; e->d = distM(k, 5 - nm, c, &m); e->mask = m; e->key = h; } return e; }

typedef struct {
  int d, best;              // 最短距離（打掉最好的一張後）；best：距離最短裡有用張數最多的打法
  u8 da[34]; u64 um[34];    // 打掉 t 之後的距離、有用的牌
  float U[34], Uk[34], Up[34], Uc[34]; // 有用張數、種類數、其中能碰的、能吃的張數
  float tr[34], tt[34];     // 聽牌時：平均台數（別人放槍／自摸）
  float E2[34];             // 一進聽時：摸到有用的牌之後，平均能聽幾張
  float w2[34], wt[34];     // 只給 best 用：摸到 x 之後能聽幾張／x 是胡的牌時的台數
  int legal;                // 可打的種類數
} HA;
INL u64 chiMask(u64 H) { u64 r = 0; for (int s = 0; s < 3; s++) { u32 h = (H >> (9 * s)) & 511; r |= (u64)((((h << 1) & (h << 2)) | ((h << 1) & (h >> 1)) | ((h >> 1) & (h >> 2))) & 511) << (9 * s); } return r; }
INL float sumU(u64 m, const u8 *un) { int s = 0; for (; m; m &= m - 1) s += un[CTZ(m)]; return s; }
static void readyTai(const G *g, int me, const Pl *h, const u8 *c16, u64 w, const u8 *un, float *tr, float *tt, float *wt) {
  float a = 0, b = 0, n = 0; int uniq = POPC(w) == 1; u8 c[34]; memcpy(c, c16, 34); int f0 = h->ting ? (h->diting ? F_DITING : F_TING) : 0;
  for (u64 m = w; m; m &= m - 1) { int x = CTZ(m); c[x]++; ScIn in = {c, h->m, h->nm, x, 0, seatW(g, me), g->rw, h->fl, f0, uniq}; int r = scoreHand(&in, 0); in.sd = 1; int t = scoreHand(&in, 0); c[x]--; float k = un[x] + 0.01f; a += k * r; b += k * t; n += k; if (wt) wt[x] = r; }
  *tr = n > 0 ? a / n : 0; *tt = n > 0 ? b / n : 0; }
// 3n+2 張（17 張）中摸到 x 之後最好的聽牌張數
static float bestWait(Cache *C, u8 *c, int nm, u64 h, const u8 *un, int x) { // c 是 3n+1 張
  c[x]++; h += HK[x]; u32 k[4]; mkKeys(c, k); u8 da[34]; int d = distRem(k, 5 - nm, c, da); float b = 0;
  if (d <= 1) for (int t = 0; t < 34; t++) if (c[t] && da[t] <= 1) { c[t]--; const CEnt *e = ana16(C, c, nm, h - HK[t]); c[t]++; if (e->d == 1) { float s = sumU(e->mask, un) - ((e->mask >> x) & 1); if (s > b) b = s; } else if (e->d == 0) b = MAX(b, 1); }
  c[x]--; return b; }
static void analyse(const G *g, int me, const Pl *h, int mode, u64 ban, const u8 *un, Cache *C, HA *a, int deep) {
  memset(a, 0, sizeof *a); u8 c[34]; memcpy(c, h->c, 34); u64 H = hashC(c, h->nm); int nm = h->nm;
  if (mode != MD_TURN) {
    const CEnt *e = ana16(C, c, nm, H); a->d = e->d; a->best = 0; a->da[0] = e->d; u64 m = e->mask; a->um[0] = m; a->U[0] = sumU(m, un); a->Uk[0] = POPC(m);
    u64 h1 = 0, h2 = 0; for (int t = 0; t < 34; t++) { if (c[t]) h1 |= BIT(t); if (c[t] >= 2) h2 |= BIT(t); } a->Up[0] = sumU(m & h2, un); a->Uc[0] = sumU(m & chiMask(h1), un);
    if (a->d == 1) readyTai(g, me, h, c, m, un, &a->tr[0], &a->tt[0], a->wt);
    if (a->d == 2 && deep) { float s = 0, n = 0; for (u64 z = m; z; z &= z - 1) { int x = CTZ(z); if (!un[x]) continue; float w = bestWait(C, c, nm, H, un, x); a->w2[x] = w; s += un[x] * w; n += un[x]; } a->E2[0] = n > 0 ? s / n : 0; }
    return; }
  u32 k[4]; mkKeys(c, k); a->d = distRem(k, 5 - nm, c, a->da); int lb = 99;
  for (int t = 0; t < 34; t++) if (c[t] && !(ban >> t & 1)) { a->legal++; if (a->da[t] < lb) lb = a->da[t]; }
  a->d = lb; float bu = -1; u64 h1 = 0, h2 = 0; for (int t = 0; t < 34; t++) { if (c[t]) h1 |= BIT(t); if (c[t] >= 2) h2 |= BIT(t); }
  for (int t = 0; t < 34; t++) if (c[t] && !(ban >> t & 1)) {
    c[t]--; const CEnt *e = ana16(C, c, nm, H - HK[t]); u64 m = e->mask; u64 n1 = c[t] ? h1 : h1 & ~BIT(t), n2 = c[t] >= 2 ? h2 : h2 & ~BIT(t);
    a->um[t] = m; a->U[t] = sumU(m, un); a->Uk[t] = POPC(m); a->Up[t] = sumU(m & n2, un); a->Uc[t] = sumU(m & chiMask(n1), un);
    if (a->da[t] == 1) readyTai(g, me, h, c, m, un, &a->tr[t], &a->tt[t], 0);
    if (a->da[t] == 2 && deep) { float s = 0, n = 0; for (u64 z = m; z; z &= z - 1) { int x = CTZ(z); if (!un[x]) continue; s += un[x] * bestWait(C, c, nm, H - HK[t], un, x); n += un[x]; } a->E2[t] = n > 0 ? s / n : 0; }
    c[t]++;
    if (a->da[t] == lb) { float v = lb == 1 ? a->U[t] * (3 + a->tr[t]) : lb == 2 ? a->U[t] * (4 + a->E2[t]) : a->U[t]; if (v > bu) { bu = v; a->best = t; } } }
  int b = a->best; c[b]--;
  if (a->da[b] == 1) { float x, y; readyTai(g, me, h, c, a->um[b], un, &x, &y, a->wt); }
  c[b]++; }

// 路線距離：碰碰胡、湊一色、清一色
static int dPPH(const Pl *h) { int need = 5; for (int i = 0; i < h->nm; i++) { if (h->m[i].type == M_CHI) return 12; need--; } int n3 = 0, n2 = 0, n1 = 0; for (int t = 0; t < 34; t++) { if (h->c[t] >= 3) n3++; else if (h->c[t] == 2) n2++; else if (h->c[t]) n1++; }
  int d = 0, k = need; int a = MIN(k, n3); k -= a; int pr = n2; int u = MIN(k, pr); d += u; k -= u; pr -= u; if (pr > 0) { } else if (n1 > 0) { d += 1; n1--; } else d += 2; u = MIN(k, n1); d += 2 * u; k -= u; return d + 3 * k; }
static void dFlush(const Pl *h, u8 *half, u8 *full) { u32 k[4]; mkKeys(h->c, k); int need = 5 - h->nm; V hv = unp(THON[k[3]]);
  for (int s = 0; s < 3; s++) { int ok = 1, fu = 1; for (int i = 0; i < h->nm; i++) { int t = h->m[i].tile; if (t >= 27) fu = 0; else if (t / 9 != s) ok = 0; } if (!ok) { half[s] = full[s] = 14; continue; } V v = unp(TSUIT[k[s]]); half[s] = MIN(14, fin(v, hv, need)); full[s] = fu ? MIN(14, v.b[8 + need]) : 14; } }
INL int valTai(const G *g, int p, int t) { if (t < 27) return 0; if (t >= 31) return 1; return (t - 27 == g->rw) + (t - 27 == seatW(g, p)); }
static int fixedTai(const G *g, int p, const Pl *h, int conc) { int r = flowerTai(h->fl, seatW(g, p)); for (int i = 0; i < h->nm; i++) if (h->m[i].type != M_CHI && !(h->m[i].type == M_AK && !conc)) r += valTai(g, p, h->m[i].tile); if (conc) for (int t = 27; t < 34; t++) if (h->c[t] >= 3) r += valTai(g, p, t); return r; }
static void unseenOf(const G *g, int me, u8 *un) { const Pl *q = &g->p[me]; for (int t = 0; t < 34; t++) { int v = 4 - g->vis[t] - q->c[t]; un[t] = v < 0 ? 0 : v; } for (int i = 0; i < q->nm; i++) if (q->m[i].type == M_AK) un[q->m[i].tile] = 0; }

INL u8 qz(float x) { x = x * 64 + 0.5f; return x < 0 ? 0 : x > 255 ? 255 : (u8)x; }
typedef struct { float r, rake; } Rate; // 底÷台、抽成
// X：34×NC、Gv：NG，都存成 1/64 單位的位元組。h：假設的自己（可能已經吃碰），offered：別人剛打出、我不叫的那張
static void feats(const G *g, int me, const Pl *h, int mode, u64 ban, int drawn, Rate rt, const u8 *un, const HA *a, u8 *X, u8 *Gv) {
  memset(X, 0, 34 * NC); memset(Gv, 0, NG);
#define S(t, k, v) X[(t) * NC + (k)] = qz(v)
  int md[34] = {0}, chi[34] = {0}, pon[34] = {0}; const Pl *me0 = &g->p[me]; for (int i = 0; i < me0->nd; i++) md[me0->d[i]]++;
  for (int i = 0; i < h->nm; i++) { int t = h->m[i].tile; if (h->m[i].type == M_CHI) { chi[t]++; chi[t + 1]++; chi[t + 2]++; } else pon[t] = 1; }
  for (int t = 0; t < 34; t++) { int c = h->c[t]; for (int i = 0; i < 4; i++) { if (c > i) S(t, i, 1); if (un[t] > i) S(t, 8 + i, 1); }
    if (t == drawn) S(t, 4, 1); S(t, 5, chi[t] * 0.5f); S(t, 6, pon[t]); S(t, 7, md[t] * 0.5f); if (ban >> t & 1) S(t, 13, 1); S(t, 14, valTai(g, me, t) * 0.5f); }
  if (mode == MD_WAIT && g->lastD != NOTILE) S(g->lastD, 12, 1);
  for (int j = 0; j < 3; j++) { int o = (me + 1 + j) & 3, b = 18 + 6 * j; const Pl *q = &g->p[o]; int n[34] = {0}; float rec[34], ear[34]; memset(rec, 0, sizeof rec); memset(ear, 0, sizeof ear); int ml[34] = {0};
    float w = 1; for (int i = q->nd - 1; i >= 0; i--) { int t = q->d[i]; n[t]++; if (rec[t] == 0) rec[t] = w; w *= 0.88f; if (i < 8) ear[t] = MAX(ear[t], 1 - i / 8.0f); }
    for (int i = 0; i < q->nm; i++) { int t = q->m[i].tile; if (q->m[i].type == M_CHI) { ml[t]++; ml[t + 1]++; ml[t + 2]++; } else if (q->m[i].type != M_AK) ml[t] += 3; }
    for (int t = 0; t < 34; t++) { S(t, 15 + j, valTai(g, o, t) * 0.5f); S(t, b, n[t] * 0.5f); S(t, b + 1, rec[t]); S(t, b + 2, ear[t]); S(t, b + 3, ml[t] / 3.0f); S(t, b + 4, q->ps[t]); if (q->ting && q->ps[t] >= 0.99f) S(t, b + 5, 1); } }
  u8 hf[3], fu[3]; dFlush(h, hf, fu); int cnt[4] = {0}; for (int t = 0; t < 34; t++) cnt[t < 27 ? t / 9 : 3] += h->c[t] + chi[t] + 3 * pon[t]; int mh = MIN(hf[0], MIN(hf[1], hf[2])), mf = MIN(fu[0], MIN(fu[1], fu[2]));
  if (mode == MD_TURN) for (int t = 0; t < 34; t++) if (h->c[t] && !(ban >> t & 1)) { S(t, 36, 1); int x = a->da[t] - a->d; if (x == 0) S(t, 37, 1); if (x == 1) S(t, 38, 1); S(t, 39, a->U[t] / 40); S(t, 40, a->Uk[t] / 15); S(t, 41, a->Up[t] / 20); S(t, 42, a->Uc[t] / 20);
      if (a->da[t] == 1) { S(t, 43, 1); S(t, 44, a->U[t] / 12); S(t, 45, a->Uk[t] / 5); S(t, 46, a->tr[t] / 8); S(t, 47, a->tt[t] / 8); } if (a->da[t] == 2) S(t, 48, a->E2[t] / 12); if (a->da[t] == 0) S(t, 49, 1); }
  { int b = mode == MD_TURN ? a->best : 0; u64 m = a->um[b]; for (; m; m &= m - 1) { int x = CTZ(m); S(x, 50, 1); S(x, 51, un[x] * 0.25f); if (a->da[b] == 1) S(x, 52, a->wt[x] / 8); if (mode != MD_TURN && a->d == 2) S(x, 53, a->w2[x] / 12); } }
  for (int t = 0; t < 34; t++) { int s = t < 27 ? t / 9 : 3; S(t, 54, cnt[s] / 10.0f); S(t, 55, (s < 3 ? hf[s] : mh) / 8.0f); S(t, 56, (s < 3 ? fu[s] : mf) / 8.0f); if (t < 27) { int r = t % 9; S(t, 57, (r > 4 ? r - 4 : 4 - r) / 4.0f); } else S(t, t < 31 ? 58 : 59, 1); }
#undef S
#define Z(k, v) Gv[k] = qz(v)
  int dl = drawable(g); Z(mode, 1); Z(3, dl / 64.0f); if (dl <= 3) Z(4, 1); Z(5, g->turn / 70.0f); Z(6 + MIN(7, a->d), 1); int conc = !hasOpen(h->m, h->nm);
  Z(14, h->nm / 5.0f); Z(15, conc); Z(16, h->ting); Z(17, h->passW); Z(18, drawn != NOTILE); Z(19 + ((g->dealer - me) & 3), 1); Z(23, g->streak / 4.0f); Z(24, seatW(g, me) == g->rw); Z(25, rt.r / 3); Z(26, rt.rake * 5);
  Z(27, fixedTai(g, me, h, 1) / 4.0f); Z(28, flowerTai(h->fl, seatW(g, me)) / 2.0f); Z(29, h->fl == 0); Z(30, dPPH(h) / 8.0f); Z(31, mh / 8.0f); Z(32, mf / 8.0f);
  if (mode == MD_WAIT && g->lastF >= 0 && g->lastF != me) Z(33 + ((g->lastF - me) & 3) - 1, 1);
  for (int j = 0; j < 3; j++) { int o = (me + 1 + j) & 3, b = 36 + 9 * j; const Pl *q = &g->p[o]; int su = 0, ak = 0, no = 0; for (int i = 0; i < q->nm; i++) { if (q->m[i].type == M_AK) ak++; else { no++; if (q->m[i].tile < 27) su |= 1 << (q->m[i].tile / 9); } }
    Z(b, q->nm / 5.0f); Z(b + 1, q->ting); Z(b + 2, q->nd / 20.0f); Z(b + 3, flowerTai(q->fl, seatW(g, o)) / 2.0f); Z(b + 4, fixedTai(g, o, q, 0) / 4.0f); Z(b + 5, no >= 2 && POPC(su) <= 1 ? no / 4.0f : 0); Z(b + 6, ak * 0.5f); Z(b + 7, dealerTai(g, me, o) / 4.0f); if (q->ting) Z(b + 8, (q->nd - q->tingAt) / 10.0f); }
  Z(63, a->U[mode == MD_TURN ? a->best : 0] / 40);
#undef Z
}
#endif
