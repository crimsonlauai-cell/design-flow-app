import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.mjs?url';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

// ---------------------------------------------------------------------------
// Read the text out of an incoming design material so it can be summarised.
//
// Handles the formats these materials actually arrive in — PDF, Word, Excel and
// saved mail — and refuses the ones that cannot be read usefully (archives,
// images, CAD). Refusing loudly matters: a silent empty read would be summarised
// into a confident sentence about nothing.
//
// DOCX and XLSX are ZIP containers, unpacked here with the browser's native
// DecompressionStream rather than a zip library — one less dependency, and the
// only entries needed are a couple of XML parts.
// ---------------------------------------------------------------------------

/** Extensions we deliberately do not open, with the reason shown to the user. */
export const SKIP_REASONS = {
  zip: 'Archive — unpack it and log the individual files instead',
  rar: 'Archive — unpack it and log the individual files instead',
  '7z': 'Archive — unpack it and log the individual files instead',
  msg: 'Outlook .msg is a binary format — save the mail as .eml or PDF',
  // DWG is a proprietary compressed binary (AC1024 = AutoCAD 2010 and similar);
  // its text cannot be recovered without a converter. DXF, by contrast, IS
  // readable — see readDxf below.
  dwg: 'AutoCAD .dwg is a compressed binary — export it to DXF or PDF, or read the covering email instead',
};

export function extOf(fileName) {
  const m = String(fileName || '').toLowerCase().match(/\.([a-z0-9]+)$/);
  return m ? m[1] : '';
}

export function canRead(fileName) {
  const ext = extOf(fileName);
  if (SKIP_REASONS[ext]) return { ok: false, reason: SKIP_REASONS[ext] };
  if (['pdf', 'docx', 'xlsx', 'eml', 'dxf', 'txt', 'csv', 'md'].includes(ext)) return { ok: true };
  if (['doc', 'xls'].includes(ext)) {
    return { ok: false, reason: 'Legacy binary Office format — re-save as .docx / .xlsx' };
  }
  if (['png', 'jpg', 'jpeg', 'gif', 'bmp', 'tif', 'tiff'].includes(ext)) {
    return { ok: false, reason: 'Image — no text to read' };
  }
  return { ok: false, reason: `Unsupported format (.${ext || '?'})` };
}

// ----- ZIP (for DOCX / XLSX) ------------------------------------------------

const dv = (b) => new DataView(b.buffer, b.byteOffset, b.byteLength);

/** Locate the End Of Central Directory record by scanning backwards. */
function findEOCD(bytes) {
  const view = dv(bytes);
  const min = Math.max(0, bytes.length - 66_000);
  for (let i = bytes.length - 22; i >= min; i -= 1) {
    if (view.getUint32(i, true) === 0x06054b50) return i;
  }
  return -1;
}

