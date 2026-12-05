/*
 * ioloom-fmu-host: runs one FMU (FMI 2.0 or 3.0, Co-Simulation) in its own process.
 *
 * IOloom does not load the binary of an FMU into the app. The app starts this helper for each
 * FMU. If the FMU stops or hangs, only this process stops, and the app tells the user.
 *
 * Usage:
 *   ioloom-fmu-host <fmi-version 2|3> <library> <model-identifier> <token> <resource-dir>
 *
 * The helper loads the library, makes one Co-Simulation instance, and initializes it at time 0.
 * It then writes "ready" on stdout, or "error <text>" and exits with status 1.
 *
 * Each line on stdin is one command. Each command gives one line on stdout:
 *   set <type> <value-reference> <value>  ->  ok | error <text>
 *   get <type> <value-reference>          ->  value <value> | error <text>
 *   step <h>                              ->  ok <time> | end <time> | error <text>
 *   quit                                  ->  bye, and the helper exits
 * The types are the FMI types: Real, Integer, Boolean (FMI 2.0), and Float32, Float64, Int8,
 * UInt8, Int16, UInt16, Int32, UInt32, Int64, UInt64, Boolean (FMI 3.0). A Boolean is 0 or 1.
 * The messages of the FMU go to stderr.
 */
#include <stdarg.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#ifdef _WIN32
#include <windows.h>
typedef HMODULE Library;
#else
#include <dlfcn.h>
typedef void *Library;
#endif

#define LINE_MAX_LENGTH 4096

static Library library;
static int fmiVersion;
static void *instance;
static double now;

static void fail(const char *format, ...) {
  va_list args;
  va_start(args, format);
  fputs("error ", stdout);
  vfprintf(stdout, format, args);
  fputc('\n', stdout);
  fflush(stdout);
  va_end(args);
}

/* ------------------------------------------------------------------------------------------ */
/* The library                                                                                  */
/* ------------------------------------------------------------------------------------------ */

static bool openLibrary(const char *path) {
#ifdef _WIN32
  wchar_t wide[MAX_PATH * 4];
  if (MultiByteToWideChar(CP_UTF8, 0, path, -1, wide, (int)(sizeof wide / sizeof wide[0])) == 0) return false;
  /* The folder of the library is searched for the libraries that it needs. */
  library = LoadLibraryExW(wide, NULL, LOAD_WITH_ALTERED_SEARCH_PATH);
#else
  library = dlopen(path, RTLD_NOW | RTLD_LOCAL);
#endif
  return library != NULL;
}

static const char *libraryError(void) {
#ifdef _WIN32
  static char text[64];
  snprintf(text, sizeof text, "Windows error %lu", (unsigned long)GetLastError());
  return text;
#else
  const char *e = dlerror();
  return e ? e : "unknown error";
#endif
}

static void *symbol(const char *name) {
#ifdef _WIN32
  return (void *)GetProcAddress(library, name);
#else
  return dlsym(library, name);
#endif
}

/* ------------------------------------------------------------------------------------------ */
/* FMI 2.0                                                                                      */
/* ------------------------------------------------------------------------------------------ */

typedef void (*Fmi2Logger)(void *, const char *, int, const char *, const char *, ...);
typedef struct {
  Fmi2Logger logger;
  void *(*allocateMemory)(size_t, size_t);
  void (*freeMemory)(void *);
  void (*stepFinished)(void *, int);
  void *componentEnvironment;
} Fmi2Callbacks;

typedef void *(*Fmi2Instantiate)(const char *, int, const char *, const char *, const Fmi2Callbacks *, int, int);
typedef int (*Fmi2SetupExperiment)(void *, int, double, double, int, double);
typedef int (*Fmi2Instance)(void *);
typedef int (*Fmi2DoStep)(void *, double, double, int);
typedef int (*Fmi2GetBooleanStatus)(void *, int, int *);
typedef int (*Fmi2Real)(void *, const unsigned int *, size_t, double *);
typedef int (*Fmi2Integer)(void *, const unsigned int *, size_t, int *);

