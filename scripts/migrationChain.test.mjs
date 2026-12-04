// The release's migration-chain check (migrationChain.mjs). Every failure is simulated in a temporary folder or a
// list of names: the real migrations/sqlite is only read, never touched.
// Run: node --test scripts/migrationChain.test.mjs

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { HISTORICAL_WITHOUT_DOWN, checkMigrationFolder, migrationChainProblems, repositoryMigrationFolder } from "./migrationChain.mjs";

const pad = (number) => String(number).padStart(3, "0");

/** The file names of a chain 001..highest, paired the way the real chain is, without the numbers in `skip`. */
function chainNames(highest, skip = []) {
  const names = [];
  for (let number = 1; number <= highest; number += 1) {
    if (skip.includes(number)) continue;
    names.push(`${pad(number)}_step_${number}.up.sql`);
    if (!HISTORICAL_WITHOUT_DOWN.includes(number)) names.push(`${pad(number)}_step_${number}.down.sql`);
  }
  return names;
}

const temporaryFolders = [];
after(() => {
  for (const folder of temporaryFolders) fs.rmSync(folder, { recursive: true, force: true });
});

/** A temporary folder holding empty files with these names. */
function folderWith(fileNames) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "777-migration-chain-"));
  temporaryFolders.push(folder);
  for (const fileName of fileNames) fs.writeFileSync(path.join(folder, fileName), "-- fixture\n");
  return folder;
}

describe("migration chain", () => {
  it("a complete sequence passes, read from a folder", () => {
    const result = checkMigrationFolder(folderWith(chainNames(20)));
    assert.deepEqual(result.problems, []);
    assert.equal(result.highest, 20);
  });

  it("a missing number is named, even when the highest number looks right", () => {
    const problems = migrationChainProblems(chainNames(30, [17]));
    assert.equal(problems.length, 1);
    assert.match(problems[0], /missing migration 017 \(the chain runs to 030\)/);
  });

  it("a chain that does not start at 001 is refused", () => {
    const problems = migrationChainProblems(chainNames(20, [1]));
    assert.ok(problems.some((problem) => /starts at 002, not 001/.test(problem)));
    assert.ok(problems.some((problem) => /missing migration 001/.test(problem)));
  });

  it("a number used twice is refused", () => {
    const problems = migrationChainProblems([...chainNames(20), "020_another_thing.up.sql", "020_another_thing.down.sql"]);
    assert.equal(problems.length, 1);
    assert.match(problems[0], /^020: the number is used more than once/);
    assert.match(problems[0], /020_another_thing\.up\.sql/);
  });

  it("an .up.sql without its .down.sql is refused, and so is a .down.sql without its .up.sql", () => {
    const withoutDown = chainNames(20).filter((name) => name !== "018_step_18.down.sql");
    assert.deepEqual(migrationChainProblems(withoutDown), [
      "018: 018_step_18.up.sql has no .down.sql. Every migration carries its rollback (docs/10): only the historical 005-014 do not.",
    ]);
    const withoutUp = chainNames(20).filter((name) => name !== "019_step_19.up.sql");
    const problems = migrationChainProblems(withoutUp);
    assert.equal(problems.length, 1);
    assert.match(problems[0], /^019: 019_step_19\.down\.sql has no \.up\.sql/);
  });

  it("only the historical 005-014 may lack a .down.sql", () => {
    assert.deepEqual(migrationChainProblems(chainNames(20)), []);
    assert.deepEqual([...HISTORICAL_WITHOUT_DOWN], [5, 6, 7, 8, 9, 10, 11, 12, 13, 14]);
  });

  it("134 without 133 is refused by name, as a gap and as a pair that must travel together", () => {
    const folder = folderWith(chainNames(134, [133]));
    const result = checkMigrationFolder(folder);
    assert.equal(result.highest, 134);
    assert.equal(result.problems.length, 2);
    assert.match(result.problems[0], /missing migration 133 \(the chain runs to 134\)/);
    assert.match(result.problems[1], /^134 is here without 133\./);
  });

  it("134 with only 133's rollback is still refused", () => {
    const names = chainNames(134).filter((name) => name !== "133_step_133.up.sql");
    const problems = migrationChainProblems(names);
    assert.ok(problems.some((problem) => /^134 is here without 133\./.test(problem)));
  });

  it("a sequence holding both 133 and 134 passes", () => {
    const result = checkMigrationFolder(folderWith(chainNames(134)));
    assert.deepEqual(result.problems, []);
    assert.equal(result.highest, 134);
  });

  it("a .sql file that is not named like a migration is refused; other files are ignored", () => {
    const problems = migrationChainProblems([...chainNames(20), "021-bad name.up.sql", "README.md"]);
    assert.equal(problems.length, 1);
    assert.match(problems[0], /^021-bad name\.up\.sql: not a migration file name/);
  });

  it("an empty or absent folder is refused", () => {
    assert.deepEqual(checkMigrationFolder(folderWith([])).problems, ["no migration files at all."]);
    const absent = path.join(os.tmpdir(), "777-migration-chain-absent-folder");
    assert.match(checkMigrationFolder(absent).problems[0], /does not exist/);
  });

  it("reads the repository's own migrations folder without changing it", () => {
    const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
    const folder = repositoryMigrationFolder(repoRoot);
    const before = fs.readdirSync(folder).sort();
    const result = checkMigrationFolder(folder);
    assert.ok(result.highest !== null && result.highest >= 132);
    assert.deepEqual(fs.readdirSync(folder).sort(), before);
  });
});
