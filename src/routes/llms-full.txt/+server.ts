import { DOC_LINKS, pageMarkdown, pageUrl } from '../docs/docsMarkdown'

export const prerender = true

/** The whole documentation as one markdown text, page after page in menu order. */
export function GET() {
  const pages = DOC_LINKS.map(link => `<!-- ${pageUrl(link)} -->\n\n${pageMarkdown(link)}`)
  return new Response(`${pages.join('\n\n---\n\n')}\n`, {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  })
}
