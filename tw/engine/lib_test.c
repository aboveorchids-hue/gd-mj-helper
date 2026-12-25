// 給 Python 對照用的小介面
#include "core.h"
#define API __attribute__((visibility("default")))
API void t_init(void) { buildTables(); }
API int t_dist(const u8 *c, int nm) { return distC(c, nm); }
API u64 t_waits(const u8 *c16, const u8 *mt, const u8 *mk, int nm) { Meld m[5]; for (int i = 0; i < nm; i++) { m[i].type = mt[i]; m[i].tile = mk[i]; } return waitsOf(c16, m, nm); }
API int t_distM(const u8 *c, const u8 *mt, const u8 *mk, int nm, u64 *add) { Meld m[5]; for (int i = 0; i < nm; i++) { m[i].type = mt[i]; m[i].tile = mk[i]; } u8 own[34]; ownCount(c, m, nm, own); u32 k[4]; mkKeys(c, k); return distM(k, 5 - nm, own, add); }
API int t_distRem(const u8 *c, int nm, u8 *out) { u32 k[4]; mkKeys(c, k); return distRem(k, 5 - nm, c, out); }
API int t_score(const u8 *c, const u8 *mt, const u8 *mk, int nm, int win, int sd, int sw, int rw, int fl, int flags, int *ids, int *vals, int *n) {
  Meld m[5]; for (int i = 0; i < nm; i++) { m[i].type = mt[i]; m[i].tile = mk[i]; }
  ScIn in = {c, m, nm, win, sd, sw, rw, fl, flags, -1}; ScOut o; int r = scoreHand(&in, &o); if (r >= 0) { *n = o.n; for (int i = 0; i < o.n; i++) { ids[i] = o.id[i]; vals[i] = o.v[i]; } } return r; }
API const char *t_name(int i) { return TAINAME[i]; }
