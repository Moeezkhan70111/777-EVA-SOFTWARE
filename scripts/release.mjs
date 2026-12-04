// ONE COMMAND TO SHIP A NEW VERSION, from the developer PC.
//
//   npm run release              patch: 0.3.1 -> 0.3.2
//   npm run release -- minor     0.3.1 -> 0.4.0
//   npm run release -- major     0.3.1 -> 1.0.0
//   npm run release -- --dry-run rehearse: changes nothing, publishes nothing
//
// WHAT IT DOES, in order. Every step must succeed before the next is attempted.
//
//   1. refuses unless the tree is clean, the migration chain is whole (migrationChain.mjs), GH_TOKEN is set, and
//      the version argument is sane
//   2. bumps apps/desktop/package.json
//   3. commits that bump and tags it
//   4. pushes the commit and the tag
//   5. builds every workspace, then the signed-or-unsigned Windows installer
//   6. creates the GitHub release ONCE, as a DRAFT the office PCs cannot see (or resumes one)
//   7. packages the installer, publishing nothing
//   8. verifies the artifacts on disk
//   9. uploads them into the draft
//  10. reads the draft back and refuses unless every asset is whole, then makes it PUBLIC
//  11. reads the published release back and warns if it is not what it should be
//
// The draft-first order is scripts/releasePublication.mjs: a public release never exists before
// its installer and latest.yml do.
//
// WHY THE TREE MUST BE CLEAN FIRST. electron-builder copies `migrations/sqlite` out of the
// WORKING TREE, so a build from a dirty tree can ship a migration that exists in no commit --
// and `write-build-info.mjs --strict` refuses such a build anyway. Checking before the bump
// also means this script can never sweep somebody's unrelated work into a release commit.
//
// WHY IT PUSHES BEFORE PUBLISHING. electron-builder creates the GitHub release through the API.
// If the tag is not on the remote yet, GitHub attaches the release to whatever the default
// branch currently points at -- so the release would claim a commit that is not the one built.
// Pushing first makes the tag the truth.
//
// THE TOKEN IS NEVER WRITTEN ANYWHERE. GH_TOKEN is read from this operator's environment and
// handed to electron-builder as an environment variable. It is not logged, not committed, and
// not baked into the installer -- see the publish block in apps/desktop/electron-builder.yml.

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import url from "node:url";
import { checkMigrationFolder, repositoryMigrationFolder } from "./migrationChain.mjs";
import { ReleaseStop, findOrCreateDraft, publishDraft, uploadAssets, verifyDraft } from "./releasePublication.mjs";

const here = path.dirname(url.fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "..");
const desktopPackageJson = path.join(repoRoot, "apps", "desktop", "package.json");

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");

// TWO HALVES, SEPARABLE, because the machine that decides a version is no longer the machine
// that can build one. Smart App Control blocks the NSIS build here (docs/36 section 9a), so
// releases are built in CI -- but the version bump, the commit and the tag stay a deliberate
// local act by a person.
//
//   --prepare-only   preflight, bump, commit, tag, push. No build, no publish. Run locally.
//   --publish-only   create the release once, package, GATE, upload, verify. Run by CI,
//                    against a tag that already exists. Never bumps, commits, tags or pushes.
//
// With neither flag the script behaves exactly as before: the whole thing end to end.
const prepareOnly = args.includes("--prepare-only");
const publishOnly = args.includes("--publish-only");

if (prepareOnly && publishOnly) {
  console.error("\nRELEASE STOPPED: --prepare-only and --publish-only are opposite halves. Pass one.");
  process.exit(1);
}

const bumpKind = args.find((arg) => !arg.startsWith("--")) ?? "patch";

const BUMPS = new Set(["patch", "minor", "major"]);

/** Stops the release with a reason the operator can act on. Nothing is left half-done. */
function refuse(reason, detail) {
  console.error(`\nRELEASE STOPPED: ${reason}`);
  if (detail) console.error(`\n${detail}`);
  process.exit(1);
}

