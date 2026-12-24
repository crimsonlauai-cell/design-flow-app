// ---------------------------------------------------------------------------
// The site password, from the browser's side. The API does the checking
// (server/src/access.js) and holds the session in an HttpOnly cookie that no
// script here can read, so all this file can do is ask, sign in and sign out.
//
// When a request comes back "login_required" the session has ended. AccessGate is
// told, asks for the password on top of the page, and the request WAITS and then
// goes out again (loginAgain). So a save caught by the expiry finishes, and a
// load is never mistaken for "nothing there".
// ---------------------------------------------------------------------------

const SESSION_URL = '/designapi/session';
const listeners = new Set();

/** @returns {() => void} unsubscribe */
export function onLoginRequired(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

let waiting = null; // { promise, resolve } while a password is being asked for

export const isLoginRequired = (status, body) => status === 401 && body?.code === 'login_required';

/** Ask for the password; resolves once it has been given. All callers share one prompt. */
export function loginAgain() {
  if (!waiting) {
    waiting = {};
    waiting.promise = new Promise((resolve) => {
      waiting.resolve = resolve;
    });
  }
  listeners.forEach((fn) => fn());
  return waiting.promise;
}

async function call(method, body) {
  const res = await fetch(SESSION_URL, {
    method,
    ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(15_000),
  });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}

/** @returns {Promise<boolean>} true when signed in; throws when the API does not answer. */
export async function checkSession() {
  const { status, data } = await call('GET');
  if (status !== 200 || typeof data.open !== 'boolean') throw new Error(`The API did not answer (HTTP ${status})`);
  return data.open;
}

/** @returns {Promise<{ok: true} | {ok: false, reason: 'wrong' | 'locked' | 'down', minutes?: number}>} */
export async function login(password) {
  try {
    const { status, data } = await call('POST', { password });
    if (status === 200 && data.open) {
      waiting?.resolve();
      waiting = null;
      return { ok: true };
    }
    if (data.code === 'wrong_password') return { ok: false, reason: 'wrong' };
    if (data.code === 'locked') return { ok: false, reason: 'locked', minutes: data.minutes };
  } catch {
    /* no answer: reported as down */
  }
  return { ok: false, reason: 'down' };
}

export async function logout() {
  const { status } = await call('DELETE');
  if (status !== 200) throw new Error(`Could not sign out (HTTP ${status})`);
}
