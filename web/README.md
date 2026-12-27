# Live Wasm binding

The Markdown implementation is in [Blood](../lib/). [main.blood](main.blood) translates
its flat checkpoint into a byte window and optional DOM edits. [react.mjs](react.mjs)
owns only the buffers, the React lifecycle, UTF-8 conversion and DOM operations.

For a React app, build with `make live`, serve `build/bloodmark-live.wasm` as
`application/wasm` and use the [React example](../README.md#react-and-webassembly).
Create the component once per module instance. Give each message a stable React key.
The component owns all children of its `div`; do not modify them from outside.
The prop is the complete current text, **not** a delta. A replacement, truncation
or split UTF-16 surrogate pair starts a new parse. The binding uses GFM with raw
HTML disabled. It does not add CSS, syntax highlighting or streaming repairs.

## Byte window

For a non-React consumer that can store HTML, the first three state words are
sufficient. The [ABI test](../test/wasm.mjs) implements this path without a DOM.
For a native Blood application, prefer [LiveRenderer](../lib/live.blood): it takes
only new text and retains the parser state directly.

1. Instantiate the Wasm file without imports. Call `__wasm_call_ctors()` once
   if exported. Read `state_size()` rather than hard-coding a layout.
2. Allocate three non-overlapping buffers in exported `memory` with
   `blood_alloc(byteLength, 16)`. Check for a zero pointer. Zero the state
   buffer and start with empty source, stable HTML and window. Use separate
   buffers per document, even if they share a Wasm instance.
3. Append valid UTF-8 to the source. Call
   `preview(state, src, sourceLength, dst, capacity) >>> 0` using the **whole**
   source length in bytes. Keep the previous window in `dst` between calls.
   If the source changed anywhere other than the end, zero the state and
   discard both pieces of HTML first.
4. A result of `0xffffffff` indicates malformed input. A result larger than
   `capacity` gives the required size. In either case the state and previous
   output are unchanged. For a retry grow the destination, **copy the old
   window into it**, and call again with the same source. Reacquire JS
   memory views after any call that might grow memory, including allocation.
5. On success `dst[0..result]` is the new window, **including** any bytes
   retained in place. Read three little-endian `u32` values at `state`:
   `next` (source restart offset), `committed` (closed HTML bytes in this
   window), `reset` (discard previous stable HTML). If `reset` is set,
   clear stable HTML. The visible result is now stable HTML followed by
   the **entire** window. For the next call, add only the first `committed`
   bytes of the window to stable HTML. Do not shift or clear `dst`.
6. Free each allocation, including replaced buffers, with
   `blood_free(pointer, originalCapacity)`. Never alias inputs, outputs and state.

All offsets count bytes, not JavaScript characters. The remaining state contains
an opaque cursor and renderer-specific DOM commands. Those commands are an
internal optimization; use the matching JS binding and Wasm build together.
A short trailing line can still change block type, a list can become loose,
and a later definition can change an earlier link or footnote. Never treat
the current HTML or the `next` offset as a promise that future input cannot
affect earlier text.
