/* Demo (paper) trading dashboard - reached from the "Switch to Demo Trading" button on the Trading page.
   Completely separate from the real Trading portfolio: own wallet ($100 start), own trades, USD only, live prices from CoinGecko via our API. */
import { $, $$, html, icon, mount, delegate, debounce } from '../js/core/dom.js';
import { api } from '../js/core/api.js';
import { toast } from '../components/toast.js';
import { emptyState } from '../components/emptyState.js';
import { withLoading } from '../components/modal.js';
import { createChart, destroyAll, gridScale, xScale, palette } from '../components/charts.js';
import { tabsBar, tile, signCls } from '../components/businessUi.js';
import { coinIcon, plCls, when, whenFull, ago } from '../components/demoUi.js';
import { openBuyForm, openSellForm, openFundsForm, openResetDemo } from '../components/demoTradingForms.js';
import { usd, usdPrice, usdCompact, qty, pct } from '../js/core/usd.js';

const PALETTE = ['#E8B04A', '#52DDA0', '#86B7FF', '#A78BFA', '#F472B6', '#FB7185', '#22D3EE', '#94A3B8'];
const TABS = ['holdings', 'market', 'trades'];
const AUTO_KEY = 'gm_demo_auto'; // a harmless UI preference (auto-refresh on/off)
const AUTO_MS = 60000;
const mem = { tab: 'holdings', q: '', sort: 'rank', status: 'all', coin: '', result: '', range: 'all', order: 'newest' };
const sum = (arr, f) => arr.reduce((a, x) => a + (f(x) || 0), 0);
const getAuto = () => { try { return localStorage.getItem(AUTO_KEY) === '1'; } catch { return false; } };

