/**
 * The docs as plain markdown, for llms.txt and llms-full.txt: every page in
 * menu order, with links made absolute so the text stands alone.
 */
import { SIDEBAR, type SidebarLink } from './sidebarConfig'

export const SITE = 'https://gazeplotter.com'

const sources = import.meta.glob<string>('/docs/**/*.md', { query: '?raw', import: 'default', eager: true })

/** Every page of the menu, in its order. */
export const DOC_LINKS: readonly SidebarLink[] = SIDEBAR.flatMap(item => ('links' in item ? item.links : [item]))

/** The page's address with its trailing slash, as the site serves it. */
export function pageUrl(link: SidebarLink): string {
  return `${SITE}${link.href.replace(/\/?$/, '/')}`
}

/** The page's markdown, its links absolute: `/docs/...` to the site, `#anchor` to the page; `&lt;`, which Svelte needs in text, as `<`. */
export function pageMarkdown(link: SidebarLink): string {
  const slug = link.href.replace(/^\/docs\/?/, '')
  const source = sources[`/docs/${slug || 'index'}.md`] ?? sources[`/docs/${slug}/index.md`]
  if (source === undefined) throw new Error(`No markdown for ${link.href}`)
  const url = pageUrl(link)
  return source.replace(/\]\(\//g, `](${SITE}/`).replace(/\]\(#/g, `](${url}#`).replace(/&lt;/g, '<').trim()
}
