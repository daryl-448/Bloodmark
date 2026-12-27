// Measurement adapter only. MD4C owns the complete parse and HTML serialization.
#define _POSIX_C_SOURCE 200809L
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include "md4c-html.h"

typedef struct {
    char *data;
    size_t len, cap;
} Buffer;

static void append(const MD_CHAR *data, MD_SIZE n, void *ctx) {
    Buffer *b = ctx;
    if (b->len + n > b->cap) {
        b->cap = (b->len + n) * 2 + 128;
        b->data = realloc(b->data, b->cap);
        if (!b->data) exit(2);
    }
    if (n) memcpy(b->data + b->len, data, n);
    b->len += n;
}

static uint64_t now(void) {
    struct timespec ts;
    if (clock_gettime(CLOCK_MONOTONIC, &ts)) exit(2);
    return (uint64_t)ts.tv_sec * 1000000000 + ts.tv_nsec;
}

// md_html has no persistent document cursor. For the optional live
// comparison supply the same whole ASCII prefixes as the batch Blood API.
static int prefixes(const char *src, size_t len, size_t step, unsigned flags,
                    Buffer *out, size_t *total) {
    for (size_t end = 0; end < len; ) {
        end += step < len - end ? step : len - end;
        out->len = 0;
        if (md_html(src, end, append, out, flags, MD_HTML_FLAG_XHTML)) return 1;
        *total += out->len;
    }
    return 0;
}

int main(int argc, char **argv) {
    if (argc != 3 && argc != 4) return 2;
    // Admonitions are not part of the shared GFM extension set.
    unsigned flags = !strcmp(argv[1], "gfm")
        ? (MD_DIALECT_GITHUB & ~MD_FLAG_ADMONITIONS) : MD_DIALECT_COMMONMARK;
    size_t rounds = strtoul(argv[2], NULL, 10);
    Buffer input = {0}, out = {0};
    char chunk[65536];
    size_t n;
    while ((n = fread(chunk, 1, sizeof chunk, stdin))) append(chunk, n, &input);
    if (ferror(stdin) || input.len > UINT32_MAX) return 2;
    const char *src = input.data ? input.data : "";
    if (md_html(src, input.len, append, &out, flags, MD_HTML_FLAG_XHTML)) return 1;
    if (argc == 4) {
        size_t step = strtoul(argv[3], NULL, 10), check = 0, total = 0;
        if (!rounds || !step || !input.len) return 2;
        for (size_t i = 0; i < input.len; i++) if ((unsigned char)src[i] >= 128) return 2;
        const size_t last = out.len;
        if (prefixes(src, input.len, step, flags, &out, &check) || out.len != last) return 1;
        uint64_t start = now();
        for (size_t i = 0; i < rounds; i++)
            if (prefixes(src, input.len, step, flags, &out, &total)) return 1;
        uint64_t elapsed = now() - start;
        if (total != check * rounds || out.len != last) return 1;
        printf("%llu %zu %zu\n", (unsigned long long)elapsed, total, last);
    } else if (!rounds) {
        if (out.len && fwrite(out.data, 1, out.len, stdout) != out.len) return 2;
    } else {
        size_t total = 0;
        uint64_t start = now();
        for (size_t i = 0; i < rounds; i++) {
            out.len = 0;
            if (md_html(src, input.len, append, &out, flags, MD_HTML_FLAG_XHTML)) return 1;
            total += out.len;
        }
        printf("%llu %zu\n", (unsigned long long)(now() - start), total);
    }
    free(input.data);
    free(out.data);
    return 0;
}
