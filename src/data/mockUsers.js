import { ROLES } from '../models/schema';

// ---------------------------------------------------------------------------
// Mock identities for the top-right switcher. Until CMP provides real login,
// this stands in for "who is signed in" — each option is a PERSON with their
// role, so switching changes BOTH currentUser (drives ownership: you can only
// edit/delete your own records) AND role (drives what actions are allowed).
//
// For testing, SCL wants the same person suffixed per role (_D / _In / _M) so
// he can flip roles while it stays visibly "him", plus a nameless System Admin.
// ---------------------------------------------------------------------------

export const mockUsers = [
  { name: 'Lau Shing Chi (Crimson)_D', role: ROLES.DESIGN },
  { name: 'Lau Shing Chi (Crimson)_In', role: ROLES.REVIEWER },
  { name: 'Lau Shing Chi (Crimson)_M', role: ROLES.MANAGEMENT },
  { name: 'System Admin', role: ROLES.ADMIN },
];
