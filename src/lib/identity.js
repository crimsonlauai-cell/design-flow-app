const IDENTITY_KEY = 'designflow.identity';

export function readIdentity() {
  try {
    const identity = JSON.parse(sessionStorage.getItem(IDENTITY_KEY) || 'null');
    return identity?.name && identity?.role ? identity : null;
  } catch {
    return null;
  }
}

export function writeIdentity(identity) {
  sessionStorage.setItem(IDENTITY_KEY, JSON.stringify(identity));
}

export function clearIdentity() {
  sessionStorage.removeItem(IDENTITY_KEY);
}
