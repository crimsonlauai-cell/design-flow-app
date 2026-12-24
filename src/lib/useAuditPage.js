import { useEffect, useState, useCallback, useRef } from 'react';
import { useStore } from '../store/useStore';
import { can, ACTIONS } from './permissions';

// ---------------------------------------------------------------------------
// Framework hook for every ISO audit page. A page component supplies only:
//   { project, docKey, build }  — build(project, packages, saved) => form object
// and gets back a form + setField + save, with all cross-cutting behaviour
// handled here (framework principles #1–#4):
//   - pre-fill from cache instantly, background-load on first visit
//   - dirty tracking, reported to the store so AuditView can guard page switches
//   - save to <projectId>/audit/<docKey>
//   - beforeunload guard while dirty
//   - editable only for Design Team / Admin
// ---------------------------------------------------------------------------

export function useAuditPage({ project, docKey, build }) {
  const role = useStore((s) => s.role);
  const loadPackages = useStore((s) => s.loadPackages);
  const loadAuditDoc = useStore((s) => s.loadAuditDoc);
  const saveAuditDoc = useStore((s) => s.saveAuditDoc);
  const setAuditDirty = useStore((s) => s.setAuditDirty);
  const setAuditSaveHandler = useStore((s) => s.setAuditSaveHandler);
  const cachedPkgs = useStore((s) => s.projectPackages[project.id]?.packages);

  const editable = can(role, ACTIONS.MANAGE);

  const cacheKey = `${project.id}/audit/${docKey}`;
  const [form, setForm] = useState(() =>
    cachedPkgs !== undefined ? build(project, cachedPkgs || [], useStore.getState().auditDocs[cacheKey] || {}) : null
  );
  const [saving, setSaving] = useState(false);
  const [savedTick, setSavedTick] = useState('');
  const [dirty, setDirty] = useState(false);
  const formRef = useRef(form);
  formRef.current = form;

  // First-visit load (subsequent visits render instantly from cache above).
  useEffect(() => {
    let alive = true;
    (async () => {
      const doc = await loadPackages(project.id);
      const saved = await loadAuditDoc(project.id, docKey);
      if (alive) setForm((prev) => prev || build(project, doc?.packages || [], saved));
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.id, docKey]);

  const setField = useCallback(
    (patch) => {
      setForm((f) => ({ ...f, ...patch }));
      setDirty(true);
      setAuditDirty(true);
    },
    [setAuditDirty]
  );

  const save = useCallback(async () => {
    setSaving(true);
    try {
      await saveAuditDoc(project.id, docKey, formRef.current);
      setDirty(false);
      setAuditDirty(false);
      setSavedTick(new Date().toLocaleTimeString('en-GB'));
      return true;
    } catch (e) {
      window.alert(`Not saved · 未能儲存\n${e?.message || e}`);
      return false; // AuditView stays on this page
    } finally {
      setSaving(false);
    }
  }, [project.id, docKey, saveAuditDoc, setAuditDirty]);

  // Expose save() to AuditView (for "Save & continue"); reset dirty on unmount.
  useEffect(() => {
    setAuditSaveHandler(save);
    return () => {
      setAuditSaveHandler(null);
      setAuditDirty(false);
    };
  }, [save, setAuditSaveHandler, setAuditDirty]);

  // Warn on browser close / refresh while there are unsaved changes.
  useEffect(() => {
    const onBeforeUnload = (e) => {
      if (dirty) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [dirty]);

  return { form, setField, editable, save, saving, savedTick, dirty };
}
