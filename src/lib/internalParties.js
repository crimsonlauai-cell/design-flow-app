// ---------------------------------------------------------------------------
// Who counts as "us" when reading an email. A mail forwarded by a colleague
// must not be logged as received from Kin Wing — the real sender is the outside
// party further down the chain.
//
// Add a domain here when a group company's mail is mistaken for an outside
// party. Do not guess domains: a wrong entry hides a real consultant.
// ---------------------------------------------------------------------------

/**
 * Mail domains of CKW group companies, with the name shown for each (used when
 * a colleague forwarded the mail). Sub-domains match too (hk.kinwing.com.hk).
 */
export const INTERNAL_DOMAIN_NAMES = {
  'kinwing.com.hk': 'Kin Wing',
  'lab-tech.com.hk': 'Labtech',
  'kwproject.com.hk': 'KW Project',
  'driltech.com.hk': 'Driltech',
};
export const INTERNAL_MAIL_DOMAINS = Object.keys(INTERNAL_DOMAIN_NAMES);

/** Group names that mark a signature as internal when the domain alone does not. */
export const INTERNAL_COMPANY_NAMES = ['Kin Wing', 'Labtech', 'Lab-Tech', 'KW Project', 'Driltech', 'Everest', 'CKW'];

/** The domain part of an address, lower-cased; '' when there is none. */
export function domainOf(address) {
  const m = String(address || '').trim().toLowerCase().match(/@([^@\s>]+)$/);
  return m ? m[1] : '';
}

/** True when the address belongs to a group company. */
export function isInternalAddress(address) {
  const d = domainOf(address);
  if (!d) return false;
  return INTERNAL_MAIL_DOMAINS.some((x) => d === x || d.endsWith(`.${x}`));
}

/** "Kin Wing" for a kinwing.com.hk address; '' for anyone outside the group. */
export function internalCompanyOf(address) {
  const d = domainOf(address);
  const hit = INTERNAL_MAIL_DOMAINS.find((x) => d === x || d.endsWith(`.${x}`));
  return hit ? INTERNAL_DOMAIN_NAMES[hit] : '';
}

/** True when a company name read off a signature is one of ours. */
export function isInternalCompany(name) {
  const n = String(name || '').toLowerCase();
  if (!n) return false;
  return INTERNAL_COMPANY_NAMES.some((x) => n.includes(x.toLowerCase()));
}
