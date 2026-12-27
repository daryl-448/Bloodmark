// Browser host for the comparison, not a Markdown parser. Instantiate the
// module and allocate scratch outside the component's per-frame path.
import { createElement, useLayoutEffect, useRef } from 'react'

export function htmlRenderer(instance) {
  const e = instance.exports
  e.__wasm_call_ctors?.()
  const encoder = new TextEncoder(), decoder = new TextDecoder('utf-8', {fatal: true})
  const buffer = () => {
    let addr = 0, capacity = 0
    return size => {
      if (size > capacity || !addr) {
        if (addr) e.blood_free(addr, capacity)
        capacity = Math.max(size, capacity * 2, 256)
        addr = e.blood_alloc(capacity, 16) >>> 0
        if (!addr) throw new Error('Wasm allocation failed')
      }
      return {addr, capacity}
    }
  }
  const input = buffer(), output = buffer()
  return text => {
    const src = input(text.length * 3)
    const {written} = encoder.encodeInto(text, new Uint8Array(e.memory.buffer, src.addr, src.capacity))
    let dst = output(written * 2)
    for (;;) {
      const n = e.render(src.addr, written, dst.addr, dst.capacity) >>> 0
      if (n === 0xffffffff) throw new Error('Invalid UTF-8')
      if (n <= dst.capacity) return decoder.decode(new Uint8Array(e.memory.buffer, dst.addr, n))
      dst = output(n)
    }
  }
}

// Every prefix is rendered by Bloodmark as an independent document. Keep
// unchanged complete HTML in the DOM; replace the changing tail. If a late
// reference changes earlier markup, fall back to replacing the entire tree.
export function commit(host, state, html) {
  if (html === state.last) return
  if (html.startsWith(state.last)) {
    state.head = state.last
    state.keep = host.childNodes.length
  } else if (!html.startsWith(state.head)) {
    state.head = ''
    state.keep = 0
  }
  while (host.childNodes.length > state.keep) host.lastChild.remove()
  host.insertAdjacentHTML('beforeend', html.slice(state.head.length))
  state.last = html
}

export function component(render) {
  return function Bloodmark({text}) {
    const root = useRef(null)
    const state = useRef({head: '', last: '', keep: 0})
    useLayoutEffect(() => { commit(root.current, state.current, render(text)) }, [text])
    return createElement('div', {ref: root})
  }
}