const run = (command, commandArgs, options = {}) =>
  execFileSync(command, commandArgs, { cwd: repoRoot, encoding: "utf-8", stdio: "pipe", ...options }).trim();

/** Runs a build/publish step with its output on screen, since these take minutes. */
const runVisible = (command, commandArgs, options = {}) =>
  execFileSync(command, commandArgs, { cwd: repoRoot, stdio: "inherit", ...options });

const TOTAL_STEPS = 11;
const step = (number, text) => console.log(`\n[${String(number)}/${String(TOTAL_STEPS)}] ${text}`);

// ─── 1. Preflight ────────────────────────────────────────────────────────────

if (!BUMPS.has(bumpKind)) {
  refuse(
    `"${bumpKind}" is not a version bump.`,
    "Use one of:\n  npm run release\n  npm run release -- minor\n  npm run release -- major"
  );
}

let branch;
let status;
try {
  branch = run("git", ["rev-parse", "--abbrev-ref", "HEAD"]);
  status = run("git", ["status", "--porcelain"]);
} catch {
  refuse("this is not a git repository, so there is nothing to tag or publish from.");
}

if (status.length > 0) {
  refuse(
    "the working tree has uncommitted changes.",
    `Commit or stash them first — a release must be reproducible from a commit, and\n` +
      `electron-builder copies migrations out of the working tree.\n\n${status}`
  );
}

// THE MIGRATION CHAIN THIS BUILD WOULD SHIP, read from the files themselves, in every mode (CI's --publish-only too)
// and before anything is bumped, tagged, pushed or built. A gap is how 134 ships without 133, and a PC that has applied a
// migration this build lacks refuses to open (docs/14, Release workflow).
const migrationChain = checkMigrationFolder(repositoryMigrationFolder(repoRoot));
if (migrationChain.problems.length > 0) {
  refuse(
    "the local migration chain is incomplete or invalid, so this build must not ship.",
    `${migrationChain.problems.map((problem) => `  - ${problem}`).join("\n")}\n\n` +
      "Nothing has been changed. Bring every migration of the chain onto this branch (docs/14, docs/60)."
  );
}

// --prepare-only publishes nothing, so it must not demand a publishing credential.
if (!dryRun && !prepareOnly && !process.env.GH_TOKEN) {
  refuse(
    "GH_TOKEN is not set, so the installer could not be published.",
    "Set it to a GitHub token with write access to the releases of\n" +
      "Moeezkhan70111/777-EVA-SOFTWARE, in this terminal only:\n\n" +
      "  $env:GH_TOKEN = \"<token>\"      (PowerShell)\n\n" +
      "Nothing has been changed. Rehearse without a token using:\n\n" +
      "  npm run release -- --dry-run"
  );
}

const manifest = JSON.parse(fs.readFileSync(desktopPackageJson, "utf-8"));
const currentVersion = String(manifest.version ?? "");
const parts = /^(\d+)\.(\d+)\.(\d+)$/.exec(currentVersion);
if (!parts) {
  refuse(`apps/desktop/package.json has version "${currentVersion}", which is not X.Y.Z.`);
}

const [major, minor, patch] = parts.slice(1).map(Number);
const bumpedVersion =
  bumpKind === "major"
    ? `${String(major + 1)}.0.0`
    : bumpKind === "minor"
      ? `${String(major)}.${String(minor + 1)}.0`
      : `${String(major)}.${String(minor)}.${String(patch + 1)}`;

// PUBLISH-ONLY PUBLISHES WHAT IS ALREADY COMMITTED. It must not invent a new version: the tag
// was pushed by --prepare-only and CI is checked out at it, so the version in package.json IS
// the release. Bumping here would publish a version no tag describes.
const nextVersion = publishOnly ? currentVersion : bumpedVersion;
const tag = `v${nextVersion}`;

