import { ROLES } from '../models/schema';
import { getStorage } from '../services/storage';

// ---------------------------------------------------------------------------
// Who is using this browser.
//
// This is IDENTITY, not authentication. There is no password and nothing is
// verified — a tester types their name and is in. That is deliberate for the
// colleague trial (see the beta plan): real login arrives when the company IT
// department takes the app over, and anything built here would be thrown away.
//
// It matters anyway, because ownership is keyed off the name: you may edit and
// delete your own records and nobody else's. With every tester sharing one
// hardcoded identity — which is what the old mockUsers list gave us — that rule
// is untestable and the record stream cannot say who did what.
//
// The identity lives in localStorage, so a tester keeps it across visits. The
// ROSTER lives in shared storage, so everyone can see who else is testing and
// SCL can see who took part.
// ---------------------------------------------------------------------------

const IDENTITY_KEY = 'designflow.identity';
const ROSTER_KEY = '_roster';

/** Roles a tester may pick for themselves. Admin is deliberately not offered. */
export const SELECTABLE_ROLES = [ROLES.DESIGN, ROLES.REVIEWER, ROLES.MANAGEMENT];

export function readIdentity() {
  try {
    const raw = localStorage.getItem(IDENTITY_KEY);
    if (!raw) return null;
    const id = JSON.parse(raw);
    return id?.name ? { name: id.name, role: id.role || ROLES.DESIGN } : null;
  } catch {
    return null;
  }
}

export function writeIdentity(identity) {
  try {
    localStorage.setItem(IDENTITY_KEY, JSON.stringify(identity));
  } catch {
    // Storage disabled — the session still works, it just will not be remembered.
  }
}

export function clearIdentity() {
  try {
    localStorage.removeItem(IDENTITY_KEY);
  } catch {
    /* nothing to clear */
  }
}

/**
 * Names are the ownership key, so they must match exactly across sessions.
 * Collapse whitespace and cap the length; keep the letters as typed.
 */
export function normaliseName(input) {
  return String(input || '').replace(/\s+/g, ' ').trim().slice(0, 60);
}

export async function loadRoster() {
  try {
    const doc = await getStorage().loadState(ROSTER_KEY);
    return Array.isArray(doc?.users) ? doc.users : [];
  } catch {
    return [];
  }
}

/**
 * Add or update someone in the shared roster. Registration is instant — there
 * is no approval step, by design.
 */
export async function joinRoster(identity) {
  const users = await loadRoster();
  const now = new Date().toISOString();
  const i = users.findIndex((u) => u.name === identity.name);
  const entry = {
    name: identity.name,
    role: identity.role,
    joinedAt: i >= 0 ? users[i].joinedAt : now,
    lastSeen: now,
  };
  const next = i >= 0 ? users.map((u, k) => (k === i ? entry : u)) : [...users, entry];
  try {
    await getStorage().saveState(ROSTER_KEY, { users: next, savedAt: now });
  } catch {
    // A roster write failing must not stop someone testing.
  }
  return next;
}
