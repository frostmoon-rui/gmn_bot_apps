#include <mach-o/dyld.h>
#include <libgen.h>
#include <limits.h>
#include <stdio.h>
#include <unistd.h>

int main(void) {
    char path[PATH_MAX], runtime[PATH_MAX], client[PATH_MAX];
    uint32_t size = sizeof(path);
    if (_NSGetExecutablePath(path, &size)) return 1;
    char *dir = dirname(path);
    int n = snprintf(runtime, sizeof(runtime), "%s/../Resources/Electron.app/Contents/MacOS/Electron", dir);
    int m = snprintf(client, sizeof(client), "%s/../Resources/client", dir);
    if (n < 0 || n >= PATH_MAX || m < 0 || m >= PATH_MAX) return 1;
    execl(runtime, runtime, client, (char *)NULL);
    perror("GMN Panel");
    return 1;
}
