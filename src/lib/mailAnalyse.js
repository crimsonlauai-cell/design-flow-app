// ---------------------------------------------------------------------------
// Read an email with IT's Qwen model and turn it into what Incoming Design
// Materials records: which company or government department it really came
// from, and an English + Chinese remark saying who, what, and what they want.
//
// Only the mail BODY goes to the model, with the attachment names (SCL,
// 2026-12-20). Attachments are read later, one by one, by the Design Change
// page — reading them here would make every mail wait half a minute.
//
// The remark's layout is built here in code, not by the model, so every
// mail's remark reads the same way however the model phrases things.
// ---------------------------------------------------------------------------

import { generate, parseJson } from './aiModel';
import {
  INTERNAL_MAIL_DOMAINS,
  INTERNAL_COMPANY_NAMES,
  domainOf,
  internalCompanyOf,
  isInternalAddress,
  isInternalCompany,
} from './internalParties';

export { modelAvailable } from './aiModel';

/** Enough of the body for a long forwarded chain, small enough to stay quick. */
const MAX_BODY_CHARS = 9000;

/** A colleague answering (RE:, not FW:) is writing their own message. */
export const isReplySubject = (subject) =>
  /^\s*(re|回覆|回复|答覆)\s*[:：]/i.test(subject || '') && !/^\s*(fw|fwd|轉寄|轉發|转发)\s*[:：]/i.test(subject || '');

/**
 * Every person name the mail shows in Latin letters — headers plus the
 * "From:" lines of quoted mails. The model is handed this list to copy
 * verbatim; told in general terms only, it still turned "Chan Tai Man" into
 * 陳泰文.
 */
function namesIn(mail) {
  const names = [mail.from, ...(mail.to || []), ...(mail.cc || [])].map((p) => p?.name);
  for (const m of String(mail.text || '').matchAll(/^\s*(?:from|寄件者|寄件人)\s*[:：]\s*"?([^<"\n]+?)"?\s*(?:<|\[|$)/gim)) {
    names.push(m[1]);
  }
  // Outlook's "Yeung Pik Fai, Joanne" is written "Joanne Yeung" in prose.
  const variants = names.flatMap((n) => {
    const m = String(n || '').match(/^\s*([A-Za-z'-]+)[^,]*,\s*([A-Za-z'-]+)\s*$/);
    return m ? [n, `${m[2]} ${m[1]}`] : [n];
  });
  return [...new Set(variants.map((n) => String(n || '').trim()).filter((n) => /[A-Za-z]/.test(n) && n.length <= 60))];
}

const who = (p) => [p?.name, p?.email && `<${p.email}>`].filter(Boolean).join(' ');