export default async function demoTrading(el, { params }) {
  const charts = [];
  let tab = TABS.includes(params.tab) ? params.tab : TABS.includes(mem.tab) ? mem.tab : 'holdings';
  let P = null;                                   // portfolio from the server (wallet, active trades, realised totals, counts)
  let M = { coins: [], byId: new Map(), extra: {}, updatedAt: null, stale: false, error: '' }; // live prices
  let list = { items: [], pag: null }; let seq = 0; const tmap = new Map(); let timers = [];

  mount(el, html`<div class="page-head"><div class="demo-lead"><span class="pill demo">${icon('flask-conical', 'i-sm')} Demo</span><p>Paper trading with virtual money and real market prices. Kept completely apart from your real Trading portfolio.</p></div>
      <div class="page-actions"><button class="btn" type="button" data-update>${icon('refresh-cw', 'i-sm')} Update prices</button><button class="btn btn-primary" type="button" data-funds>${icon('plus', 'i-sm')} Add funds</button><a class="btn" href="#/trading">${icon('arrow-left-right', 'i-sm')} Switch to Real Trading</a></div></div>
    <div class="price-bar" data-bar></div><div class="stats" data-stats style="margin:12px 0 16px"></div><div data-tabs></div><div data-body></div>`);
  const body = $('[data-body]', el);

  /* ---------- data ---------- */
  const setMarket = (r) => { M = { coins: r.coins || [], byId: new Map((r.coins || []).map((c) => [c.id, c])), extra: r.extra || {}, updatedAt: r.updatedAt, stale: !!r.stale, error: r.stale ? r.message : '' }; };
  const priceOf = (id) => (M.byId.get(id) ? M.byId.get(id).price : M.extra[id] ? M.extra[id].price : null);
  async function loadMarket(refresh = false) {
    try { const r = await api.get('/demo/market', refresh ? { refresh: 'true' } : {}); setMarket(r); return r; }
    catch (e) { M.error = e.message; return null; }
  }
  const loadPortfolio = async () => { P = await api.get('/demo/portfolio'); };

  const live = (p) => {
    const cp = priceOf(p.coinId);
    if (cp == null) return { ...p, cp: null, value: null, pnl: null, pnlPct: null };
    const value = p.quantity * cp; const pnl = value - p.invested;
    return { ...p, cp, value, pnl, pnlPct: p.invested > 0 ? (pnl / p.invested) * 100 : null };
  };
  function figures() {
    const pos = P.positions.map(live); const priced = pos.filter((p) => p.pnl != null);
    const holdings = sum(pos, (p) => (p.value != null ? p.value : p.invested));
    const unreal = sum(priced, (p) => p.pnl); const unrealLoss = sum(priced.filter((p) => p.pnl < 0), (p) => p.pnl);
    const cash = P.wallet.balance; const equity = cash + holdings; const funded = P.wallet.funded; const total = equity - funded;
    return { pos, priced, holdings, unreal, unrealLoss, cash, equity, funded, total, unpriced: pos.length - priced.length, invested: sum(pos, (p) => p.invested) };
  }

  /* ---------- header: price status + stat cards ---------- */
  function paintBar() {
    const auto = getAuto();
    mount($('[data-bar]', el), html`<div class="price-line">${M.updatedAt ? html`<span class="live-dot ${M.stale ? 'stale' : ''}"></span><span>Prices <b data-ago>${ago(M.updatedAt)}</b> · CoinGecko</span>` : html`<span class="live-dot stale"></span><span>No live prices yet</span>`}</div>
      ${M.error ? html`<div class="price-warn">${icon('triangle-alert', 'i-sm')}<span>${M.error}${M.stale ? ' Showing the last known prices.' : ''}</span></div>` : ''}
      <label class="switch"><input type="checkbox" data-auto ${auto ? 'checked' : ''}><i></i><span>Auto-refresh (1 min)</span></label>`);
  }
  function paintStats() {
    const f = figures(); const r = P.realized; const c = P.counts; const n = new Set(P.positions.map((p) => p.coinId)).size;
    const loss = r.loss + f.unrealLoss;
    mount($('[data-stats]', el), html`
      ${tile({ label: 'Demo cash', value: usd(f.cash), sub: `Funded ${usd(f.funded)}`, ico: 'wallet', color: '#E8B04A' })}
      ${tile({ label: 'Portfolio value', value: usd(f.equity), sub: `Holdings ${usd(f.holdings)}${f.unpriced ? ` · ${f.unpriced} unpriced` : ''}`, ico: 'chart-line', color: '#A78BFA' })}
      ${tile({ label: 'Total P/L', value: usd(f.total, { sign: true }), sub: f.funded > 0 ? `${pct((f.total / f.funded) * 100)} of funds` : '', cls: signCls(f.total), ico: 'trending-up', color: '#52DDA0' })}
      ${tile({ label: 'Unrealised P/L', value: f.priced.length || !f.pos.length ? usd(f.unreal, { sign: true }) : '—', sub: f.invested > 0 && f.priced.length ? pct((f.unreal / sum(f.priced, (p) => p.invested)) * 100) : 'Open trades', cls: signCls(f.unreal), ico: 'hourglass', color: '#86B7FF' })}
      ${tile({ label: 'Realised P/L', value: usd(r.pnl, { sign: true }), sub: `${r.closed} sold trade${r.closed === 1 ? '' : 's'}`, cls: signCls(r.pnl), ico: 'badge-dollar-sign', color: '#E8B04A' })}
      ${tile({ label: 'Total trades', value: c.total, sub: `${c.open} active · ${c.closed} closed`, ico: 'receipt', color: '#F472B6' })}
      ${tile({ label: 'Active holdings', value: c.open, sub: `${n} coin${n === 1 ? '' : 's'}`, ico: 'coins', color: '#22D3EE' })}
      ${tile({ label: 'Win rate', value: r.winRate == null ? '—' : `${r.winRate}%`, sub: r.closed ? `${r.wins} won · ${r.losses} lost` : 'No sales yet', ico: 'target', color: '#86B7FF' })}
      ${tile({ label: 'Total loss', value: usd(loss), sub: `Realised ${usd(r.loss)} · Open ${usd(f.unrealLoss)}`, cls: loss < 0 ? 'neg' : '', ico: 'trending-down', color: '#FF8585' })}
      ${tile({ label: 'Best trade', value: r.best ? usd(r.best.pnl, { sign: true }) : '—', sub: r.best ? r.best.name : 'Sell at a profit', cls: r.best ? 'pos' : '', ico: 'trophy', color: '#E8B04A' })}`);
  }
  const drawTabs = () => mount($('[data-tabs]', el), tabsBar([['holdings', 'Active holdings', P.counts.open || ''], ['market', 'Market · Top 100'], ['trades', 'Trade history']], tab));

  /* ---------- tab: active holdings ---------- */
  function posCard(p) {
    const buyable = M.byId.has(p.coinId);
    return html`<div class="asset"><div class="asset-top">${coinIcon(p)}<div class="row-main"><div class="prod-name truncate">${p.name}</div><div class="row-sub">${p.symbol} · opened ${when(p.openedAt)}</div></div><span class="pill gold">Active</span></div>
      <div class="prod-kv"><div><small>Held</small><b>${qty(p.quantity)}</b></div><div><small>Buy price</small><b>${usdPrice(p.buyPrice)}</b></div><div><small>Price now</small><b>${p.cp != null ? usdPrice(p.cp) : '—'}</b></div></div>
      <div class="row-flex"><div class="row-main"><div class="small muted">Value <span class="faint">(cost ${usd(p.invested)})</span></div><div class="money" style="font-size:20px">${usd(p.value != null ? p.value : p.invested)}${p.value == null ? html` <span class="pill warn">at cost</span>` : ''}</div></div>
        <div style="text-align:right"><div class="small muted">Unrealised</div>${p.pnl != null ? html`<div class="money ${signCls(p.pnl)}">${usd(p.pnl, { sign: true })} <span class="small">${pct(p.pnlPct)}</span></div>` : html`<div class="muted small">Update prices</div>`}</div></div>
      <div class="prod-actions"><button class="btn btn-sm" type="button" data-buy="${p.coinId}" ${buyable ? '' : 'disabled'}>Buy more</button><button class="btn btn-sm btn-primary" type="button" data-sell="${p.id}">Sell</button></div></div>`;
  }
  async function holdings() {
    destroyAll(charts); const f = figures();
    if (!f.pos.length) {
      mount(body, html`<div class="card">${emptyState({ art: 'chart', title: 'No active trades', text: `You have ${usd(f.cash)} of demo cash. Pick a coin from the Market tab and place your first paper trade.`, action: html`<button class="btn btn-primary" type="button" data-go="market">${icon('search', 'i-sm')} Browse the market</button>` })}</div>${footer()}`);
      return;
    }
    const slices = [{ name: 'Cash', value: f.cash }];
    const by = new Map(); f.pos.forEach((p) => by.set(p.symbol, (by.get(p.symbol) || 0) + (p.value != null ? p.value : p.invested)));
    [...by.entries()].sort((a, b) => b[1] - a[1]).forEach(([name, value]) => slices.push({ name, value }));
    const totalV = sum(slices, (s) => s.value) || 1;
    mount(body, html`<div class="grid">
      <div class="card col-4"><div class="card-head"><h3 class="card-title">Allocation</h3></div><div class="chart-box donut"><canvas id="ch-dalloc" role="img" aria-label="Demo portfolio allocation"></canvas></div>
        <div class="alloc-legend legend">${slices.map((s, i) => html`<div class="lg" style="--c:${PALETTE[i % PALETTE.length]}"><i class="sw"></i><span class="row-main truncate">${s.name}</span><span class="money small">${usd(s.value)}</span><span class="muted small" style="width:46px;text-align:right">${Math.round((s.value / totalV) * 100)}%</span></div>`)}</div></div>
      <div class="card col-8"><div class="card-head"><h3 class="card-title">Unrealised profit / loss by trade</h3></div>${f.priced.length ? html`<div class="chart-box"><canvas id="ch-dpl" role="img" aria-label="Unrealised profit and loss per active trade"></canvas></div>` : html`<p class="muted">Press <b>Update prices</b> to see live profit and loss.</p>`}</div>
      <div class="col-12"><div class="card-head" style="margin:6px 4px 12px"><h3 class="card-title">Active trades</h3><button class="btn btn-sm" type="button" data-go="market">${icon('plus', 'i-sm')} New trade</button></div><div class="prod-grid">${f.pos.map(posCard)}</div></div></div>${footer()}`);
    const p = palette();
    await createChart($('#ch-dalloc', el), { type: 'doughnut', data: { labels: slices.map((s) => s.name), datasets: [{ data: slices.map((s) => s.value), backgroundColor: slices.map((s, i) => PALETTE[i % PALETTE.length]), borderColor: p.surface, borderWidth: 3, hoverOffset: 6 }] }, options: { cutout: '70%', plugins: { tooltip: { callbacks: { label: (c) => ` ${c.label}: ${usd(c.parsed)}` } } } } }, charts);
    if ($('#ch-dpl', el)) await createChart($('#ch-dpl', el), { type: 'bar', data: { labels: f.priced.map((x) => `${x.symbol} · ${when(x.openedAt).split(',')[0]}`), datasets: [{ data: f.priced.map((x) => Math.round(x.pnl * 100) / 100), backgroundColor: f.priced.map((x) => (x.pnl >= 0 ? p.pos : p.neg)), borderRadius: 6, maxBarThickness: 30 }] }, options: { scales: { x: { ...xScale(), ticks: { ...xScale().ticks, autoSkip: true, font: { size: 11 } } }, y: gridScale((v) => usd(v)) }, plugins: { tooltip: { displayColors: false, callbacks: { label: (c) => usd(c.parsed.y, { sign: true }) } } } } }, charts);
  }
  const footer = () => html`<div class="card-flat row-flex demo-foot" style="margin-top:16px">${icon('info', 'i-lg')}<div class="row-main"><div class="row-sub">Demo trading uses <b>virtual dollars</b> and live CoinGecko prices. Nothing here touches your real accounts, income or expenses. Adding funds and resetting need your PIN.</div></div><button class="btn btn-sm btn-ghost" type="button" data-reset style="color:var(--neg);flex:0 0 auto">${icon('rotate-ccw', 'i-sm')} Reset demo</button></div>`;

  /* ---------- tab: market (top 100) ---------- */
  function marketRows() {
    const q = mem.q.trim().toLowerCase();
    let rows = M.coins.filter((c) => !q || c.name.toLowerCase().includes(q) || c.symbol.toLowerCase().includes(q));
    if (mem.sort === 'gainers') rows = [...rows].sort((a, b) => (b.change24h ?? -1e9) - (a.change24h ?? -1e9));
    if (mem.sort === 'losers') rows = [...rows].sort((a, b) => (a.change24h ?? 1e9) - (b.change24h ?? 1e9));
    if (!rows.length) return html`<div class="empty"><h3>No coin found</h3><p>Try a different name or symbol.</p></div>`;
    return html`<div class="mhead"><span>#</span><span>Coin</span><span>Price</span><span>24h</span><span>Market cap</span><span></span></div>${rows.map((c) => html`<div class="mrow"><span class="m-rank">${c.rank ?? ''}</span><div class="m-coin">${coinIcon(c, 'sm')}<div class="row-main"><div class="row-title truncate">${c.name}</div><div class="row-sub">${c.symbol}</div></div></div><div class="m-price money">${usdPrice(c.price)}</div><div class="m-chg ${plCls(c.change24h)}">${pct(c.change24h)}</div><div class="m-cap muted">${usdCompact(c.marketCap)}</div><button class="btn btn-sm btn-primary m-btn" type="button" data-buy="${c.id}">Buy</button></div>`)}`;
  }
  const paintMarketList = () => { const b = $('[data-mlist]', el); if (b) mount(b, marketRows()); };
  function market() {
    destroyAll(charts);
    if (!M.coins.length) { mount(body, html`<div class="card">${emptyState({ art: 'search', title: 'Live prices are not available', text: M.error || 'Press Update prices to load the top 100 coins.', action: html`<button class="btn btn-primary" type="button" data-update>${icon('refresh-cw', 'i-sm')} Try again</button>` })}</div>`); return; }
    mount(body, html`<div class="toolbar"><div class="tool-row"><input class="input" data-q type="search" placeholder="Search coin or symbol…" aria-label="Search coins" value="${mem.q}" style="max-width:340px" autocomplete="off"></div>
      <div class="chips">${[['rank', 'Top 100'], ['gainers', 'Top gainers'], ['losers', 'Top losers']].map(([k, l]) => html`<button class="chip" type="button" data-ms="${k}" aria-pressed="${mem.sort === k}">${l}</button>`)}</div></div>
      <div class="card tx-card market-card" data-mlist>${marketRows()}</div>${footer()}`);
  }

  /* ---------- tab: trade history with filters ---------- */
  function tradeRow(t) {
    const open = t.status === 'open'; const x = open ? live(t) : t; const pnl = open ? x.pnl : t.pnl; const p = open ? x.pnlPct : t.pnlPct;
    return html`<div class="row trow"><div class="row-flex" style="flex:1 1 260px;min-width:0;gap:12px">${coinIcon(t, 'sm')}<div class="row-main"><div class="row-title truncate">${t.symbol} · ${qty(t.quantity)} <span class="pill ${open ? 'gold' : ''}">${open ? 'Active' : 'Closed'}</span></div>
        <div class="row-sub">Buy <b class="money">${usdPrice(t.buyPrice)}</b> · ${open ? html`Now <b class="money">${x.cp != null ? usdPrice(x.cp) : '—'}</b>` : html`Sell <b class="money">${usdPrice(t.sellPrice)}</b>`}</div>
        <div class="row-sub">${open ? `Opened ${whenFull(t.openedAt)}` : `${whenFull(t.openedAt)} → ${whenFull(t.closedAt)}`}</div></div></div>
      <div class="row-amt"><div class="money">${usd(open ? (x.value != null ? x.value : t.invested) : t.proceeds)}</div><div class="small ${plCls(pnl)}" style="font-weight:700">${pnl == null ? '—' : `${usd(pnl, { sign: true })} · ${pct(p)}`}</div><div class="small muted">Cost ${usd(t.invested)}</div></div>
      ${open ? html`<button class="btn btn-sm btn-primary" type="button" data-sell="${t.id}">Sell</button>` : ''}</div>`;
  }
  async function loadTrades(reset = true) {
    const my = ++seq; const box = $('[data-list]', el);
    if (reset) { list = { items: [], pag: null }; box && mount(box, html`${[1, 2, 3].map(() => html`<div class="skeleton" style="height:64px;margin:10px 0"></div>`)}`); }
    try {
      const page = reset ? 1 : list.pag.page + 1;
      const r = await api.get('/demo/trades', { status: mem.status, coin: mem.coin, result: mem.result, range: mem.range, sort: mem.order, page, limit: 25 });
      if (my !== seq) return;
      list.items = reset ? r.items : list.items.concat(r.items); list.pag = r.pagination; r.items.forEach((x) => tmap.set(x.id, x));
    } catch (e) { toast(e.message, { type: 'error' }); }
    const b = $('[data-list]', el); if (!b || my !== seq) return;
    if (!list.items.length) mount(b, emptyState({ art: 'receipt', title: 'No trades match', text: P.counts.total ? 'Change the filters to see more.' : 'Buy a coin from the Market tab to start.', action: P.counts.total ? '' : html`<button class="btn btn-primary" type="button" data-go="market">Browse the market</button>` }));
    else mount(b, html`<div class="list">${list.items.map(tradeRow)}</div>${list.pag.page < list.pag.pages ? html`<div class="load-more"><button class="btn" type="button" data-more>Load more</button></div>` : ''}`);
  }
  function trades() {
    destroyAll(charts); const c = P.counts;
    mount(body, html`<div class="toolbar"><div class="tool-row">
        <select class="select" data-fcoin aria-label="Coin" style="max-width:240px"><option value="">All coins traded</option>${P.coins.map((k) => html`<option value="${k.id}" ${k.id === mem.coin ? 'selected' : ''}>${k.name} (${k.symbol}) · ${k.trades}</option>`)}</select>
        <select class="select" data-frange aria-label="Period" style="max-width:170px">${[['all', 'All time'], ['today', 'Today'], ['7d', 'Last 7 days'], ['30d', 'Last 30 days']].map(([k, l]) => html`<option value="${k}" ${k === mem.range ? 'selected' : ''}>${l}</option>`)}</select>
        <select class="select" data-forder aria-label="Order" style="max-width:170px">${[['newest', 'Newest first'], ['oldest', 'Oldest first']].map(([k, l]) => html`<option value="${k}" ${k === mem.order ? 'selected' : ''}>${l}</option>`)}</select></div>
      <div class="chips" data-chips-status>${[['all', 'All', c.total], ['open', 'Active', c.open], ['closed', 'Closed', c.closed]].map(([k, l, n]) => html`<button class="chip" type="button" data-fs="${k}" aria-pressed="${mem.status === k}">${l} <span class="count-sm">${n}</span></button>`)}</div>
      <div class="chips" data-chips-result>${[['', 'Any result'], ['profit', 'Profit'], ['loss', 'Loss']].map(([k, l]) => html`<button class="chip" type="button" data-fr="${k}" aria-pressed="${mem.result === k}">${l}</button>`)}</div></div>
      <div class="card tx-card" data-list></div>${footer()}`);
    loadTrades(true);
  }

  /* ---------- paint + refresh ---------- */
  async function paintBody() { tab === 'holdings' ? await holdings() : tab === 'market' ? market() : trades(); }
  async function paintAll() { paintBar(); paintStats(); drawTabs(); await paintBody(); }
  async function reloadAfterTrade() { try { await loadPortfolio(); await loadMarket(false); } catch (e) { toast(e.message, { type: 'error' }); } await paintAll(); }

  const btnUpdate = () => $$('[data-update]', el)[0];
  async function updatePrices({ silent = false } = {}) {
    const run = async () => {
      const r = await loadMarket(true);
      if (!r) { if (!silent) toast(M.error || 'Could not update prices.', { type: 'error' }); paintBar(); return; }
      if (tab === 'market') paintMarketList(); else await paintBody();
      paintBar(); paintStats();
      if (!silent) { if (r.stale) toast(r.message || 'Live prices are unavailable. Showing the last known prices.', { type: 'error' }); else toast(r.throttled ? 'Prices are already up to date' : 'Prices updated', { type: r.throttled ? 'info' : 'success' }); }
    };
    const b = btnUpdate();
    if (silent || !b) return run();
    return withLoading(b, run);
  }
  const setAuto = (on) => {
    try { localStorage.setItem(AUTO_KEY, on ? '1' : '0'); } catch { /* ignore */ }
    timers = timers.filter((t) => { if (t.auto) { clearInterval(t.id); return false; } return true; });
    if (on) timers.push({ auto: true, id: setInterval(() => { if (document.visibilityState === 'visible') updatePrices({ silent: true }); }, AUTO_MS) });
  };
  timers.push({ id: setInterval(() => { const a = $('[data-ago]', el); if (a && M.updatedAt) a.textContent = ago(M.updatedAt); }, 1000) });

  /* ---------- open the forms ---------- */
  const coinFor = (id) => { const c = M.byId.get(id); if (c) return c; const p = P.positions.find((x) => x.coinId === id); return p ? { id, symbol: p.symbol, name: p.name, image: p.image, price: priceOf(id), change24h: null } : null; };
  const findPos = (id) => P.positions.find((p) => p.id === id) || tmap.get(id);

  /* ---------- go ---------- */
  mount(body, html`<div class="skeleton" style="height:150px;border-radius:22px"></div>`);
  try { await Promise.all([loadPortfolio(), loadMarket(false)]); } catch (e) { throw e; }
  await paintAll();
  setAuto(getAuto());

  const off = [
    delegate(el, 'click', '[data-tab]', (e, b) => { tab = mem.tab = b.dataset.tab; history.replaceState(null, '', `#/demo-trading?tab=${tab}`); drawTabs(); paintBody(); }),
    delegate(el, 'click', '[data-go]', (e, b) => { tab = mem.tab = b.dataset.go; history.replaceState(null, '', `#/demo-trading?tab=${tab}`); drawTabs(); paintBody(); }),
    delegate(el, 'click', '[data-update]', () => updatePrices()),
    delegate(el, 'change', '[data-auto]', (e, i) => { setAuto(i.checked); if (i.checked) toast('Prices will refresh every minute while this page is open', { type: 'info' }); }),
    delegate(el, 'click', '[data-funds]', () => openFundsForm({ balance: P.wallet.balance, onDone: reloadAfterTrade })),
    delegate(el, 'click', '[data-reset]', () => openResetDemo({ onDone: () => { mem.status = 'all'; mem.coin = ''; mem.result = ''; mem.range = 'all'; tmap.clear(); reloadAfterTrade(); } })),
    delegate(el, 'click', '[data-buy]', (e, b) => {
      const coin = coinFor(b.dataset.buy);
      if (!coin || coin.price == null) return toast('No live price for this coin yet. Press Update prices.', { type: 'error' });
      openBuyForm({ coin, cash: P.wallet.balance, updatedAt: M.updatedAt, onDone: reloadAfterTrade });
    }),
    delegate(el, 'click', '[data-sell]', (e, b) => {
      const pos = findPos(b.dataset.sell); if (!pos) return;
      openSellForm({ position: pos, price: priceOf(pos.coinId), onDone: reloadAfterTrade });
    }),
    delegate(el, 'input', '[data-q]', debounce((e, i) => { mem.q = i.value; paintMarketList(); }, 80)),
    delegate(el, 'click', '[data-ms]', (e, b) => { mem.sort = b.dataset.ms; $$('[data-ms]', el).forEach((x) => x.setAttribute('aria-pressed', x === b)); paintMarketList(); }),
    delegate(el, 'change', '[data-fcoin]', (e, s) => { mem.coin = s.value; loadTrades(true); }),
    delegate(el, 'change', '[data-frange]', (e, s) => { mem.range = s.value; loadTrades(true); }),
    delegate(el, 'change', '[data-forder]', (e, s) => { mem.order = s.value; loadTrades(true); }),
    delegate(el, 'click', '[data-fs]', (e, b) => { mem.status = b.dataset.fs; if (mem.status === 'open') mem.result = ''; trades(); }),
    delegate(el, 'click', '[data-fr]', (e, b) => { mem.result = b.dataset.fr; if (mem.result) mem.status = 'closed'; trades(); }),
    delegate(el, 'click', '[data-more]', async (e, b) => { b.classList.add('is-loading'); await loadTrades(false); }),
  ];
  const onTheme = () => tab === 'holdings' && paintBody();
  window.addEventListener('gm:theme', onTheme);
  return () => { off.forEach((x) => x()); timers.forEach((t) => clearInterval(t.id)); window.removeEventListener('gm:theme', onTheme); destroyAll(charts); seq++; };
}
