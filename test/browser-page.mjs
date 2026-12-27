import { htmlRenderer } from '../bench/ui/adapter.mjs'
import { liveComponent } from '../web/react.mjs'
import { checkDOM } from './dom.mjs'

async function load(base64) {
  const bytes = Uint8Array.from(atob(base64), c => c.charCodeAt(0))
  return (await WebAssembly.instantiate(bytes)).instance
}

// An untimed bundle: the benchmark page has no oracle or DOM inspection.
window.checkBloodmark = async ({live, batch, ...options}) => checkDOM({
  ...options,
  Live: liveComponent(await load(live)),
  original: htmlRenderer(await load(batch)),
  idle: () => new Promise(resolve => setTimeout(resolve, 0)),
})
