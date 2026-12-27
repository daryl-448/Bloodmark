# Original full-reparse baseline

> Historical measurements, before incremental live rendering. See the
> [incremental comparison](incremental.md) for the current API, timings,
> browser checks and sizes. The adapter below still exists for comparison.

Bloodmark has its own parser and no third-party runtime packages. Its native
renderer is fast at producing **final HTML**. For a **live React preview** on
this machine, Flowdown used about one-seventh the main-thread time of the faster
Bloodmark WebAssembly build, and had the smaller initial download.

[Flowdown's benchmark](https://localix.ai/flowdown/docs/comparison) reports
**112.90 ms on an Apple M5**. That is the sum of the time spent updating React
and the DOM, not elapsed chat time. It excludes waiting for tokens, layout and
paint. Initial mount and switching out of streaming mode are measured separately.
The table below compares runs on the **same Ryzen 5 3600**, not against the M5.

## Live preview

100,643 ASCII characters, 20 per update except for the last three characters.
All 5,033 updates completed in all 45 measured streams.

| React renderer | Initial gzip | Total update time | Range of pass medians | p95 per update |
| :-- | --: | --: | --: | --: |
| Flowdown 0.13.1 | 43.8 KiB | 0.361 s | 0.355 to 0.372 s | 0.149 ms |
| Bloodmark Wasm, speed (`--opt 3`) | 91.5 KiB | 2.529 s | 2.521 to 2.565 s | 1.070 ms |
| Bloodmark Wasm, size (`--opt z`) | 69.0 KiB | 2.989 s | 2.953 to 3.072 s | 1.194 ms |

A [second 45-stream run](stream-repeat.json) measured 0.378, 2.761 and 3.182 s
respectively. The faster Bloodmark build took 7.0 times as long as Flowdown in
the first run and 7.3 times as long in the repeat.

Flowdown uses its production `<Markdown streaming>` component. In this baseline Bloodmark used only its
batch Markdown-to-HTML path. For this test an experimental
[Blood export](../bench/wasm/main.blood) runs the unchanged parser and serializer
in WebAssembly. A small [React adapter](../bench/ui/adapter.mjs) renders the
current text as a document and updates the DOM in a layout effect. It keeps
unchanged blocks in the DOM where possible and replaces the changing suffix.
If earlier markup changes, it replaces the tree.

These are real UI updates, but **not the same presentation**. Flowdown can
repair incomplete syntax and reuse earlier parsed blocks. Bloodmark displays
the literal GFM interpretation of the current prefix, with raw HTML escaped.
It does not implement Flowdown's UI features. The final trees held 2,276 vs
1,898 elements respectively. Neither benchmark enables a code highlighter.

The Bloodmark adapter reprocesses **253,361,203 input characters** and returns
288,512,967 HTML characters across the stream. That is why the earlier
[whole-document throughput](README.md#throughput) result does not predict
streaming speed. Both Wasm builds returned identical HTML on all 5,033 prefixes,
and the HTML changed on every update. The incremental DOM matched a fresh
HTML insertion at 22 checkpoints. The final 116,384 bytes matched the native CLI.

In [five separate diagnostic runs](stream-profile.json) of the speed build,
the median share of update time spent generating HTML was 41%, including UTF-8
conversion and copying. The median time in the Wasm export alone was 0.950 s.
The remaining 59% was outside HTML generation, including React, finding the
changed suffix and updating the DOM. Avoiding repeated work in both places
matters more than just making the parser faster. These instrumented runs are
not included in the table.

## What counts towards size

[Flowdown's size test](https://github.com/localixai/flowdown/blob/1a1bdbc1c19ecbb86d212914434cbb969047fb2a/bench/src/size.ts)
uses 1,024 bytes per KB. We use KiB to make that explicit. We measured the
initial JavaScript and Wasm resources, gzipping each separately at level 9.
Both sides exclude React, React DOM, CSS and application startup code.

- Flowdown: 44,887 bytes loaded initially, plus 79,272 bytes (77.4 KiB)
  of optional JS chunks, not charged to the initial download.
- Bloodmark: 69,964 or 93,019 bytes of Wasm plus 691 bytes of JavaScript.
  This includes the entity tables. The Wasm module has no host imports.
  The JavaScript adapter assumes the host supplies React and a module instance.
- Native Bloodmark: the Linux x86-64 CLI is 534,928 bytes (522.4 KiB),
  or 231,213 bytes (225.8 KiB) with gzip level 9. This is a complete
  executable linked to system libc, **not** a web bundle.

## Native streaming

Neither of these numbers includes JavaScript, React or DOM work.

| Bloodmark API | Median per reply | Range across 15 batches | When HTML is available |
| :-- | --: | --: | :-- |
| `Renderer.feed` plus `finish` | 0.425 ms | 0.418 to 0.438 ms | Once before EOF, then at EOF |
| `Renderer.render` on every prefix | 699.2 ms | 690.0 to 707.0 ms | Every update |

The append-only path emits the 50-byte heading on update three and holds the
remaining 116,334 bytes until `finish`. The next block contains `[!TIP]`, a
possible shortcut reference. A later definition could change its interpretation,
so the [renderer](../lib/render.blood) delays output rather than retract bytes.
**0.425 ms is not a live-preview result.** The second row instead regenerates
HTML at every step and reuses the renderer and output buffer.

## Method

- Linux x86-64, AMD Ryzen 5 3600, Blood 0.0.23, Node 26.13.0, Bun 1.4.5,
  production React 19.3.1 and happy-dom 21.0.4. No CPU pinning in these runs.
- [Upstream corpus](https://github.com/localixai/flowdown/blob/1a1bdbc1c19ecbb86d212914434cbb969047fb2a/packages/flowdown/test/replies.ts):
  `long-100k`, `frame` pattern, hash `64ec1420`. The [driver](../bench/stream.mjs)
  checks the input against the [published results](https://github.com/localixai/flowdown/blob/1a1bdbc1c19ecbb86d212914434cbb969047fb2a/bench/results/latest.json).
- [UI runs](../bench/ui/cell.mjs): upstream prefixes, [measurement loop](https://github.com/localixai/flowdown/blob/1a1bdbc1c19ecbb86d212914434cbb969047fb2a/bench/src/measure.tsx),
  idle tracking and summary functions. The timer includes the React commit and
  scheduler work until idle. Five passes, rotating renderer order; one fresh Bun
  process per renderer per pass, 200 warm-up updates, three complete streams.
  Each metric is the median of the five within-pass medians. The p95 column
  summarizes the 95th percentile of individual updates, not the whole reply.
- [Native runs](../bench/stream.blood): optimized (`--opt 3`), warm-up before
  each timed batch. Each batch uses 250 complete append-only streams or one
  full prefix replay. The timer excludes startup and standard I/O. Both paths
  check the final output against whole-document rendering.
- [UI samples and sizes](stream-ui.json) and [native samples](stream-native.json)
  include environment, corpus and output hashes. These results describe one
  reply on one machine, not all inputs or browsers.

## Reproduction

With the [native build prerequisites](../README.md#build-and-run), Git and Node
26, run `make stream`. It fetches the pinned Flowdown source and writes
`build/stream-native.json`. No npm packages are needed for the native test.

For the optional UI comparison on Linux x86-64, put `wasm-ld` on `PATH` or set
`BLOOD_WASM_LD` to its absolute path. Then run:

```sh
npm install --prefix build/ui --no-save --ignore-scripts --no-audit --no-fund \
  @oven/bun-linux-x64@1.4.5 @happy-dom/global-registrator@21.0.4 \
  react@19.3.1 react-dom@19.3.1 @localix-ai/flowdown@0.13.1
make stream-ui
```

The UI test writes `build/stream-ui.json` and a separate instrumented
`build/stream-profile.json`. The npm packages are only used by the benchmark.
On other systems omit the Linux Bun package and supply `BUN=/path/to/bun`.
