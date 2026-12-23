#define WASM 1
#include "game.h"
#define EX(n) __attribute__((export_name(#n))) n
void *memcpy(void *d, const void *s, size_t n) { u8 *a = d; const u8 *b = s; while (n--) *a++ = *b++; return d; }
void *memset(void *d, int c, size_t n) { u8 *a = d; while (n--) *a++ = c; return d; }
static Net NT; static Cache CA; static G g; static Rng RR = {88172645463325252ULL}; static i32 IO[4096]; static float FO[2048];
static Pol PL = {&NT, &CA, 0, 1, &RR, 0};
i32 *EX(io)(void) { return IO; } float *EX(fo)(void) { return FO; } float *EX(net)(void) { return (float *)&NT; } int EX(npar)(void) { return sizeof(Net) / 4; }
void EX(init)(void) { buildTables(); initKnit(); initHash(); initPats(); }
// ---- 任意牌局分析（我＝0 號座位） ----
static void load(void) {
  memset(&g, 0, sizeof g); g.dealer = IO[0]; g.roundW = IO[1]; g.streak = IO[2]; g.sw0 = IO[3]; g.left = IO[4]; g.drawn = IO[5] < 0 ? NONE : IO[5]; g.lastD = IO[6]; g.lastFrom = IO[7]; g.phase = IO[8] ? PH_CLAIM : PH_SELF; g.robT = NONE; g.cur = IO[8] ? IO[7] : 0;
  for (int p = 0; p < 4; p++) { g.h[p].fl = IO[9 + p]; int n = IO[60 + p * 9]; g.h[p].nm = n; for (int i = 0; i < n; i++) { g.h[p].m[i].type = IO[61 + p * 9 + i * 2]; int t = IO[62 + p * 9 + i * 2]; g.h[p].m[i].tile = t < 0 ? 255 : t; if (g.h[p].m[i].type != M_AK) g.h[p].open = 1; } }
  g.nban = IO[13]; g.ban[0] = IO[14]; g.ban[1] = IO[15]; g.anyMeld = 1; int s = 0; for (int t = 0; t < 34; t++) { s += g.h[0].c[t] = IO[20 + t]; g.vis[t] = IO[100 + t]; } g.h[0].n = s;
  int T = IO[140]; for (int i = 0; i < T; i++) { int o = IO[141 + 2 * i], t = IO[142 + 2 * i]; if (g.nd[o] < 40) g.disc[o][g.nd[o]++] = t; for (int z = 0; z < 34; z++) g.pass[o][z] *= 0.75f; g.pass[o][t] = 1; if (!(IO[8] && i == T - 1)) for (int q = 0; q < 4; q++) if (q != o) g.pass[q][t] = 1; }
}
static void putE(float *f, const float *pr, const float *val) { for (int i = 0; i < 5; i++) f[i] = pr[i]; for (int i = 0; i < 4; i++) f[5 + i] = val[i]; }
int EX(anSelf)(void) { load(); Best b; Row rows[14]; Ctx C; mkCtx(&g, 0, &NT, &C); Hand h = g.h[0]; int n = bestDiscard(&PL, &g, 0, &h, &C, g.ban, g.nban, &b, rows, 0);
  for (int i = 0; i < n; i++) { float *f = FO + i * 16; f[0] = rows[i].t; f[1] = rows[i].q; f[2] = rows[i].risk; f[3] = rows[i].pd; putE(f + 4, rows[i].pr, rows[i].val); f[13] = rows[i].d; f[14] = rows[i].n; }
  Act ks[8]; int nk = kongOpts(&g, 0, ks); IO[2000] = nk; for (int i = 0; i < nk; i++) { Hand z = g.h[0]; int t = ks[i].t; if (ks[i].a == A_AK) { z.c[t] -= 4; z.n -= 4; z.m[z.nm].type = M_AK; z.m[z.nm++].tile = t; } else { z.c[t]--; z.n--; for (int j = 0; j < z.nm; j++) if (z.m[j].type == M_PON && z.m[j].tile == t) z.m[j].type = M_MK; }
    Best e; float v = evalState(&PL, &g, 0, &z, &C, 0, &e); if (ks[i].a == A_ADDK) v = -C.risk[t] + (1 - C.pdeal[t]) * v; float *f = FO + 400 + i * 16; f[0] = ks[i].a; f[1] = t; f[2] = v; putE(f + 4, e.pr, e.val); }
  for (int o = 1; o < 4; o++) { FO[600 + o * 2] = C.pt[o]; FO[601 + o * 2] = C.lf[o]; } return n; }
