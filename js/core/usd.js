/* Demo Trading is always in US dollars (CoinGecko prices are USD), independent of the currency chosen in Settings. */
const cur = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const compactFmt = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', notation: 'compact', maximumFractionDigits: 2 });
const qtyFmt = new Intl.NumberFormat('en-US', { maximumFractionDigits: 8 });

/** usd(1234.5) → "$1,234.50"   usd(-3, {sign:true}) → "-$3.00"   usd(2, {sign:true}) → "+$2.00" */
export function usd(n, { sign = false } = {}) {
  const v = Number(n) || 0;
  const neg = v < 0 && Math.round(Math.abs(v) * 100) > 0;
  return `${neg ? '-' : sign && v > 0 && Math.round(v * 100) > 0 ? '+' : ''}${cur.format(Math.abs(v))}`;
}
/** Unit prices keep precision when they are small: $97,123.45 · $0.2500 · $0.00001234 */
export function usdPrice(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return '—';
  if (v >= 1) return cur.format(v);
  if (v >= 0.01) return `$${v.toFixed(4)}`;
  if (v <= 0) return '$0.00';
  const dp = Math.min(10, -Math.floor(Math.log10(v)) + 3);
  return `$${v.toFixed(dp).replace(/0+$/, '')}`;
}
export const usdCompact = (n) => (n == null ? '—' : compactFmt.format(n));
export const qty = (n) => qtyFmt.format(Number(n) || 0);
export const pct = (n) => (n == null || !Number.isFinite(n) ? '—' : `${n > 0 ? '+' : ''}${n.toFixed(2)}%`);
export const floor8 = (n) => Math.floor(n * 1e8 + 1e-4) / 1e8;
export const floorCents = (n) => Math.floor(n * 100 + 1e-6) / 100;
