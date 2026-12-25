// 對手看不到的手牌：依網路估的「是否聽牌、聽哪些牌」隨機補出合理的手牌，再把剩下的牌洗成牌山（實際打一圈比較選項時用）
#ifndef TW_BELIEF_H
#define TW_BELIEF_H
#include "game.h"
typedef struct { float rd[3], wt[3][34]; } Belief; // 下家、對家、上家：聽牌機率、聽某張牌的機率
static int pickW(Rng *R, const float *w, int n) { float s = 0; for (int i = 0; i < n; i++) s += w[i]; if (s <= 0) return -1; float u = rndf(R) * s; for (int i = 0; i < n; i++) { u -= w[i]; if (u < 0 && w[i] > 0) return i; } for (int i = n - 1; i >= 0; i--) if (w[i] > 0) return i; return -1; }
INL void takeT(u8 *P, u8 *o, int t, int n) { P[t] -= n; o[t] += n; }
// 從 P 拿一組（順子或刻子）；f：這家對每張牌的偏好（自己打過的牌少用）
static int takeSet(u8 *P, u8 *o, const float *f, Rng *R) { float w[61]; for (int t = 0; t < 34; t++) w[t] = P[t] >= 3 ? f[t] * (P[t] == 4 ? 4 : 1) * 1.5f : 0; for (int i = 0; i < 27; i++) w[34 + i] = i % 9 <= 6 ? (float)P[i] * P[i + 1] * P[i + 2] * f[i] * f[i + 1] * f[i + 2] : 0; int k = pickW(R, w, 61); if (k < 0) return 0; if (k < 34) takeT(P, o, k, 3); else for (int j = 0; j < 3; j++) takeT(P, o, k - 34 + j, 1); return 1; }
static int takePair(u8 *P, u8 *o, const float *f, Rng *R) { float w[34]; for (int t = 0; t < 34; t++) w[t] = P[t] >= 2 ? f[t] * P[t] * (P[t] - 1) : 0; int t = pickW(R, w, 34); if (t < 0) return 0; takeT(P, o, t, 2); return 1; }
static void takeAny(u8 *P, u8 *o, int n, Rng *R) { while (n-- > 0) { float w[34]; for (int t = 0; t < 34; t++) w[t] = P[t]; int t = pickW(R, w, 34); if (t < 0) return; takeT(P, o, t, 1); } }
// 湊一副聽牌的手牌（聽的牌照 wt 抽）
static int readyHand(u8 *P, u8 *o, int k, const float *wt, const float *f, Rng *R) {
  for (int tr = 0; tr < 6; tr++) { u8 P0[34], o0[34]; memcpy(P0, P, 34); memcpy(o0, o, 34); int t = pickW(R, wt, 34); if (t < 0) return 0; float w[5] = {0}; int r = t % 9; w[0] = .35f * P[t]; w[1] = P[t] >= 2 ? .45f * P[t] * (P[t] - 1) : 0;
    if (t < 27) { if (r >= 2) w[2] = (float)P[t - 2] * P[t - 1] * (r == 2 ? .55f : 1); if (r >= 1 && r <= 7) w[3] = .55f * P[t - 1] * P[t + 1]; if (r <= 6) w[4] = (float)P[t + 1] * P[t + 2] * (r == 6 ? .55f : 1); }
    int s = pickW(R, w, 5), ok = s >= 0; if (ok) { if (s == 0) takeT(P, o, t, 1); else if (s == 1) takeT(P, o, t, 2); else { int a = s == 2 ? t - 2 : s == 3 ? t - 1 : t + 1, b = s == 2 ? t - 1 : s == 3 ? t + 1 : t + 2; takeT(P, o, a, 1); takeT(P, o, b, 1); } for (int i = 0; ok && i < (s == 0 ? k : k - 1); i++) ok = takeSet(P, o, f, R); if (ok && s) ok = takePair(P, o, f, R); }
    if (ok) return 1; memcpy(P, P0, 34); memcpy(o, o0, 34); }
  return 0; }
