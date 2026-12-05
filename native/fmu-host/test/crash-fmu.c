/*
 * A test FMU (FMI 2.0, Co-Simulation) that stops or hangs on request. The input "mode"
 * (Real, value reference 1) selects what fmi2DoStep does: 0 counts the steps in the output
 * "count" (Real, value reference 2), 1 stops the process with a fault, and 2 never returns.
 * The tests of the FMU helper use it to prove that a bad FMU stops only its own helper.
 */
#include <stdlib.h>
#include <string.h>

#ifdef _WIN32
#define EXPORT __declspec(dllexport)
#else
#define EXPORT __attribute__((visibility("default")))
#endif

static double mode, count;
static int instance;

EXPORT void *fmi2Instantiate(const char *n, int t, const char *g, const char *r, const void *c, int v, int l) {
  (void)n, (void)t, (void)g, (void)r, (void)c, (void)v, (void)l;
  return &instance;
}
EXPORT int fmi2SetupExperiment(void *c, int a, double b, double d, int e, double f) {
  (void)c, (void)a, (void)b, (void)d, (void)e, (void)f;
  return 0;
}
EXPORT int fmi2EnterInitializationMode(void *c) { (void)c; return 0; }
EXPORT int fmi2ExitInitializationMode(void *c) { (void)c; return 0; }
EXPORT int fmi2Terminate(void *c) { (void)c; return 0; }
EXPORT int fmi2GetBooleanStatus(void *c, int k, int *v) { (void)c, (void)k; *v = 0; return 0; }
EXPORT int fmi2DoStep(void *c, double t, double h, int x) {
  (void)c, (void)t, (void)h, (void)x;
  if (mode == 1) abort();
  if (mode == 2) for (volatile int i = 0;; i++) {}
  count += 1;
  return 0;
}
EXPORT int fmi2GetReal(void *c, const unsigned int *vr, size_t n, double *v) {
  (void)c;
  for (size_t i = 0; i < n; i++) v[i] = vr[i] == 1 ? mode : count;
  return 0;
}
EXPORT int fmi2SetReal(void *c, const unsigned int *vr, size_t n, const double *v) {
  (void)c;
  for (size_t i = 0; i < n; i++) if (vr[i] == 1) mode = v[i];
  return 0;
}
EXPORT int fmi2GetInteger(void *c, const unsigned int *vr, size_t n, int *v) { (void)c, (void)vr; memset(v, 0, n * sizeof *v); return 0; }
EXPORT int fmi2SetInteger(void *c, const unsigned int *vr, size_t n, const int *v) { (void)c, (void)vr, (void)n, (void)v; return 0; }
EXPORT int fmi2GetBoolean(void *c, const unsigned int *vr, size_t n, int *v) { (void)c, (void)vr; memset(v, 0, n * sizeof *v); return 0; }
EXPORT int fmi2SetBoolean(void *c, const unsigned int *vr, size_t n, const int *v) { (void)c, (void)vr, (void)n, (void)v; return 0; }
