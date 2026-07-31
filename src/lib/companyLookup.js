// ---------------------------------------------------------------------------
// Maps a generic role label ("Client" / "Consultant" / "Main Contractor") to
// the actual company name on file for a project. The user still picks the
// generic role from a dropdown — this only resolves it to a real name for
// display, so the same UI works before and after CMP integration.
// ---------------------------------------------------------------------------

const FIELD_BY_LABEL = {
  Client: 'client',
  Consultant: 'consultant',
  'Main Contractor': 'mainContractor',
};

/**
 * @param {Object} project
 * @param {string} label  e.g. 'Client', 'Consultant', 'Main Contractor'
 * @returns {string|null} the company name, or null if the label isn't one of
 *   the three roles, or the project has no value on file for it.
 */
export function companyNameFor(project, label) {
  const field = FIELD_BY_LABEL[label];
  if (!field) return null;
  const value = project?.[field];
  return value ? value.trim() || null : null;
}