// The tag check inverts between the halves, and getting it backwards is how you either
// re-release a shipped version or publish one nothing points at.
const tagExists = run("git", ["tag", "--list", tag]).length > 0;
if (publishOnly) {
  if (!tagExists) {
    refuse(
      `the tag ${tag} does not exist, so there is nothing to publish.`,
      "--publish-only publishes an already-tagged version. Run --prepare-only first, or check\n" +
        "that this checkout has the tag (CI needs the tag fetched, not just the branch)."
    );
  }
} else if (tagExists) {
  refuse(`the tag ${tag} already exists.`, "That version has been released. Nothing has been changed.");
}

const mode = prepareOnly ? " (PREPARE ONLY — bump, commit, tag, push; no build, no publish)"
  : publishOnly ? " (PUBLISH ONLY — build, gate, upload; no bump, no commit, no tag, no push)"
  : "";
console.log(`777 ERP release${dryRun ? " (DRY RUN — nothing will be changed or published)" : mode}`);
console.log(`  branch        ${branch}`);
console.log(
  publishOnly ? `  version       ${currentVersion} (already tagged)` : `  version       ${currentVersion} -> ${nextVersion}`
);
console.log(`  tag           ${tag}`);
console.log(`  publishing to github.com/Moeezkhan70111/777-EVA-SOFTWARE (private)`);

if (dryRun) {
  step(1, "Preflight passed.");
  console.log("\nDry run complete. The tree is clean, the version is valid and the tag is free.");
  console.log("Nothing was bumped, committed, pushed, built or published.");
  process.exit(0);
}

// ─── 2. Bump ─────────────────────────────────────────────────────────────────

// Owner and repo come from electron-builder.yml rather than being written here a second time.
// Resolved before the steps because both halves need it: --prepare-only prints the workflow URL,
// --publish-only talks to the API.
const releaseApi = (() => {
  const yml = fs.readFileSync(path.join(repoRoot, "apps", "desktop", "electron-builder.yml"), "utf8");
  const owner = /^\s*owner:\s*(\S+)\s*$/m.exec(yml)?.[1];
  const repo = /^\s*repo:\s*(\S+)\s*$/m.exec(yml)?.[1];
  if (!owner || !repo) {
    refuse("the publish target could not be read from electron-builder.yml, so nothing was published.");
  }
  return { owner, repo, base: `https://api.github.com/repos/${owner}/${repo}` };
})();

// Steps 2 to 4 change the repository. --publish-only skips all three: CI is checked out at a
// tag somebody else pushed and must never write history.
let revertBump = () => {};

if (!publishOnly) {
step(2, `Bumping apps/desktop/package.json to ${nextVersion}`);
// Rewritten rather than regenerated, so key order and formatting survive and the release commit
// is a one-line diff somebody can read.
const original = fs.readFileSync(desktopPackageJson, "utf-8");
const bumped = original.replace(`"version": "${currentVersion}"`, `"version": "${nextVersion}"`);
if (bumped === original) {
  refuse(`could not find "version": "${currentVersion}" in apps/desktop/package.json to replace.`);
}
fs.writeFileSync(desktopPackageJson, bumped, "utf-8");

/** Puts the version back when a later step fails, so a stopped release leaves nothing behind. */
revertBump = () => {
  try {
    fs.writeFileSync(desktopPackageJson, original, "utf-8");
    console.error("The version bump has been undone.");
  } catch {
    console.error(`COULD NOT UNDO the version bump. Set version back to ${currentVersion} in ${desktopPackageJson}.`);
  }
};

// ─── 3. Commit and tag ───────────────────────────────────────────────────────

step(3, `Committing and tagging ${tag}`);
try {
  run("git", ["add", "apps/desktop/package.json"]);
  run("git", ["commit", "-m", `chore(desktop): release ${nextVersion}`]);
  run("git", ["tag", "-a", tag, "-m", `777 ERP ${nextVersion}`]);
} catch (error) {
  revertBump();
  refuse("the release commit could not be created.", String(error));
}

// ─── 4. Push ─────────────────────────────────────────────────────────────────

step(4, `Pushing ${branch} and ${tag}`);
try {
  run("git", ["push", "origin", `${branch}`]);
  run("git", ["push", "origin", tag]);
} catch (error) {
  refuse(
    "the commit and tag could not be pushed, so nothing was published.",
    `The release commit and tag exist locally. Push them yourself and re-run, or remove them:\n\n` +
      `  git tag -d ${tag}\n  git reset --hard HEAD~1\n\n${String(error)}`
  );
}
}

