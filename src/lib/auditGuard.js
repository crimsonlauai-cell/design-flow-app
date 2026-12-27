import { useEffect } from 'react';
import { useStore } from '../store/useStore';

// ---------------------------------------------------------------------------
// Unsaved work on an ISO audit page. Every way off the page goes through
// leaveAudit(): the document and sheet tabs, a checklist's submission tabs, and
// any link in the header or breadcrumb. The active page reports its dirty flag
// and its save() to the store.
// ---------------------------------------------------------------------------

/** Run `go` once nothing would be lost: save, discard, or stay. */
export async function leaveAudit(go) {
  const { auditDirty, auditSaveHandler, setAuditDirty, confirm } = useStore.getState();
  if (!auditDirty) return go();
  const r = await confirm({
    title: 'Unsaved changes',
    message: 'This page has unsaved changes. Save them before leaving?\n\n此頁有未儲存的改動，離開前是否儲存？',
    confirmLabel: 'Save & continue',
    thirdLabel: 'Discard',
  });
  if (r === true) {
    // false = not saved (it failed, or the user kept the signatures): stay.
    if (auditSaveHandler && (await auditSaveHandler()) === false) return undefined;
    return go();
  }
  if (r === 'third') {
    setAuditDirty(false);
    return go();
  }
  return undefined; // Cancel: stay put
}

/** Mounted once by AuditView: links out, and closing or reloading the tab. */
export function useAuditLeaveGuard() {
  useEffect(() => {
    const dirty = () => useStore.getState().auditDirty;
    const onClick = (e) => {
      const href = e.target.closest?.('a[href^="#/"]')?.getAttribute('href');
      if (!href || !dirty() || e.button || e.ctrlKey || e.metaKey || e.shiftKey) return;
      e.preventDefault();
      e.stopPropagation();
      leaveAudit(() => {
        window.location.hash = href;
      });
    };
    const onBeforeUnload = (e) => {
      if (!dirty()) return;
      e.preventDefault();
      e.returnValue = '';
    };
    document.addEventListener('click', onClick, true);
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      document.removeEventListener('click', onClick, true);
      window.removeEventListener('beforeunload', onBeforeUnload);
      // Nothing is left to save once the page is gone.
      const s = useStore.getState();
      s.setAuditDirty(false);
      s.setAuditSaveHandler(null);
    };
  }, []);
}
