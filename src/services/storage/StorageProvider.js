// ---------------------------------------------------------------------------
// StorageProvider — the abstraction boundary between the app and any document
// store. Today it is backed by Google Drive (via GAS). Tomorrow it will be the
// company DMS. UI/domain code MUST depend only on this interface, never on
// Drive or GAS specifics.
// ---------------------------------------------------------------------------

export class StorageProvider {
  /** Human-readable mode name, e.g. "Google Drive" or "Local". */
  get name() {
    return 'AbstractStorageProvider';
  }

  /** Whether this provider talks to a real remote backend (vs local fallback). */
  get isRemote() {
    return false;
  }

  /**
   * Upload a document.
   * @param {Object} p
   * @param {string} p.base64        Base64 file content (no data: prefix).
   * @param {string} p.fileName      Final file name (already conventionally named).
   * @param {string} p.mimeType
   * @param {string[]} p.folderPath  Ordered folder segments under the root,
   *                                 e.g. [projectNo, package, subType, 'Stage1_Design', 'Report'].
   * @returns {Promise<{ fileUrl: string, fileId?: string }>}
   */
  async uploadDocument(p) { // eslint-disable-line no-unused-vars
    throw new Error('uploadDocument() not implemented');
  }

  /**
   * Fetch a document's bytes for download.
   * @param {string} ref  A provider-specific reference (url or id).
   * @returns {Promise<{ base64: string, fileName: string, mimeType: string }>}
   */
  async fetchDocument(ref) { // eslint-disable-line no-unused-vars
    throw new Error('fetchDocument() not implemented');
  }

  /**
   * Delete a document for good. A document that is already gone is not an error.
   * @param {string} ref  The fileUrl uploadDocument returned.
   */
  /**
   * A shareable public link to a stored document, or null when this storage
   * has no such thing (browser-only local mode).
   * @returns {Promise<string|null>}
   */
  async shareLink(ref, by) { // eslint-disable-line no-unused-vars
    return null;
  }

  async deleteDocument(ref) { // eslint-disable-line no-unused-vars
    throw new Error('deleteDocument() not implemented');
  }

  /** Delete a state document for good. */
  async deleteState(key) { // eslint-disable-line no-unused-vars
    throw new Error('deleteState() not implemented');
  }

  /**
   * Persist a structured state document (keyed record stream) for an entity.
   * @param {string} key         Entity key, e.g. `${projectId}/${packageId}/${submissionId}`.
   * @param {Object} stateData
   */
  async saveState(key, stateData) { // eslint-disable-line no-unused-vars
    throw new Error('saveState() not implemented');
  }

  /**
   * Load a previously saved state document.
   * @param {string} key
   * @returns {Promise<Object|null>}
   */
  async loadState(key) { // eslint-disable-line no-unused-vars
    throw new Error('loadState() not implemented');
  }
}