if (prepareOnly) {
  console.log(`\n777 ERP ${nextVersion} is prepared: ${tag} is committed and pushed.`);
  console.log("\nNothing was built and nothing was published. CI does that half, because Smart App");
  console.log("Control blocks the NSIS build on this machine (docs/36 section 9a).");
  console.log("\nNext: run the \"Release Windows installer\" workflow against this tag:");
  console.log(`  https://github.com/${releaseApi.owner}/${releaseApi.repo}/actions/workflows/release-windows.yml`);
  console.log(`  tag: ${tag}`);
  process.exit(0);
}

// ─── 5. Build ────────────────────────────────────────────────────────────────

step(5, "Building every workspace and the Windows installer");
try {
  runVisible("npm", ["run", "build"], { shell: true });
} catch {
  refuse(
    "the build failed, so nothing was published.",
    `The release commit ${tag} is already pushed. Fix the build and release the next patch —\n` +
      `do not rewrite a pushed tag.`
  );
}

// ─── 6. Create the GitHub release, once ──────────────────────────────────────
//
// WHY THIS EXISTS. electron-builder publishes each artifact through its own publisher, and they
// run concurrently. Every release so far produced TWO GitHub releases for one tag, because both
// publishers checked, both saw "release doesn't exist", and both created one. The log said so
// twice and nobody read it twice:
//
//   • creating GitHub release  reason=release doesn't exist tag=v0.3.3
//   • creating GitHub release  reason=release doesn't exist tag=v0.3.3
//
// The artifacts then split across the two. Verified on the published releases:
//
//   id=421101297  v0.3.3  777-ERP-Setup-0.3.3.exe.blockmap
//   id=421101299  v0.3.3  777-ERP-Setup-0.3.3.exe, latest.yml
//
// TWO CONSEQUENCES. The blockmap is orphaned on a release of its own, so electron-updater never
// finds it beside the installer and every update is a full download instead of a delta. Worse,
// which duplicate GitHub calls "latest" decides whether `latest.yml` is reachable at all -- and
// an update check that lands on the blockmap-only release finds no feed and silently does
// nothing. 0.3.2 and 0.3.3 both happened to pick the right one. That is luck, and the whole
// update mechanism was resting on it.
//
// Creating the release here, before electron-builder runs, removes the race: both publishers
// find an existing release and upload into it.

