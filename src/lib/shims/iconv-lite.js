// ---------------------------------------------------------------------------
// Browser stand-in for the `iconv-lite` package, used only by
// @kenjiuno/msgreader (the Outlook .msg parser). The real package needs Node's
// Buffer, which Vite does not provide, and the page failed to load at all with
// it. msgreader only ever calls decode() and encode(), so the browser's own
// TextDecoder covers it. Wired in through resolve.alias in vite.config.js.
// ---------------------------------------------------------------------------

function webName(encoding) {
  const e = String(encoding || 'utf-8').toLowerCase().replace(/[^a-z0-9]/g, '');
  if (e === 'utf16le' || e === 'ucs2' || e === 'utf16') return 'utf-16le';
  if (e === 'utf8') return 'utf-8';
  if (e === 'latin1' || e === 'binary' || e === 'ascii' || e === 'iso88591') return 'windows-1252';
  const cp = e.match(/^(?:cp|windows)(\d+)$/);
  if (cp) return cp[1] === '65001' ? 'utf-8' : cp[1] === '1200' ? 'utf-16le' : `windows-${cp[1]}`;
  return encoding;
}

export function decode(bytes, encoding) {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
  try {
    return new TextDecoder(webName(encoding)).decode(view);
  } catch {
    // An encoding the browser does not know (e.g. 'cp936' spelt oddly): Big5
    // and GBK are both covered by name, so falling back to Windows-1252 only
    // ever garbles accents, never loses the message.
    return new TextDecoder('windows-1252').decode(view);
  }
}

export function encode(text, encoding) {
  const s = String(text ?? '');
  const name = webName(encoding);
  if (name === 'utf-16le') {
    const out = new Uint8Array(s.length * 2);
    for (let i = 0; i < s.length; i += 1) {
      const c = s.charCodeAt(i);
      out[i * 2] = c & 0xff;
      out[i * 2 + 1] = c >> 8;
    }
    return out;
  }
  if (name === 'utf-8') return new TextEncoder().encode(s);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i += 1) out[i] = s.charCodeAt(i) & 0xff;
  return out;
}

export function encodingExists(encoding) {
  try {
    new TextDecoder(webName(encoding));
    return true;
  } catch {
    return false;
  }
}

export default { decode, encode, encodingExists };