function buildPrompt(mail, keptNames) {
  const list = (ps) => (ps || []).map(who).filter(Boolean).join('; ') || '(none)';
  const names = namesIn(mail);
  const ourReply = isInternalAddress(mail.from?.email) && isReplySubject(mail.subject);
  return `You are reading an email received by a Hong Kong foundation engineering contractor (Kin Wing, part of the CKW group). Our design team logs it as incoming design material.

OUR OWN STAFF use these mail domains: ${INTERNAL_MAIL_DOMAINS.join(', ')}
and these company names: ${INTERNAL_COMPANY_NAMES.join(', ')}.
Mail from our own staff is common: a colleague may write to us directly (site measurements, instructions, a PM's request), or may forward an outside party's mail.

EMAIL HEADERS
From: ${who(mail.from) || '(unknown)'}
To: ${list(mail.to)}
Cc: ${list(mail.cc)}
Date: ${mail.sentAt || '(unknown)'}
Subject: ${mail.subject || '(none)'}
Attachments: ${keptNames.length ? keptNames.join('; ') : '(none)'}

${
    ourReply
      ? `NOTE: this mail is a REPLY written by our own staff member (${mail.from?.name || mail.from?.email}). kind is "internal".
Summarise what THEY say or ask in their own message at the top; mention the quoted older mail below it only briefly, as background.

`
      : ''
  }EMAIL BODY
"""
${String(mail.text || '').slice(0, MAX_BODY_CHARS)}
"""

Work out:
1. kind — exactly one of:
   "external"  — an outside party (consultant, client, contractor, government department…) wrote it and sent it to us.
   "forwarded" — one of OUR staff passed on an outside party's mail or material, adding at most a short note ("please follow up").
   "internal"  — one of OUR staff wrote it themselves: the material or request is theirs, not an outside party's.
                 A colleague's reply that quotes an older outside mail is still "internal" when the colleague's own message is the substance.
2. originalSender — who issued the material.
   external / forwarded: the OUTSIDE person and organisation. For forwarded, look inside the forwarded part ("From:", "寄件者:").
   Use the company name as written in the signature or the domain (e.g. "Arcadis Hong Kong Limited", "Buildings Department").
   internal: our colleague's name, and company "".
   Keep names in English as written; do not translate them.
3. internalDepartment — if the person in the From header is one of OUR staff: their department or team as written in their own signature, in English
   (e.g. "Site Team", "Design Department", "Project Management", "QS Department"). "" if their signature names none, or they are not our staff.
4. forwardedBy — forwarded only: the colleague who forwarded it, name and company; otherwise null.
5. summaryEn — 1 to 2 sentences: what was sent, what is asked of us, and any deadline. Mention the number of attachments if there are any.
   external / internal: summarise the NEWEST message (the top of the body). forwarded: summarise the forwarded outside mail, plus the colleague's note if it adds an instruction.
6. summaryZh — the same summary in Traditional Chinese (書面語).
7. subjectZh — the subject translated into Traditional Chinese, without any RE: / FW: prefix.
   In BOTH Chinese fields keep every proper name EXACTLY as written in English — never translate or guess a Chinese name for:
   person names, company names (e.g. "Kin Wing" stays "Kin Wing"), place and site names (e.g. "Tung Chung", "Kam Sheung Road"),
   project names, lot numbers, drawing numbers and reference numbers.
   Right: 「ABC Consulting Engineers Limited 的 John Smith 要求…」　Wrong: 「ABC 顧問工程師有限公司的約翰史密斯要求…」
   Right: 「Chan Tai Man 轉發…」　Wrong: 「陳泰文轉發…」
${names.length ? `   These names appear in this mail and MUST be copied letter for letter, in English, wherever you mention them: ${names.join('; ')}
` : ''}8. confident — true only if the issuing organisation (or, for internal, our colleague) is clearly identified.

Reply with JSON ONLY, no explanation:
{"kind":"external","originalSender":{"name":"","company":""},"internalDepartment":"","forwardedBy":null,"subjectZh":"","summaryEn":"","summaryZh":"","confident":true}`;
}

const clean = (s, max = 400) =>
  String(s || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);

/** The subject without the RE: / FW: / 回覆: prefixes a chain piles on. */
export const bareSubject = (s) =>
  clean(s).replace(/^(\s*(re|fw|fwd|aw|wg|sv|回覆|回复|答覆|轉寄|轉發|转发|轉送)\s*[:：]\s*)+/i, '');

/** "Kin Wing – Site Team" for a colleague's own mail; just "Kin Wing" with no department. */
export const internalParty = (company, department) =>
  [clean(company, 60), clean(department, 60)].filter(Boolean).join(' – ');

/** "John Chan, ABC Ltd" — whichever parts exist. */
const nameCo = (p) => [clean(p?.name, 80), clean(p?.company, 120)].filter(Boolean).join(', ');

/**
 * The remark, English block then Chinese block. Names stay in English in both.
 * @param {{sender, forwardedBy, subject, subjectZh, summaryEn, summaryZh}} a
 */
export function composeRemark({ sender, forwardedBy, subject, subjectZh, summaryEn, summaryZh }) {
  const from = nameCo(sender) || '—';
  const fwd = nameCo(forwardedBy);
  const en = [
    `From: ${from}${fwd ? ` (forwarded by ${fwd})` : ''}`,
    `Subject: ${bareSubject(subject) || '—'}`,
    `Summary: ${clean(summaryEn, 800)}`,
  ];
  const zh = [
    `寄件人：${from}${fwd ? `（經 ${fwd} 轉寄）` : ''}`,
    `主旨：${bareSubject(subjectZh) || bareSubject(subject) || '—'}`,
    `摘要：${clean(summaryZh, 800)}`,
  ];
  return `${en.join('\n')}\n\n${zh.join('\n')}`;
}