async function inflateRaw(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/**
 * Pull named entries out of a ZIP.
 * @param {Uint8Array} bytes
 * @param {(name:string)=>boolean} want
 * @returns {Promise<Object>} name -> text
 */
async function readZipEntries(bytes, want) {
  const eocd = findEOCD(bytes);
  if (eocd < 0) throw new Error('Not a readable ZIP container');
  const view = dv(bytes);
  const count = view.getUint16(eocd + 10, true);
  let p = view.getUint32(eocd + 16, true);

  const out = {};
  for (let n = 0; n < count; n += 1) {
    if (view.getUint32(p, true) !== 0x02014b50) break;
    const method = view.getUint16(p + 10, true);
    const compSize = view.getUint32(p + 20, true);
    const nameLen = view.getUint16(p + 28, true);
    const extraLen = view.getUint16(p + 30, true);
    const commentLen = view.getUint16(p + 32, true);
    const localOff = view.getUint32(p + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extraLen + commentLen;
    if (!want(name)) continue;

    // The local header repeats the name/extra lengths, which may differ.
    const lNameLen = view.getUint16(localOff + 26, true);
    const lExtraLen = view.getUint16(localOff + 28, true);
    const start = localOff + 30 + lNameLen + lExtraLen;
    const raw = bytes.subarray(start, start + compSize);
    const data = method === 0 ? raw : await inflateRaw(raw);
    out[name] = new TextDecoder().decode(data);
  }
  return out;
}

// ----- Format readers -------------------------------------------------------

const stripTags = (xml) => xml.replace(/<[^>]+>/g, ' ');
const tidy = (s) =>
  s
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t ]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

async function readPdf(bytes) {
  const pdf = await pdfjs.getDocument({ data: bytes, isEvalSupported: false }).promise;
  try {
    const pages = [];
    // A few pages is plenty to characterise a material, and keeps the prompt small.
    for (let n = 1; n <= Math.min(pdf.numPages, 5); n += 1) {
      const page = await pdf.getPage(n);
      const tc = await page.getTextContent();
      pages.push(tc.items.map((i) => i.str).join(' '));
    }
    return { text: tidy(pages.join('\n\n')), pages: pdf.numPages };
  } finally {
    pdf.destroy();
  }
}

async function readDocx(bytes) {
  const parts = await readZipEntries(bytes, (n) => n === 'word/document.xml');
  const xml = parts['word/document.xml'];
  if (!xml) throw new Error('No document body found in this .docx');
  // Keep paragraph breaks so the summary sees structure, not one long run.
  const withBreaks = xml.replace(/<\/w:p>/g, '\n');
  return { text: tidy(stripTags(withBreaks)) };
}

async function readXlsx(bytes) {
  const parts = await readZipEntries(
    bytes,
    (n) => n === 'xl/sharedStrings.xml' || /^xl\/worksheets\/sheet\d+\.xml$/.test(n)
  );
  const shared = parts['xl/sharedStrings.xml']
    ? (parts['xl/sharedStrings.xml'].match(/<t[^>]*>([\s\S]*?)<\/t>/g) || []).map((t) =>
        tidy(stripTags(t))
      )
    : [];
  // Inline strings appear directly in the sheets.
  const inline = Object.entries(parts)
    .filter(([n]) => n.startsWith('xl/worksheets/'))
    .flatMap(([, xml]) => (xml.match(/<is>[\s\S]*?<\/is>/g) || []).map((t) => tidy(stripTags(t))));
  const all = [...shared, ...inline].filter(Boolean);
  if (!all.length) throw new Error('No text found in this workbook');
  return { text: tidy(all.join(' · ')) };
}

/**
 * ASCII DXF is a flat list of (group code, value) pairs, one per line, so the
 * annotations a drawing carries — title block, drawing number, revision, notes —
 * are plain text. That is exactly the wording that explains a design change, so
 * a DXF is worth reading even though its sibling .dwg is not.
 *
 * Group codes used: 0 = entity type, 8 = layer, 1/3 = the text itself.
 */
function readDxf(bytes) {
  const raw = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  if (raw.startsWith('AutoCAD Binary DXF')) {
    throw new Error('Binary DXF — re-save as ASCII DXF');
  }
  const lines = raw.split(/\r?\n/).map((l) => l.trim());

  const TEXT_ENTITIES = new Set(['TEXT', 'MTEXT', 'ATTRIB', 'ATTDEF', 'DIMENSION']);
  const texts = [];
  const layers = new Set();
  let entity = null;

  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = lines[i];
    const value = lines[i + 1];
    if (code === '0') entity = value;
    else if (code === '8') layers.add(value);
    else if ((code === '1' || code === '3') && TEXT_ENTITIES.has(entity)) texts.push(value);
  }

  const clean = texts
    .map((t) =>
      t
        .replace(/\\P/g, ' | ') // MTEXT paragraph break
        .replace(/\\[A-Za-z][^;]*;/g, '') // formatting codes (\fArial|b0;, \H2.5x; …)
        .replace(/[{}]/g, '')
        .trim()
    )
    .filter(Boolean);

  if (!clean.length) throw new Error('DXF holds no text annotations — only geometry');

  // Layer names carry real intent in these drawings (COLUMN-NEW, WALL-EXISTING).
  const named = [...layers].filter((l) => l && l !== '0' && !/^Defpoints$/i.test(l));
  const layerLine = named.length ? `\n\nLayers: ${named.slice(0, 40).join(', ')}` : '';
  return { text: tidy(clean.join('\n') + layerLine) };
}

/** Minimal MIME decode: headers plus the first text part. */
function readEml(bytes) {
  const raw = new TextDecoder().decode(bytes);
  const head = raw.slice(0, raw.search(/\r?\n\r?\n/) + 1);
  const pick = (k) => (head.match(new RegExp(`^${k}:\\s*(.+)$`, 'im')) || [])[1] || '';
  let body = raw.slice(head.length);

  if (/Content-Transfer-Encoding:\s*quoted-printable/i.test(head)) {
    body = body.replace(/=\r?\n/g, '').replace(/=([0-9A-F]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
  }
  // Multipart: take the first text/plain section rather than the whole envelope.
  const plain = body.match(/Content-Type:\s*text\/plain[\s\S]*?\r?\n\r?\n([\s\S]*?)(?:\r?\n--|\s*$)/i);
  if (plain) body = plain[1];
  body = body.replace(/<[^>]+>/g, ' ');

  const header = [
    pick('Subject') && `Subject: ${pick('Subject')}`,
    pick('From') && `From: ${pick('From')}`,
    pick('Date') && `Date: ${pick('Date')}`,
  ]
    .filter(Boolean)
    .join('\n');
  return { text: tidy(`${header}\n\n${body}`), subject: pick('Subject') };
}

/**
 * Read one material's text.
 * @returns {Promise<{text:string, note?:string}>}
 * @throws  when the format is unsupported or the file cannot be parsed
 */
export async function readMaterial(fileName, bytes) {
  const gate = canRead(fileName);
  if (!gate.ok) throw new Error(gate.reason);

  switch (extOf(fileName)) {
    case 'pdf': {
      const r = await readPdf(bytes);
      if (!r.text) {
        // A scanned PDF has no text layer; say so rather than summarising silence.
        throw new Error('PDF has no text layer (scanned) — no text could be read');
      }
      return r;
    }
    case 'docx':
      return readDocx(bytes);
    case 'xlsx':
      return readXlsx(bytes);
    case 'eml':
      return readEml(bytes);
    case 'dxf':
      return readDxf(bytes);
    default:
      return { text: tidy(new TextDecoder().decode(bytes)) };
  }
}

export const __test = { readZipEntries, readEml, tidy };
