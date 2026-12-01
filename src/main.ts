import { Game } from './game';

const container = document.getElementById('game') as HTMLElement;
let game: Game | null = null;
let last = performance.now();

function boot() {
  if (game) return;
  if (container.clientWidth < 2 || container.clientHeight < 2) { requestAnimationFrame(boot); return; }
  game = new Game(container);
  (window as unknown as { __game: Game }).__game = game;
  const ro = new ResizeObserver(() => { if (container.clientWidth >= 2 && container.clientHeight >= 2) game?.resize(); });
  ro.observe(container);
  last = performance.now();
  requestAnimationFrame(loop);
}

function loop(now: number) {
  const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
  last = now;
  game?.frame(dt);
  requestAnimationFrame(loop);
}

boot();