/**
 * What a mail can tell us with no model at all: the header sender, and the
 * sender's domain standing in for the company name (the user corrects it).
 */
export function headerOnlyReading(mail) {
  const external = mail.from?.email && !isInternalAddress(mail.from.email);
  // A colleague's mail names our own company; without the model there is no
  // department, and no way to tell a forward from their own mail — the user decides.
  const company = external ? domainOf(mail.from.email) : internalCompanyOf(mail.from?.email);
  return {
    receivedFrom: company,
    remark: composeRemark({
      sender: { name: mail.from?.name, company },
      subject: mail.subject,
      subjectZh: '',
      summaryEn: '',
      summaryZh: '',
    }),
    confident: false,
    ai: false,
  };
}

/**
 * Chinese summary with every name guaranteed to stay in English (SCL,
 * 2026-12-20). Told in words, the 9B model still wrote 陳泰文 for Chan Tai Man.
 * So the names are swapped for tokens ([N1], [N2]…) before translating and put
 * back after: a token cannot be translated. Returns '' when the model drops a
 * token, so the caller keeps its first-pass Chinese instead.
 */
export async function translateKeepingNames(summaryEn, names, { signal } = {}) {
  const list = [...new Set(names.map((n) => clean(n, 120)).filter((n) => n.length >= 3))].sort(
    (a, b) => b.length - a.length
  );
  let masked = clean(summaryEn, 800);
  const used = [];
  list.forEach((name) => {
    const token = `[N${used.length + 1}]`;
    const next = masked.split(name).join(token);
    if (next !== masked) {
      used.push([token, name]);
      masked = next;
    }
  });
  // Place, site and project names too: any run of two or more capitalised
  // words (digits allowed after the first), e.g. "Kam Sheung Road Station
  // Phase 2", "Lot No. 2329". Unlocked, the model turned Kam Sheung Road into
  // 觀塘站 — not a missing English name but the wrong place. A run that starts
  // with a month or weekday is a date, which reads better in Chinese.
  const WORD = "[A-Z][A-Za-z.'&/-]*";
  const NEXT = `(?:${WORD}|\\d[\\w./-]*|of|and|&)`;
  const DATEISH = /^(January|February|March|April|May|June|July|August|September|October|November|December|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|The|This|That|He|She|They|We|Our|Please)$/;
  masked = masked.replace(new RegExp(`\\b${WORD}(?:\\s+${NEXT})*\\s+(?:${WORD}|\\d[\\w./-]*)`, 'g'), (run) => {
    const words = run.split(' ');
    // A full stop after a real word ends the sentence ("…by next Wednesday.
    // One attachment…", "…Phase 2. Tenders…"); after an abbreviation (No.,
    // D.D., Ltd.) it does not.
    const stop = words.findIndex((w) => /\.$/.test(w) && (w.replace(/\./g, '').length > 3 || /^\d+\.$/.test(w)));
    const head = stop >= 0 ? words.slice(0, stop + 1) : words;
    const tail = stop >= 0 ? words.slice(stop + 1) : [];
    let dot = '';
    if (stop >= 0) {
      head[head.length - 1] = head[head.length - 1].replace(/\.$/, '');
      dot = '.';
    }
    const lead = [];
    while (head.length && DATEISH.test(head[0])) lead.push(head.shift());
    if (head.length < 2) return run;
    const token = `[N${used.length + 1}]`;
    used.push([token, head.join(' ')]);
    return [...lead, `${token}${dot}`, ...tail].join(' ');
  });
  if (!masked) return '';

  const reply = await generate({
    prompt: `Translate into Traditional Chinese (香港書面語). Keep every token like [N1] exactly as written, in place. Keep drawing numbers, reference numbers and dates' meaning exact. Reply with the translation ONLY.

${masked}`,
    options: { num_predict: 400, temperature: 0 },
    signal,
  });
  let zh = clean(String(reply).replace(/<think>[\s\S]*?<\/think>/gi, ''), 800);
  if (!zh || used.some(([t]) => !zh.includes(t))) return '';
  used.forEach(([t, name]) => {
    zh = zh.split(t).join(name);
  });
  return zh;
}