static struct {
  Fmi2Instance terminate;
  Fmi2DoStep doStep;
  Fmi2GetBooleanStatus getBooleanStatus;
  Fmi2Real getReal, setReal;
  Fmi2Integer getInteger, setInteger, getBoolean, setBoolean;
} fmi2;

static void fmi2Log(void *env, const char *name, int status, const char *category, const char *message, ...) {
  (void)env;
  va_list args;
  va_start(args, message);
  fprintf(stderr, "[%s] %d %s: ", name ? name : "", status, category ? category : "");
  vfprintf(stderr, message, args);
  fputc('\n', stderr);
  fflush(stderr);
  va_end(args);
}

static Fmi2Callbacks fmi2Callbacks = {fmi2Log, calloc, free, NULL, NULL};

/* The file URI of a folder, for the resourceLocation of FMI 2.0. */
static void fileUri(const char *path, char *out, size_t size) {
  size_t n = (size_t)snprintf(out, size, "file://%s", path[0] == '/' ? "" : "/");
  for (const char *p = path; *p && n + 4 < size; p++) {
    unsigned char c = (unsigned char)*p;
    if (c == '\\') c = '/';
    if ((c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || strchr("/-._~:", c)) {
      out[n++] = (char)c;
    } else {
      n += (size_t)snprintf(out + n, size - n, "%%%02X", c);
    }
  }
  out[n] = '\0';
}

static bool fmi2Start(const char *identifier, const char *token, const char *resources) {
  Fmi2Instantiate instantiate = (Fmi2Instantiate)symbol("fmi2Instantiate");
  Fmi2SetupExperiment setup = (Fmi2SetupExperiment)symbol("fmi2SetupExperiment");
  Fmi2Instance enter = (Fmi2Instance)symbol("fmi2EnterInitializationMode");
  Fmi2Instance exitInit = (Fmi2Instance)symbol("fmi2ExitInitializationMode");
  fmi2.terminate = (Fmi2Instance)symbol("fmi2Terminate");
  fmi2.doStep = (Fmi2DoStep)symbol("fmi2DoStep");
  fmi2.getBooleanStatus = (Fmi2GetBooleanStatus)symbol("fmi2GetBooleanStatus");
  fmi2.getReal = (Fmi2Real)symbol("fmi2GetReal");
  fmi2.setReal = (Fmi2Real)symbol("fmi2SetReal");
  fmi2.getInteger = (Fmi2Integer)symbol("fmi2GetInteger");
  fmi2.setInteger = (Fmi2Integer)symbol("fmi2SetInteger");
  fmi2.getBoolean = (Fmi2Integer)symbol("fmi2GetBoolean");
  fmi2.setBoolean = (Fmi2Integer)symbol("fmi2SetBoolean");
  if (!instantiate || !setup || !enter || !exitInit || !fmi2.doStep || !fmi2.getReal || !fmi2.setReal ||
      !fmi2.getInteger || !fmi2.setInteger || !fmi2.getBoolean || !fmi2.setBoolean) {
    fail("The library has not all the functions of FMI 2.0 Co-Simulation.");
    return false;
  }
  char uri[LINE_MAX_LENGTH];
  fileUri(resources, uri, sizeof uri);
  instance = instantiate(identifier, 1 /* fmi2CoSimulation */, token, uri, &fmi2Callbacks, 0, 0);
  if (!instance) {
    fail("fmi2Instantiate failed.");
    return false;
  }
  if (setup(instance, 0, 0.0, 0.0, 0, 0.0) > 1 || enter(instance) > 1 || exitInit(instance) > 1) {
    fail("The initialization of the FMU failed.");
    return false;
  }
  return true;
}

/* ------------------------------------------------------------------------------------------ */
/* FMI 3.0                                                                                      */
/* ------------------------------------------------------------------------------------------ */

typedef void (*Fmi3Log)(void *, int, const char *, const char *);
typedef void *(*Fmi3InstantiateCoSimulation)(const char *, const char *, const char *, bool, bool, bool, bool,
                                             const uint32_t *, size_t, void *, Fmi3Log, void *);
typedef int (*Fmi3EnterInitializationMode)(void *, bool, double, double, bool, double);
typedef int (*Fmi3Instance)(void *);
typedef int (*Fmi3DoStep)(void *, double, double, bool, bool *, bool *, bool *, double *);
typedef int (*Fmi3Access)(void *, const uint32_t *, size_t, void *, size_t);

static struct {
  Fmi3Instance terminate;
  Fmi3DoStep doStep;
} fmi3;

static void fmi3Log(void *env, int status, const char *category, const char *message) {
  (void)env;
  fprintf(stderr, "%d %s: %s\n", status, category ? category : "", message ? message : "");
  fflush(stderr);
}

static bool fmi3Start(const char *identifier, const char *token, const char *resources) {
  Fmi3InstantiateCoSimulation instantiate = (Fmi3InstantiateCoSimulation)symbol("fmi3InstantiateCoSimulation");
  Fmi3EnterInitializationMode enter = (Fmi3EnterInitializationMode)symbol("fmi3EnterInitializationMode");
  Fmi3Instance exitInit = (Fmi3Instance)symbol("fmi3ExitInitializationMode");
  fmi3.terminate = (Fmi3Instance)symbol("fmi3Terminate");
  fmi3.doStep = (Fmi3DoStep)symbol("fmi3DoStep");
  if (!instantiate || !enter || !exitInit || !fmi3.doStep) {
    fail("The library has not all the functions of FMI 3.0 Co-Simulation.");
    return false;
  }
  /* FMI 3.0 gives the resource folder as a native path that ends with a separator. */
  char path[LINE_MAX_LENGTH];
  size_t n = strlen(resources);
#ifdef _WIN32
  const char separator = '\\';
#else
  const char separator = '/';
#endif
  snprintf(path, sizeof path, "%s%s", resources, n > 0 && (resources[n - 1] == '/' || resources[n - 1] == '\\') ? "" : (separator == '/' ? "/" : "\\"));
  instance = instantiate(identifier, token, path, false, false, false, false, NULL, 0, NULL, fmi3Log, NULL);
  if (!instance) {
    fail("fmi3InstantiateCoSimulation failed.");
    return false;
  }
  if (enter(instance, false, 0.0, 0.0, false, 0.0) > 1 || exitInit(instance) > 1) {
    fail("The initialization of the FMU failed.");
    return false;
  }
  return true;
}

/* The getter or the setter of an FMI 3.0 type, for example fmi3GetFloat64. */
static Fmi3Access fmi3Function(bool set, const char *type) {
  char name[64];
  snprintf(name, sizeof name, "fmi3%s%s", set ? "Set" : "Get", type);
  return (Fmi3Access)symbol(name);
}

/* ------------------------------------------------------------------------------------------ */
/* The commands                                                                                 */
/* ------------------------------------------------------------------------------------------ */

static void doSet(const char *type, unsigned int vr, const char *text) {
  int status = 3;
  if (fmiVersion == 2) {
    if (strcmp(type, "Real") == 0) {
      double v = strtod(text, NULL);
      status = fmi2.setReal(instance, &vr, 1, &v);
    } else if (strcmp(type, "Integer") == 0 || strcmp(type, "Enumeration") == 0) {
      int v = (int)strtol(text, NULL, 10);
      status = fmi2.setInteger(instance, &vr, 1, &v);
    } else if (strcmp(type, "Boolean") == 0) {
      int v = strtol(text, NULL, 10) != 0;
      status = fmi2.setBoolean(instance, &vr, 1, &v);
    } else {
      fail("IOloom does not set the FMI 2.0 type %s.", type);
      return;
    }
  } else {
    uint32_t r = vr;
    union {
      double f64;
      float f32;
      int64_t i64;
      uint64_t u64;
      int32_t i32;
      uint32_t u32;
      int16_t i16;
      uint16_t u16;
      int8_t i8;
      uint8_t u8;
      bool b;
    } v;
    const char *function = strcmp(type, "Enumeration") == 0 ? "Int64" : type;
    if (strcmp(function, "Float64") == 0) v.f64 = strtod(text, NULL);
    else if (strcmp(function, "Float32") == 0) v.f32 = (float)strtod(text, NULL);
    else if (strcmp(function, "Int64") == 0) v.i64 = strtoll(text, NULL, 10);
    else if (strcmp(function, "UInt64") == 0) v.u64 = strtoull(text, NULL, 10);
    else if (strcmp(function, "Int32") == 0) v.i32 = (int32_t)strtol(text, NULL, 10);
    else if (strcmp(function, "UInt32") == 0) v.u32 = (uint32_t)strtoul(text, NULL, 10);
    else if (strcmp(function, "Int16") == 0) v.i16 = (int16_t)strtol(text, NULL, 10);
    else if (strcmp(function, "UInt16") == 0) v.u16 = (uint16_t)strtoul(text, NULL, 10);
    else if (strcmp(function, "Int8") == 0) v.i8 = (int8_t)strtol(text, NULL, 10);
    else if (strcmp(function, "UInt8") == 0) v.u8 = (uint8_t)strtoul(text, NULL, 10);
    else if (strcmp(function, "Boolean") == 0) v.b = strtol(text, NULL, 10) != 0;
    else {
      fail("IOloom does not set the FMI 3.0 type %s.", type);
      return;
    }
    Fmi3Access f = fmi3Function(true, function);
    if (!f) {
      fail("The library has no fmi3Set%s.", function);
      return;
    }
    status = f(instance, &r, 1, &v, 1);
  }
  if (status > 1) fail("The FMU refused the value %s of the variable %u.", text, vr);
  else printf("ok\n");
}

static void doGet(const char *type, unsigned int vr) {
  int status = 3;
  char text[64] = "";
  if (fmiVersion == 2) {
    if (strcmp(type, "Real") == 0) {
      double v = 0;
      status = fmi2.getReal(instance, &vr, 1, &v);
      snprintf(text, sizeof text, "%.17g", v);
    } else if (strcmp(type, "Integer") == 0 || strcmp(type, "Enumeration") == 0 || strcmp(type, "Boolean") == 0) {
      int v = 0;
      status = (strcmp(type, "Boolean") == 0 ? fmi2.getBoolean : fmi2.getInteger)(instance, &vr, 1, &v);
      snprintf(text, sizeof text, "%d", strcmp(type, "Boolean") == 0 ? v != 0 : v);
    } else {
      fail("IOloom does not get the FMI 2.0 type %s.", type);
      return;
    }
  } else {
    uint32_t r = vr;
    union {
      double f64;
      float f32;
      int64_t i64;
      uint64_t u64;
      int32_t i32;
      uint32_t u32;
      int16_t i16;
      uint16_t u16;
      int8_t i8;
      uint8_t u8;
      bool b;
    } v;
    memset(&v, 0, sizeof v);
    const char *function = strcmp(type, "Enumeration") == 0 ? "Int64" : type;
    Fmi3Access f = fmi3Function(false, function);
    if (!f) {
      fail("The library has no fmi3Get%s.", function);
      return;
    }
    status = f(instance, &r, 1, &v, 1);
    if (strcmp(function, "Float64") == 0) snprintf(text, sizeof text, "%.17g", v.f64);
    else if (strcmp(function, "Float32") == 0) snprintf(text, sizeof text, "%.9g", (double)v.f32);
    else if (strcmp(function, "Int64") == 0) snprintf(text, sizeof text, "%lld", (long long)v.i64);
    else if (strcmp(function, "UInt64") == 0) snprintf(text, sizeof text, "%llu", (unsigned long long)v.u64);
    else if (strcmp(function, "Int32") == 0) snprintf(text, sizeof text, "%ld", (long)v.i32);
    else if (strcmp(function, "UInt32") == 0) snprintf(text, sizeof text, "%lu", (unsigned long)v.u32);
    else if (strcmp(function, "Int16") == 0) snprintf(text, sizeof text, "%d", (int)v.i16);
    else if (strcmp(function, "UInt16") == 0) snprintf(text, sizeof text, "%u", (unsigned)v.u16);
    else if (strcmp(function, "Int8") == 0) snprintf(text, sizeof text, "%d", (int)v.i8);
    else if (strcmp(function, "UInt8") == 0) snprintf(text, sizeof text, "%u", (unsigned)v.u8);
    else if (strcmp(function, "Boolean") == 0) snprintf(text, sizeof text, "%d", v.b ? 1 : 0);
    else {
      fail("IOloom does not get the FMI 3.0 type %s.", type);
      return;
    }
  }
  if (status > 1) fail("The FMU did not give the variable %u.", vr);
  else printf("value %s\n", text);
}

static void doStep(double h) {
  bool end = false;
  int status;
  if (fmiVersion == 2) {
    status = fmi2.doStep(instance, now, h, 1);
    /* fmi2Discard: the FMU stops, for example at the end of its model. */
    if (status == 2) {
      int terminated = 1;
      if (fmi2.getBooleanStatus) fmi2.getBooleanStatus(instance, 3 /* fmi2Terminated */, &terminated);
      end = terminated != 0;
      status = 0;
    }
  } else {
    bool eventHandlingNeeded = false, terminate = false, earlyReturn = false;
    double last = now;
    status = fmi3.doStep(instance, now, h, true, &eventHandlingNeeded, &terminate, &earlyReturn, &last);
    if (status == 2) status = 0, terminate = true;
    end = terminate;
  }
  if (status > 1) {
    fail("The step of the FMU at %.17g s failed with status %d.", now, status);
    return;
  }
  now += h;
  printf("%s %.17g\n", end ? "end" : "ok", now);
}

int main(int argc, char **argv) {
  if (argc != 6) {
    fail("Usage: ioloom-fmu-host <2|3> <library> <model-identifier> <token> <resource-dir>");
    return 1;
  }
  fmiVersion = atoi(argv[1]);
  if (fmiVersion != 2 && fmiVersion != 3) {
    fail("IOloom runs FMI 2.0 and 3.0, not %s.", argv[1]);
    return 1;
  }
  if (!openLibrary(argv[2])) {
    fail("The library of the FMU did not load: %s", libraryError());
    return 1;
  }
  if (!(fmiVersion == 2 ? fmi2Start(argv[3], argv[4], argv[5]) : fmi3Start(argv[3], argv[4], argv[5]))) return 1;
  printf("ready\n");
  fflush(stdout);

  char line[LINE_MAX_LENGTH];
  while (fgets(line, sizeof line, stdin)) {
    char command[16] = "", type[32] = "", value[LINE_MAX_LENGTH] = "";
    unsigned int vr = 0;
    double h = 0;
    if (sscanf(line, "%15s", command) != 1) continue;
    if (strcmp(command, "set") == 0 && sscanf(line, "set %31s %u %4000s", type, &vr, value) == 3) doSet(type, vr, value);
    else if (strcmp(command, "get") == 0 && sscanf(line, "get %31s %u", type, &vr) == 2) doGet(type, vr);
    else if (strcmp(command, "step") == 0 && sscanf(line, "step %lf", &h) == 1 && h > 0) doStep(h);
    else if (strcmp(command, "quit") == 0) break;
    else fail("The command is not valid: %s", command);
    fflush(stdout);
  }
  if (fmiVersion == 2 && fmi2.terminate) fmi2.terminate(instance);
  if (fmiVersion == 3 && fmi3.terminate) fmi3.terminate(instance);
  printf("bye\n");
  fflush(stdout);
  return 0;
}
