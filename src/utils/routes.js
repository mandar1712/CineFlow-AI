// Minimal hash-route parsing. Hash routing works from any static host and from
// a future desktop wrapper without server-side rewrite rules.

export const ROUTES = {
  dashboard: '/',
  newProject: '/new',
  projects: '/projects',
  templates: '/templates',
  settings: '/settings',
}

export function projectPath(projectId, step) {
  const base = `/projects/${encodeURIComponent(projectId)}`
  return step ? `${base}/${step}` : base
}

/** Splits a location hash such as "#/new?template=x" into a path and query object. */
export function splitHash(hash) {
  const raw = String(hash ?? '').replace(/^#/, '') || '/'
  const [pathPart, queryPart = ''] = raw.split('?')
  const path = `/${pathPart.replace(/^\/+|\/+$/g, '')}`
  const query = Object.fromEntries(new URLSearchParams(queryPart))
  return { path, query }
}

export function matchRoute(path) {
  const segments = path.split('/').filter(Boolean).map((segment) => {
    try {
      return decodeURIComponent(segment)
    } catch {
      return segment
    }
  })

  if (segments.length === 0) return { name: 'dashboard', params: {} }
  const [first, second, third] = segments

  if (first === 'new' && segments.length === 1) return { name: 'newProject', params: {} }
  if (first === 'templates' && segments.length === 1) return { name: 'templates', params: {} }
  if (first === 'settings' && segments.length === 1) return { name: 'settings', params: {} }
  if (first === 'projects') {
    if (segments.length === 1) return { name: 'projects', params: {} }
    if (segments.length === 2) return { name: 'project', params: { projectId: second, step: null } }
    if (segments.length === 3) {
      const step = Number(third)
      if (Number.isInteger(step) && step >= 1 && step <= 10) {
        return { name: 'project', params: { projectId: second, step } }
      }
    }
  }
  return { name: 'notFound', params: {} }
}
