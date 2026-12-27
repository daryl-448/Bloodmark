// Host bindings only. Markdown parsing, retention boundaries and all
// invalidation decisions live in the Blood module.
import { Component, createElement, createRef } from 'react'

// The word layout and operation tags are defined in main.blood.
const REPLACE = 0, TEXT = 1, SPLICE = 2, KEEP = 3
const EDIT_CHILDREN = 4, CODE_TEXT = 5, SUFFIX = 6, BEFORE_NOTES = 7, ESCAPED_TEXT = 8
const EDITS = 12, EDIT_WORDS = 4
const SET_HTML = 1, APPEND_TEXT = 2

function buffer(api) {
  let addr = 0, size = 0
  return {
    reserve(need, preserve = 0) {
      if (addr && size >= need) return addr
      const capacity = Math.max(need, size * 2, 256)
      if (capacity > 0xffffffff) throw new RangeError('Bloodmark buffer exceeds Wasm32')
      const next = api.blood_alloc(capacity, 16) >>> 0
      if (!next) throw new Error('Bloodmark allocation failed')
      if (preserve) new Uint8Array(api.memory.buffer).copyWithin(next, addr, addr + preserve)
      if (addr) api.blood_free(addr, size)
      addr = next
      size = capacity
      return addr
    },
    get size() { return size },
    free() {
      if (addr) api.blood_free(addr, size)
      addr = size = 0
    },
  }
}

function attach(api, host) {
  const encoder = new TextEncoder()
  const decoder = new TextDecoder('utf-8', {fatal: true, ignoreBOM: true})
  const input = buffer(api), output = buffer(api)
  const bytes = api.state_size()
  const state = api.blood_alloc(bytes, 16) >>> 0
  if (!state) throw new Error('Bloodmark state allocation failed')
  let words = new Uint32Array(api.memory.buffer, state, bytes / 4)
  words.fill(0)
  let previous = '', length = 0, edge = null, pending = null, fragment
  // Keep the HTML fragment's context, including table rows.
  function append(parent, view) {
    fragment ??= host.ownerDocument.createElement('template')
    fragment.innerHTML = decoder.decode(view)
    parent.appendChild(fragment.content)
  }
  function patch(memory, action, src, dst) {
    const at = words[4], count = words[5], trim = words[6], depth = words[8]
    let element = host
    for (let i = 0; i < depth && element; i++) element = element.lastElementChild
    if (!element) return false

    if (action === TEXT || action === CODE_TEXT || action === ESCAPED_TEXT) {
      const leaf = element.lastChild
      if (leaf?.nodeType !== 3) return false
      const base = action === CODE_TEXT ? src : dst
      let value = decoder.decode(new Uint8Array(memory, base + at, count))
      if (action === ESCAPED_TEXT) {
        fragment ??= host.ownerDocument.createElement('template')
        fragment.innerHTML = value
        value = fragment.content.textContent
      }
      if (trim) leaf.insertData(leaf.length - trim, value)
      else leaf.appendData(value)
      return true
    }
    if (action === EDIT_CHILDREN) {
      for (let i = EDITS; i < EDITS + trim * EDIT_WORDS; i += EDIT_WORDS) {
        const target = words[i] ? element.children[words[i] - 1] : element
        const value = decoder.decode(new Uint8Array(memory, dst + at + words[i + 1], words[i + 2]))
        const kind = words[i + 3]
        if (kind === APPEND_TEXT) {
          if (target.lastChild?.nodeType === 3) target.lastChild.appendData(value)
          else target.append(value)
        } else if (kind === SET_HTML) target.innerHTML = value
        else target.textContent = value
      }
      const extra = words[9]
      if (extra) append(element.parentNode, new Uint8Array(memory, dst + at + count, extra))
      return true
    }
    if (action === SPLICE) {
      if (element.childNodes.length < trim) return false
      for (let i = 0; i < trim; i++) element.lastChild.remove()
      if (count) append(element, new Uint8Array(memory, dst + at, count))
      return true
    }
    if (action !== SUFFIX && action !== BEFORE_NOTES) return false

    const notes = action === BEFORE_NOTES ? element.lastElementChild : null
    let anchor = notes ? notes.previousElementSibling : element.lastElementChild
    for (let i = 0; i < trim && anchor; i++) anchor = anchor.previousElementSibling
    if (!anchor) return false
    if (notes) {
      while (notes.previousSibling !== anchor) notes.previousSibling.remove()
      const length = words[EDITS + 2]
      if (length) {
        const p = notes.lastElementChild.lastElementChild.lastElementChild
        p.insertAdjacentHTML('beforeend', decoder.decode(new Uint8Array(memory, dst + words[EDITS + 1], length)))
      }
    } else {
      while (element.lastChild !== anchor) element.lastChild.remove()
    }
    if (count) {
      const html = decoder.decode(new Uint8Array(memory, dst + at, count))
      if (notes) notes.insertAdjacentHTML('beforebegin', html)
      else element.insertAdjacentHTML('beforeend', html)
    }
    return true
  }
  return {
    update(text) {
      // A split surrogate pair replaces the previously encoded U+FFFD.
      const last = previous.charCodeAt(previous.length - 1)
      if (text.slice(0, previous.length) !== previous || (last >= 0xd800 && last <= 0xdbff)) {
        previous = ''
        length = 0
        new Uint32Array(api.memory.buffer, state, bytes / 4).fill(0)
      }
      const added = text.slice(previous.length)
      const src = input.reserve(length + 3 * added.length, length)
      length += encoder.encodeInto(added, new Uint8Array(api.memory.buffer, src + length, input.size - length)).written
      let dst = output.reserve(512)
      for (;;) {
        const n = api.preview(state, src, length, dst, output.size) >>> 0
        if (n === 0xffffffff) throw new Error('Invalid Bloodmark source')
        if (n > output.size) {
          dst = output.reserve(n, output.size)
          continue
        }
        const memory = api.memory.buffer
        if (memory !== words.buffer) words = new Uint32Array(memory, state, bytes / 4)
        const committed = words[1], reset = words[2], action = words[3]
        const tentative = words[10], reuse = words[11]
        const patched = action === KEEP || (action !== REPLACE && patch(memory, action, src, dst))
        const split = committed || tentative
        const advance = split > reuse
        if (!patched) {
          if (reset) edge = null
          const anchor = reuse ? pending : edge
          while (host.lastChild !== anchor) host.lastChild.remove()
          if (advance) host.insertAdjacentHTML('beforeend', decoder.decode(new Uint8Array(memory, dst, split)))
        }
        if (committed) edge = reuse ? pending : host.lastChild
        if (!tentative) pending = null
        else if (advance) pending = host.lastChild
        if ((!patched || advance) && n > split) {
          host.insertAdjacentHTML('beforeend', decoder.decode(new Uint8Array(memory, dst + split, n - split)))
        }
        previous = text
        return
      }
    },
    dispose() {
      input.free()
      output.free()
      api.blood_free(state, bytes)
    },
  }
}

export function liveComponent(instance) {
  const api = instance.exports
  api.__wasm_call_ctors?.()
  return class Bloodmark extends Component {
    root = createRef()
    node = createElement('div', {ref: this.root})
    componentDidMount() {
      this.stream = attach(api, this.root.current)
      this.stream.update(this.props.text)
    }
    shouldComponentUpdate(next) {
      return next.text !== this.props.text
    }
    componentDidUpdate() {
      this.stream.update(this.props.text)
    }
    componentWillUnmount() {
      this.stream.dispose()
    }
    render() {
      return this.node
    }
  }
}
