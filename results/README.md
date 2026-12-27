# Bloodmark, MD4C and Flowdown

**Scope:** parse UTF-8 Markdown and return a complete HTML fragment in memory. This
compares the new Blood renderer to MD4C's C HTML API and Flowdown's TypeScript HTML
engine. It is not a comparison of programming languages, React components, terminal
layout, syntax highlighting, math rendering, streaming repair or process startup.
See [incremental rendering and sizes](incremental.md) for the live 100k-character React test
and [the previous baseline](streaming.md) for full-prefix rendering.

The tables below describe the original batch measurements. A [repeat with the
incremental release](live-batch.json) still found the highest median throughput
for Bloodmark on 18/18 batch inputs: geometric means of 284.3 MB/s for Bloodmark,
176.1 MB/s for MD4C and 66.4 MB/s for Flowdown. The batch API does not cache
earlier documents or switch to the incremental path.

In the original GCC run, the geometric mean of per-input throughput was **291.9 MB/s**, compared
with **176.3 MB/s** for MD4C and **66.2 MB/s** for Flowdown. For example, the 20,008-byte
mixed answer took 50.0, 82.3 and 229.3 microseconds respectively. This is one CPU
and a particular mix of documents, not a prediction for every application.

## When to use each

| Renderer | Interface and trade-off |
| :-- | :-- |
| [Bloodmark](../README.md) | Native Blood library and CLI. Choose whole-document rendering, append-only final HTML, or [live byte patches and a React binding](incremental.md). Each live preview matches a standalone render of the same prefix. |
| [MD4C](https://github.com/mity/md4c/tree/f9e5eb232b95b737373ae706648cb75bd259ed1a) | C parser callbacks and `md_html` output callbacks with fine-grained dialect flags. A better fit for existing C integrations, custom renderers or exact MD4C extension conventions. |
| [Flowdown](https://github.com/localixai/flowdown/tree/1a1bdbc1c19ecbb86d212914434cbb969047fb2a) | A document tree and HTML serializer, plus a broader product for streaming AI replies, including React and terminal rendering. Prefer its UI features when an HTML fragment is not enough. |

## Output comparisons

Each engine column is **exact matches / matches after normalization**, both out of
the count in the second column. Exact means byte-identical UTF-8 HTML, including line
breaks. The same [MD4C normalizer](https://github.com/mity/md4c/blob/f9e5eb232b95b737373ae706648cb75bd259ed1a/test/normalize.py) was applied to every
nonidentical pair. It accounts for whitespace outside preformatted blocks, attribute
order, entity spelling and void-element syntax. It is not proof of equivalent behavior.

| Suite | Cases | Bloodmark | MD4C | Flowdown |
| :-- | --: | --: | --: | --: |
| CommonMark 0.31.2 | 652 | 652 / 652 | 598 / 652 | 652 / 652 |
| GFM extension examples | 24 | 24 / 24 | 18 / 19 | 24 / 24 |
| GFM 0.29, full file | 672 | 654 / 654 | 600 / 655 | 654 / 654 |
| cmark-gfm extensions | 29 | 26 / 29 | 14 / 16 | 26 / 29 |
| Flowdown bare links | 31 | 31 / 31 | 15 / 15 | 31 / 31 |
| MD4C unflagged examples | 115 | 81 / 113 | 93 / 115 | 75 / 107 |
| MD4C permissive links | 31 | 19 / 20 | 31 / 31 | 19 / 20 |
| MD4C other extensions | 74 | 37 / 48 | 57 / 68 | 37 / 48 |

- All three match all 652 [CommonMark examples](https://spec.commonmark.org/0.31.2/)
  after normalization. MD4C's 54 byte differences should not be read as parser failures.
- The 24 explicitly tagged extension examples are a **subset** of the 672 examples in
  [GFM 0.29](https://github.com/localixai/flowdown/blob/1a1bdbc1c19ecbb86d212914434cbb969047fb2a/spec/github/gfm-spec.txt). The full file is run with the same
  extension profile throughout, not per-example switches. Bloodmark and Flowdown both
  differ on 18 older base examples: five raw tag cases, nine nested-strong cases and
  four autolink cases. Passing the extension subset does not mean matching the full file.
- MD4C's five normalized differences on that subset involve an escaped pipe in a code
  cell, a mismatched table header, two task-list markup cases and the raw tag filter.
  On the [extra examples](https://github.com/localixai/flowdown/blob/1a1bdbc1c19ecbb86d212914434cbb969047fb2a/spec/github/gfm-extensions.txt), one `<IGNORE>` smoke
  test is run but not scored. The three Bloodmark and Flowdown byte differences are
  checkbox serialization.
- The two projects have different expectations for bare links. See
  [Flowdown's cases](https://github.com/localixai/flowdown/blob/1a1bdbc1c19ecbb86d212914434cbb969047fb2a/spec/github/bare-links.txt) and
  [MD4C's cases](https://github.com/mity/md4c/blob/f9e5eb232b95b737373ae706648cb75bd259ed1a/test/spec-permissive-autolinks.txt). The scores reverse on
  each project's own examples; neither is a universal definition of a URL.
- The [MD4C tests](https://github.com/mity/md4c/tree/f9e5eb232b95b737373ae706648cb75bd259ed1a/test) come from `coverage`, `regressions` and the
  permissive-autolink, table, task-list, strikethrough and footnote files. Unsupported
  switches are excluded. Cases with no switches run as CommonMark; all others use the
  same combined GFM profile. Bloodmark's two normalized core differences are a broken
  definition before a dash and a backslash-newline inside a reference title. MD4C
  itself differs on five task-list cases under XHTML output and one example expecting
  tables without bare links. Footnote HTML differs substantially among the dialects.
- The Bloodmark fixture runner compared every valid two-chunk split to whole-document
  output (46,963 checks, counting the overlapping GFM subset once), then checked CLI
  output separately. An additional 10,000 seeded inputs tested one Unicode scalar at
  a time. CLI tests also exercised split UTF-8, invalid bytes, early output, large
  nesting depths and bounded expansion, including under ASan and UBSan.

[Counts and normalized mismatch IDs](conformance.json). Run `make spec` to regenerate
the per-example Markdown, expected HTML and actual HTML for every byte difference.

## Throughput

Input MB/s, using 1 MB = 1,000,000 bytes. Each input is weighted equally within a
group; the geometric mean of the individual speed ratios is the ratio of those means.
The last two rows filter the 18 inputs by output agreement, not by speed.

| Workloads | Count | Bloodmark | MD4C | Flowdown | B / MD4C | B / Flowdown |
| :-- | --: | --: | --: | --: | --: | --: |
| All | 18 | 291.9 | 176.3 | 66.2 | 1.66x | 4.41x |
| Flowdown replies | 11 | 391.7 | 226.7 | 96.5 | 1.73x | 4.06x |
| Spec and READMEs | 3 | 264.5 | 184.6 | 52.1 | 1.43x | 5.08x |
| Controls | 4 | 140.1 | 85.2 | 28.2 | 1.64x | 4.97x |
| Same normalized HTML | 17 | 288.6 | 173.8 | 65.5 | 1.66x | 4.40x |
| Same HTML bytes | 9 | 262.1 | 146.1 | 62.3 | 1.79x | 4.21x |

Bloodmark and Flowdown produced identical HTML on every timed input. Relative to
Bloodmark, MD4C matched nine byte-for-byte and another eight after normalization.
The remaining input contains footnotes with different IDs, wrappers and backlinks.

| Input | Bytes | Bloodmark | MD4C | Flowdown | MD4C output |
| :-- | --: | --: | --: | --: | :-- |
| chat-5k | 5158 | 358.6 | 260.0 | 83.0 | normalized |
| answer-20k | 20008 | 400.1 | 243.1 | 87.2 | normalized |
| forms-20k | 20588 | 279.1 | 184.5 | 52.3 | exact |
| math-20k | 20136 | 307.7 | 191.4 | 67.2 | normalized |
| code-50k | 48837 | 1652.2 | 457.3 | 1178.9 | exact |
| table-20k | 17839 | 210.4 | 124.0 | 52.3 | exact |
| long-100k | 100643 | 334.7 | 211.8 | 80.0 | normalized |
| crlf-20k | 20409 | 443.6 | 252.8 | 86.7 | exact |
| footnotes-20k | 21038 | 354.5 | 225.1 | 79.2 | different |
| answer-10k | 10166 | 351.8 | 217.7 | 79.8 | exact |
| answer-40k | 40126 | 420.1 | 245.0 | 98.0 | normalized |
| commonmark-spec | 205025 | 268.5 | 175.8 | 45.0 | normalized |
| flowdown-readme | 9593 | 288.0 | 203.6 | 69.8 | normalized |
| md4c-readme | 17875 | 239.3 | 175.7 | 45.0 | normalized |
| short | 51 | 68.8 | 23.1 | 13.8 | exact |
| inline | 35200 | 63.1 | 52.0 | 12.7 | exact |
| utf8 | 35600 | 111.7 | 86.7 | 21.7 | exact |
| prose | 47600 | 794.7 | 507.0 | 166.0 | exact |

## Latency

Median time per render, in microseconds. Parentheses show the first and third quartiles
of the 15 batch averages, not percentiles of individual requests.

| Microseconds / render | Bloodmark | MD4C | Flowdown |
| :-- | --: | --: | --: |
| chat-5k | 14.4 (14.3 to 14.5) | 19.8 (19.8 to 20.1) | 62.2 (61.4 to 63.6) |
| answer-20k | 50.0 (49.8 to 50.3) | 82.3 (82.1 to 82.9) | 229.3 (224.5 to 235.0) |
| forms-20k | 73.8 (73.5 to 74.1) | 111.6 (111.6 to 112.0) | 393.6 (391.6 to 398.8) |
| math-20k | 65.4 (64.9 to 65.7) | 105.2 (105.1 to 106.4) | 299.7 (299.1 to 308.5) |
| code-50k | 29.6 (29.5 to 29.8) | 106.8 (106.0 to 107.5) | 41.4 (41.0 to 41.6) |
| table-20k | 84.8 (84.4 to 86.4) | 143.8 (143.6 to 144.3) | 340.9 (339.5 to 342.1) |
| long-100k | 300.7 (299.6 to 304.3) | 475.1 (473.7 to 491.6) | 1258.5 (1252.9 to 1315.6) |
| crlf-20k | 46.0 (45.8 to 46.4) | 80.7 (80.6 to 81.1) | 235.5 (233.6 to 236.1) |
| footnotes-20k | 59.3 (59.2 to 59.7) | 93.5 (93.1 to 93.8) | 265.8 (264.2 to 269.2) |
| answer-10k | 28.9 (28.8 to 28.9) | 46.7 (46.6 to 46.9) | 127.5 (127.1 to 134.5) |
| answer-40k | 95.5 (95.3 to 95.9) | 163.8 (163.4 to 164.9) | 409.6 (408.9 to 411.7) |
| commonmark-spec | 763.6 (761.9 to 780.0) | 1166.3 (1161.6 to 1170.7) | 4557.2 (4492.6 to 4808.5) |
| flowdown-readme | 33.3 (32.9 to 33.8) | 47.1 (47.1 to 47.4) | 137.5 (137.1 to 138.2) |
| md4c-readme | 74.7 (74.2 to 75.8) | 101.7 (101.0 to 101.9) | 396.9 (392.9 to 403.5) |
| short | 0.74 (0.74 to 0.75) | 2.21 (2.20 to 2.23) | 3.68 (3.68 to 3.69) |
| inline | 558.1 (552.3 to 561.0) | 676.8 (675.2 to 679.2) | 2781.3 (2769.7 to 2800.6) |
| utf8 | 318.7 (317.6 to 323.2) | 410.5 (408.4 to 412.3) | 1640.1 (1634.6 to 1647.4) |
| prose | 59.9 (59.6 to 60.2) | 93.9 (93.0 to 95.2) | 286.7 (286.0 to 287.4) |

## Peak memory

MD4C used the least memory on these inputs. Values are median **peak process
resident memory in MiB** over seven fresh processes per cell. This is a separate,
end-to-end experiment, not the warm throughput loop.

| Input | Bytes | Bloodmark | MD4C | Flowdown |
| :-- | --: | --: | --: | --: |
| empty | 0 | 2.33 | 1.94 | 90.14 |
| commonmark-spec | 205025 | 3.32 | 2.71 | 96.38 |
| mixed-1m | 1040520 | 6.89 | 4.44 | 119.23 |
| inline-1m | 1056000 | 8.08 | 5.57 | 201.95 |

The [memory driver](../bench/memory.mjs) uses GNU time's `%M` on Linux with the GCC
build of MD4C. Each process reads stdin, renders once, writes UTF-8 HTML and exits.
This includes input and output buffers, allocators, startup and runtime overhead,
including Node, TypeScript stripping and the source loader for Flowdown. The empty
input shows that baseline. These figures are **not** per-library heap sizes or
the incremental cost of a renderer in an existing application.

The mixed input repeats `answer-20k` 52 times with blank lines; the dense input
repeats the inline control 30 times. All three outputs matched after normalization.
[Raw peak RSS samples and output hashes](memory.json).

## How it was measured

- **Host:** AMD Ryzen 5 3600, Linux x86-64 7.2.14-arch1-1, pinned to logical CPU 1.
  No attempt was made to disable frequency changes or isolate the host from other work.
- **Bloodmark:** [Blood 0.0.23](https://github.com/anomalyco/blood/releases/tag/v0.0.23)
  `--opt 3`, Clang 23.1.4, [render_into](../lib/render.blood). A fresh parser is
  created for each document; the caller's byte buffer is cleared and reused.
- **MD4C:** [f9e5eb232b95](https://github.com/mity/md4c/tree/f9e5eb232b95b737373ae706648cb75bd259ed1a), GCC 16.2.1
  `-O3 -march=x86-64-v3 -DNDEBUG`. The [C adapter](../bench/md4c.c) calls `md_html` with
  `MD_HTML_FLAG_XHTML` and copies each callback into a reusable growing buffer.
  GFM is `MD_DIALECT_GITHUB` without the non-shared admonitions extension.
- **Flowdown:** [1a1bdbc1c19e](https://github.com/localixai/flowdown/tree/1a1bdbc1c19ecbb86d212914434cbb969047fb2a), Node.js 26.13.0 / V8
  14.6.202.34-node.40. The [adapter](../bench/engines.mjs) loads the TypeScript source
  directly, registers the full entity table and calls `parse` then `toHtml`. The GFM
  profile turns on both GFM parsing and the tag filter. This path allocates a document
  tree; the two native renderers do not have to return one. The separate Rust terminal
  renderer is not what these timings measure.
- **Inputs:** the 11 single-document [reply and scaling scenarios](https://github.com/localixai/flowdown/blob/1a1bdbc1c19ecbb86d212914434cbb969047fb2a/packages/flowdown/test/replies.ts),
  the CommonMark spec as one document, both upstream READMEs, and four synthetic
  controls (tiny document, dense inline markup, multilingual text, plain prose).
  The 10k, 20k and 40k answers share a generator seed. The history scenario is not a
  single document. Names like `math-20k` describe the text, not extra rendering plugins.
  Only the spec document uses CommonMark mode for timing. All comparisons allow
  trusted raw HTML; this differs from the safer Bloodmark CLI default.
- **Timing:** [benchmark driver](../bench/compare.mjs), [Blood adapter](../bench/timing.blood).
  Full output is checked and hashed before timing. Separate warm-up and calibration
  target about 120 ms per batch; 15 batches per engine and input rotate engine order.
  Each iteration reparses and serializes the whole document. A monotonic clock measures
  the loop inside each process. Native processes perform one untimed render before
  each batch. The Node process stays warm. Each loop consumes and verifies native
  lengths (UTF-8 bytes or JavaScript UTF-16 units); JS strings need not be flattened or
  encoded to UTF-8 for this check. Compilation, spawning, reading the input, writing stdout
  and HTML comparison are excluded. No existing parse result is reused.

## Repeat run

A second full run substituted Clang 23.1.4 for GCC when building MD4C and timed all
three engines again. The host was slower during part of the run, including for the
unchanged binaries, so do not attribute absolute changes to the C compiler alone.
The relative results were similar:

| Workloads | Count | Bloodmark | MD4C | Flowdown | B / MD4C | B / Flowdown |
| :-- | --: | --: | --: | --: | --: | --: |
| All | 18 | 255.4 | 156.2 | 55.7 | 1.63x | 4.59x |
| Flowdown replies | 11 | 325.5 | 188.4 | 75.9 | 1.73x | 4.29x |
| Spec and READMEs | 3 | 260.4 | 182.0 | 50.6 | 1.43x | 5.15x |
| Controls | 4 | 129.3 | 83.3 | 25.6 | 1.55x | 5.05x |
| Same normalized HTML | 17 | 250.8 | 152.8 | 54.6 | 1.64x | 4.59x |
| Same HTML bytes | 9 | 239.2 | 136.8 | 54.6 | 1.75x | 4.38x |

## Reproduction

See [build prerequisites](../README.md). Choose a logical CPU available to your process.
Drop `taskset -c 1` where CPU affinity is unavailable. Each full run replaces
`build/results.json`.

```sh
make verify
taskset -c 1 make -B bench CC=cc
node bench/report.mjs build/results.json
taskset -c 1 make -B bench CC=clang
node bench/report.mjs build/results.json
taskset -c 1 make memory CC=cc
```

Saved data: [primary GCC run](gcc.json), [Clang repeat](clang.json),
[fixture scores](conformance.json). Both timing files include environment, pinned
revisions, input and output SHA-256 hashes, output sizes, iteration counts and all
per-batch nanosecond samples. Validate the saved aggregates and print their Markdown
tables with `node bench/report.mjs results/gcc.json` or `node bench/report.mjs results/clang.json`.
