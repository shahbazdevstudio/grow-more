import { $, $$, html, icon, mount } from '../js/core/dom.js';
import { api } from '../js/core/api.js';
import { openModal, confirmDialog, withLoading } from './modal.js';
import { mountPinPad } from './pinPad.js';
import { toast } from './toast.js';
import { errorBox, readForm } from './forms.js';
import { cleanDecimal } from './tradingForms.js';
import { coinIcon, plCls, when } from './demoUi.js';
import { usd, usdPrice, qty as fmtQty, pct, floor8, floorCents } from '../js/core/usd.js';

const row = (l, val, cls = '') => html`<div class="row-flex"><span class="muted">${l}</span><span class="spacer"></span><b class="money ${cls}">${val}</b></div>`;
const MIN_TRADE = 1;

/* ------------------------------- BUY ------------------------------- */
export function openBuyForm({ coin, cash, updatedAt, onDone }) {
  let mode = 'amount'; // 'amount' (USD to spend) | 'qty' (coins to get)
  const chg = coin.change24h == null ? '' : html` <span class="${plCls(coin.change24h)} small">${pct(coin.change24h)} 24h</span>`;
  const form = () => html`<form id="bf" novalidate autocomplete="off"><div class="stack">
    <div class="buy-head">${coinIcon(coin, 'lg')}<div class="row-main"><div class="prod-name truncate">${coin.name} <span class="muted">${coin.symbol}</span></div><div class="row-sub">Market price <b class="money">${usdPrice(coin.price)}</b>${chg}</div></div></div>
    <div data-err></div>
    <div class="seg seg-full" data-mode style="grid-template-columns:1fr 1fr"><button type="button" data-m="amount" aria-pressed="${mode === 'amount'}">Amount (USD)</button><button type="button" data-m="qty" aria-pressed="${mode === 'qty'}">Quantity (${coin.symbol})</button></div>
    <div class="field"><label for="b-val">${mode === 'amount' ? 'Amount to invest' : `How many ${coin.symbol} to buy`}</label>
      <div class="amount-wrap">${mode === 'amount' ? html`<span class="cur">$</span>` : ''}<input class="input amount-input" ${mode === 'qty' ? html`style="padding-left:18px"` : ''} id="b-val" name="val" inputmode="decimal" autocomplete="off" placeholder="0" required></div>
      <div class="chips" data-pct aria-label="Quick amounts">${[[0.25, '25%'], [0.5, '50%'], [0.75, '75%'], [1, 'Max']].map(([f, l]) => html`<button class="chip" type="button" data-f="${f}">${l}</button>`)}</div></div>
    <div class="glass calc-box" data-calc></div>
    <div class="hint">Demo cash available: <b>${usd(cash)}</b>. Trades execute at the live price when you confirm${updatedAt ? ` (list last updated ${when(updatedAt)})` : ''}.</div></div></form>`;
  const m = openModal({ title: `Buy ${coin.symbol}`, mobile: 'sheet', body: form(), footer: html`<button class="btn btn-primary" type="submit" form="bf" data-save>Buy ${coin.symbol}</button>` });
  const input = () => $('#b-val', m.el);
  const showErr = (x) => mount($('[data-err]', m.el), errorBox(x));
  const plan = () => {
    const x = parseFloat(input().value) || 0;
    if (mode === 'amount') { const q = floor8(x / coin.price); return { cost: x, q }; }
    return { cost: Math.round(x * coin.price * 1e6) / 1e6, q: x };
  };
  const calc = () => {
    const { cost, q } = plan(); const box = $('[data-calc]', m.el);
    let warn = '';
    if (cost > 0 && cost < MIN_TRADE) warn = `The minimum demo trade is ${usd(MIN_TRADE)}.`;
    else if (cost > cash + 1e-9) warn = `That is more than your ${usd(cash)} demo cash.`;
    mount(box, html`<div class="calc-rows">${row('You get', `≈ ${fmtQty(q)} ${coin.symbol}`)}${row('Cost', usd(cost))}${row('Cash left', usd(Math.max(0, cash - cost)))}</div>${warn ? html`<div class="hint warn" style="margin-top:8px">${warn}</div>` : ''}`);
  };
  const bind = () => {
    calc();
    input().addEventListener('input', (e) => { e.target.value = cleanDecimal(e.target.value, mode === 'amount' ? 2 : 8); calc(); });
  };
  bind();
  m.el.addEventListener('click', (e) => {
    const mb = e.target.closest('[data-m]');
    if (mb && mb.dataset.m !== mode) { mode = mb.dataset.m; showErr(''); mount($('.modal-body', m.el), form()); bind(); return; }
    const fb = e.target.closest('[data-f]');
    if (fb) { const f = parseFloat(fb.dataset.f); const amount = floorCents(cash * f); input().value = mode === 'amount' ? String(amount) : String(floor8(amount / coin.price)); calc(); }
  });
  m.el.addEventListener('submit', async (e) => {
    e.preventDefault(); showErr('');
    const { cost, q } = plan();
    if (!(q > 0)) return showErr(mode === 'amount' ? 'Enter how much you want to invest.' : 'Enter the quantity.');
    if (cost < MIN_TRADE) return showErr(`The minimum demo trade is ${usd(MIN_TRADE)}.`);
    if (cost > cash + 1e-9) return showErr(`Not enough demo cash. You have ${usd(cash)}.`);
    const body = mode === 'amount' ? { coinId: coin.id, amount: parseFloat(input().value) } : { coinId: coin.id, quantity: parseFloat(input().value) };
    try {
      const r = await withLoading($('[data-save]', m.el), () => api.post('/demo/trades/buy', body), { modal: m });
      m.close(); toast(`Bought ${fmtQty(r.trade.quantity)} ${coin.symbol} at ${usdPrice(r.price)}`); onDone && onDone(r);
    } catch (err) { showErr(err.message); }
  });
}

