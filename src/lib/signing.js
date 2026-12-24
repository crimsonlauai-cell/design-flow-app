import { ROLES } from '../models/schema';
import { signatoriesFor } from './signatories';

// ---------------------------------------------------------------------------
// Signing an ISO audit document (SCL, 2026-12-25).
//
// Three slots per document: Prepared, Checked (or Reviewed), Approved. A printed
// name is NOT a signature — the names fill themselves in. A signature is a
// separate entry saying who pressed Sign, and when.
//
// Each signature carries a FINGERPRINT of the content it was given for, and
// counts only while the content still matches. So an edit voids it no matter
// which screen made the edit, and nothing has to remember to clear it.
// ---------------------------------------------------------------------------

export const SLOTS = ['prepared', 'checked', 'approved'];

export const SLOT_LABELS = {
  prepared: 'Prepared By',
  checked: 'Checked / Reviewed By',
  approved: 'Approved By',
};

/**
 * WHO MAY SIGN WHAT — the only place that decides it.
 *
 * Until UAT there is no real login, so this goes by role. The people themselves
 * are already resolved per project by signatoriesFor(): Design In-charge from
 * the project data, Design Manager by title, Director by company. When real
 * accounts arrive, compare the account with that person HERE and nothing else
 * has to change.
 */
const ROLES_FOR_SLOT = {
  prepared: [ROLES.DESIGN],
  checked: [ROLES.DESIGN, ROLES.MANAGEMENT],
  approved: [ROLES.MANAGEMENT],
};

// eslint-disable-next-line no-unused-vars
export function canSign(slot, { role, name, project }) {
  return role === ROLES.ADMIN || (ROLES_FOR_SLOT[slot] || []).includes(role);
}

/** The person each slot belongs to on this project. */
export function expectedSigners(project) {
  const s = signatoriesFor(project);
  return { prepared: s.preparedBy, checked: s.checkedBy, approved: s.approvedBy };
}

const plain = (s) => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
export const samePerson = (a, b) => !!plain(a) && plain(a) === plain(b);

/** Short stable hash (FNV-1a) — detects a change, it is not a security seal. */
export function fingerprint(value) {
  const text = JSON.stringify(value);
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return `${(h >>> 0).toString(16)}-${text.length}`;
}

/** 'signed' | 'void' (the content changed since) | 'open' */
export function slotState(signatures, slot, fp) {
  const sig = signatures?.[slot];
  if (!sig) return 'open';
  return sig.fp === fp ? 'signed' : 'void';
}

export const slotStates = (signatures, fp) =>
  Object.fromEntries(SLOTS.map((s) => [s, slotState(signatures, s, fp)]));

/** Does any signature still stand on this content? */
export const hasLiveSignature = (signatures, fp) => SLOTS.some((s) => slotState(signatures, s, fp) === 'signed');

export const makeSignature = ({ by, role, expected, fp }) => ({
  by,
  role,
  at: new Date().toISOString(),
  // Named only when someone signed for another person.
  ...(expected && !samePerson(by, expected) ? { onBehalfOf: expected } : {}),
  fp,
});

/** One line of the document's signature log: kept even when a signature goes. */
export const logEntry = ({ action, target, slot, by, role, signature }) => ({
  action, // 'sign' | 'withdraw'
  target,
  slot,
  by,
  role,
  at: new Date().toISOString(),
  ...(signature ? { signature } : {}),
});

export const VOID_WARNING =
  'This document is signed. Saving the change voids its signatures, and all three people must sign again.\n\n此文件已簽署。儲存改動後，原有簽署會失效，三位簽署人須重新簽署。';
