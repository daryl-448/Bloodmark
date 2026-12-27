// The pinned browser-page.tsx imports this two-entry registry instead of
// downloading the six other renderers in Flowdown's full browser suite.
import { createElement } from 'react'
import { Markdown } from '@localix-ai/flowdown'
import { liveComponent } from '../../web/react.mjs'

export const RENDERERS = [{
  name: 'flowdown',
  Render: ({text, streaming}) => createElement(Markdown, {streaming}, text),
}]
if (window.bloodmark) RENDERERS.push({name: 'bloodmark', Render: liveComponent(window.bloodmark)})
