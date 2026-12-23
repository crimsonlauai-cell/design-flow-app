// ---------------------------------------------------------------------------
// Turn an email into a comment or a reply in the three review threads
// (Internal Review, External Review, Authority Comments) — SCL, 2026-12-23.
//
// Agreed with SCL:
//   • one mail = one comment (or one reply); never split by numbered points
//   • the AI reads the body AND the attachments, in layers: the text layer of
//     PDF / Word / Excel first; only an image, or a scanned PDF with no text,
//     goes to the model to be looked at
//   • signature pictures and logos are dropped by the same rules as Incoming
//     (mailParse.signatureVerdict) and are never sent to the model
//   • the comment text is an English + Chinese SUMMARY (names locked in English)
//   • the source / authority / department is picked from the form's own list;
//     unsure → left blank for the user. "Against version" is left to the user.
// ---------------------------------------------------------------------------

import * as pdfjs from 'pdfjs-dist';
import { generate, parseJson } from './aiModel';
import { readMaterial, canRead, extOf } from './materialRead';
import { pageRaster, cropToBase64 } from './pdfImage';
import { translateKeepingNames, bareSubject } from './mailAnalyse';
import { INTERNAL_MAIL_DOMAINS, INTERNAL_COMPANY_NAMES, internalCompanyOf } from './internalParties';

export { modelAvailable } from './aiModel';

const IMAGE_EXT = /^(png|jpe?g|gif|bmp|webp|tiff?)$/i;
const MAX_ATTACHMENT_CHARS = 5000; // per attachment
const MAX_TOTAL_CHARS = 14000; // body + attachments, to the model
const VISION_PAGES = 2; // a scanned letter: first pages only

async function pdfPagesAsImages(bytes, maxPages) {
  const pdf = await pdfjs.getDocument({ data: bytes.slice(), isEvalSupported: false }).promise;
  const out = [];
  for (let n = 1; n <= Math.min(maxPages, pdf.numPages); n += 1) {
    // eslint-disable-next-line no-await-in-loop
    const page = await pdf.getPage(n);
    // eslint-disable-next-line no-await-in-loop
    const raster = await pageRaster(page);
    out.push(cropToBase64(raster, [0, 0, 1, 1], 1600, 0));
    raster.release?.();
  }
  return out;
}

async function imageAsBase64(bytes, mime) {
  const bitmap = await createImageBitmap(new Blob([bytes], { type: mime || 'image/png' }));
  const raster = { source: bitmap, width: bitmap.width, height: bitmap.height };
  return cropToBase64(raster, [0, 0, 1, 1], 1600, 0);
}

async function lookAt(images, name) {
  const reply = await generate({
    prompt: `This is "${name}", an attachment to an email about a construction design submission (it may be a comment letter, a marked-up drawing or a photo).
Transcribe any comments, requests, instructions or notes it contains, keeping numbering. If it is a drawing or photo without written comments, describe in one sentence what it shows.
Reply with the text only.`,
    images,
    options: { num_predict: 900, temperature: 0 },
  });
  return String(reply).replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
}

/**
 * Read the kept attachments, cheapest way first.
 * @param {Array} attachments  from parseMailFile, already filtered to the kept ones
 * @returns {Promise<Array<{name, how:'text'|'vision'|'skipped', text, note}>>}
 */
export async function readAttachments(attachments, { onProgress, vision = true } = {}) {
  const out = [];
  for (const [i, a] of attachments.entries()) {
    onProgress?.(`Reading attachment ${i + 1} of ${attachments.length} — ${a.name}`);
    const ext = extOf(a.name);
    try {
      if (IMAGE_EXT.test(ext)) {
        if (!vision) {
          out.push({ name: a.name, how: 'skipped', text: '', note: 'Picture — the AI is not available to look at it' });
          continue;
        }
        // eslint-disable-next-line no-await-in-loop
        const text = await lookAt([await imageAsBase64(a.bytes, a.mime)], a.name);
        out.push({ name: a.name, how: 'vision', text });
        continue;
      }
      if (!canRead(a.name).ok) {
        out.push({ name: a.name, how: 'skipped', text: '', note: canRead(a.name).reason });
        continue;
      }
      try {
        // eslint-disable-next-line no-await-in-loop
        // A COPY: pdf.js takes over (detaches) the buffer it is given, and the
        // original bytes are what Save uploads. Reading the original left the
        // attachment empty and broke the next read (found 2026-12-23).
        const { text } = await readMaterial(a.name, a.bytes.slice());
        out.push({ name: a.name, how: 'text', text: String(text || '').slice(0, MAX_ATTACHMENT_CHARS) });
      } catch (err) {
        // Only a PDF with no text layer (a scan) earns a look; anything else is reported.
        if (ext !== 'pdf' || !/no text layer/i.test(err.message || '')) throw err;
        if (!vision) {
          out.push({ name: a.name, how: 'skipped', text: '', note: 'Scanned PDF — the AI is not available to look at it' });
          continue;
        }
        // eslint-disable-next-line no-await-in-loop
        const images = await pdfPagesAsImages(a.bytes, VISION_PAGES);
        // eslint-disable-next-line no-await-in-loop
        const text = await lookAt(images, a.name);
        out.push({ name: a.name, how: 'vision', text, note: `scanned — first ${images.length} page(s) looked at` });
      }
    } catch (err) {
      out.push({ name: a.name, how: 'skipped', text: '', note: err.message || 'Could not be read' });
    }
  }
  return out;
}

