import type { SidebarItem, SidebarLink } from './sidebarConfig'

export interface DocBreadcrumb {
  name: string
  href: string
}

export function normalizeDocPath(path: string): string {
  const normalizedPath = path.replace(/\/+$/, '')
  return normalizedPath || '/'
}

export function isMatchingDocPath(href: string, pathname: string): boolean {
  return normalizeDocPath(href) === normalizeDocPath(pathname)
}

/**
 * Docs, then the menu section the page is in (linked to its first page), then
 * the page: the trail follows the menu, not the folders of the address.
 */
export function buildDocBreadcrumbs(
  pathname: string,
  sections: readonly SidebarItem[]
): DocBreadcrumb[] {
  const breadcrumbs: DocBreadcrumb[] = [
    { name: 'GazePlotter', href: '/' },
    { name: 'Docs', href: '/docs' },
  ]
  for (const item of sections) {
    if (!('links' in item)) continue
    const link = item.links.find(l => isMatchingDocPath(l.href, pathname))
    if (!link) continue
    const first = item.links[0]
    breadcrumbs.push({ name: item.title, href: first.href })
    if (link !== first) breadcrumbs.push({ name: link.name, href: link.href })
    return breadcrumbs
  }
  const top = sections.find(item => !('links' in item) && isMatchingDocPath(item.href, pathname))
  if (top && 'href' in top && normalizeDocPath(top.href) !== '/docs') breadcrumbs.push({ name: top.name, href: top.href })
  return breadcrumbs
}

export function getPrevNextLinks(
  pathname: string,
  links: readonly SidebarLink[]
): { prev: SidebarLink | null; next: SidebarLink | null } {
  const currentIndex = links.findIndex(link => isMatchingDocPath(link.href, pathname))

  return {
    prev: currentIndex > 0 ? links[currentIndex - 1] : null,
    next:
      currentIndex >= 0 && currentIndex < links.length - 1
        ? links[currentIndex + 1]
        : null,
  }
}
