// Imports db/demo_data/project_sites.csv into the projects table.
//   npm run db:import-sites                      (import the default file)
//   npm run db:import-sites -- --dry-run         (validate and report, write nothing)
//   npm run db:import-sites -- path/to/file.csv
// Re-runnable: rows are matched on project_no (= site_code) and updated in place.
// Run `npm run db:init` first so the new columns exist.
import dotenv from 'dotenv';
import mysql from 'mysql2/promise';
import { parse } from 'csv-parse/sync';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

dotenv.config({ path: fileURLToPath(new URL('../../.env', import.meta.url)) });

const DEFAULT_CSV = fileURLToPath(new URL('../../db/demo_data/project_sites.csv', import.meta.url));
const BATCH = 100;

// Feed column -> projects column. Everything else goes into projects.profile.
const DIRECT = {
  site_code: 'project_no',
  site_ename: 'site_ename',
  site_status: 'site_status',
  belongs_to: 'belongs_to',
  is_show: 'is_show',
  client: 'client',
};
const NAME_SOURCE = 'site_cname';
const LIMITS = { project_no: 40, name: 200, site_ename: 255, site_status: 30, belongs_to: 40, client: 200 };
const REQUIRED = ['site_code', NAME_SOURCE, ...Object.keys(DIRECT)];

// Blank, the literal NULL the export writes, and non-breaking spaces ("In Progress"
// arrives as "In Progress") are all normalised before anything is stored.
export function clean(value) {
  if (value === undefined || value === null) return null;
  const text = String(value).replace(/ /g, ' ').trim();
  return text === '' || text === 'NULL' ? null : text;
}

export function mapRow(raw, lineNo) {
  const row = Object.fromEntries(Object.entries(raw).map(([key, value]) => [key, clean(value)]));
  const errors = [];
  const fail = (message) => errors.push(`line ${lineNo} (${row.site_code ?? '?'}): ${message}`);

  if (!row.site_code) fail('site_code is empty.');

  const nameFrom = row[NAME_SOURCE] ? NAME_SOURCE : row.site_ename ? 'site_ename' : 'site_code';
  const mapped = {
    project_no: row.site_code,
    name: row[nameFrom],
    site_ename: row.site_ename,
    site_status: row.site_status,
    belongs_to: row.belongs_to,
    is_show: row.is_show,
    client: row.client,
  };

  if (mapped.is_show !== '0' && mapped.is_show !== '1') fail(`is_show must be 0 or 1, got "${mapped.is_show}".`);
  mapped.is_show = mapped.is_show === '1' ? 1 : 0;
  for (const [column, max] of Object.entries(LIMITS)) {
    if (mapped[column] && mapped[column].length > max) fail(`${column} is ${mapped[column].length} characters; the column holds ${max}.`);
  }

  const promoted = new Set([...Object.keys(DIRECT), NAME_SOURCE]);
  const profile = Object.fromEntries(Object.entries(row).filter(([key, value]) => !promoted.has(key) && value !== null));
  return { mapped, profile, nameFrom, errors };
}

export function readSites(file) {
  const text = readFileSync(file, 'utf8').replace(/^﻿/, '');
  const records = parse(text, { columns: true, skip_empty_lines: true, relax_column_count: false });
  const missing = REQUIRED.filter((column) => !(column in (records[0] || {})));
  if (missing.length) throw new Error(`The CSV is missing required column(s): ${missing.join(', ')}.`);

  const rows = records.map((record, index) => mapRow(record, index + 2));
  const errors = rows.flatMap((row) => row.errors);
  const seen = new Map();
  rows.forEach((row, index) => {
    const key = String(row.mapped.project_no).toLowerCase(); // the column collation ignores case
    if (seen.has(key)) errors.push(`line ${index + 2}: site_code "${row.mapped.project_no}" repeats line ${seen.get(key)}.`);
    else seen.set(key, index + 2);
  });
  return { rows, errors };
}

export async function main(argv = process.argv.slice(2)) {
  const dryRun = argv.includes('--dry-run');
  const file = path.resolve(argv.find((arg) => !arg.startsWith('--')) || DEFAULT_CSV);

  const { rows, errors } = readSites(file);
  if (errors.length) {
    console.error(`${errors.length} problem(s) in ${file}; nothing was written:`);
    errors.slice(0, 20).forEach((message) => console.error(`  - ${message}`));
    if (errors.length > 20) console.error(`  … and ${errors.length - 20} more.`);
    process.exitCode = 1;
    return;
  }

  const fallbacks = rows.filter((row) => row.nameFrom !== NAME_SOURCE);
  const statuses = new Map();
  rows.forEach((row) => statuses.set(row.mapped.site_status ?? '(none)', (statuses.get(row.mapped.site_status ?? '(none)') || 0) + 1));

  const db = {
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT) || 3306,
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'design_flow',
  };
  const connection = await mysql.createConnection(db);
  try {
    const [columns] = await connection.query('SHOW COLUMNS FROM projects');
    const have = new Set(columns.map((column) => column.Field));
    const needed = ['site_ename', 'site_status', 'belongs_to', 'is_show', 'profile'].filter((column) => !have.has(column));
    if (needed.length) throw new Error(`projects is missing ${needed.join(', ')}. Run "npm run db:init" first.`);

    const [existing] = await connection.query('SELECT LOWER(project_no) AS no FROM projects');
    const known = new Set(existing.map((row) => row.no));
    const updates = rows.filter((row) => known.has(row.mapped.project_no.toLowerCase())).length;

    console.log(`${file}`);
    console.log(`  ${rows.length} rows -> ${rows.length - updates} to insert, ${updates} to update in ${db.database} (${db.host}:${db.port})`);
    console.log(`  name = site_cname; ${fallbacks.length} row(s) had none and use the English name or code:`);
    fallbacks.forEach((row) => console.log(`    ${row.mapped.project_no} -> ${row.mapped.name} (from ${row.nameFrom})`));
    console.log(`  site_status: ${[...statuses].map(([status, count]) => `${status} ${count}`).join(', ')}`);
    if (dryRun) {
      console.log('Dry run: nothing was written.');
      return;
    }

    await connection.beginTransaction();
    for (let i = 0; i < rows.length; i += BATCH) {
      const values = rows.slice(i, i + BATCH).map(({ mapped, profile }) => [
        mapped.project_no, mapped.name, mapped.site_ename, mapped.site_status, mapped.belongs_to,
        mapped.is_show, mapped.client, JSON.stringify(profile),
      ]);
      await connection.query(
        `INSERT INTO projects (project_no, name, site_ename, site_status, belongs_to, is_show, client, profile)
         VALUES ? AS new
         ON DUPLICATE KEY UPDATE name = new.name, site_ename = new.site_ename, site_status = new.site_status,
           belongs_to = new.belongs_to, is_show = new.is_show, client = new.client, profile = new.profile`,
        [values]
      );
    }
    await connection.commit();
    const [[total]] = await connection.query('SELECT COUNT(*) AS n FROM projects');
    console.log(`Imported ${rows.length} rows (${rows.length - updates} new, ${updates} updated). projects now has ${total.n} rows.`);
  } catch (error) {
    await connection.rollback().catch(() => {});
    throw error;
  } finally {
    await connection.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(`Import failed: ${error.message}`);
    process.exitCode = 1;
  });
}
