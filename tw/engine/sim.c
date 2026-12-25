// 規則型對手互打：檢查牌局流程不變量、看統計數字
#include "heur.h"
#include <time.h>
static double now(void) { struct timespec t; clock_gettime(CLOCK_MONOTONIC, &t); return t.tv_sec + t.tv_nsec * 1e-9; }
static void check(const G *g) { // 每種牌都剛好 4 張、張數正確
  int n[34] = {0}, f = 0; for (int i = g->wp; i < g->wt; i++) { if (g->wall[i] < 34) n[g->wall[i]]++; else f++; }
  for (int p = 0; p < 4; p++) { const Pl *q = &g->p[p]; u8 o[34]; own34(q, o); int s = 0; for (int t = 0; t < 34; t++) { n[t] += o[t]; s += q->c[t]; } if (s != q->n) { printf("張數錯 p%d %d %d\n", p, s, q->n); exit(1); } f += POPC(q->fl); for (int i = 0; i < q->nd; i++) if (!q->dc[i]) n[q->d[i]]++; int want = 16 - 3 * q->nm; int extra = g->phase == PH_TURN && g->cur == p; if (g->phase != PH_END && q->n != want + extra) { printf("手牌張數錯 p%d n%d 要%d phase%d\n", p, q->n, want + extra, g->phase); exit(1); } }
  if (g->phase == PH_ROB) n[g->robT]++;
  if (g->phase == PH_END) return; for (int t = 0; t < 34; t++) if (n[t] != 4) { printf("牌 %d 有 %d 張 phase %d\n", t, n[t], g->phase); exit(1); } if (f != 8) { printf("花 %d\n", f); exit(1); }
  int v[34] = {0}; for (int p = 0; p < 4; p++) { const Pl *q = &g->p[p]; for (int i = 0; i < q->nd; i++) if (!q->dc[i]) v[q->d[i]]++; for (int i = 0; i < q->nm; i++) { int t = q->m[i].tile; if (q->m[i].type == M_CHI) { v[t]++; v[t + 1]++; v[t + 2]++; } else if (q->m[i].type != M_AK) v[t] += q->m[i].type == M_PON ? 3 : 4; } } for (int t = 0; t < 34; t++) if (v[t] != g->vis[t]) { printf("看得到的張數錯 %d %d %d\n", t, v[t], g->vis[t]); exit(1); } }
int main(int argc, char **argv) {
  buildTables(); initHash(); Cache *C = calloc(1, sizeof *C); int N = argc > 1 ? atoi(argv[1]) : 2000; Rng R = {argc > 2 ? atoi(argv[2]) : 1}; Rate rt = {2, 0.15f}; long win = 0, ts = 0, dr = 0, fl = 0, tai = 0, turns = 0, tg = 0, calls = 0, kong = 0, items[NTAI] = {0}; double t0 = now(), zero = 0; long tl = 0, dec = 0;
  for (int i = 0; i < N; i++) { G g; int st = 0; while (st < 9 && rndf(&R) < 0.28f) st++; newHand(&g, ((u64)rnd32(&R) << 32) | rnd32(&R), rndi(&R, 4), rndi(&R, 4), st, rndi(&R, 4));
    while (g.phase != PH_END) { check(&g); if (g.phase == PH_TURN) { doSelf(&g, heurTurn(&g, rt, C)); dec++; } else { Act a[4]; int f = g.phase == PH_ROB ? g.robP : g.lastF; for (int p = 0; p < 4; p++) a[p] = p == f ? (Act){A_PASS, 0, 0} : heurClaim(&g, p, rt, C); doClaims(&g, a); } }
    check(&g); int s = 0; for (int p = 0; p < 4; p++) { s += g.payT[p] + 100 * g.payB[p]; zero += payoff(&g, p, 2, 0); tg += g.p[p].ting; for (int k = 0; k < g.p[p].nm; k++) { calls++; kong += g.p[p].m[k].type >= M_MK; } } if (s) { printf("收付不為零\n"); exit(1); }
    turns += g.turn; tl += drawable(&g); if (g.res == R_DRAW) dr++; else { win++; tai += g.so.tai; if (g.res == R_TSUMO) ts++; if (g.res == R_FLOWER) fl++; for (int k = 0; k < g.so.n; k++) items[g.so.id[k]]++; } }
  double dt = now() - t0; printf("%d 盤 %.1fs（%.0f 盤/秒，每次打牌 %.0f 微秒）胡 %.1f%% 自摸 %.1f%% 流局 %.1f%% 花胡 %ld 平均台 %.2f 平均打出 %.1f 張 宣告聽牌 %.2f 家/盤 叫牌 %.2f 組/盤 槓 %.2f\n", N, dt, N / dt, dt / dec * 1e6, 100.0 * win / N, 100.0 * ts / N, 100.0 * dr / N, fl, (double)tai / win, (double)turns / N, (double)tg / N, (double)calls / N, (double)kong / N);
  for (int k = 0; k < NTAI; k++) if (items[k]) printf("%s %.2f%%  ", TAINAME[k], 100.0 * items[k] / win); printf("\n"); return 0; }
