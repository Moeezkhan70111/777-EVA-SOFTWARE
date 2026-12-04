// THE LOCAL MIGRATION CHAIN A RELEASE SHIPS, checked before anything is released (docs/14, docs/10).
//
// electron-builder copies every `*.up.sql` in migrations/sqlite into the installer, and the app applies, at start, every
// file it ships that the database has not recorded. It REFUSES to open a database that has recorded a migration newer
// than the newest it ships (ensureDatabaseIsNotNewerThanThisBuild). So a release must ship the whole chain:
//
//   * every number from 001 to the highest, with no gap and no number used twice
//   * each migration as an .up.sql and its .down.sql (docs/10), except the frozen historical list below
//   * migrations that must travel together, together (REQUIRED_WITH): 134 never without 133
//
// A gap is how a build ships 134 without 133: the two were written on different branches, and the highest number alone
// looks fine. Reading the actual files is the only check that cannot be fooled by that.

import fs from "node:fs";
import path from "node:path";

/** A migration file name: three digits, an underscore, a lower-case name, then .up.sql or .down.sql. */
const MIGRATION_FILE = /^(\d{3})_([a-z0-9_]+)\.(up|down)\.sql$/;

/** The first migration of the chain. */
export const FIRST_MIGRATION = 1;

/**
 * Migrations written before every migration had to carry a rollback (docs/10), which have none. Recorded, not invented:
 * these are exactly the files without a .down.sql on 4 Dec 2026. FROZEN: a new migration is never added here.
 */
export const HISTORICAL_WITHOUT_DOWN = Object.freeze([5, 6, 7, 8, 9, 10, 11, 12, 13, 14]);

/**
 * Migrations that must never ship without others, with the reason. 134 (Stage 1, the cloud copy) was written on a
 * branch from v0.6.24, while 133 (0.6.25, claim-voucher description lines) was written beside it: a build from either
 * branch alone ships a chain missing the other (docs/60).
 */
export const REQUIRED_WITH = Object.freeze([
  { migration: 134, requires: [133], reason: "Stage 1 (134) must only ship in a build that also contains 0.6.25's 133 (docs/60)." },
]);

const number3 = (value) => String(value).padStart(3, "0");

/** The migration files of a folder, by number. Files that are not .sql are not the chain's concern. */
function collect(fileNames, problems) {
  const byNumber = new Map();
  for (const fileName of fileNames) {
    if (!fileName.endsWith(".sql")) continue;
    const match = MIGRATION_FILE.exec(fileName);
    if (match === null) {
      problems.push(`${fileName}: not a migration file name (NNN_name.up.sql or NNN_name.down.sql). The app would run it anyway if it ends in .up.sql.`);
      continue;
    }
    const [, digits, name, direction] = match;
    const number = Number(digits);
    const entry = byNumber.get(number) ?? { names: new Set(), up: [], down: [] };
    entry.names.add(name);
    entry[direction].push(fileName);
    byNumber.set(number, entry);
  }
  return byNumber;
}

function checkEach(byNumber, problems) {
  for (const [number, entry] of [...byNumber].sort(([a], [b]) => a - b)) {
    const label = number3(number);
    if (entry.names.size > 1 || entry.up.length > 1 || entry.down.length > 1) {
      problems.push(`${label}: the number is used more than once (${[...entry.up, ...entry.down].sort().join(", ")}).`);
      continue;
    }
    if (entry.up.length === 0) problems.push(`${label}: ${entry.down[0]} has no .up.sql. A rollback without its migration ships nothing and undoes nothing.`);
    if (entry.down.length === 0 && !HISTORICAL_WITHOUT_DOWN.includes(number)) {
      problems.push(`${label}: ${entry.up[0]} has no .down.sql. Every migration carries its rollback (docs/10): only the historical 005-014 do not.`);
    }
  }
}

function checkContinuous(byNumber, problems) {
  const numbers = [...byNumber.keys()].sort((a, b) => a - b);
  if (numbers.length === 0) {
    problems.push("no migration files at all.");
    return;
  }
  if (numbers[0] !== FIRST_MIGRATION) problems.push(`the chain starts at ${number3(numbers[0])}, not ${number3(FIRST_MIGRATION)}.`);
  const highest = numbers[numbers.length - 1];
  const missing = [];
  for (let number = FIRST_MIGRATION; number <= highest; number += 1) if (!byNumber.has(number)) missing.push(number3(number));
  if (missing.length > 0) {
    problems.push(`missing migration ${missing.join(", ")} (the chain runs to ${number3(highest)}). A PC that has applied it could not open this build, and one that has not would never get it.`);
  }
}

function checkRequiredWith(byNumber, problems) {
  for (const rule of REQUIRED_WITH) {
    if (!byNumber.has(rule.migration)) continue;
    const absent = rule.requires.filter((number) => !byNumber.get(number)?.up.length);
    if (absent.length > 0) problems.push(`${number3(rule.migration)} is here without ${absent.map(number3).join(", ")}. ${rule.reason}`);
  }
}

/** Everything wrong with a chain, given its folder's file names. Empty when the chain is whole. */
export function migrationChainProblems(fileNames) {
  const problems = [];
  const byNumber = collect(fileNames, problems);
  checkEach(byNumber, problems);
  checkContinuous(byNumber, problems);
  checkRequiredWith(byNumber, problems);
  return problems;
}

/** Reads the actual files of a migrations folder and checks them. */
export function checkMigrationFolder(folder) {
  if (!fs.existsSync(folder)) return { highest: null, problems: [`${folder} does not exist.`] };
  const fileNames = fs.readdirSync(folder);
  const numbers = fileNames.map((fileName) => MIGRATION_FILE.exec(fileName)).filter(Boolean).map((match) => Number(match[1]));
  return { highest: numbers.length === 0 ? null : Math.max(...numbers), problems: migrationChainProblems(fileNames) };
}

/** The chain of this repository's migrations/sqlite. */
export const repositoryMigrationFolder = (repoRoot) => path.join(repoRoot, "migrations", "sqlite");
