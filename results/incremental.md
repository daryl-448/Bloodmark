# Bloodmark: incremental rendering

For the same 100,643-character reply on a Ryzen 5 3600, Bloodmark used
**128.63 ms** of React update time and Flowdown used **373.08 ms**.
That is **2.90x** the update throughput, or 65.5% less time. The separate
18-case replay favored Bloodmark on **18 of 18** medians. There is a real
trade-off: even the compact Bloodmark bundle was **77.5 KiB** gzip, versus
**43.8 KiB** for Flowdown.

[Flowdown's reference run](https://github.com/localixai/flowdown/blob/1a1bdbc1c19ecbb86d212914434cbb969047fb2a/bench/results/latest.json)
was 112.90 ms on an **Apple M5**. This Ryzen did not beat that absolute time.
The ratios here use local runs of both engines, never one local and one published time.
The native, browser and batch results below measure different work.

## React streaming

[Raw primary samples](live-ui.json) | [Full matrix](live-all.json) | [Earlier baseline](streaming.md)

The [pinned reply](https://github.com/localixai/flowdown/blob/1a1bdbc1c19ecbb86d212914434cbb969047fb2a/packages/flowdown/test/replies.ts) is ASCII,
hash `64ec1420`. The [frame schedule](https://github.com/localixai/flowdown/blob/1a1bdbc1c19ecbb86d212914434cbb969047fb2a/packages/flowdown/test/chunks.ts)
delivers 20 characters at a time, then a final three. The upstream
[timer](https://github.com/localixai/flowdown/blob/1a1bdbc1c19ecbb86d212914434cbb969047fb2a/bench/src/measure.tsx)
adds the time from each React update through its commit and scheduler idle.
Mount, finish, loading the renderer, waiting for tokens, browser layout and paint are
**not** in that sum. The p95 is for a single update, in microseconds.

| Renderer | Total ms | Pass range, ms | p95, us | Mount ms | Finish ms | Elements |
| :-- | --: | --: | --: | --: | --: | --: |
| Flowdown 0.13.1 | 373.08 | 349.84 to 389.53 | 150.0 | 0.640 | 0.175 | 2,276 |
| Bloodmark live, speed | 128.63 | 112.56 to 160.25 | 66.8 | 0.632 | 0.017 | 1,898 |
| Bloodmark live, compact | 134.12 | 122.43 to 151.16 | 66.2 | 0.656 | 0.017 | 1,898 |
| Bloodmark reparse, speed | 2579.92 | 2518.71 to 2603.93 | 1082.6 | 0.591 | 0.012 | 1,898 |

Each row covers nine passes with three measured streams per pass. The reported
number is the median of the nine within-pass medians. The range is not a confidence
interval. Live speed beat Flowdown in 9/9 paired passes and the
[full-prefix control](../bench/ui/adapter.mjs), rebuilt from the same batch sources,
took 20.1x as long as live. 108 streams, 543,564 measured updates,
no timeouts. Both sides receive **the complete prefix** every time. No batching
of updates, lookahead into future input, throttling or delayed rendering.

A later [five-pass repeat](live-repeat.json) started with live rather than Flowdown
and omitted the reparse control. It measured 127.55 ms live,
128.94 ms compact and 350.49 ms Flowdown.

**Different presentation.** Flowdown's production component includes streaming
syntax repair and its own elements. Bloodmark emits its safe GFM interpretation
of the exact prefix. The [React host](../web/react.mjs) manages the descendants
of a single div using [Blood-generated edits](../web/main.blood). There is no
equivalent UI for math, diagrams, syntax highlighting or Flowdown's controls.
A lower timing here does not mean the two produce identical trees.

### All published schedules

Independent replay of the [18 published cells](https://github.com/localixai/flowdown/blob/1a1bdbc1c19ecbb86d212914434cbb969047fb2a/bench/results/latest.json),
with the original five passes of three streams. Times in ms; the last column is
Flowdown time divided by Bloodmark speed-build time. Larger ratios favor Bloodmark.

| Reply | Pattern | Updates | Flowdown | Live | Compact | Ratio |
| :-- | :-- | --: | --: | --: | --: | --: |
| chat-5k | token | 1,148 | 85.24 | 35.68 | 39.24 | 2.39x |
| chat-5k | frame | 258 | 45.81 | 19.19 | 20.95 | 2.39x |
| answer-20k | token | 4,412 | 266.01 | 75.82 | 88.51 | 3.51x |
| answer-20k | frame | 1,001 | 101.24 | 39.73 | 41.40 | 2.55x |
| answer-20k | line | 343 | 60.89 | 27.71 | 28.86 | 2.20x |
| forms-20k | frame | 1,030 | 269.15 | 48.02 | 49.25 | 5.60x |
| math-20k | frame | 1,007 | 97.47 | 53.83 | 50.17 | 1.81x |
| code-50k | token | 10,763 | 441.87 | 107.35 | 110.18 | 4.12x |
| code-50k | frame | 2,442 | 132.48 | 42.20 | 45.13 | 3.14x |
| table-20k | frame | 892 | 90.72 | 45.41 | 47.02 | 2.00x |
| long-100k | frame | 5,033 | 375.28 | 123.44 | 136.54 | 3.04x |
| crlf-20k | frame | 1,021 | 117.53 | 39.04 | 45.95 | 3.01x |
| footnotes-20k | frame | 1,052 | 117.94 | 51.67 | 54.91 | 2.28x |
| thread-30 | frame | 515 | 108.80 | 32.17 | 29.89 | 3.38x |
| answer-10k | frame | 509 | 63.19 | 30.28 | 27.78 | 2.09x |
| answer-40k | frame | 2,007 | 163.09 | 63.78 | 67.53 | 2.56x |
| react-10k | frame | 508 | 69.28 | 32.85 | 33.28 | 2.11x |
| react-40k | frame | 2,011 | 171.02 | 78.80 | 83.31 | 2.17x |

Across 810 measured streams, all 1,617,840 updates completed.
The speed build won 90/90 pass pairs; 17/18 ranges of pass medians were
entirely below Flowdown's range. The smallest speed advantage was
1.81x on `math-20k/frame`.
Compact won 18/18 medians and 90/90 pass pairs. Going from `answer-10k` to `answer-40k`
multiplied update time by 2.11 for live and 2.58 for Flowdown.
This is an observation on these fixtures, not a complexity bound.

### Bundle cost

[Byte counts](live-size.json) use [the same size convention](https://github.com/localixai/flowdown/blob/1a1bdbc1c19ecbb86d212914434cbb969047fb2a/bench/src/size.ts):
production, minified, gzip level 9 on each resource, excluding React, React DOM,
CSS and app startup code. KiB = 1,024 bytes. Flowdown's additional
79,272 bytes of deferred JavaScript do not count toward its initial download.

| Initial resources | JS gzip, bytes | Wasm gzip, bytes | Total KiB gzip |
| :-- | --: | --: | --: |
| Flowdown | 44,887 | 0 | 43.8 |
| Live, `--opt 3` | 1,631 | 103,660 | 102.8 |
| Live, `--opt z` | 1,631 | 77,697 | 77.5 |

Bloodmark's parser, rendering, invalidation, HTML escaping and DOM edit planning
use only Blood and its standard library. Both Wasm builds have **zero imports**.
The React binding is optional JavaScript, not another Markdown parser. Neither
build needs a separate entity-table download or a third-party Markdown package.
The Linux x86-64 CLI is a different artifact: 604,560 bytes,
266,972 with gzip. It is not part of a web download.

## Real browser

[Five paired Chromium runs per schedule](live-browser.json) | [Five unstyled pairs](live-unstyled.json)

The [browser runner](../bench/ui/browser.mjs) bundles the [upstream page](https://github.com/localixai/flowdown/blob/1a1bdbc1c19ecbb86d212914434cbb969047fb2a/bench/src/browser-page.tsx)
with the two renderers registered. Chromium 159.0.8154.6, 1,280 by 800,
offline, fresh page per sample, alternating order. Each animation frame gets up to six
separate synchronous React commits. An extra frame includes the final layout.
The token schedule is a separate stress test, not the published 5,033-update row.

| Schedule | Renderer | Updates | Frames | Draw ms | Script ms | Layout ms | Style ms | Task ms |
| :-- | :-- | --: | --: | --: | --: | --: | --: | --: |
| frame | Flowdown | 5,033 | 839 | 782.0 | 734.0 | 323.8 | 212.3 | 2220.4 |
| frame | Bloodmark | 5,033 | 839 | 248.4 | 266.0 | 255.7 | 39.5 | 1276.2 |
| token | Flowdown | 22,365 | 3,728 | 2160.5 | 2207.8 | 905.1 | 370.1 | 6547.3 |
| token | Bloodmark | 22,365 | 3,728 | 702.1 | 765.7 | 846.7 | 58.2 | 4538.3 |

Draw is the sum of in-page update times. The other columns are differences
in Chromium performance counters, including layout and style recalculation.
They overlap: **do not add them**. Task time is main-thread work, not the
duration of the animation-frame clock, and not a GPU or paint benchmark.

Flowdown's published stylesheet is present in the standard run. Bloodmark has
no stylesheet. The frame case used 1.74x as much task time for Flowdown.
With **neither** stylesheet, frame task time was 1676.7 ms for Flowdown
and 1241.2 ms for Bloodmark. This controls for CSS, not differences in markup.
A separate [three-pair pilot](live-unstyled-pilot.json) is not pooled with these results.

## Native streaming

[Samples, checksums and compiler flags](live-native.json) | [Blood driver](../bench/stream.blood) | [MD4C driver](../bench/md4c.c)

The same ASCII input and frame boundaries, this time without React, Wasm,
token delays, process startup or I/O. Each of 15 timed batches follows a warm-up.
Each batch runs 30 live replies, 250 append-only replies, or one full-prefix replay.
Every live step is available immediately. In the `apply` row the consumer also
maintains the complete current HTML buffer, retracting bytes when needed.

| Native path | ms/reply | Batch range, ms | Visible output |
| :-- | --: | --: | :-- |
| Bloodmark `LiveRenderer.feed` | 2.088 | 2.049 to 2.131 | Stable and open HTML slices |
| Bloodmark live + `apply` | 2.174 | 2.148 to 2.268 | Patched, contiguous HTML |
| Bloodmark batch on each prefix | 730.0 | 717.7 to 739.8 | Complete HTML each time |
| MD4C `md_html` on each prefix | 1095.1 | 1084.1 to 1112.5 | Complete HTML each time |
| Bloodmark append-only | 0.442 | 0.435 to 0.448 | Final bytes only; not live |

- The [first native run](live-native-initial.json) measured 2.16 ms for `apply`.
  We repeated it after changing Unicode escaping in the CLI JSON transport. The
  timed renderer was unchanged. Both runs include `finish` on the Blood live paths.
- All 5,033 live prefixes changed. Sending just replacement suffixes
  required **506,565 bytes** instead of 288,512,967 full-snapshot bytes
  (a 99.82% reduction). This excludes framing, JSON and the final keep-only
  CLI notification. It is not the size of the in-memory document or the Wasm traffic.
- The independent [CLI and Wasm test](../test/wasm.mjs) waits for the CLI's byte
  patch before sending the next 20 bytes. It checked the reconstructed HTML and the
  raw Wasm window against a fresh parse for every update. Final HTML: 116,384 bytes.
- The append-only API had emitted just 50 bytes before EOF.
  The second block contains `[!TIP]`, a possible reference that a later definition
  could resolve. Waiting is correct for irreversible output; it is not a live preview.
- MD4C's batch API does not own a persistent document. Rebuilding every prefix is
  one way of using it for previews, **not a claim about the speed of C or a custom
  incremental MD4C wrapper**. The final MD4C HTML was 116,323 bytes and matched
  after MD4C normalization. Intermediate MD4C HTML was not asserted byte-identical.

### Scaling and memory

The [native scaling check](live-scale.json) joins 1, 2, 4, 8 and 16 copies of the reply
with blank lines. The consumer applies each patch. A separate, untimed pass verifies
every prefix by re-rendering it. Peak RSS is the median high-water mark of 15 fresh
processes (GNU time), including the input, warm-up, buffers and final check.

| Characters | Updates | Median ms | ns per update | Peak MiB |
| --: | --: | --: | --: | --: |
| 100,643 | 5,033 | 2.153 | 428 | 3.34 |
| 201,288 | 10,065 | 4.287 | 426 | 4.34 |
| 402,578 | 20,129 | 8.576 | 426 | 6.09 |
| 805,158 | 40,258 | 17.061 | 424 | 10.34 |
| 1,610,318 | 80,516 | 34.310 | 426 | 18.84 |

A 16.0x longer reply took 15.94x the time on this mix.
That does not imply linear behavior for arbitrary Markdown. Late definitions, growing
reference budgets, a change in list tightness or an ambiguous unfinished block can
force reprocessing far back in the document. The native live renderer retains parsed
events and output. The React adapter verifies that the preceding text is an exact
prefix on every append, so even simple text can entail quadratic comparison work.

The primary run reported 7.5 MiB of mounted JS heap growth for live vs
13.5 MiB for Flowdown. Those are noisy heap deltas, **not** total memory:
in particular they do not measure Wasm linear memory. In a [separate diagnostic](live-usage.json)
the module went from 1,114,112 bytes of linear memory to
1,376,256 bytes and stayed at that capacity through ten streams.
The binding allocated at most 198,896 bytes of state and I/O buffers at once,
including temporary overlap when growing a buffer, and freed them at each unmount.
3,964 of 5,033 updates used
direct text edits. The rest include child edits, splices, new blocks and replacements.

In another check, both components finished with the same markup as their own
fresh mount. Reading the full DOM outside the timing loop counted
5,033 markup changes for Bloodmark and 4,398 for Flowdown. A
React update does not necessarily change the markup. This check is not a count
of screen repaints.

In the instrumented Bloodmark replays, the median share of update time inside the Wasm
`preview` call was 13.3% after the first run. Most work was outside that call:
React, verifying the growing input, encoding, applying DOM edits and draining the
scheduler. This is why the native time is not a prediction of the UI time. The
instrumented replays are not included in the headline timings.

### Single documents

For a one-time render, a fairer comparison is the [fresh batch run](live-batch.json).
On the completed 100k document, Bloodmark took 308.0 microseconds,
MD4C 473.4 and Flowdown's TypeScript HTML engine 1241.8.
Geometric mean throughput on 18 documents was 284.3, 176.1 and
66.4 MB/s respectively. See the [batch methodology and compatibility results](README.md)
for flags and differences between dialects. Bloodmark and Flowdown produced the
same HTML bytes on all 18; MD4C matched on 17 after normalization. These are not
component timings. In the separate [fresh-process memory test](live-memory.json),
MD4C used less peak RSS for the 1 MB mixed input: 4.44 MiB vs Bloodmark's
6.95 MiB. Flowdown's 120.73 MiB in that test includes Node and module loading.

## Implementation and checks

[Experiment log](search.tsv) | [Verification details](live-checks.json) | [Chromium checks](live-browser-check.json) | [Compact checks](live-compact-check.json)

Gemini Neon High implemented the first block cache. Subsequent optimization passes
used the same timed driver, retaining correctness fixes and useful improvements,
not whichever individual trial happened to run fastest. The log includes revisions,
rejected variants and workload-specific timings. It is not a monotone sequence or
a substitute for the final comparison.

- [LiveRenderer](../lib/live.blood) retains complete roots, tracks unresolved
  references and footnotes, and renders a provisional last line. If the provisional
  parse is invalidated, only the affected suffix has to change. Table rows, code,
  list items and some inline runs have their own checkpoints.
- [WindowCursor](../lib/window.blood) is an alternative flat, 64-byte parser
  checkpoint for Wasm callers. It resumes at a known source boundary and can
  request a rebuild for late definitions. It is not a serialized native heap.
  The [ABI](../web/README.md) includes additional words for DOM operations.
- Native checks: zero lint findings, 46 Blood tests and 8 CLI tests. All 44
  native-engine tests also passed in separate ASan, UBSan and guard runs.
  Pipe tests include split UTF-8, CRLF and Unicode separators in JSON records.
  A separate live test used 10,000 fresh VM seeds.
- [Fixture checks](conformance.json): 652/652 CommonMark, 24/24 GFM-specific,
  31/31 bare links exactly. Not every dialect agrees: for example, the older full
  GFM file has 654/672 exact matches. The check for incremental equivalence is
  separate: 46,963 scalar boundaries across 1,605 fixture inputs, plus
  62,740,674 generated positions across both dialects and both
  HTML policies, counting each combination separately. No prefix mismatches.
- Production React: 194,522 DOM comparisons in Chromium for speed
  and 118,355 for compact, no mismatches. These include all updates of
  all 18 schedules, not just the last frame. The oracle is fresh batch Bloodmark
  HTML inserted into the same DOM implementation, not Flowdown's UI. Other cases
  include Unicode splits, CRLF, numeric character references, reference-budget
  growth, mixed edits and appends, remounts and concurrent messages. Tests also check that unrelated
  existing nodes keep their identity. Untimed checks never run inside a timed cell.

## Reproduction

From the project root, use [the build prerequisites](../README.md#build-and-run).
Here: Linux x86-64, Ryzen 5 3600, Blood 0.0.23, GCC 16.2.1, Node 26.13.0.
The comparison targets fetch [Flowdown](https://github.com/localixai/flowdown/tree/1a1bdbc1c19ecbb86d212914434cbb969047fb2a)
and [MD4C](https://github.com/mity/md4c/tree/f9e5eb232b95b737373ae706648cb75bd259ed1a).
The UI and native stream runs were not CPU-pinned. The primary and matrix UI
runs started with one-minute loads of 1.29 and 1.44 on 12 logical CPUs. Run timing commands one at
a time on an otherwise idle machine. The longer scale check needs GNU time and
can take several minutes to verify all prefixes.

```sh
node bench/audit.mjs               # check the published samples offline
make verify
make stream-compare
make stream-scale                  # optional 100k to 1.6M native check
taskset -c 1 make -B bench         # select a logical CPU available to you
taskset -c 1 make memory           # optional, GNU time

# Optional generated boundary tests; use smaller counts for a quick check.
FIRST_SEED=100000 SEEDS=70000 make stress TEST_ARGS=--fences
FIRST_SEED=170000 SEEDS=70000 TRUSTED=0 make stress TEST_ARGS=--fences
FIRST_SEED=7700 SEEDS=8500 make stress TEST_ARGS=--paragraphs
FIRST_SEED=16200 SEEDS=8500 TRUSTED=0 make stress TEST_ARGS=--paragraphs
```

For Wasm, put `wasm-ld` on `PATH` or set `BLOOD_WASM_LD`. The following npm
packages are **benchmark tools only**. On non-Linux systems supply `BUN` separately.
Playwright is only needed for Chromium, which must also be installed.

```sh
npm install --prefix build/ui --no-save --ignore-scripts --no-audit --no-fund \
  @oven/bun-linux-x64@1.4.5 @happy-dom/global-registrator@21.0.4 happy-dom@21.0.4 \
  react@19.3.1 react-dom@19.3.1 scheduler@0.28.0 @localix-ai/flowdown@0.13.1 \
  playwright-core@1.67.0-alpha-2026-12-17
make live live-size
make live-usage
FIRST_SEED=42774 SEEDS=2100 make live-test TEST_ARGS="--spec --all --full --edges"
LIVE_WASM=build/bloodmark-live-small.wasm FIRST_SEED=44874 SEEDS=1000 \
  make live-test TEST_ARGS="--spec --all --full --edges"
make replay REPLAY_ARGS="--engines=flowdown,live,fast,compact --passes=9"
make replay-all REPLAY_ARGS="--engines=flowdown,live,compact"
make replay REPLAY_ARGS="--engines=live,compact,flowdown --passes=5 --out=build/repeat.json"

# Use CHROMIUM=/absolute/path/to/chromium if not using Playwright's installed browser.
FIRST_SEED=45874 SEEDS=2000 make browser-test TEST_ARGS="--spec --all --full --edges"
LIVE_WASM=build/bloodmark-live-small.wasm FIRST_SEED=47874 SEEDS=500 \
  make browser-test TEST_ARGS="--spec --all --full --edges"
make browser BROWSER_ARGS="--cases=long-100k/frame,long-100k/token --runs=5"
make browser BROWSER_ARGS="--unstyled --runs=5 --out=build/unstyled.json"
```

The [cell](../bench/ui/cell.mjs) uses production React 19.3.1, Bun 1.4.5,
happy-dom 21.0.4 and the upstream idle tracker and summary functions.
The [driver](../bench/ui/replay.mjs) rotates engine order, starts a fresh
process per renderer per cell per pass, warms up on 200 updates and rejects
wrong corpus hashes, incomplete streams and timeouts. Default output goes to
`build/`; published samples in `results/` are never overwritten by a rerun.

The default oracle is the current batch build. To check against an earlier
one instead, set `ORACLE_WASM` for the UI tests. The recorded UI checks used
the pre-incremental Wasm, and trusted generated documents were also compared
with the saved pre-incremental batch executable using `ORACLE_CASES`.
That earlier native test executable assumed trusted input, so it was not used
for the safe-mode stress cases.
`PLAYWRIGHT_MODULE` can point to an existing Playwright Core entry file.
