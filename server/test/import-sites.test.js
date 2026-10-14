import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { clean, mapRow, readSites } from '../scripts/import-project-sites.js';

const CSV = fileURLToPath(new URL('../../db/demo_data/project_sites.csv', import.meta.url));

test('clean: NULL literal, blanks and non-breaking spaces', () => {
  assert.equal(clean('NULL'), null);
  assert.equal(clean('  '), null);
  assert.equal(clean(''), null);
  assert.equal(clean('In Progress'), 'In Progress');
  assert.equal(clean('  Build King-SKEC Joint Venture '), 'Build King-SKEC Joint Venture');
});

const base = { site_code: 'D1', site_cname: '油麻地西', site_ename: 'Yau Ma Tei East', site_status: 'In Progress', belongs_to: 'NULL', is_show: '1', client: 'NULL', com_code: 'DT' };

test('mapRow: site_code -> project_no, site_cname -> name, the rest is mapped or kept in profile', () => {
  const { mapped, profile, errors } = mapRow(base, 2);
  assert.deepEqual(errors, []);
  assert.equal(mapped.project_no, 'D1');
  assert.equal(mapped.name, '油麻地西');
  assert.equal(mapped.site_ename, 'Yau Ma Tei East');
  assert.equal(mapped.site_status, 'In Progress');
  assert.equal(mapped.belongs_to, null);
  assert.equal(mapped.is_show, 1);
  assert.deepEqual(profile, { com_code: 'DT' });
});

test('mapRow: no site_cname falls back to the English name, then the code', () => {
  assert.equal(mapRow({ ...base, site_cname: 'NULL' }, 2).mapped.name, 'Yau Ma Tei East');
  const r = mapRow({ ...base, site_cname: 'NULL', site_ename: 'NULL' }, 2);
  assert.equal(r.mapped.name, 'D1');
  assert.equal(r.nameFrom, 'site_code');
});

test('mapRow: rejects bad is_show, empty code and over-long values instead of truncating', () => {
  assert.match(mapRow({ ...base, is_show: '2' }, 5).errors[0], /is_show must be 0 or 1/);
  assert.match(mapRow({ ...base, site_code: 'NULL' }, 5).errors[0], /site_code is empty/);
  assert.match(mapRow({ ...base, site_status: 'x'.repeat(31) }, 5).errors.join(), /site_status is 31 characters/);
});

test('the real project_sites.csv parses: 307 unique rows, no problems, every name filled', () => {
  const { rows, errors } = readSites(CSV);
  assert.deepEqual(errors, []);
  assert.equal(rows.length, 307);
  assert.ok(rows.every((r) => r.mapped.name && r.mapped.project_no));
  assert.equal(rows.filter((r) => r.nameFrom !== 'site_cname').length, 14);
  assert.deepEqual([...new Set(rows.map((r) => r.mapped.site_status))].sort(), ['Completed', 'Field Completed', 'In Progress', 'Terminate', 'Unknown']);
  assert.equal(rows.filter((r) => r.mapped.is_show === 1).length, 51);
});
