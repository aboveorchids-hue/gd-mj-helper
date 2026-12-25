// 規則型對手：照「距離、有用張數、放槍風險」估期望值來打（也拿來產生訓練一開始的牌局）
#ifndef TW_HEUR_H
#define TW_HEUR_H
#include "feat.h"
// 從距離 d、目前有用張數 U、剩下 T 巡估胡牌機率（後面幾步用平均的有用張數）
static float winProb(int d, float U, float T, float left, int open) {
  static const float TY[9] = {0, 6, 17, 25, 31, 37, 42, 46, 50}; if (d <= 0) return 1; if (T <= 0 || left <= 0) return 0; if (d > 8) d = 8;
  float p[10]; memset(p, 0, sizeof p); p[d] = 1; int n = (int)(T + 0.999f); float win = 0;
  for (int i = 0; i < n; i++) { float w = i == n - 1 ? T - (n - 1) : 1, alive = 0.965f; for (int s = 1; s <= d; s++) { if (p[s] <= 0) continue; float u = s == d ? U : TY[s], q = u / left; q *= s == 1 ? 2.3f : s == 2 ? 1.45f : 1.5f; if (q > 0.92f) q = 0.92f; q *= w; float m = p[s] * q; p[s] -= m; if (s == 1) win += m; else p[s - 1] += m; } for (int s = 1; s <= d; s++) p[s] *= alive; }
  (void)open; return win; }
// 對手 o 可能在聽 t 的比重：照看不到的牌能湊出多少種搭子
static void waitWeights(const G *g, int me, int o, const u8 *un, float *w) {
  const Pl *q = &g->p[o]; float tot = 0; for (int t = 0; t < 34; t++) { float x = 0; if (t < 27) { int r = t % 9; const u8 *u = un + t - r; if (r <= 6) x += (r == 6 ? 0.55f : 1.0f) * u[r + 1] * u[r + 2]; if (r >= 2) x += (r == 2 ? 0.55f : 1.0f) * u[r - 1] * u[r - 2]; if (r >= 1 && r <= 7) x += 0.55f * u[r - 1] * u[r + 1]; x += 0.9f * un[t] * (un[t] - 1) * 0.5f + 0.5f * un[t]; } else x = 1.6f * un[t] * (un[t] - 1) * 0.5f + 1.2f * un[t];
    if (!un[t]) x = 0; x *= 1 - q->ps[t] * (q->ps[t] > 0.99f ? 1.0f : 0.9f); w[t] = x; tot += x; }
  for (int i = 0; i < q->nd && i < 6; i++) { int t = q->d[i]; if (t < 27) { int r = t % 9; for (int e = -2; e <= 2; e++) if (e && r + e >= 0 && r + e < 9) w[t + e] *= 0.85f; } }
  tot = 0; for (int t = 0; t < 34; t++) tot += w[t]; float k = tot > 0 ? 2.1f / tot : 0; for (int t = 0; t < 34; t++) { w[t] *= k; if (w[t] > 0.6f) w[t] = 0.6f; } (void)me; }
static float readyProb(const G *g, int o) { const Pl *q = &g->p[o]; if (q->ting) return 1; float x = -4.6f + 0.17f * q->nd + 0.95f * q->nm; return 1 / (1 + __builtin_expf(-x)); }
typedef struct { float risk[34]; float cost; } Danger; // 打出 t 的平均損失（台）；cost：不管打什麼，其他人自摸的平均損失比例
static void danger(const G *g, int me, const u8 *un, Rate rt, Danger *D) {
  float keep[34]; for (int t = 0; t < 34; t++) { keep[t] = 1; D->risk[t] = 0; }
  for (int j = 1; j < 4; j++) { int o = (me + j) & 3; const Pl *q = &g->p[o]; float w[34], p = readyProb(g, o); waitWeights(g, me, o, un, w); float tai = 1.3f + fixedTai(g, o, q, 0) + q->ting + dealerTai(g, me, o); int su = 0, no = 0; for (int i = 0; i < q->nm; i++) if (q->m[i].type != M_AK) { no++; if (q->m[i].tile < 27) su |= 1 << (q->m[i].tile / 9); }
    for (int t = 0; t < 34; t++) { float x = p * w[t], c = rt.r + tai; if (no >= 3 && POPC(su) == 1) { if (t < 27 && !(su >> (t / 9) & 1)) x *= 0.6f; else { x *= 1.4f; c += 2; } } D->risk[t] += keep[t] * x * c; keep[t] *= 1 - x; } } }
static float handVal(const G *g, int me, const Pl *h, const HA *a, int i, Rate rt) { // 胡一次平均拿多少台（抽成後）
  float t = a->da[i] == 1 ? a->tr[i] : 0.9f + fixedTai(g, me, h, 1) + (hasOpen(h->m, h->nm) ? 0 : 0.8f); float ex = me == g->dealer ? 1 + 2 * g->streak : (1 + 2 * g->streak) / 3.0f; float ron = rt.r + t + ex, zm = 3 * (rt.r + t + 1 + ex); return (1 - rt.rake) * (0.62f * ron + 0.38f * zm); }