int EX(anClaim)(void) { load(); COpt co[10]; int n = 0; NORON = 1; Best b = chooseClaim(&PL, &g, 0, co, &n); NORON = 0; for (int i = 0; i < n; i++) { float *f = FO + i * 4; f[0] = co[i].a.a; f[1] = co[i].a.t; f[2] = co[i].q; f[3] = co[i].dt == NONE ? -1 : co[i].dt; } if (b.has) putE(FO + 100, b.pr, b.val); return n; }
// ---- 整局模擬（對打測試用） ----
void EX(gnew)(u32 a, u32 b, int dl, int rw, int sk, int sw) { newHand(&g, ((u64)a << 32) | b, dl, rw, sk, sw); }
int EX(gphase)(void) { return g.phase; } int EX(gcur)(void) { return g.cur; }
int EX(gselfAI)(void) { Best b = chooseSelf(&PL, &g, 0, 0); int r = b.a.a * 100 + b.a.t; actSelf(&g, b.a); return r; }
void EX(gself)(int a, int t) { Act x = {a, t}; actSelf(&g, x); }
int EX(gclaimAI)(int p) { Best b = chooseClaim(&PL, &g, p, 0, 0); return b.a.a * 100 + b.a.t; }
int EX(gtsumo)(void) { ScoreOut o; return canTsumo(&g, g.cur, &o); }
void EX(gresolve)(int a0, int a1, int a2, int a3) { Act x[4] = {{a0 / 100, a0 % 100}, {a1 / 100, a1 % 100}, {a2 / 100, a2 % 100}, {a3 / 100, a3 % 100}}; resolveClaims(&g, x); }
void EX(gdump)(void) { i32 *o = IO + 2100; *o++ = g.dealer; *o++ = g.roundW; *o++ = g.streak; *o++ = g.sw0; *o++ = g.left; *o++ = g.drawn == NONE ? -1 : g.drawn; *o++ = g.lastD == NONE ? -1 : g.lastD; *o++ = g.lastFrom; *o++ = g.nban; *o++ = g.ban[0]; *o++ = g.ban[1]; *o++ = g.res; *o++ = g.winner; *o++ = g.loser; *o++ = g.fan; *o++ = g.phase;
  for (int p = 0; p < 4; p++) { *o++ = g.pts[p]; *o++ = g.h[p].fl; *o++ = g.h[p].nm; for (int i = 0; i < 4; i++) { *o++ = g.h[p].m[i].type; *o++ = g.h[p].m[i].tile; } for (int t = 0; t < 34; t++) *o++ = g.h[p].c[t]; *o++ = g.nd[p]; for (int i = 0; i < 40; i++) { *o++ = g.disc[p][i]; *o++ = g.dcl[p][i]; } } }
float EX(gluck)(void) { return luck(&PL, &g); }

// 意見不同時：從現在的局面往下打（未來的牌重洗），比較兩種選擇對 p 的平均得分差（第一種－第二種）
static void playOut(G *z) { while (z->phase != PH_END) { Act a[4] = {{A_PASS, 0}, {A_PASS, 0}, {A_PASS, 0}, {A_PASS, 0}}; if (z->phase == PH_SELF) { Best b = chooseSelf(&PL, z, 0, 0); actSelf(z, b.a); } if (z->phase == PH_CLAIM || z->phase == PH_ROB) { for (int q = 1; q < 4; q++) { int o = (z->lastFrom + q) & 3; a[o] = chooseClaim(&PL, z, o, 0, 0).a; } resolveClaims(z, a); } } }
float EX(groll)(int claim, int p, int x1, int x2, int n) { float s = 0, s2 = 0; for (int i = 0; i < n; i++) { u64 sd = ((u64)rnext(&RR) << 32) | rnext(&RR); int v[2]; for (int k = 0; k < 2; k++) { G z = g; Rng r = {sd | 1}; for (int j = z.wt - 1; j > z.wp; j--) { int m = z.wp + rint_(&r, j - z.wp + 1); u8 t = z.wall[j]; z.wall[j] = z.wall[m]; z.wall[m] = t; }
      int x = k ? x2 : x1; Act c = {x / 100, x % 100}; if (claim) { Act a[4] = {{A_PASS, 0}, {A_PASS, 0}, {A_PASS, 0}, {A_PASS, 0}}; for (int q = 1; q < 4; q++) { int o = (z.lastFrom + q) & 3; a[o] = o == p ? c : chooseClaim(&PL, &z, o, 0, 0).a; } resolveClaims(&z, a); } else { actSelf(&z, c); if (z.phase != PH_END && z.phase != PH_SELF) { Act a[4] = {{A_PASS, 0}, {A_PASS, 0}, {A_PASS, 0}, {A_PASS, 0}}; for (int q = 1; q < 4; q++) { int o = (z.lastFrom + q) & 3; a[o] = chooseClaim(&PL, &z, o, 0, 0).a; } resolveClaims(&z, a); } }
      playOut(&z); v[k] = z.pts[p]; } float d = v[0] - v[1]; s += d; s2 += d * d; } FO[1000] = s2 / n; return s / n; }
int EX(gpeekSelf)(void) { Best b = chooseSelf(&PL, &g, 0, 0); FO[1001] = b.has ? b.R.dv : 0; return b.a.a * 100 + b.a.t; }
