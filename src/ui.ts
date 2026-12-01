// DOM overlay helpers: HUD, subtitles, bubbles, chat panel.
const $ = (id: string) => document.getElementById(id) as HTMLElement;

export class UI {
  hud = $('hud');
  subs = $('subs'); toasts = $('toasts'); bubbles = $('bubbles'); pings = $('pings');
  prompt = $('prompt'); holdring = $('holdring'); holdarc = $('holdarc');
  chat = $('chat'); chatlog = $('chatlog'); chatinput = $('chatinput') as HTMLInputElement;
  bubbleEls = new Map<number, { el: HTMLElement; until: number }>();
  tagEls = new Map<number, HTMLElement>();
  private lastPrompt = '';

  show(id: string, v: boolean) { $(id).classList.toggle('hidden', !v); }

  toast(html: string, kind = '', dur = 3.4) {
    const d = document.createElement('div'); d.className = 'toast serif ' + kind; d.innerHTML = html;
    this.toasts.appendChild(d);
    while (this.toasts.children.length > 3) this.toasts.firstElementChild?.remove();
    setTimeout(() => { d.style.transition = 'opacity .5s'; d.style.opacity = '0'; setTimeout(() => d.remove(), 500); }, dur * 1000);
  }

  sub(name: string, text: string) {
    const d = document.createElement('div'); d.className = 's';
    d.innerHTML = `<b>${esc(name)}:</b> ${esc(text)}`;
    this.subs.appendChild(d);
    while (this.subs.children.length > 3) this.subs.firstElementChild?.remove();
    const dur = 2500 + text.length * 55;
    setTimeout(() => { d.style.opacity = '0'; setTimeout(() => d.remove(), 500); }, dur);
  }

  bubble(id: number, name: string, text: string, now: number) {
    let b = this.bubbleEls.get(id);
    if (!b) { const el = document.createElement('div'); el.className = 'bubble'; this.bubbles.appendChild(el); b = { el, until: 0 }; this.bubbleEls.set(id, b); }
    b.el.innerHTML = `<b>${esc(name)}</b>${esc(text)}`;
    b.until = now + 2.6 + text.length * 0.05;
  }

  /** pos(id) returns screen coords or null when off screen / too far. */
  updateOverlays(now: number, ids: { id: number; name: string; sub: string; show: boolean }[], pos: (id: number, high: boolean) => { x: number; y: number } | null) {
    for (const [id, b] of this.bubbleEls) {
      const p = now < b.until ? pos(id, true) : null;
      if (!p) { b.el.style.display = 'none'; if (now >= b.until) { b.el.remove(); this.bubbleEls.delete(id); } continue; }
      b.el.style.display = 'block'; b.el.style.left = Math.max(140, Math.min(window.innerWidth - 140, p.x)) + 'px'; b.el.style.top = Math.max(60, p.y) + 'px';
    }
    for (const t of ids) {
      let el = this.tagEls.get(t.id);
      if (!el) { el = document.createElement('div'); el.className = 'tag'; this.bubbles.appendChild(el); this.tagEls.set(t.id, el); }
      const busy = this.bubbleEls.has(t.id);
      const p = t.show && !busy ? pos(t.id, false) : null;
      if (!p) { el.style.display = 'none'; continue; }
      el.style.display = 'block'; el.style.left = p.x + 'px'; el.style.top = p.y + 'px';
      el.innerHTML = `${esc(t.name)}<i>${esc(t.sub)}</i>`;
    }
  }
  clearOverlays() {
    for (const b of this.bubbleEls.values()) b.el.remove(); this.bubbleEls.clear();
    for (const t of this.tagEls.values()) t.remove(); this.tagEls.clear();
    this.subs.innerHTML = ''; this.toasts.innerHTML = ''; this.pings.innerHTML = '';
  }

  ping(x: number, y: number, color = '#ff3a2a') {
    const d = document.createElement('div'); d.className = 'ping'; d.style.left = x + 'px'; d.style.top = y + 'px'; d.style.borderColor = color;
    this.pings.appendChild(d); setTimeout(() => d.remove(), 1000);
  }

  setPrompt(html: string | null) {
    if (html === this.lastPrompt) return;
    this.lastPrompt = html ?? '';
    if (!html) { this.prompt.classList.add('hidden'); return; }
    this.prompt.classList.remove('hidden'); this.prompt.innerHTML = html;
  }
  setHold(frac: number | null) {
    if (frac === null) { this.holdring.classList.add('hidden'); return; }
    this.holdring.classList.remove('hidden');
    this.holdarc.setAttribute('stroke-dashoffset', String(169.6 * (1 - Math.max(0, Math.min(1, frac)))));
  }

  // ---------------- chat
  chatMsg(who: 'me' | 'npc' | 'sys', text: string) {
    const d = document.createElement('div'); d.className = 'msg ' + who; d.textContent = text;
    this.chatlog.appendChild(d); this.chatlog.scrollTop = this.chatlog.scrollHeight;
  }
}

export function esc(s: string) { return s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string)); }
export { $ };
