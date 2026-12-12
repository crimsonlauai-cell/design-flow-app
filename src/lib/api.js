const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');
const API_PREFIX = '/designapi';
const SESSION_KEY = 'designflow.auth';

export async function apiRequest(path, options = {}) {
  const token = readToken();
  const response = await fetch(`${API_BASE}${API_PREFIX}${path}`, {
    ...options,
    headers: {
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(body.error || `Request failed (${response.status}).`);
    error.status = response.status;
    throw error;
  }
  return body;
}

export async function login(username, password) {
  return apiRequest('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username, password }),
  });
}

export function readToken() {
  try {
    return JSON.parse(sessionStorage.getItem(SESSION_KEY) || 'null')?.token || '';
  } catch {
    return '';
  }
}

export function writeToken(token) {
  sessionStorage.setItem(SESSION_KEY, JSON.stringify({ token }));
}

export function clearToken() {
  sessionStorage.removeItem(SESSION_KEY);
}

/** Full URL of an API route, for callers that need more than JSON (file bytes). */
export function apiUrl(path) {
  return `${API_BASE}${API_PREFIX}${path}`;
}

/** The current sign-in as request headers. The one place that changes when sign-in moves to Microsoft 365. */
export function authHeaders() {
  const token = readToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}
