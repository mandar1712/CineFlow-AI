// Thin client for the local CineFlow backend. Every state-changing request sends
// the x-cineflow-client header the server requires.

export class ApiError extends Error {
  constructor(status, code, message, details) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.details = details
  }
}

const OFFLINE_MESSAGE = 'Cannot reach the CineFlow local server. Start it with "npm run dev".'

async function request(method, path, { json, body, headers = {}, keepalive = false } = {}) {
  const init = { method, headers: { ...headers }, keepalive }
  if (method !== 'GET') init.headers['x-cineflow-client'] = '1'
  if (json !== undefined) {
    init.headers['content-type'] = 'application/json'
    init.body = JSON.stringify(json)
  } else if (body !== undefined) {
    init.headers['content-type'] = 'application/octet-stream'
    init.body = body
  }

  let response
  try {
    response = await fetch(`/api${path}`, init)
  } catch {
    throw new ApiError(0, 'OFFLINE', OFFLINE_MESSAGE)
  }

  if (response.status === 204) return null
  const isJson = (response.headers.get('content-type') ?? '').includes('application/json')
  const data = isJson ? await response.json().catch(() => null) : null
  if (!response.ok) {
    // The Vite proxy answers 502/504 when the backend is not running.
    if (!isJson && (response.status === 502 || response.status === 503 || response.status === 504)) {
      throw new ApiError(0, 'OFFLINE', OFFLINE_MESSAGE)
    }
    const error = data?.error
    throw new ApiError(response.status, error?.code ?? 'HTTP_ERROR', error?.message ?? `Request failed (${response.status}).`, error?.details)
  }
  return data
}

export const api = {
  health: (refresh = false) => request('GET', `/health${refresh ? '?refresh=1' : ''}`),
  getPreferences: () => request('GET', '/preferences'),
  savePreferences: (preferences) => request('PUT', '/preferences', { json: { preferences } }),
  listProjects: () => request('GET', '/projects'),
  createProject: (project) => request('POST', '/projects', { json: { project } }),
  saveProject: (project, options) => request('PUT', `/projects/${project.id}`, { json: { project }, ...options }),
  deleteProject: (id) => request('DELETE', `/projects/${id}`),
  duplicateProject: (id) => request('POST', `/projects/${id}/duplicate`),
  uploadMedia: (projectId, kind, file) =>
    request('POST', `/projects/${projectId}/media?kind=${kind}&name=${encodeURIComponent(file.name)}`, { body: file }),
  deleteMedia: (projectId, mediaId) => request('DELETE', `/projects/${projectId}/media/${mediaId}`),
  getPlan: (projectId) => request('GET', `/projects/${projectId}/plan`),
  generatePlan: (projectId, { provider = 'rule-based', consent = false } = {}) => request('POST', `/projects/${projectId}/plan/generate`, { json: { provider, consent } }),
  aiPreview: (projectId) => request('GET', `/projects/${projectId}/plan/ai-preview`),
  savePlan: (projectId, plan) => request('PUT', `/projects/${projectId}/plan`, { json: { plan } }),
  deletePlan: (projectId) => request('DELETE', `/projects/${projectId}/plan`),
  getAnalysis: (projectId) => request('GET', `/projects/${projectId}/analysis`),
  runAnalysis: (projectId, force = false) => request('POST', `/projects/${projectId}/analysis`, { json: { force } }),
  getProject: (projectId) => request('GET', `/projects/${projectId}`),
  startRender: (projectId) => request('POST', `/projects/${projectId}/renders`),
  latestRender: (projectId) => request('GET', `/projects/${projectId}/renders/latest`),
  getRender: (jobId) => request('GET', `/renders/${jobId}`),
  cancelRender: (jobId) => request('DELETE', `/renders/${jobId}`),
  deleteExport: (projectId, exportId) => request('DELETE', `/projects/${projectId}/exports/${exportId}`),
  revealExport: (projectId, exportId) => request('POST', `/projects/${projectId}/exports/${exportId}/reveal`),
  revealProject: (projectId) => request('POST', `/projects/${projectId}/reveal`),
  getPreview: (projectId) => request('GET', `/projects/${projectId}/preview`),
  startPreview: (projectId) => request('POST', `/projects/${projectId}/preview`),
}

/** URL of a photo's server-generated thumbnail. The hash busts the cache when a file is re-linked. */
export function thumbUrl(projectId, photo) {
  return `/api/projects/${projectId}/media/${photo.id}/thumb${photo.hash ? `?v=${photo.hash.slice(0, 12)}` : ''}`
}

/** URL of an original media file (supports range requests, used for audio preview). */
export function mediaFileUrl(projectId, item) {
  return `/api/projects/${projectId}/media/${item.id}/file${item.hash ? `?v=${item.hash.slice(0, 12)}` : ''}`
}

/** URL of a rendered video: plays in the browser, or downloads with `download: true`. */
export function exportFileUrl(projectId, item, { download = false } = {}) {
  return `/api/projects/${projectId}/exports/${item.id}/file${download ? '?download=1' : ''}`
}

/** URL of the draft preview video; the key makes the browser load a new preview after changes. */
export function previewFileUrl(projectId, key) {
  return `/api/projects/${projectId}/preview/file?v=${encodeURIComponent(key)}`
}
