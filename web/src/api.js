async function request(url, options) {
  const res = await fetch(url, options);
  if (res.status === 204) return null;
  let body = null;
  try {
    body = await res.json();
  } catch {
    // non-JSON body
  }
  if (!res.ok) {
    const err = new Error(body?.error ?? `Request failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return body;
}

const json = (method, data) => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(data),
});

export const api = {
  captureNote: (note) => request('/api/capture', json('POST', { note })),
  captureUrl: (url) => request('/api/capture', json('POST', { url })),
  captureFile(file) {
    const form = new FormData();
    form.append('file', file);
    return request('/api/capture', { method: 'POST', body: form });
  },
  listItems: (limit = 50) => request(`/api/items?limit=${limit}`),
  getItem: (id) => request(`/api/items/${id}`),
  related: (id) => request(`/api/items/${id}/related`),
  retry: (id) => request(`/api/items/${id}/retry`, { method: 'POST' }),
  remove: (id) => request(`/api/items/${id}`, { method: 'DELETE' }),
  search: (q, mode) =>
    request(`/api/search?q=${encodeURIComponent(q)}${mode ? `&mode=${mode}` : ''}`),
  originalUrl: (id) => `/api/items/${id}/original`,
};
