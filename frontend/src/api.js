const API_BASE = '/api'

async function request(path, options = {}) {
  const url = `${API_BASE}${path}`
  const headers = options.body instanceof FormData
    ? { ...options.headers }
    : { 'Content-Type': 'application/json', ...options.headers }
  const response = await fetch(url, {
    headers,
    ...options,
  })

  if (!response.ok) {
    let message = `HTTP ${response.status}: ${response.statusText}`
    try {
      const data = await response.json()
      const detail = data?.detail || data?.error || data?.message
      if (typeof detail === 'string') {
        message = detail
      } else if (detail) {
        message = JSON.stringify(detail)
      }
    } catch {
      try {
        const text = await response.text()
        if (text) message = text
      } catch {
        // Keep the generic HTTP status message.
      }
    }
    const error = new Error(message)
    error.status = response.status
    throw error
  }

  return response.json()
}

export async function apiGet(path) {
  return request(path, { method: 'GET' })
}

export async function apiPost(path, body) {
  return request(path, {
    method: 'POST',
    body: JSON.stringify(body),
  })
}

export async function apiPut(path, body) {
  return request(path, {
    method: 'PUT',
    body: JSON.stringify(body),
  })
}

export async function apiDelete(path) {
  return request(path, { method: 'DELETE' })
}

export async function apiUpload(path, formData) {
  return request(path, {
    method: 'POST',
    headers: {},
    body: formData,
  })
}
