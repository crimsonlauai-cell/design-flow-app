import { useState } from 'react';
import { Check, Download, Eye, Link2, Loader2, AlertTriangle } from 'lucide-react';
import clsx from 'clsx';
import { useStore } from '../store/useStore';
import { can, ACTIONS } from '../lib/permissions';
import { canPreview, downloadDocument, openDocument } from '../lib/upload';
import { getStorage, isLocalMode } from '../services/storage';

// ---------------------------------------------------------------------------
// The buttons every stored file gets, in one place so they read the same
// everywhere (SCL, 2026-12-21): 👁 open in a new tab (PDF), 🔗 copy a public
// Nextcloud link, ⬇ download.
//
// 🔗 shows for the Design Team and Admin only, and never in browser-only
// local mode, which has no Nextcloud to share from. The link is read-only,
// has no password and no expiry, and is the same link every time for the
// same file (server: POST /designapi/files/share).
// ---------------------------------------------------------------------------

const btn = 'rounded-lg p-1.5 text-slate-500 transition hover:bg-brand-light hover:text-brand';

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // No clipboard permission (or not a secure page): show the link to copy by hand.
    window.prompt('Copy this link · 複製此連結', text);
    return false;
  }
}

/** 🔗 Copy a public share link for one stored file. Renders nothing for roles that may not share. */
export function ShareLinkButton({ fileUrl, displayName, small = false, className }) {
  const role = useStore((s) => s.role);
  const currentUser = useStore((s) => s.currentUser);
  const [state, setState] = useState('idle'); // idle | busy | copied | error
  const [error, setError] = useState('');

  if (!fileUrl || isLocalMode() || !can(role, ACTIONS.SHARE)) return null;

  const copy = async (e) => {
    e.stopPropagation();
    setState('busy');
    setError('');
    try {
      const url = await getStorage().shareLink(fileUrl, { name: currentUser, role, title: displayName });
      if (!url) throw new Error('Sharing is not available here');
      await copyText(url);
      setState('copied');
      setTimeout(() => setState('idle'), 2000);
    } catch (err) {
      setError(err.message || 'Could not make a share link');
      setState('error');
      setTimeout(() => setState('idle'), 4000);
    }
  };

  const Icon = state === 'busy' ? Loader2 : state === 'copied' ? Check : state === 'error' ? AlertTriangle : Link2;
  const size = small ? 'h-3 w-3' : 'h-4 w-4';
  const title =
    state === 'copied'
      ? 'Link copied · 已複製連結'
      : state === 'error'
        ? error
        : 'Copy share link · 複製分享連結';

  return (
    <button
      onClick={copy}
      disabled={state === 'busy'}
      title={title}
      aria-label="Copy share link"
      className={clsx(
        small ? 'no-print rounded p-0.5 text-slate-400 transition hover:text-brand' : `no-print ${btn}`,
        state === 'copied' && '!text-status-green',
        state === 'error' && '!text-status-red',
        className
      )}
    >
      <Icon className={clsx(size, state === 'busy' && 'animate-spin')} />
    </button>
  );
}

/** 👁 Open a stored PDF in a new tab. Renders nothing for files a tab cannot show. */
export function OpenFileButton({ fileUrl, fileName, small = false }) {
  if (!fileUrl || !canPreview(fileName)) return null;
  return (
    <button
      onClick={(e) => {
        e.stopPropagation();
        openDocument(fileUrl, fileName);
      }}
      title="Open in a new tab · 線上開啟"
      aria-label="Open in a new tab"
      className={small ? 'no-print rounded p-0.5 text-slate-400 transition hover:text-brand' : btn}
    >
      <Eye className={small ? 'h-3 w-3' : 'h-4 w-4'} />
    </button>
  );
}

/**
 * 👁 🔗 ⬇ for one stored file. `saveAs` names the download (an email
 * attachment goes back out under its sender's name).
 */
export default function FileActions({ fileUrl, fileName, saveAs, small = false, download = true }) {
  if (!fileUrl) return null;
  return (
    <span className="inline-flex shrink-0 items-center gap-0.5">
      <OpenFileButton fileUrl={fileUrl} fileName={fileName} small={small} />
      <ShareLinkButton fileUrl={fileUrl} displayName={saveAs || fileName} small={small} />
      {download && (
        <button
          onClick={(e) => {
            e.stopPropagation();
            downloadDocument(fileUrl, fileName, { saveAs });
          }}
          title="Download · 下載"
          aria-label="Download"
          className={small ? 'no-print rounded p-0.5 text-slate-400 transition hover:text-brand' : btn}
        >
          <Download className={small ? 'h-3 w-3' : 'h-4 w-4'} />
        </button>
      )}
    </span>
  );
}
