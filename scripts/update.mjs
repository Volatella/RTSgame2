// Keeps this folder on the latest version of the game's main branch on GitHub.
// Used by the launcher (npm run play) before the game starts, and by the game
// server while it runs (the "new version" button in the game).
// Plain JavaScript so it works before `npm install`.

import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';

const git = (args) => spawnSync('git', args, { encoding: 'utf8' });
const out = (args) => {
  const r = git(args);
  return r.status === 0 ? r.stdout.trim() : null;
};

/** The repository's main branch on GitHub (whatever it is called), e.g. "main". */
function mainBranch() {
  git(['remote', 'set-head', 'origin', '--auto']);
  const ref = out(['symbolic-ref', '--short', 'refs/remotes/origin/HEAD']);
  return ref ? ref.replace(/^origin\//, '') : null;
}

/** The library list in package-lock.json at a commit, without the game's own version number. */
function libraries(ref) {
  const text = out(['show', `${ref}:package-lock.json`]);
  if (!text) return '';
  try {
    const lock = JSON.parse(text);
    delete lock.version;
    if (lock.packages?.['']) delete lock.packages[''].version;
    return JSON.stringify(lock);
  } catch {
    return text;
  }
}

/**
 * Looks on GitHub for a newer version.
 * state: 'current' | 'behind' | 'dirty' (local edits, will not update) | 'offline' | 'nogit'
 */
export function checkForUpdate() {
  if (!existsSync('.git')) return { state: 'nogit' };
  if (git(['fetch', '--quiet', 'origin']).status !== 0) return { state: 'offline' };
  const branch = mainBranch();
  if (!branch) return { state: 'offline' };
  const remote = `origin/${branch}`;
  const current = out(['rev-parse', '--abbrev-ref', 'HEAD']);
  const behind = Number(out(['rev-list', '--count', `HEAD..${remote}`]) ?? 0);
  const needsSwitch = current !== branch;
  if (behind === 0 && !needsSwitch) return { state: 'current', branch };
  const dirty = (out(['status', '--porcelain', '--untracked-files=no']) ?? '') !== '';
  // Changed libraries in package-lock.json mean the launcher must run again
  // (a new version number alone does not count).
  const lockChanged = libraries('HEAD') !== libraries(remote);
  return { state: dirty ? 'dirty' : 'behind', branch, behind, lockChanged };
}

/** Moves this folder to the newest version of the main branch. Returns true on success. */
export function applyUpdate() {
  const info = checkForUpdate();
  if (info.state === 'current') return true;
  if (info.state !== 'behind') return false;
  const current = out(['rev-parse', '--abbrev-ref', 'HEAD']);
  if (current !== info.branch && git(['checkout', '--quiet', info.branch]).status !== 0) return false;
  return git(['merge', '--quiet', '--ff-only', `origin/${info.branch}`]).status === 0;
}
