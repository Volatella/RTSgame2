// "What's new": on the first start after an update, a panel lists every
// change since the version you last played, read from CHANGELOG.md. The
// version you have seen is remembered in localStorage.

import changelog from '../CHANGELOG.md?raw';

const KEY = 'rts2d.seen';
/** When there is no record of what you have seen, show this many of the newest entries. */
const FIRST_TIME = 15;

interface Entry {
  version: number[];
  title: string;
  body: string;
}

const parseVersion = (v: string) => v.replace(/^v/, '').split('.').map(Number);
function newer(a: number[], b: number[]): boolean {
  for (let i = 0; i < Math.max(a.length, b.length); i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0);
  return false;
}

function entries(): Entry[] {
  const out: Entry[] = [];
  for (const sec of changelog.split(/^## /m).slice(1)) {
    const [head, ...rest] = sec.split('\n');
    const m = /^(v[\d.]+)\s*:?\s*(.*)$/.exec(head.trim());
    if (!m) continue;
    out.push({ version: parseVersion(m[1]), title: `${m[1]}: ${m[2]}`, body: rest.join('\n').trim() });
  }
  return out;
}

/** A little markdown: bullet lists (nested by indent), **bold** and `code`. */
function md(text: string): string {
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const inline = (s: string) => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`(.+?)`/g, '<code>$1</code>');
  let html = '';
  let depth = 0;
  for (const line of text.split('\n')) {
    const m = /^(\s*)- (.*)$/.exec(line);
    if (!m) {
      if (line.trim()) html += `${'</ul>'.repeat(depth)}<p>${inline(line.trim())}</p>`;
      if (line.trim()) depth = 0;
      continue;
    }
    const d = Math.floor(m[1].length / 2) + 1;
    while (depth < d) {
      html += '<ul>';
      depth++;
    }
    while (depth > d) {
      html += '</ul>';
      depth--;
    }
    html += `<li>${inline(m[2])}</li>`;
  }
  return html + '</ul>'.repeat(depth);
}

/**
 * Show what changed since the version last seen, if anything. Returns true
 * if the panel is open; `onClose` runs when it is closed. `again`: show the
 * newest entries whatever was seen (from the settings).
 */
export function showNews(root: HTMLElement, version: string, onClose: () => void, again = false): boolean {
  const seen = again ? null : localStorage.getItem(KEY);
  const all = entries();
  const list = seen ? all.filter((e) => newer(e.version, parseVersion(seen))) : all.slice(0, FIRST_TIME);
  if (!list.length) {
    localStorage.setItem(KEY, version);
    return false;
  }
  root.innerHTML =
    `<div class="nbox"><div class="nhead"><h2>What's new</h2><span class="muted">${seen ? `since ${seen}` : 'lately'} · ${list.length} update${list.length === 1 ? '' : 's'}</span></div>` +
    `<div class="nlist">${list.map((e) => `<h3>${e.title.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</h3>${md(e.body)}`).join('')}</div>` +
    `<div class="nfoot"><button id="newsx">Play</button></div></div>`;
  root.hidden = false;
  const close = () => {
    root.hidden = true;
    localStorage.setItem(KEY, version);
    window.removeEventListener('keydown', key, true);
    onClose();
  };
  const key = (e: KeyboardEvent) => {
    if (e.code === 'Escape' || e.code === 'Enter') {
      e.stopPropagation();
      e.preventDefault();
      close();
    }
  };
  window.addEventListener('keydown', key, true);
  root.querySelector('#newsx')!.addEventListener('click', close);
  return true;
}
