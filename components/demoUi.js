import { html } from '../js/core/dom.js';
import { timezone } from '../js/core/format.js';

/** Coin icon from CoinGecko. If the image cannot load, app.js's logo fallback removes it and the symbol letters show instead. */
export const coinIcon = (c, cls = '') => {
  const img = typeof c.image === 'string' && /^https:\/\//.test(c.image);
  return html`<span class="dcoin ${cls} ${img ? 'has-img' : ''}"><b>${String(c.symbol || '?').slice(0, 4)}</b>${img ? html`<img data-logo src="${c.image}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">` : ''}</span>`;
};
export const plCls = (n) => (n == null ? '' : n > 0 ? 'pos' : n < 0 ? 'neg' : '');
const fmt = (o) => new Intl.DateTimeFormat('en-GB', { timeZone: timezone(), ...o });
const F = { short: fmt({ day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false }), full: fmt({ day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }) };
export const when = (iso) => (iso ? F.short.format(new Date(iso)) : '—');
export const whenFull = (iso) => (iso ? F.full.format(new Date(iso)) : '—');
export const ago = (iso) => {
  if (!iso) return '';
  const s = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 1000));
  return s < 5 ? 'just now' : s < 60 ? `${s}s ago` : s < 3600 ? `${Math.floor(s / 60)}m ago` : `${Math.floor(s / 3600)}h ago`;
};