// 還沒聽牌：先湊一副胡的，拿掉 d 張、補 d−1 張隨機的（距離約 d）
static int farHand(u8 *P, u8 *o, int k, int d, const float *f, Rng *R) { u8 P0[34], o0[34]; memcpy(P0, P, 34); memcpy(o0, o, 34); int ok = 1; for (int i = 0; ok && i < k; i++) ok = takeSet(P, o, f, R); if (ok) ok = takePair(P, o, f, R); if (!ok) { memcpy(P, P0, 34); memcpy(o, o0, 34); return 0; } int n = 3 * k + 2; if (d > n) d = n; for (int i = 0; i < d; i++) { int x = rndi(R, n - i); for (int t = 0; t < 34; t++) if ((x -= o[t]) < 0) { o[t]--; P[t]++; break; } } takeAny(P, o, d - 1, R); return 1; }
// 沒聽牌時離胡牌平均幾張（自己和自己打的統計；nd：打過幾張、nm：吃碰幾組）
static float farMean(int nd, int nm) { static const float A[4][9] = {{5.23f, 4.73f, 4.33f, 3.91f, 3.60f, 3.37f, 3.13f, 2.95f, 2.92f}, {4.6f, 4.2f, 3.8f, 3.44f, 3.17f, 2.96f, 2.81f, 2.68f, 2.56f}, {3.6f, 3.4f, 3.17f, 2.92f, 2.73f, 2.59f, 2.45f, 2.35f, 2.29f}, {2.6f, 2.5f, 2.45f, 2.4f, 2.33f, 2.18f, 2.12f, 2.1f, 2.1f}}; return A[MIN(nm, 3)][MIN(nd, 8)]; }
// g：我看得到的都正確，其他三家的暗牌和牌山會被重寫。un：我看不到的張數
static void fillHidden(G *g, int me, const u8 *un, const Belief *b, Rng *R) {
  u8 P[34], bag[160]; memcpy(P, un, 34); int fl = 0, ord[3] = {0, 1, 2}, need = 0, tot = 0; for (int p = 0; p < 4; p++) fl |= g->p[p].fl; for (int i = 2; i > 0; i--) { int j = rndi(R, i + 1), x = ord[i]; ord[i] = ord[j]; ord[j] = x; }
  for (int z = 0; z < 3; z++) { int j = ord[z], o = (me + 1 + j) & 3; Pl *q = &g->p[o]; int k = 5 - q->nm, n = 3 * k + 1; float f[34]; for (int t = 0; t < 34; t++) f[t] = 1; for (int i = 0; i < q->nd; i++) f[q->d[i]] = .35f; memset(q->c, 0, 34); q->n = n; need = 0;
    int rdy = q->ting || rndf(R) < b->rd[j], ok = 0; if (rdy) ok = readyHand(P, q->c, k, b->wt[j], f, R); if (!ok) { float m = farMean(q->nd, q->nm), sd = q->nm ? q->nm == 1 ? .82f : .5f : .97f, u = -3; for (int i = 0; i < 6; i++) u += rndf(R); int d = (int)(m + sd * 1.414f * u + .5f); if (d < 2) d = 2; u8 P0[34], c0[34]; memcpy(P0, P, 34); memcpy(c0, q->c, 34); for (int tr = 0; tr < 7; tr++) { ok = farHand(P, q->c, k, d + (tr + 1) / 2, f, R); if (!ok || distC(q->c, q->nm) == d || tr == 6) break; memcpy(P, P0, 34); memcpy(q->c, c0, 34); } } if (!ok) { memset(q->c, 0, 34); takeAny(P, q->c, n, R); } }
  for (int t = 0; t < 34; t++) for (int i = 0; i < P[t]; i++) bag[tot++] = t; for (int i = 0; i < 8; i++) if (!(fl >> i & 1)) bag[tot++] = 34 + i; for (int i = tot - 1; i > 0; i--) { int j = rndi(R, i + 1); u8 x = bag[i]; bag[i] = bag[j]; bag[j] = x; }
  int w = g->wt - g->wp; if (w > tot) { g->wt = g->wp + tot; w = tot; } if (w > 144) w = 144; if (g->wp + w > 144) { g->wp = 0; g->wt = w; } memcpy(g->wall + g->wp, bag, w); (void)need; }
#endif