// Who a comment is from, settled without the model where the mail itself says
// so. A domain that is one body only maps straight to it; cedd.gov.hk is NOT
// here, because GEO and the rest of CEDD share it — the letterhead decides.
const DOMAIN_CHOICE = {
  'bd.gov.hk': 'BD',
  'hyd.gov.hk': 'Highway',
  'mtr.com.hk': 'MTR',
};
// Full names the model (or a letterhead) uses for the codes on the lists.
const ALIASES = {
  'buildings department': 'BD',
  'building authority': 'BD',
  'geotechnical engineering office': 'GEO',
  'civil engineering and development department': 'CEDD',
  'highways department': 'Highway',
  'mtr corporation': 'MTR',
  'mtr corporation limited': 'MTR',
  'independent checking engineer': 'ICE',
};

function domainChoice(email, choices) {
  const d = String(email || '').toLowerCase().split('@')[1] || '';
  const hit = Object.entries(DOMAIN_CHOICE).find(([dom]) => d === dom || d.endsWith(`.${dom}`));
  return hit && choices.includes(hit[1]) ? hit[1] : '';
}

function matchChoice(name, choices) {
  const n = String(name || '').trim().toLowerCase();
  if (!n) return '';
  const direct = choices.find((c) => c.toLowerCase() === n);
  if (direct) return direct;
  const alias = ALIASES[n.replace(/^the\s+/, '')];
  return alias && choices.includes(alias) ? alias : '';
}

/**
 * A colleague's department, read off the signature of their own message (the
 * part above any quoted mail): the last lines before "-----Original Message"
 * or "From:". Only names on the form's list count, longest first.
 */
