# Bloodmark

Bloodmark turns Markdown into HTML. You can give it a whole file or feed it
a few words at a time as a chat reply arrives. The parser and renderer are
written in [Blood](https://github.com/anomalyco/blood) and use only its
standard library.

## Build and run

Install [Blood 0.0.23](https://github.com/anomalyco/blood/releases/tag/v0.0.23)
and Make. The build looks for `.tools/blood` in the repository first,
then for `blood` on your `PATH`.

```sh
git clone https://github.com/daryl-448/Bloodmark.git
cd Bloodmark
make
printf 'Hello, **world**!\n' | ./build/bloodmark
```

You should see this HTML fragment:

```html
<p>Hello, <strong>world</strong>!</p>
```

To render a file, pass its path. Use `--gfm` for GitHub-style tables, task
lists, strikethrough, bare links, and footnotes.

```sh
./build/bloodmark --gfm README.md > build/readme.html
```

Bloodmark escapes raw HTML by default. Only use `--unsafe-html` with input
you trust. The flag also allows arbitrary URL schemes.

## Use Bloodmark in Blood

[Add the library to your workspace](REFERENCE.md#blood-library), then call
`render` with a Markdown string:

```blood
let html = bloodmark.render("Hello, **world**!", bloodmark.Options {})
assert html == "<p>Hello, <strong>world</strong>!</p>\n"
```

## When the Markdown arrives in pieces

Suppose a reply starts with `Read [the guide].` The brackets look like
ordinary text. A few seconds later, a link definition arrives:
`[the guide]: /guide`. Now the earlier words are a link.

For a **live preview**, Bloodmark shows the text right away and updates the
earlier paragraph when the definition arrives. For **append-only output**,
it waits until it can write HTML that will never need a correction.

| What you need | Command line | Blood library |
| --- | --- | --- |
| Convert a complete document | `./build/bloodmark notes.md` | [`bloodmark.render`](REFERENCE.md#complete-documents) |
| Write final HTML as input arrives | `./build/bloodmark` on stdin | [`Renderer.feed` and `finish`](REFERENCE.md#append-only-output) |
| Update a preview after each chunk | `./build/bloodmark --live` on stdin | [`LiveRenderer.feed` and `apply`](REFERENCE.md#live-preview) |

In live mode the CLI emits one JSON object per update. Keep the first
`keep_bytes` bytes of the previous HTML, then append the UTF-8 bytes of
`html`. See the [worked example](REFERENCE.md#live-updates).

## React and WebAssembly

With `wasm-ld` on your `PATH`, run `make live`. Serve
`build/bloodmark-live.wasm` as `application/wasm`. Load the module once,
then pass the full reply so far as the `text` prop.

```js
import { createElement } from 'react'
import { liveComponent } from './web/react.mjs'

const { instance } = await WebAssembly.instantiateStreaming(
	fetch('/bloodmark-live.wasm')
)
const Markdown = liveComponent(instance)

export function Message({ text }) {
	return createElement(Markdown, { text })
}
```

The optional React binding handles browser updates. Blood decides which
parts of the document changed. For a smaller download, run
`make build/bloodmark-live-small.wasm` and use that filename instead.
See the [web guide](web/README.md) for hosts that don't use React.

## Performance

On a Ryzen 5 3600, Bloodmark used **129 ms** of React update time for a
100,643-character reply in 5,033 updates. Flowdown used **373 ms** on the
same machine. Those times exclude network delays, layout, and paint.

Flowdown had the smaller initial download at 43.8 KiB gzipped.
Bloodmark's fast build was 102.8 KiB. The compact build was 77.5 KiB
and took 134 ms on the same test.

The [streaming report](results/incremental.md) covers the differences in
features, browser measurements, and how to repeat the tests. For complete
documents, see the [comparison with MD4C and Flowdown](results/README.md).

## Run the tests

```sh
make check test     # Type checks, lint, and Blood tests
make integration    # CLI tests, requires Node.js
make verify         # All of the above plus Markdown spec comparisons
```

The first `make verify` fetches pinned copies of Flowdown and MD4C. The
[reference](REFERENCE.md#verification) lists the extra tools for comparisons.
You don't need them to build or use the renderer.
