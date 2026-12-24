// ---------------------------------------------------------------------------
// Open an email file (.msg from Outlook, .eml from anything else) in the
// browser and pull out what the Email tab needs: who sent it, to whom, when,
// the body text, and every attachment with its bytes.
//
// Nothing here uploads or calls a model — the mail never leaves the browser
// until the user presses Save. The AI reading is lib/mailAnalyse.js.
//
// Both formats come out in the same shape (see parseMailFile) so nothing above
// this file cares which one it was.
// ---------------------------------------------------------------------------

import PostalMime from 'postal-mime';
import MsgReaderModule from '@kenjiuno/msgreader';
import { toISODate } from './dates';

// msgreader ships as CommonJS with a `default` export; Vite may hand us either.
const MsgReader = MsgReaderModule.default || MsgReaderModule;

const MAIL_EXT = /\.(msg|eml)$/i;

/** True for a file the Email tab can open. */
export const isMailFile = (name) => MAIL_EXT.test(String(name || ''));

const SMALL_IMAGE_BYTES = 50 * 1024;
const IMAGE_EXT = /\.(png|jpe?g|gif|bmp|emz|wmz|svg|webp)$/i;
// Names Outlook gives to pasted pictures and signature images on its own.
const OUTLOOK_IMAGE_NAME = /^(image\d{0,3}|Outlook-[\w-]+|~WRD\d+)\.(png|jpe?g|gif|bmp|emz|wmz)$/i;

/**
 * Should this attachment be left out by default? Returns the reason, or null
 * to keep it. Only images are ever dropped — a PDF is never a signature.
 *
 * The user can always tick a dropped one back in, so this errs towards
 * dropping: a stray logo saved into the register is the worse outcome.
 */
export function signatureVerdict({ name, mime, size, inline, related, hidden }) {
  const isImage = /^image\//i.test(mime || '') || IMAGE_EXT.test(name || '');
  if (!isImage) return null;
  if (hidden || related) return 'Embedded in the mail body (signature or logo)';
  if (inline) return 'Shown inline in the mail body';
  if (OUTLOOK_IMAGE_NAME.test(name || '')) return 'Picture Outlook named automatically';
  if (Number(size) > 0 && Number(size) < SMALL_IMAGE_BYTES) return 'Small image under 50 KB (likely a logo or icon)';
  return null;
}