/**
 * Read one parsed mail with the model.
 * @param {object} mail          from parseMailFile
 * @param {string[]} keptNames   the attachments that will actually be saved
 * @returns {Promise<{receivedFrom:string, remark:string, confident:boolean, ai:true}>}
 * @throws when the model cannot be reached or its reply is unusable
 */
export async function analyseMail(mail, keptNames = [], { signal } = {}) {
  const reply = await generate({
    prompt: buildPrompt(mail, keptNames),
    options: { num_predict: 700, temperature: 0.1 },
    signal,
  });
  const json = parseJson(String(reply).replace(/<think>[\s\S]*?<\/think>/gi, ''));
  if (!json) throw new Error('The AI reply could not be read — try again');

  // Second pass: the Chinese summary again, with the names locked. A failure
  // here only costs the guarantee — the first-pass Chinese is still there.
  const lockNames = [
    ...namesIn(mail),
    json.originalSender?.name,
    json.originalSender?.company,
    json.forwardedBy?.name,
    json.forwardedBy?.company,
    ...INTERNAL_COMPANY_NAMES,
  ].filter(Boolean);
  if (json.summaryEn) {
    const zh = await translateKeepingNames(json.summaryEn, lockNames, { signal }).catch(() => '');
    if (zh) json.summaryZh = zh;
  }
  // The subject too: first-pass Chinese turned "Tung Chung" into 大嶼山.
  const subject = bareSubject(mail.subject);
  if (subject) {
    const zh = await translateKeepingNames(subject, lockNames, { signal }).catch(() => '');
    if (zh) json.subjectZh = zh;
  }

  let sender = json.originalSender || {};
  const fromUs = internalCompanyOf(mail.from?.email);

  // A colleague's own mail (SCL, 2026-12-20): received from "Kin Wing – Site
  // Team". The company comes from the mail domain, never from the model; only
  // the department is read off the signature. It also lands here when the
  // model finds no outside party at all in a mail one of us sent.
  const outside = clean(sender.company, 120);
  const noOutside = !outside || isInternalCompany(outside);
  const ourCompany = fromUs || (isInternalCompany(outside) ? outside : '');
  // A colleague REPLYING (RE:, not FW:) is answering with their own message —
  // the model tends to call that a forward because an outside mail is quoted
  // below it. The subject line settles it.
  const replied = isReplySubject(mail.subject);
  const internal = json.kind === 'internal' || (fromUs && (noOutside || replied));
  if (ourCompany && internal) {
    const party = internalParty(ourCompany, json.internalDepartment);
    return {
      receivedFrom: party,
      remark: composeRemark({
        // The colleague in the From header wrote it, whoever the model named.
        sender: { name: fromUs ? mail.from?.name || sender.name : sender.name || mail.from?.name, company: party },
        subject: mail.subject,
        subjectZh: json.subjectZh,
        summaryEn: json.summaryEn,
        summaryZh: json.summaryZh,
      }),
      suggestedFrom: party,
      confident: true,
      ai: true,
    };
  }

  // Outside party. One of our own companies is never it: leave it blank for
  // the user rather than guess.
  let company = outside;
  let confident = json.confident === true;
  if (!company || isInternalCompany(company)) {
    company = '';
    confident = false;
  }
  if (!sender.name && !company) sender = { name: mail.from?.name, company: '' };

  let fwd = json.forwardedBy && (json.forwardedBy.name || json.forwardedBy.company) ? json.forwardedBy : null;
  // The headers settle this without the model: a mail that reached us from a
  // colleague, about an outside party's material, was forwarded by them.
  if (!fwd && fromUs && company) fwd = { name: mail.from.name, company: fromUs };
  // Our own company always reads the same way ("Kin Wing", not "Kin Wing
  // Foundations Limited" one mail and "Kin Wing" the next).
  if (fwd && fromUs) fwd = { ...fwd, company: fromUs };

  return {
    receivedFrom: confident ? company : '',
    remark: composeRemark({
      sender: { name: sender.name, company: company || sender.company },
      forwardedBy: fwd,
      subject: mail.subject,
      subjectZh: json.subjectZh,
      summaryEn: json.summaryEn,
      summaryZh: json.summaryZh,
    }),
    // A guessed company is still offered, flagged, so the user only confirms it.
    suggestedFrom: company,
    confident,
    ai: true,
  };
}
