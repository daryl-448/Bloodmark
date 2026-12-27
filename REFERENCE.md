# Bloodmark reference

[Build and run](README.md#build-and-run) | [WebAssembly](web/README.md) | [Benchmarks](results/incremental.md)

## Command line

```text
bloodmark [--live] [--gfm] [--unsafe-html] [--] [FILE|-]
```

The CLI reads UTF-8 and writes an HTML fragment, not a complete web page.
Omit the path or use `-` to read from stdin. A file argument renders the
whole document at once. Use `--` before a filename that starts with a dash.

- `--gfm` adds pipe tables, task lists, strikethrough, extended autolinks,
  the GitHub Flavored Markdown tag filter, and footnotes to the default CommonMark dialect.
- `--live` writes [JSON updates](#live-updates) instead of plain HTML.
- `--unsafe-html` passes through raw HTML and allows arbitrary URL schemes.
  Use it only with trusted input. The GFM tag filter is not an HTML sanitizer.

By default, Bloodmark escapes raw HTML. It accepts relative URLs, including
network paths, and the `http:`, `https:`, and `mailto:` schemes. It checks
schemes after it decodes Markdown escapes and character references. For
other schemes it keeps the label or image description as text. Neither mode
prevents the browser from loading external resources.

The CLI exits with status 1 for I/O errors or invalid UTF-8, and 2 for invalid
arguments. A stream can produce output before an error. Check the exit status.

## Live updates

Run `./build/bloodmark --live` and send Markdown to stdin. Each line of
output is a JSON object. The CLI can combine writes or split a write across
reads. It waits for a complete UTF-8 character before it renders that character.

| Field | Meaning |
| --- | --- |
| `input_bytes` | Total source bytes consumed so far |
| `keep_bytes` | Number of bytes to keep from the start of the previous HTML |
| `html` | Replacement text for everything after that point |
| `done` | `true` on the last update of a successful stream |

For example, send `Read [the guide].\n\n`. Wait for the first update, then
send `[the guide]: /guide` and close stdin. The CLI writes three records:

```jsonl
{"input_bytes":19,"keep_bytes":0,"html":"<p>Read [the guide].</p>\n","done":false}
{"input_bytes":38,"keep_bytes":0,"html":"<p>Read <a href=\"/guide\">the guide</a>.</p>\n","done":false}
{"input_bytes":38,"keep_bytes":44,"html":"","done":true}
```

The second record replaces the paragraph because the link now has a
destination. The last record keeps all 44 bytes without sending them again.

Start with an empty byte buffer. For every update, including the last one,
keep the first `keep_bytes` bytes and append the UTF-8 encoding of `html`.
The replacement can start inside an HTML element. Don't insert it as a
separate DOM fragment or count JavaScript string characters as bytes.

With a file argument, `--live` produces a single update with `done: true`.

## Blood library

Add the path to Bloodmark's `lib` directory to your workspace members. Add
`Dep { name: "bloodmark" }` to your package dependencies. See the
[workspace](workspace.blood) and [CLI package](package.blood) for an example.
The library has no FFI calls and requires no capabilities.

### Complete documents

```blood
let options = bloodmark.Options { gfm: true }
let html = bloodmark.render("**Hello**", options)
assert html == "<p><strong>Hello</strong></p>\n"
```

Set `trusted: true` only for the same inputs you would pass to
`--unsafe-html`. Both `gfm` and `trusted` default to `false`.

Use `render_into(source, options, mut out)` to append to a byte buffer.
For many independent documents, reuse one [Renderer](lib/render.blood)
and call `renderer.render(source, mut out)` to reuse parser allocations.

### Append-only output

```blood
let renderer = bloodmark.Renderer.new(bloodmark.Options {})
let out = std.bytes.Bytes.new()
renderer.feed("# First\n\n[late]\n\n", mut out)
renderer.feed("[late]: /target", mut out)
renderer.finish(mut out)
```

Pass only new UTF-8 text to each `feed`. Every byte it emits is final.
You can write and clear `out` between calls. A possible link or footnote
reference can delay the rest of the output until the end of the document.
Call `finish` to write the remaining HTML and reset the renderer.

### Live preview

[LiveRenderer](lib/live.blood) keeps the document in memory. Each preview
matches a fresh render of all the text received so far, even when the last
line is incomplete.

```blood
let live = bloodmark.LiveRenderer.new(bloodmark.Options {})
let view_buf = std.bytes.Bytes.new()

let first = live.feed("Read [the guide].\n\n")
live.apply(first, mut view_buf)
assert view_buf.view_of().eq("<p>Read [the guide].</p>\n")

let second = live.feed("[the guide]: /guide")
live.apply(second, mut view_buf)
assert view_buf.view_of().eq("<p>Read <a href=\"/guide\">the guide</a>.</p>\n")

let last = live.finish()
live.apply(last, mut view_buf)
```

Pass only the new text, then apply the update before calling `feed` or
`finish` again. Unlike the append-only renderer, `apply` expects the complete
previous HTML in the buffer.

- To send a patch, keep `change.keep_bytes()` bytes and append the output of
  `live.write_patch(change, mut patch)`. Start with an empty patch buffer.
- To get a snapshot, call `live.write_html(mut out)`. It appends to `out`.
  To read the two parts without a copy, use `stable_html()` and `tail_html()`.
- To read one completed block, call `block_html(i)` for `i < change.stable_blocks`.
  A later definition can change an earlier block. Check `invalidated` and
  `kept_stable_blocks` before you reuse previous blocks.
- Call `finish()` to move the last blocks and footnotes into `stable_html()`.
  Repeated calls have no effect. The next nonempty chunk starts a new document.
  For edits to earlier text, call `reset()` and feed the replacement.

## Design and limits

The [block parser](lib/lines.blood) tracks open containers on a stack and
records block events in order. This lets it resolve list tightness and forward
references before it writes HTML. The [inline parser](lib/inline.blood) uses
source ranges and [emphasis opener classes](lib/emphasis.blood). Footnotes
use an iterative worklist to handle cycles and repeated references.

| Limit | Value |
| --- | --- |
| Reference label | 999 Unicode scalars |
| Nested parentheses in an unbracketed destination | 32 levels |
| Repeated reference URLs and titles | 1 MiB plus eight times the input byte count |
| Implicit empty table cells | 1,024 plus the table's byte count |

Excess references stay literal. These limits do not cap total memory use.
Set input and output limits appropriate for your application.

## Verification

Without Make, compile the CLI with `blood build bloodmark.cli.main --opt 3 -o bloodmark`.
Blood needs a writable compiler cache outside the workspace. To use a temporary
cache, set `export BLOOD_CACHE_DIR="$(mktemp -d)"`. For Wasm builds, set
`BLOOD_WASM_LD` to the linker path if `wasm-ld` is not on your `PATH`.

The native comparison tools need Git, a POSIX C11 compiler, Python 3, and
Node.js with TypeScript stripping, `registerHooks`, and `import.meta.main`.
The recorded runs used Node 26. The first `make refs` fetches the pinned
sources into `.deps/`. These targets don't need npm packages.

```sh
make spec                 # Compare HTML and check each valid split of the fixtures
SEEDS=1000 make stress    # Generate documents and check each prefix
make stream               # Replay the long reply in native Blood
make stream-compare       # Also render every prefix through MD4C
```

For `make stress`, set `TRUSTED=0` for escaped HTML, `TEST_ARGS=--fences`
for split fence markers, or `TEST_ARGS=--paragraphs` for long lines with
ambiguous inline delimiters. The [batch report](results/README.md#reproduction)
covers throughput and memory tests. The [live report](results/incremental.md#reproduction)
lists the additional tools for React and browser tests. The
[original baseline](results/streaming.md) reparses the entire reply on each update.

## Generated data

[tools/tables.py](tools/tables.py) generates the checked-in Blood constants
from Python 3.14.9's HTML5 entity names, Unicode 16.0 punctuation and symbol
categories, and multi-scalar case folds. The renderer doesn't use Python.
To regenerate the tables, run `python3 tools/tables.py > lib/tables_generated.blood`.

See the notices for [Python](notices/PYTHON-LICENSE.txt),
[Unicode](notices/UNICODE-LICENSE.txt), and the
[Blood toolchain and standard library](notices/BLOOD-LICENSE.txt).
