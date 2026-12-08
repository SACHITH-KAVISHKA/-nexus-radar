// Glass toast notifications with de-duplication so flaky feeds don't spam the screen.
import { icon } from './icons.js';

const TYPES = {
  info: { icon: 'info', color: 'text-cyan-300', ring: 'border-cyan-400/30' },
  success: { icon: 'circle-check', color: 'text-emerald-300', ring: 'border-emerald-400/30' },
  warn: { icon: 'triangle-alert', color: 'text-amber-300', ring: 'border-amber-400/30' },
  error: { icon: 'circle-x', color: 'text-rose-300', ring: 'border-rose-400/30' },
};

const recent = new Map();
const DEDUPE_MS = 60_000;

export function toast(message, { type = 'info', title, key, ttl = 5000 } = {}) {
  const root = document.getElementById('toasts');
  if (!root) return;
  const dedupeKey = key || `${type}:${title}:${message}`;
  const last = recent.get(dedupeKey);
  if (last && Date.now() - last < DEDUPE_MS) return;
  recent.set(dedupeKey, Date.now());

  const t = TYPES[type] || TYPES.info;
  const el = document.createElement('div');
  el.className = `toast hud-panel border ${t.ring} flex items-start gap-3 px-3.5 py-3 text-[13px]`;
  el.setAttribute('role', type === 'error' ? 'alert' : 'status');
  el.innerHTML = `
    <span class="${t.color} mt-0.5">${icon(t.icon, 'w-4 h-4')}</span>
    <div class="flex-1 min-w-0">
      ${title ? `<div class="font-semibold text-slate-100 mb-0.5">${title}</div>` : ''}
      <div class="text-slate-300 leading-snug">${message}</div>
    </div>
    <button class="text-slate-500 hover:text-slate-200 -mr-1" aria-label="Dismiss">${icon('x', 'w-3.5 h-3.5')}</button>`;
  const close = () => {
    el.classList.add('is-leaving');
    setTimeout(() => el.remove(), 300);
  };
  el.querySelector('button').addEventListener('click', close);
  root.prepend(el);
  while (root.children.length > 4) root.lastElementChild.remove();
  setTimeout(close, ttl);
}
