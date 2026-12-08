// Lucide icon strings (rendered from the UMD bundle's icon nodes) and custom rotatable map-marker SVGs.
import { COLORS } from '../config.js';

const pascal = (name) => name.replace(/(^|-)(\w)/g, (_, __, c) => c.toUpperCase());
const esc = (v) => String(v).replace(/&/g, '&amp;').replace(/"/g, '&quot;');
const attrs = (obj) => Object.entries(obj).map(([k, v]) => `${k}="${esc(v)}"`).join(' ');
const cache = new Map();

export function icon(name, cls = 'w-4 h-4') {
  const key = `${name}|${cls}`;
  if (cache.has(key)) return cache.get(key);
  const node = window.lucide?.icons?.[pascal(name)];
  let out = `<span class="${cls} inline-block"></span>`;
  if (node) {
    const [, svgAttrs, children] = node;
    const inner = children.map(([tag, a]) => `<${tag} ${attrs(a)}/>`).join('');
    out = `<svg ${attrs({ ...svgAttrs, class: `lucide lucide-${name} ${cls}`, 'aria-hidden': 'true' })}>${inner}</svg>`;
  }
  cache.set(key, out);
  return out;
}

// --- Map markers: all drawn nose-up (heading 0 = north) so CSS rotate(heading) is exact. ---

export function planeSvg(color = COLORS.plane, onGround = false) {
  const fill = onGround ? '#94a3b8' : color;
  return `<svg viewBox="0 0 32 32">
    <path d="M16 1.6c1.1 0 1.9 1 1.9 2.2v8.1l11 6.6v2.9l-11-3.4v6.6l3.2 2.4v2.3L16 28.1l-5.1 1.2V27l3.2-2.4V18l-11 3.4v-2.9l11-6.6V3.8c0-1.2.8-2.2 1.9-2.2z"
      fill="${fill}" fill-opacity=".92" stroke="#ecfeff" stroke-width=".9" stroke-linejoin="round"/>
    <path d="M16 4v20" stroke="#0b1120" stroke-opacity=".35" stroke-width=".8"/>
  </svg>`;
}

const SHIP_FILL = {
  cargo: '#10b981', tanker: '#14b8a6', passenger: '#6ee7b7', fishing: '#34d399',
  tug: '#a7f3d0', pleasure: '#5eead4', sailing: '#99f6e4', other: '#10b981',
};

export function shipSvg(category = 'cargo', moored = false) {
  const fill = SHIP_FILL[category] || SHIP_FILL.other;
  const small = ['fishing', 'tug', 'pleasure', 'sailing'].includes(category);
  const hull = small
    ? 'M16 5 L20 12 V24 Q20 27.5 16 27.5 Q12 27.5 12 24 V12 Z'
    : 'M16 1.5 L21 9 V26.5 Q21 30.5 16 30.5 Q11 30.5 11 26.5 V9 Z';
  const deck = small
    ? '<rect x="13.8" y="17" width="4.4" height="4" rx=".8" fill="#052e1f" fill-opacity=".55"/>'
    : `<rect x="12.8" y="11" width="6.4" height="3" rx=".5" fill="#052e1f" fill-opacity=".45"/>
       <rect x="12.8" y="15" width="6.4" height="3" rx=".5" fill="#052e1f" fill-opacity=".45"/>
       <rect x="12.8" y="19" width="6.4" height="2.4" rx=".5" fill="#052e1f" fill-opacity=".45"/>
       <rect x="12.4" y="23.2" width="7.2" height="4" rx="1" fill="#ecfdf5" fill-opacity=".85"/>`;
  return `<svg viewBox="0 0 32 32" opacity="${moored ? 0.7 : 1}">
    <path d="${hull}" fill="${fill}" fill-opacity=".9" stroke="#ecfdf5" stroke-width=".9" stroke-linejoin="round"/>
    ${deck}
    ${moored ? '' : '<path d="M16 1.5 V-3" stroke="#ecfdf5" stroke-opacity=".6" stroke-width="1" stroke-dasharray="1.5 1.5"/>'}
  </svg>`;
}

export function vehicleSvg(type = 'car', color = COLORS.vehicle) {
  if (type === 'sensor') {
    // live traffic measurement station: congestion-coloured ring, arrow points along the road bearing
    return `<svg viewBox="0 0 32 32">
      <circle cx="16" cy="16" r="12.5" fill="#0b1120" fill-opacity=".85" stroke="${color}" stroke-width="3"/>
      <path d="M16 6.5 L21 15 H17.6 V24 H14.4 V15 H11 Z" fill="${color}"/>
    </svg>`;
  }
  if (type === 'truck' || type === 'bus') {
    const isBus = type === 'bus';
    return `<svg viewBox="0 0 32 32">
      <rect x="10" y="2" width="12" height="28" rx="${isBus ? 3 : 1.5}" fill="${color}" fill-opacity=".92" stroke="#fffbeb" stroke-width=".9"/>
      <rect x="11.5" y="4" width="9" height="${isBus ? 3.5 : 5}" rx="1" fill="#1c1003" fill-opacity=".6"/>
      ${isBus ? '<path d="M11.5 10h9M11.5 15h9M11.5 20h9M11.5 25h9" stroke="#1c1003" stroke-opacity=".35"/>' : '<path d="M10 10.5h12" stroke="#1c1003" stroke-opacity=".55" stroke-width="1.2"/>'}
    </svg>`;
  }
  if (type === 'moto') {
    return `<svg viewBox="0 0 32 32"><rect x="13.5" y="6" width="5" height="20" rx="2.5" fill="${color}" stroke="#fffbeb" stroke-width=".9"/></svg>`;
  }
  return `<svg viewBox="0 0 32 32">
    <rect x="10" y="4" width="12" height="24" rx="4.5" fill="${color}" fill-opacity=".95" stroke="#fffbeb" stroke-width=".9"/>
    <path d="M11.6 10.5 Q16 8.4 20.4 10.5 L19.6 13.5 H12.4 Z" fill="#1c1003" fill-opacity=".65"/>
    <path d="M12.4 22.5 H19.6 L20.2 25 Q16 26.6 11.8 25 Z" fill="#1c1003" fill-opacity=".5"/>
    <circle cx="11.6" cy="5.6" r=".9" fill="#fffbeb"/><circle cx="20.4" cy="5.6" r=".9" fill="#fffbeb"/>
  </svg>`;
}