function signatureDepartment(text, choices) {
  const own = String(text || '').split(/\n-{3,}\s*Original Message|\n\s*From:\s/i)[0];
  const tail = own.trim().split('\n').slice(-8).join('\n').toLowerCase();
  const names = choices.filter((c) => c && c !== 'Others').sort((a, b) => b.length - a.length);
  return names.find((c) => new RegExp(`\\b${c.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(tail)) || '';
}

const who = (p) => [p?.name, p?.email && `<${p.email}>`].filter(Boolean).join(' ');
const clean = (s, max = 400) =>
  String(s || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);

/**
 * The summary for the comment / reply, and (for a comment) who it is from.
 * @param {object} mail          parseMailFile result
 * @param {Array} readings       readAttachments result
 * @param {object} o
 * @param {'comment'|'reply'} o.mode
 * @param {string[]} [o.choices] the form's own list (sources / authorities / departments), incl. 'Others'
 * @param {string} [o.choiceKind]  'source' | 'authority' | 'department'
 * @param {object} [o.project]   for the company names on file
 * @returns {Promise<{content:string, choice:string, otherName:string, confident:boolean}>}
 */
export async function summariseMailForThread(mail, readings, { mode, choices = [], choiceKind, project } = {}) {
  const attText = readings
    .filter((r) => r.text)
    .map((r) => `--- Attachment: ${r.name} (${r.how === 'vision' ? 'read from the image' : 'text'}) ---\n${r.text}`)
    .join('\n\n');
  const body = `${String(mail.text || '')}\n\n${attText}`.slice(0, MAX_TOTAL_CHARS);
  const listed = choices.filter((c) => c && c !== 'Others');
  const companies = [
    project?.client && `Client = ${project.client}`,
    project?.consultant && `Consultant = ${project.consultant}`,
    project?.mainContractor && `Main Contractor = ${project.mainContractor}`,
  ].filter(Boolean);

  const pickRule =
    mode === 'comment' && listed.length
      ? `3. ${choiceKind} — which of these the comment comes from: ${listed.join(', ')}. ${
          companies.length ? `Companies on this project: ${companies.join('; ')}. ` : ''
        }${
          choiceKind === 'authority'
            ? 'Use the letterhead, signature or mail domain (bd.gov.hk = BD; for cedd.gov.hk tell GEO (Geotechnical Engineering Office) from other CEDD offices by the letterhead). '
            : ''
        }${
          choiceKind === 'department'
            ? 'This is our own colleague: pick their department from the signature, or "" if it names none. '
            : ''
        }If it is none of them, give "Others" and put the organisation's name in otherName. If you cannot tell, give "".`
      : '3. choice — give "".';

  const prompt = `You are reading an email ${
    mode === 'reply'
      ? 'that OUR design team sent as a REPLY to a comment on a construction design submission'
      : 'that brought a COMMENT on a construction design submission to a Hong Kong foundation contractor (Kin Wing, CKW group)'
  }.
Our own staff use ${INTERNAL_MAIL_DOMAINS.join(', ')} and the names ${INTERNAL_COMPANY_NAMES.join(', ')}.

From: ${who(mail.from) || '(unknown)'}
To: ${(mail.to || []).map(who).join('; ') || '(none)'}
Date: ${mail.sentAt || '(unknown)'}
Subject: ${mail.subject || '(none)'}

BODY AND ATTACHMENTS
"""
${body}
"""

Work out:
1. summaryEn — ${
    mode === 'reply'
      ? '2 to 4 sentences: how we answered, what we changed or sent, and anything we still owe.'
      : '2 to 4 sentences: what the comments are about, what they ask us to do, and any deadline. Name the key points.'
  }
2. summaryZh — the same in Traditional Chinese (書面語). Keep person, company, place and project names in English.
${pickRule}
4. confident — true only if ${mode === 'reply' ? 'the summary is clear' : 'you are sure of the choice'}.

Reply with JSON ONLY:
{"summaryEn":"","summaryZh":"","choice":"","otherName":"","confident":true}`;

  const reply = await generate({ prompt, options: { num_predict: 900, temperature: 0.1 } });
  const json = parseJson(String(reply).replace(/<think>[\s\S]*?<\/think>/gi, ''));
  if (!json) throw new Error('The AI reply could not be read — try again');

  // Lock names in the Chinese summary (the 9B model translates them otherwise).
  if (json.summaryEn) {
    // Plus titled names the body uses ("Dear Officer Wong", "Mr Chan"): the
    // recipient often has no display name, and 9B rendered it 「Wong 主任」.
    const titled = [...String(mail.text || '').matchAll(/\b(?:Mr|Mrs|Ms|Miss|Dr|Ir|Officer|Sir|Madam)\.?\s+[A-Z][a-z]+(?:\s+[A-Z][a-z]+)?/g)].map((m) => m[0]);
    const names = [mail.from?.name, ...(mail.to || []).map((p) => p.name), ...titled, project?.client, project?.consultant, project?.mainContractor];
    const zh = await translateKeepingNames(json.summaryEn, names.filter(Boolean)).catch(() => '');
    if (zh) json.summaryZh = zh;
  }

  let otherName = clean(json.otherName, 120);
  let choice = '';
  let confident = false;
  const byDomain =
    mode !== 'comment'
      ? ''
      : choiceKind === 'department'
        ? internalCompanyOf(mail.from?.email) && signatureDepartment(mail.text, choices)
        : domainChoice(mail.from?.email, choices);
  if (byDomain) {
    // The sender's domain names the body outright.
    choice = byDomain;
    otherName = '';
    confident = true;
  } else {
    const said = String(json.choice || '').trim();
    const known = matchChoice(said, choices) || matchChoice(otherName, choices);
    if (known && known !== 'Others') {
      choice = known;
      otherName = '';
    } else if (said || otherName) {
      // Named something not on the list: an "Others" with its name.
      otherName = otherName || (said !== 'Others' ? said : '');
      choice = choices.includes('Others') && otherName ? 'Others' : '';
    }
    confident = json.confident !== false && !!choice;
  }

  const fromUs = internalCompanyOf(mail.from?.email);
  const header =
    mode === 'reply'
      ? `Reply by email: ${bareSubject(mail.subject) || '—'}${mail.receivedDate ? ` (${mail.receivedDate})` : ''}`
      : `From: ${
          [mail.from?.name, fromUs || (choice === 'Others' ? otherName : choice) || otherName || '']
            .filter(Boolean)
            .join(', ') || '—'
        } · ${bareSubject(mail.subject) || '—'}`;
  const content = [header, '', clean(json.summaryEn, 1200), '', clean(json.summaryZh, 1200)].join('\n').trim();

  return { content, choice: confident ? choice : '', otherName: confident ? otherName : '', confident };
}

/** With no model: the header only, the summary left for the user. */
export function headerOnlyContent(mail, mode) {
  return mode === 'reply'
    ? `Reply by email: ${bareSubject(mail.subject) || '—'}\n\n`
    : `From: ${[mail.from?.name, mail.from?.email].filter(Boolean).join(' ') || '—'} · ${bareSubject(mail.subject) || '—'}\n\n`;
}
