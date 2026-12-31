#include <mach-o/dyld.h>
#include <limits.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <unistd.h>

static int resource(char target[PATH_MAX], const char *contents, const char *suffix, int expect_dir) {
    char resolved[PATH_MAX];
    struct stat st;
    int n = snprintf(target, PATH_MAX, "%s/Resources/%s", contents, suffix);
    if (n <= 0 || n >= PATH_MAX) {
        fprintf(stderr, "GMN Panel: resource path exceeds buffer limit (%s)\n", suffix);
        return 0;
    }
    if (!realpath(target, resolved) || strcmp(resolved, target) != 0) {
        fprintf(stderr, "GMN Panel: refused non-canonical or missing bundle resource (%s)\n", suffix);
        return 0;
    }
    if (stat(resolved, &st) != 0 || (expect_dir ? !S_ISDIR(st.st_mode) : !S_ISREG(st.st_mode))) {
        fprintf(stderr, "GMN Panel: unexpected resource file type (%s)\n", suffix);
        return 0;
    }
    return 1;
}

int main(void) {
    char path[PATH_MAX], resolved[PATH_MAX], runtime[PATH_MAX], client[PATH_MAX];
    uint32_t size = sizeof(path);
    if (_NSGetExecutablePath(path, &size)) {
        fprintf(stderr, "GMN Panel: failed to locate launcher executable\n");
        return 1;
    }
    path[sizeof(path) - 1] = '\0';
    if (!realpath(path, resolved)) {
        fprintf(stderr, "GMN Panel: failed to resolve launcher path\n");
        return 1;
    }
    char *file = strrchr(resolved, '/');
    if (!file) {
        fprintf(stderr, "GMN Panel: invalid launcher path\n");
        return 1;
    }
    *file = '\0';
    char *dir = resolved;
    char *component = strrchr(dir, '/');
    if (!component || strcmp(component, "/MacOS")) {
        fprintf(stderr, "GMN Panel: unexpected app bundle layout\n");
        return 1;
    }
    *component = '\0';
    if (!resource(runtime, dir, "Electron.app/Contents/MacOS/Electron", 0) ||
        !resource(client, dir, "client", 1) || runtime[0] != '/' || client[0] != '/') {
        return 1;
    }
    if (unsetenv("ELECTRON_RUN_AS_NODE") || unsetenv("ELECTRON_NO_ASAR") ||
        unsetenv("NODE_OPTIONS") || unsetenv("NODE_PATH") ||
        unsetenv("NODE_REPL_EXTERNAL_MODULE") || unsetenv("ELECTRON_DISABLE_SECURITY_WARNINGS")) {
        fprintf(stderr, "GMN Panel: failed to sanitize launch environment\n");
        return 1;
    }
    /* Deliberately ignore untrusted argv and execute only the verified bundle client. */
    execl(runtime, runtime, client, (char *)NULL);
    perror("GMN Panel");
    return 1;
}
