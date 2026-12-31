#include <mach-o/dyld.h>
#include <limits.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

static int resource(char target[PATH_MAX], const char *contents, const char *suffix) {
    char resolved[PATH_MAX];
    int n = snprintf(target, PATH_MAX, "%s/Resources/%s", contents, suffix);
    return n > 0 && n < PATH_MAX && realpath(target, resolved) && !strcmp(resolved, target);
}

int main(void) {
    char path[PATH_MAX], resolved[PATH_MAX], runtime[PATH_MAX], client[PATH_MAX];
    uint32_t size = sizeof(path);
    if (_NSGetExecutablePath(path, &size)) return 1;
    path[sizeof(path) - 1] = '\0';
    if (!realpath(path, resolved)) return 1;
    char *file = strrchr(resolved, '/');
    if (!file) return 1;
    *file = '\0';
    char *dir = resolved;
    char *component = strrchr(dir, '/');
    if (!component || strcmp(component, "/MacOS")) return 1;
    *component = '\0';
    if (!resource(runtime, dir, "Electron.app/Contents/MacOS/Electron") ||
        !resource(client, dir, "client") || runtime[0] != '/' || client[0] != '/') return 1;
    if (unsetenv("ELECTRON_RUN_AS_NODE") || unsetenv("ELECTRON_NO_ASAR") ||
        unsetenv("NODE_OPTIONS") || unsetenv("NODE_PATH") ||
        unsetenv("NODE_REPL_EXTERNAL_MODULE") || unsetenv("ELECTRON_DISABLE_SECURITY_WARNINGS")) return 1;
    execl(runtime, runtime, client, (char *)NULL);
    perror("GMN Panel");
    return 1;
}