static float stateEV(const G *g, int me, const Pl *h, const HA *a, int i, int left, Rate rt, int extra) { float T = drawable(g) / 4.0f; return winProb(a->da[i], a->da[i] == 2 ? a->U[i] * (0.55f + 0.075f * a->E2[i]) : a->U[i], T, left, 0) * (handVal(g, me, h, a, i, rt) + extra); }
INL int leftTiles(const u8 *un) { int s = 0; for (int t = 0; t < 34; t++) s += un[t]; return s; }
typedef struct { Act a; float ev; } HBest;
static float turnEV(const G *g, int me, const Pl *h, u64 ban, const u8 *un, const Danger *D, Rate rt, Cache *C, HBest *b, float *evs) { // 打一張：最好的期望值
  HA a; analyse(g, me, h, MD_TURN, ban, un, C, &a, 1); int left = leftTiles(un); float bv = -1e9f; float keep = a.d <= 1 ? 0.55f : a.d == 2 ? 0.8f : 1.0f;
  for (int t = 0; t < 34; t++) if (h->c[t] && !(ban >> t & 1)) { if (a.da[t] > a.d + 2) { if (evs) evs[t] = -99; continue; } float s = stateEV(g, me, h, &a, t, left, rt, 0), v = s - D->risk[t] * (1 + 0 * keep); int tg = 0; if (a.da[t] == 1 && !h->ting) { float s2 = stateEV(g, me, h, &a, t, left, rt, 1); if (a.U[t] >= 3 && s2 > s) { tg = 1; v = s2 * 0.985f - D->risk[t]; } } if (evs) evs[t] = v; if (v > bv) { bv = v; if (b) { b->a = (Act){A_DISC, t, tg}; b->ev = v; } } }
  return bv; }
static Act heurTurn(const G *g, Rate rt, Cache *C) {
  int me = g->cur; const Pl *h = &g->p[me]; if (canTsumo(g, 0) >= 0) return (Act){A_TSUMO, 0, 0}; Act ks[8]; int nk = kongOpts(g, me, ks);
  if (h->ting) { if (nk) return ks[0]; return (Act){A_DISC, g->drawn, 0}; }
  u8 un[34]; unseenOf(g, me, un); Danger D; danger(g, me, un, rt, &D); HBest b; float bv = turnEV(g, me, h, g->ban, un, &D, rt, C, &b, 0);
  for (int i = 0; i < nk; i++) { Pl z = *h; int t = ks[i].t; if (ks[i].a == A_AK) { z.c[t] -= 4; z.n -= 4; z.m[z.nm].type = M_AK; z.m[z.nm++].tile = t; } else { z.c[t]--; z.n--; } HA a; analyse(g, me, &z, MD_KONG, 0, un, C, &a, 1); float v = stateEV(g, me, &z, &a, 0, leftTiles(un), rt, 0) * 1.06f - (ks[i].a == A_ADDK ? D.risk[t] * 0.5f : 0); if (v > bv) { bv = v; b.a = ks[i]; } }
  return b.a; }
static Pl afterCall(const G *g, int p, Act a, u64 *ban) { Pl z = g->p[p]; int t = g->lastD; *ban = 0; if (a.a == A_CHI) { for (int j = 0; j < 3; j++) if (a.t + j != t) { z.c[a.t + j]--; z.n--; } z.m[z.nm].type = M_CHI; z.m[z.nm++].tile = a.t; *ban = chiBan(a.t, t); } else { int n = a.a == A_PON ? 2 : 3; z.c[t] -= n; z.n -= n; z.m[z.nm].type = n == 2 ? M_PON : M_MK; z.m[z.nm++].tile = t; if (n == 2) *ban = BIT(t); } return z; }
static Act heurClaim(const G *g, int me, Rate rt, Cache *C) {
  int t = g->phase == PH_ROB ? g->robT : g->lastD; if (winScore(g, me, t, 0, 0) >= 0) return (Act){A_RON, t, 0};
  Act o[8]; int n = callOpts(g, me, o); if (!n) return (Act){A_PASS, 0, 0};
  u8 un[34]; unseenOf(g, me, un); Danger D; danger(g, me, un, rt, &D); int left = leftTiles(un); HA a; analyse(g, me, &g->p[me], MD_WAIT, 0, un, C, &a, 1); float bv = stateEV(g, me, &g->p[me], &a, 0, left, rt, 0) * 1.03f + 0.02f; Act b = {A_PASS, 0, 0};
  for (int i = 0; i < n; i++) { u64 ban; Pl z = afterCall(g, me, o[i], &ban); float v; if (o[i].a == A_MK) { HA x; analyse(g, me, &z, MD_KONG, 0, un, C, &x, 1); v = stateEV(g, me, &z, &x, 0, left, rt, 0); } else v = turnEV(g, me, &z, ban, un, &D, rt, C, 0, 0); if (v > bv) { bv = v; b = o[i]; } }
  return b; }
#endif