/** Make a sender-supplied file name safe to show and store. */
export function cleanFileName(name, fallback = 'attachment') {
  const base = String(name || '')
    .split(/[\\/]/)
    .pop()
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '')
    .replace(/[<>:"|?*]/g, '_')
    .trim();
  return base || fallback;
}

const isMailAttachment = (name, mime) => MAIL_EXT.test(name || '') || /^message\/rfc822$/i.test(mime || '');

/** Local calendar date of a mail's date, or '' when it has none. */
function localDate(when) {
  if (!when) return '';
  const d = new Date(when);
  return Number.isNaN(d.getTime()) ? '' : toISODate(d);
}

function finishAttachments(list) {
  return list.map((a, i) => {
    const excludeReason = signatureVerdict(a);
    return {
      id: `att-${i}`,
      name: a.name,
      size: a.size,
      mime: a.mime || 'application/octet-stream',
      bytes: a.bytes,
      isMail: isMailAttachment(a.name, a.mime),
      excludeReason, // null = kept
    };
  });
}

// ----- .eml -----------------------------------------------------------------

async function parseEml(buffer) {
  const email = await PostalMime.parse(buffer, { forceRfc822Attachments: true });
  const person = (p) => ({ name: p?.name || '', email: (p?.address || '').toLowerCase() });
  const flat = (list) => (list || []).flatMap((p) => (p.group ? p.group : [p])).map(person);

  const attachments = [];
  for (const [i, a] of (email.attachments || []).entries()) {
    const bytes = new Uint8Array(a.content);
    const mail = /^message\/rfc822$/i.test(a.mimeType || '');
    let fallback = `attachment-${i + 1}`;
    if (mail) {
      // A forwarded-as-attachment mail usually has no file name; its own
      // subject is the name a person would give it.
      // eslint-disable-next-line no-await-in-loop
      const inner = await PostalMime.parse(bytes).catch(() => null);
      fallback = `${cleanFileName(inner?.subject, `attached-mail-${i + 1}`).slice(0, 120)}.eml`;
    }
    let name = cleanFileName(a.filename, fallback);
    if (mail && !MAIL_EXT.test(name)) name += '.eml';
    attachments.push({
      name,
      mime: a.mimeType,
      size: bytes.byteLength,
      bytes,
      inline: a.disposition === 'inline',
      related: !!a.related,
      hidden: false,
    });
  }

  return {
    format: 'eml',
    subject: email.subject || '',
    from: person(email.from),
    to: flat(email.to),
    cc: flat(email.cc),
    sentAt: email.date || '',
    messageId: email.messageId || '',
    text: email.text || htmlToText(email.html),
    attachments: finishAttachments(attachments),
  };
}

// ----- .msg -----------------------------------------------------------------

function parseMsg(buffer) {
  const reader = new MsgReader(buffer);
  const d = reader.getFileData();
  if (d.error) throw new Error(`Not a readable Outlook message (${d.error})`);

  const headers = d.headers || '';
  const header = (k) => (headers.match(new RegExp(`^${k}:\\s*(.+)$`, 'im')) || [])[1]?.trim() || '';
  const recips = (type) =>
    (d.recipients || [])
      .filter((r) => (r.recipType || 'to') === type)
      .map((r) => ({ name: r.name || '', email: String(r.smtpAddress || r.email || '').toLowerCase() }))
      // Exchange-internal recipients carry an X.500 path, not an address.
      .map((r) => (r.email.includes('@') ? r : { ...r, email: '' }));

  const attachments = (d.attachments || []).map((a, i) => {
    let fileName = a.fileName || a.name;
    let bytes = new Uint8Array(0);
    try {
      const got = reader.getAttachment(a);
      fileName = got.fileName || fileName;
      bytes = got.content instanceof Uint8Array ? got.content : new Uint8Array(got.content || []);
    } catch {
      // An attachment that will not come out is still listed, empty and
      // unticked, so the user sees it existed instead of it vanishing.
    }
    const mail = !!a.innerMsgContent;
    let name = cleanFileName(fileName, mail ? `attached-mail-${i + 1}.msg` : `attachment-${i + 1}`);
    if (mail && !MAIL_EXT.test(name)) name += '.msg';
    return {
      name,
      mime: mail ? 'application/vnd.ms-outlook' : a.attachMimeTag || '',
      size: bytes.byteLength || a.contentLength || 0,
      bytes,
      inline: false,
      related: false,
      hidden: a.attachmentHidden === true,
      broken: bytes.byteLength === 0,
    };
  });

  const senderEmail = String(d.senderSmtpAddress || d.senderEmail || '').toLowerCase();
  return {
    format: 'msg',
    subject: d.subject || header('Subject'),
    from: { name: d.senderName || '', email: senderEmail.includes('@') ? senderEmail : '' },
    to: recips('to'),
    cc: recips('cc'),
    sentAt: d.messageDeliveryTime || d.clientSubmitTime || header('Date') || '',
    messageId: header('Message-ID') || d.internetMessageId || '',
    // Mail sent as HTML often carries no plain-text body at all: every real WSP
    // mail tested on 2026-12-25 came out blank until the HTML was read too.
    text: d.body?.trim() ? d.body : htmlToText(d.bodyHtml || decodeHtml(d.html, d.internetCodepage)),
    attachments: finishAttachments(attachments).map((a, i) =>
      attachments[i].broken ? { ...a, excludeReason: 'Could not be extracted from the .msg' } : a
    ),
  };
}

const CODEPAGES = { 65001: 'utf-8', 28591: 'windows-1252', 20127: 'windows-1252', 950: 'big5', 936: 'gbk', 54936: 'gb18030', 932: 'shift_jis' };

/** The HTML body of a .msg is raw bytes; its own charset wins over the codepage. */
function decodeHtml(bytes, codepage) {
  if (!bytes?.length) return '';
  const raw = new Uint8Array(bytes);
  const head = new TextDecoder('windows-1252').decode(raw.subarray(0, 2048));
  const charset = (head.match(/charset=["']?([\w-]+)/i) || [])[1] || CODEPAGES[codepage] || 'utf-8';
  try {
    return new TextDecoder(charset).decode(raw);
  } catch {
    return new TextDecoder('utf-8').decode(raw);
  }
}

function htmlToText(html) {
  if (!html) return '';
  const marked = String(html)
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(head|style|script)\b[\s\S]*?<\/\1>/gi, '')
    .replace(/\s+/g, ' ') // a line break in the source is not one on screen
    .replace(/<li\b[^>]*>/gi, '\n- ')
    .replace(/<br\s*\/?>|<\/(p|div|tr|li|h\d)>/gi, '\n');
  // Parsed, never attached: this only strips the tags and decodes entities.
  return (new DOMParser().parseFromString(marked, 'text/html').body.textContent || '')
    .replace(/[\u200b\ufeff]/g, '')
    .replace(/[ \t\u00a0]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Open one email file.
 * @param {File} file  a .msg or .eml
 * @returns {Promise<{
 *   format:'msg'|'eml', subject:string,
 *   from:{name:string,email:string}, to:Array, cc:Array,
 *   sentAt:string, receivedDate:string, messageId:string, text:string,
 *   attachments:Array<{id,name,size,mime,bytes:Uint8Array,isMail:boolean,excludeReason:string|null}>
 * }>}
 * @throws when the file is not a mail or cannot be parsed
 */
export async function parseMailFile(file) {
  if (!isMailFile(file?.name)) throw new Error('Only Outlook .msg or .eml files can be read here');
  const buffer = await file.arrayBuffer();
  let mail;
  try {
    mail = /\.msg$/i.test(file.name) ? parseMsg(buffer) : await parseEml(buffer);
  } catch (err) {
    throw new Error(`Could not open this email — ${err.message || 'the file is damaged'}`);
  }
  return {
    ...mail,
    messageId: String(mail.messageId || '').trim(),
    text: String(mail.text || '').replace(/\r\n/g, '\n').trim(),
    receivedDate: localDate(mail.sentAt),
  };
}

/** Turn an extracted attachment back into a File, ready for uploadDocument. */
export const attachmentToFile = (a) => new File([a.bytes], a.name, { type: a.mime || 'application/octet-stream' });
