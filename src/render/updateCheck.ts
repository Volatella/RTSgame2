// Asks the game server every few minutes whether a newer version has been
// merged on GitHub, and offers a button to switch to it. Only works when the
// game is started with the launcher or `npm run dev`; elsewhere it stays quiet.

const EVERY_MS = 3 * 60 * 1000;

interface Info {
  state: string;
  behind?: number;
  lockChanged?: boolean;
  applied?: boolean;
}

export function startUpdateCheck(box: HTMLElement): void {
  let offered = false;
  const show = (html: string) => {
    box.innerHTML = html;
    box.hidden = false;
  };
  const check = async () => {
    if (offered) return;
    let info: Info;
    try {
      const r = await fetch('/__update');
      if (!r.ok) return;
      info = await r.json();
    } catch {
      return;
    }
    if (info.state !== 'behind') return;
    offered = true;
    if (info.lockChanged) {
      show('<b>A new version of the game is ready.</b><br>It needs new libraries: close the black game window and press the Play button again.');
      return;
    }
    show('<b>A new version of the game is ready.</b><br>Updating restarts the match.<br><button id="update-now">Update now</button> <button id="update-later">Later</button>');
    box.querySelector<HTMLButtonElement>('#update-later')!.onclick = () => (box.hidden = true);
    box.querySelector<HTMLButtonElement>('#update-now')!.onclick = async () => {
      show('Updating…');
      try {
        const r: Info = await (await fetch('/__update', { method: 'POST' })).json();
        if (r.applied) setTimeout(() => location.reload(), 1500);
        else show('Could not update (local edits?). Close the game window and press Play again.');
      } catch {
        show('Could not update. Close the game window and press Play again.');
      }
    };
  };
  setTimeout(check, 5000);
  setInterval(check, EVERY_MS);
}