/* ------------------------------- SELL ------------------------------- */
export function openSellForm({ position, price, onDone }) {
  const p = position; const held = p.quantity;
  const form = html`<form id="sf" novalidate autocomplete="off"><div class="stack">
    <div class="buy-head">${coinIcon(p, 'lg')}<div class="row-main"><div class="prod-name truncate">${p.name} <span class="muted">${p.symbol}</span></div><div class="row-sub">Bought ${when(p.openedAt)} at <b class="money">${usdPrice(p.buyPrice)}</b></div></div></div>
    <div data-err></div>
    <div class="field"><label for="s-qty">Quantity to sell <span class="opt">${fmtQty(held)} ${p.symbol} held in this trade</span></label>
      <div class="amount-wrap"><input class="input amount-input" style="padding-left:18px" id="s-qty" name="qty" inputmode="decimal" autocomplete="off" value="${fmtQty(held).replace(/,/g, '')}" required></div>
      <div class="chips" data-pct>${[[0.25, '25%'], [0.5, '50%'], [0.75, '75%'], [1, 'All']].map(([f, l]) => html`<button class="chip" type="button" data-f="${f}">${l}</button>`)}</div></div>
    <div class="glass calc-box" data-calc></div>
    <div class="hint">${price == null ? 'No live price is loaded yet — the sale will use the live price when you confirm.' : `Live price ${usdPrice(price)}. The sale executes at the live price when you confirm.`}</div></div></form>`;
  const m = openModal({ title: `Sell ${p.symbol}`, mobile: 'sheet', body: form, footer: html`<button class="btn btn-primary" type="submit" form="sf" data-save>Sell ${p.symbol}</button>` });
  const input = () => $('#s-qty', m.el);
  const showErr = (x) => mount($('[data-err]', m.el), errorBox(x));
  const calc = () => {
    const q = parseFloat(input().value) || 0; const full = Math.abs(q - held) < 1e-9;
    const cost = full ? p.invested : (p.invested * q) / held;
    const box = $('[data-calc]', m.el);
    if (price == null) return mount(box, html`<div class="calc-rows">${row('Cost of this part', usd(cost))}</div>`);
    const proceeds = q * price; const pnl = proceeds - cost; const ret = cost > 0 ? (pnl / cost) * 100 : null;
    mount(box, html`<div class="calc-rows">${row('You receive', usd(proceeds))}${row('Cost of this part', `-${usd(cost)}`)}${row('Profit / loss', usd(pnl, { sign: true }), plCls(pnl))}${ret != null ? row('Return', pct(ret), plCls(ret)) : ''}</div>${q > held + 1e-9 ? html`<div class="hint warn" style="margin-top:8px">You only hold ${fmtQty(held)} ${p.symbol} in this trade.</div>` : ''}`);
  };
  calc();
  input().addEventListener('input', (e) => { e.target.value = cleanDecimal(e.target.value, 8); calc(); });
  m.el.addEventListener('click', (e) => { const fb = e.target.closest('[data-f]'); if (!fb) return; const f = parseFloat(fb.dataset.f); input().value = String(f === 1 ? held : floor8(held * f)); calc(); });
  m.el.addEventListener('submit', async (e) => {
    e.preventDefault(); showErr('');
    const q = parseFloat(input().value);
    if (!(q > 0)) return showErr('Enter how much you want to sell.');
    if (q > held + 1e-9) return showErr(`You only hold ${fmtQty(held)} ${p.symbol} in this trade.`);
    const body = Math.abs(q - held) < 1e-9 ? { all: true } : { quantity: q };
    try {
      const r = await withLoading($('[data-save]', m.el), () => api.post(`/demo/trades/${p.id}/sell`, body), { modal: m });
      const t = r.trade; m.close();
      toast(`Sold ${fmtQty(t.quantity)} ${t.symbol} at ${usdPrice(r.price)} · ${t.pnl > 0 ? `profit ${usd(t.pnl)}` : t.pnl < 0 ? `loss ${usd(-t.pnl)}` : 'break-even'}`, { type: t.pnl >= 0 ? 'success' : 'info' });
      onDone && onDone(r);
    } catch (err) { showErr(err.message); }
  });
}

