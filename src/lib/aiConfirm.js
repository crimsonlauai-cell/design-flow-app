// ---------------------------------------------------------------------------
// Ask before any button sets the AI reading documents (SCL, 2026-12-23).
//
// Reading a drawing set or a batch of materials takes from seconds to
// minutes, and its result can replace what is already recorded. So every such
// button first says, in plain words: what will be read, how long it may take,
// what happens to what is already there, and that nothing is written until
// Save. The register dialogs show WAIT / NOTHING_YET in their own Start panel
// (they no longer read on opening); the Design Change page still asks here.
// ---------------------------------------------------------------------------

import { useStore } from '../store/useStore';

export const WAIT =
  'This usually takes 10 seconds to a minute. A scanned set is read page by page from images and can take several minutes — keep the page open.\n' +
  '一般需時 10 秒至 1 分鐘；掃描本要逐頁以圖像讀取，可能需時數分鐘，期間請勿關閉頁面。';

export const NOTHING_YET =
  'Nothing is written until you check the result and press Save.\n確認結果並按 Save 前，不會寫入任何資料。';

const ask = (title, parts, confirmLabel) =>
  useStore.getState().confirm({
    title,
    message: parts.filter(Boolean).join('\n\n'),
    confirmLabel,
    tone: 'question',
  });

/** Before the Design Change page reads every incoming material. */
export function confirmMaterialsRead({ count, autoRows }) {
  return ask(
    'Read the incoming materials with AI?',
    [
      `The AI will open all ${count} incoming design material${count === 1 ? '' : 's'} of this submission and write a one-line Description of Change for each.\n` +
        `AI 會開啟本 submission 全部 ${count} 項外來設計資料，並為每項撰寫一句 Description of Change。`,
      `This takes a few seconds per material${count > 5 ? ' — over a minute for this many' : ''}.\n每項約需數秒${count > 5 ? '，數量較多時需時一分鐘以上' : ''}。`,
      autoRows
        ? `⚠ ${autoRows} row${autoRows === 1 ? '' : 's'} already filled in from these materials will be REPLACED with the new reading, including any wording you changed in them. Rows you added by hand are kept.\n` +
          `⚠ 先前由這些資料填入的 ${autoRows} 行會被新結果覆蓋（包括你曾修改的字眼）；你自行加入的行會保留。`
        : '',
      'Nothing is written until you press Save on this page.\n按本頁的 Save 前，不會寫入任何資料。',
    ],
    'Read now'
  );
}