/** GitHub REST, with the token in the header and never in a URL or a log line. */
const github = async (method, pathname, body) => {
  const response = await fetch(`${releaseApi.base}${pathname}`, {
    method,
    headers: {
      authorization: `Bearer ${process.env.GH_TOKEN}`,
      accept: "application/vnd.github+json",
      "user-agent": "777-erp-release",
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: response.status, text: await response.text() };
};

/** Runs one releasePublication step, turning its ReleaseStop into this script's refusal. */
const publicationStep = async (work) => {
  try {
    return await work();
  } catch (error) {
    // The messages are GitHub's and this module's; the token only ever goes in a header.
    if (error instanceof ReleaseStop) refuse(error.message, error.detail);
    refuse("GitHub could not be reached, so the release was left as it was.", String(error));
  }
};

// AS A DRAFT (releasePublication.mjs): until step 10 nothing here is visible to the office PCs, so
// none of them is ever answered "no latest.yml" while this build runs. Created before the build so
// an already-published tag is refused in seconds rather than after ten minutes of packaging.
step(6, `Creating the GitHub release for ${tag} as a draft`);
const draft = await publicationStep(() => findOrCreateDraft({ github, tag, name: `777 ERP ${nextVersion}` }));
const releaseId = draft.id;
console.log(
  draft.reused
    ? `  a draft for ${tag} already exists (id ${String(releaseId)}) — resuming it, keeping ${String(draft.assets.length)} asset(s) already there if whole.`
    : `  created draft ${String(releaseId)}, the only release for ${tag}. No PC can see it yet.`
);

// ─── 7. Package, WITHOUT publishing ──────────────────────────────────────────
//
// NOTHING IS UPLOADED UNTIL IT HAS BEEN CHECKED. electron-builder used to package and publish in
// one call, which meant the first thing to see the artifacts was GitHub. Two consequences of
// that order already bit:
//
//   * a failed build left a 0.15 MB stub, and only a human noticed;
//   * electron-builder's concurrent publishers each created a release for the same tag, and the
//     assets split across the two -- the blockmap on one, latest.yml on the other.
//
// So: package with --publish never, run the gate, and upload the exact files the gate approved.
// electron-builder never publishes, which removes the duplicate-publisher race at the root
// rather than working around it.
//
// GH_TOKEN is deliberately NOT passed to this step. It does not need one, and electron-builder
// publishes implicitly in CI when it finds a token and no explicit policy.
const desktopDir = path.join(repoRoot, "apps", "desktop");
const { GH_TOKEN: _withheldFromPackaging, ...packagingEnv } = process.env;

step(7, "Packaging the installer (publishing nothing)");
try {
  runVisible("npx", ["electron-builder", "--win", "--config", "electron-builder.yml", "--publish", "never"], {
    cwd: desktopDir,
    shell: true,
    env: packagingEnv,
  });
} catch {
  refuse(
    "the installer could not be built, so nothing was published.",
    `The release commit ${tag} is already pushed. Fix the build and release the next patch --\n` +
      `do not rewrite a pushed tag.`
  );
}

// ─── 8. Gate: is it a whole installer that matches its own feed? ─────────────

step(8, "Verifying the artifacts before anything is uploaded");
try {
  runVisible("node", ["./scripts/verify-artifacts.mjs"], { cwd: desktopDir, shell: true });
} catch {
  refuse(
    "the built artifacts did not pass verification, so NOTHING was uploaded.",
    `The release ${tag} exists on GitHub only as a DRAFT, which no PC can see. Fix the build and\n` +
      `release the next patch -- do not rewrite a pushed tag. The failed artifacts are in apps/desktop/release.`
  );
}

// ─── 9. Upload exactly what was verified ─────────────────────────────────────
//
// Asset names come from latest.yml, not from the filenames on disk: electron-builder replaces
// spaces for the upload ("777 ERP Setup 0.3.5.exe" becomes "777-ERP-Setup-0.3.5.exe"), and
// latest.yml is what every computer reads to decide what to fetch. Upload under the on-disk name
// and electron-updater would ask GitHub for a file that is not there.

step(9, "Uploading the verified assets into the draft");
const releaseDir = path.join(desktopDir, "release");
const latestYml = fs.readFileSync(path.join(releaseDir, "latest.yml"), "utf-8");
const feedName = /^\s*path:\s*'?"?([^\s'"]+)'?"?\s*$/m.exec(latestYml)?.[1];
const feedSize = Number(/^\s*size:\s*(\d+)\s*$/m.exec(latestYml)?.[1] ?? "0");
if (!feedName || !feedSize) {
  refuse("latest.yml does not name the installer, so the assets could not be uploaded correctly.");
}

const installerOnDisk = fs
  .readdirSync(releaseDir)
  .filter((name) => name.toLowerCase().endsWith(".exe") && !name.includes("__uninstaller"))
  .map((name) => ({ name, full: path.join(releaseDir, name), size: fs.statSync(path.join(releaseDir, name)).size }))
  .find((candidate) => candidate.size === feedSize);
if (!installerOnDisk) {
  refuse("the installer latest.yml describes is not on disk, so there is nothing to upload.");
}

const uploads = [
  { as: feedName, from: installerOnDisk.full, type: "application/octet-stream" },
  { as: `${feedName}.blockmap`, from: `${installerOnDisk.full}.blockmap`, type: "application/octet-stream" },
  { as: "latest.yml", from: path.join(releaseDir, "latest.yml"), type: "text/yaml" },
].map((upload) => {
  if (!fs.existsSync(upload.from)) {
    refuse(`${path.basename(upload.from)} is missing, so the release would be incomplete. It stays a draft.`);
  }
  const size = fs.statSync(upload.from).size;
  if (size <= 0) refuse(`${path.basename(upload.from)} is empty, so the release would be incomplete. It stays a draft.`);
  return { ...upload, size };
});

/** One POST to uploads.github.com, with the token in the header and never in the URL. */
const uploadAsset = async (name, upload) => {
  const body = fs.readFileSync(upload.from);
  const response = await fetch(
    `https://uploads.github.com/repos/${releaseApi.owner}/${releaseApi.repo}/releases/${String(releaseId)}/assets?name=${encodeURIComponent(name)}`,
    {
      method: "POST",
      headers: {
        authorization: `Bearer ${process.env.GH_TOKEN}`,
        accept: "application/vnd.github+json",
        "user-agent": "777-erp-release",
        "content-type": upload.type,
        "content-length": String(body.byteLength),
      },
      body,
    }
  );
  return { status: response.status, text: await response.text() };
};

await publicationStep(() =>
  uploadAssets({ github, uploadAsset, existingAssets: draft.assets, uploads, log: (line) => console.log(line) })
);

// ─── 10. Verify the draft on GitHub, then make it public ─────────────────────
//
// THE ONLY MOMENT THE OFFICE PCs CAN SEE THIS VERSION. Read back from GitHub, not from what this
// script believes it sent: every asset present, fully uploaded, the size it is on disk, the right
// tag. Anything short of that refuses, and the release stays an invisible draft.

step(10, "Verifying the draft on GitHub, then publishing it");
await publicationStep(() =>
  verifyDraft({ github, releaseId, tag, expected: uploads.map((upload) => ({ name: upload.as, size: upload.size })) })
);
console.log(`  every asset is on the draft, whole: ${uploads.map((upload) => upload.as).join(", ")}`);
await publicationStep(() => publishDraft({ github, releaseId, tag }));
console.log(`  ${tag} is public and the latest release. The office PCs see it on their next check.`);

// ─── 11. Confirm what actually landed ────────────────────────────────────────
//
// Not decoration. The two failures this release path has actually had were both SILENT: a tag
// pushed with nothing behind it, and artifacts split across duplicate releases. Both would have
// been caught here in a second.

step(11, "Confirming the published release");
try {
  const all = await github("GET", "/releases?per_page=100");
  const releases = JSON.parse(all.text).filter((release) => release.tag_name === tag);

  if (releases.length !== 1) {
    console.warn(`\n  WARNING: ${String(releases.length)} releases exist for ${tag}, expected 1.`);
    console.warn("  Artifacts may be split across them, which breaks the update feed. Merge them by hand.");
  }

  const names = releases.flatMap((release) => release.assets.map((asset) => asset.name));
  const missing = ["latest.yml"].filter((needed) => !names.includes(needed));
  if (missing.length > 0) {
    console.warn(`\n  WARNING: ${missing.join(", ")} is not on the release.`);
    console.warn("  Without latest.yml no computer can see this version. Upload it from apps/desktop/release.");
  }
  if (!names.some((name) => name.endsWith(".blockmap"))) {
    console.warn("\n  NOTE: no .blockmap was uploaded, so updates are full downloads rather than deltas.");
  }
  if (releases.length === 1 && missing.length === 0) {
    console.log(`  one release for ${tag}, carrying: ${names.join(", ")}`);
  }
} catch (error) {
  console.warn(`\n  WARNING: could not confirm the release: ${String(error)}`);
  console.warn("  Check it by hand before telling anyone the update has shipped.");
}

console.log(`\n777 ERP ${nextVersion} is published.`);
console.log("\nThe office PCs pick it up within two minutes (15 s after a start). Each one needs");
console.log("ERP_UPDATE_TOKEN set, or it will keep running the version it has — see docs.");
console.log("\nNOTE: the installer is unsigned until a code-signing certificate exists (docs/25),");
console.log("so Windows will warn before each update installs.");