/* ------------------------------- PIN step (add funds / reset) ------------------------------- */
function askPin({ title, lead, danger = false, run, onOk }) {
  let pad = null;
  const m = openModal({ title, size: 'narrow', mobile: 'sheet', labelledBy: 'demo-pin-title', onClose: () => pad && pad.destroy(),
    body: html`<div class="lock-card" style="margin:0 auto"><p class="lock-title" style="font-size:18px;${danger ? 'color:var(--neg)' : ''}">${lead}</p><div data-pad></div></div>` });
  pad = mountPinPad($('[data-pad]', m.el), {
    onComplete: async (pin, ctl) => {
      try { const r = await run(pin); ctl.done(); m.close(); onOk(r); } catch (e) {
        if (e.code === 'LOCKED') { m.close(); toast('Too many incorrect attempts. The app is locked for a while.', { type: 'error' }); window.dispatchEvent(new Event('gm:session-ended')); return ctl.done(); }
        if (e.code === 'BAD_PIN') return ctl.error(`Incorrect PIN. Nothing was changed (${e.data.attemptsLeft} attempt${e.data.attemptsLeft === 1 ? '' : 's'} left).`);
        ctl.error(e.message);
      }
    },
  });
}

/* ------------------------------- ADD FUNDS ------------------------------- */
export function openFundsForm({ balance, onDone }) {
  const m = openModal({ title: 'Add demo funds', size: 'narrow', mobile: 'sheet', body: html`<form id="ff" novalidate autocomplete="off"><div class="stack"><div data-err></div>
      <div class="field"><label for="f-amt">Amount to add</label><div class="amount-wrap"><span class="cur">$</span><input class="input amount-input" id="f-amt" name="amount" inputmode="decimal" autocomplete="off" placeholder="0" required></div>
        <div class="chips">${[50, 100, 500, 1000].map((n) => html`<button class="chip" type="button" data-add="${n}">+ ${usd(n)}</button>`)}</div></div>
      <div class="hint">Current demo cash <b>${usd(balance)}</b>. This is virtual money only, and adding it needs your app PIN.</div></div></form>`,
    footer: html`<button class="btn btn-primary" type="submit" form="ff" data-save>${icon('lock', 'i-sm')} Continue</button>` });
  const input = $('#f-amt', m.el);
  input.addEventListener('input', (e) => { e.target.value = cleanDecimal(e.target.value, 2); });
  m.el.addEventListener('click', (e) => { const b = e.target.closest('[data-add]'); if (b) input.value = b.dataset.add; });
  $('#ff', m.el).addEventListener('submit', (e) => {
    e.preventDefault();
    const amount = parseFloat(readForm(e.target).amount);
    if (!(amount > 0)) return mount($('[data-err]', m.el), errorBox('Enter an amount greater than zero.'));
    if (amount > 1_000_000) return mount($('[data-err]', m.el), errorBox('You can add at most $1,000,000 at a time.'));
    m.close();
    askPin({ title: 'Enter your PIN', lead: `Add ${usd(amount)} demo cash`, run: (pin) => api.post('/demo/wallet/deposit', { amount, pin }), onOk: (r) => { toast(`${usd(amount)} added. Demo cash is now ${usd(r.wallet.balance)}`); onDone && onDone(r); } });
  });
}

/* ------------------------------- RESET DEMO ------------------------------- */
export async function openResetDemo({ onDone }) {
  const ok = await confirmDialog({ title: 'Reset the demo account?', confirmText: 'Continue',
    message: 'All demo trades and added funds are deleted and your demo cash goes back to $100. Your real Trading portfolio, accounts and everything else are not touched.' });
  if (!ok) return;
  askPin({ title: 'Enter your PIN to reset', lead: 'This deletes all demo trades', danger: true, run: (pin) => api.post('/demo/reset', { pin, confirm: 'RESET DEMO' }), onOk: (r) => { toast('Demo account reset to $100'); onDone && onDone(r); } });
}
void $$;
