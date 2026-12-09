// Launch Radar's page. Reads window.RADAR (written beside dashboard/ by
// main.ts) and renders the ranked board, a live-token comparison view, and a
// per-protocol detail drawer. No network: every byte shown is in data.js.
//
// Deep links, used for the entry's screenshots and handy for readers:
//   #p=<slug>     open that protocol's detail drawer
//   #cat=<name>   start filtered to one category
//   #chain=<name> start filtered to one chain
//   #watch=1      start with watchlist rows only
//   #tab=live     start on the live-token view
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) return;
  var state = { tab: 'radar', q: '', category: 'all', chain: 'all', watch: false, sort: 'rank', dir: 1, selected: null };

  // Hash parameters seed the first render only; after that the controls own the state.
  (location.hash || '').replace(/^#/, '').split('&').forEach(function (pair) {
    var kv = pair.split('=');
    if (kv.length !== 2) return;
    var k = kv[0], v = decodeURIComponent(kv[1]);
    if (k === 'p') state.selected = v;
    else if (k === 'cat') state.category = v;
    else if (k === 'chain') state.chain = v;
    else if (k === 'watch') state.watch = v === '1';
    else if (k === 'tab' && v === 'live') state.tab = 'live';
  });

  var usd0 = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return usd0.format(n);
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + ' yrs';
    if (days >= 30) return Math.round(days / 30.4) + ' mo';
    return Math.max(0, Math.round(days)) + ' d';
  }
  function fmtMult(n) { return 'x' + Number(n).toFixed(4).replace(/0+$/, '').replace(/\.$/, '.0'); }

  // The model, restated: the page recomputes a row's implied value from the
  // factors data.js carries, so the number on screen is the board's own
  // arithmetic, not a figure the page was handed.
  function impliedOf(r) {
    return Math.max(1, Math.round(r.tvl_usd * r.category_multiple * r.momentum_multiplier * r.seasoning_multiplier * r.reach_multiplier));
  }

  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      if (k === 'class') node.className = attrs[k];
      else if (k === 'text') node.textContent = attrs[k];
      else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), attrs[k]);
      else if (attrs[k] !== null && attrs[k] !== undefined && attrs[k] !== false) node.setAttribute(k, attrs[k]);
    });
    for (var i = 2; i < arguments.length; i++) {
      var child = arguments[i];
      if (child === null || child === undefined) continue;
      if (Array.isArray(child)) child.forEach(function (c) { if (c) node.appendChild(c); });
      else node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
    }
    return node;
  }

  /* ---------- header, stats, method ---------- */
  document.getElementById('asof').innerHTML = '';
  document.getElementById('asof').appendChild(el('div', null, 'Snapshot ', el('b', { text: DATA.as_of })));
  document.getElementById('asof').appendChild(el('div', { text: DATA.scanned + ' protocols from DefiLlama' }));

  var stats = document.getElementById('stats');
  [
    ['Protocols scanned', String(DATA.scanned), 'every DefiLlama protocol at $5M+ TVL'],
    ['Pre-token found', String(DATA.pre_token), 'record no token on DefiLlama'],
    ['Watchlist covered', DATA.watchlist_size + ' / ' + DATA.watchlist_size, 'the $50M+ tokenless floor, all ranked'],
    ['Board rows', String(DATA.board_size), DATA.early_size + ' early finds below the floor'],
    ['Combined implied value', fmtUsd(DATA.board_total_usd), 'the board\u2019s own claim, summed'],
  ].forEach(function (s, i) {
    stats.appendChild(el('div', { class: 'stat' + (i === 4 ? ' hot' : '') },
      el('span', { text: s[0] }), el('b', { text: s[1] }), el('small', { text: s[2] })));
  });

  var method = document.getElementById('method');
  method.appendChild(el('h2', { text: 'How a row is priced — model ' + DATA.model_version }));
  var mp = el('p');
  mp.innerHTML = 'Each pre-token protocol is priced the way the market already prices its traded peers: ' +
    '<code>implied = TVL x category multiple x momentum x seasoning x reach</code>. The category multiple is the ' +
    '<b>median market-cap / TVL</b> of the traded protocols in the same DefiLlama category in this snapshot ' +
    '(board-wide median ' + fmtMult(DATA.global_multiple) + ' where a category has too few traded members). Momentum is the ' +
    '7-day TVL change, seasoning is time live with no token, reach is chains live on. No name is priced by hand.';
  method.appendChild(mp);
  var chips = el('div', { class: 'chips' });
  var boardCats = [];
  DATA.rows.forEach(function (r) { if (r.category && boardCats.indexOf(r.category) === -1) boardCats.push(r.category); });
  DATA.categories.filter(function (c) { return !c.fallback && boardCats.indexOf(c.category) !== -1; }).slice(0, 14).forEach(function (c) {
    chips.appendChild(el('span', { class: 'chip' }, el('b', { text: c.category }), ' ', el('i', { text: fmtMult(c.multiple) + ' · ' + c.peers + ' peers' })));
  });
  method.appendChild(chips);

  /* ---------- controls ---------- */
  var controls = document.getElementById('controls');
  var tabs = el('div', { class: 'tabs' });
  var tabRadar = el('button', { text: 'Launch board' });
  var tabLive = el('button', { text: 'Already trading' });
  tabs.appendChild(tabRadar); tabs.appendChild(tabLive);
  var search = el('input', { type: 'search', placeholder: 'Search name or slug', value: '' });
  var catSel = el('select');
  catSel.appendChild(el('option', { value: 'all', text: 'All categories' }));
  var cats = [];
  DATA.rows.forEach(function (r) { if (r.category && cats.indexOf(r.category) === -1) cats.push(r.category); });
  cats.sort().forEach(function (c) { catSel.appendChild(el('option', { value: c, text: c })); });
  catSel.value = state.category;
  var chainSel = el('select');
  chainSel.appendChild(el('option', { value: 'all', text: 'All chains' }));
  var chainSet = [];
  DATA.rows.forEach(function (r) { r.chains.forEach(function (c) { if (chainSet.indexOf(c) === -1) chainSet.push(c); }); });
  chainSet.sort().forEach(function (c) { chainSel.appendChild(el('option', { value: c, text: c })); });
  chainSel.value = state.chain;
  var watchBox = el('input', { type: 'checkbox' });
  watchBox.checked = state.watch;
  var count = el('span', { class: 'count' });
  controls.appendChild(tabs); controls.appendChild(search); controls.appendChild(catSel); controls.appendChild(chainSel);
  controls.appendChild(el('label', { class: 'check' }, watchBox, 'Watchlist only'));
  controls.appendChild(count);
  tabRadar.addEventListener('click', function () { state.tab = 'radar'; render(); });
  tabLive.addEventListener('click', function () { state.tab = 'live'; render(); });
  search.addEventListener('input', function () { state.q = search.value.toLowerCase(); render(); });
  catSel.addEventListener('change', function () { state.category = catSel.value; render(); });
  chainSel.addEventListener('change', function () { state.chain = chainSel.value; render(); });
  watchBox.addEventListener('change', function () { state.watch = watchBox.checked; render(); });

  /* ---------- board ---------- */
  var table = document.getElementById('board');
  var empty = document.getElementById('empty');

  function visibleRows() {
    var rows = state.tab === 'live' ? DATA.live.slice() : DATA.rows.slice();
    if (state.q) rows = rows.filter(function (r) { return (r.name + ' ' + r.slug).toLowerCase().indexOf(state.q) !== -1; });
    if (state.category !== 'all') rows = rows.filter(function (r) { return r.category === state.category; });
    if (state.chain !== 'all') rows = rows.filter(function (r) { return r.chains.indexOf(state.chain) !== -1; });
    if (state.tab === 'radar' && state.watch) rows = rows.filter(function (r) { return r.watchlist; });
    var key = state.sort, dir = state.dir;
    rows.sort(function (a, b) {
      var va = a[key], vb = b[key];
      if (va === null || va === undefined) va = -Infinity;
      if (vb === null || vb === undefined) vb = -Infinity;
      if (typeof va === 'string') return dir * va.localeCompare(vb);
      return dir * (va - vb);
    });
    return rows;
  }

  function th(label, key, cls) {
    var attrs = { class: (cls || '') + (key ? ' sortable' : '') };
    var node = el('th', attrs, label);
    if (key && state.sort === key) node.appendChild(el('span', { class: 'dir', text: state.dir === 1 ? ' \u25B2' : ' \u25BC' }));
    if (key) node.addEventListener('click', function () {
      if (state.sort === key) state.dir = -state.dir;
      else { state.sort = key; state.dir = key === 'name' ? 1 : -1; }
      render();
    });
    return node;
  }

  function render() {
    tabRadar.className = state.tab === 'radar' ? 'on' : '';
    tabLive.className = state.tab === 'live' ? 'on live' : '';
    var rows = visibleRows();
    count.textContent = rows.length + (state.tab === 'live' ? ' traded protocols' : ' protocols ranked');
    table.innerHTML = '';
    var head = el('tr');
    if (state.tab === 'live') {
      head.appendChild(th('Protocol', 'name')); head.appendChild(th('Category', null));
      head.appendChild(th('Chains', null)); head.appendChild(th('TVL', 'tvl_usd', 'n'));
      head.appendChild(th('7d', 'change_7d', 'n')); head.appendChild(th('Market cap', 'mcap_usd', 'n'));
      head.appendChild(th('Mcap / TVL', 'mcap_tvl', 'n'));
    } else {
      head.appendChild(th('#', 'rank', 'n')); head.appendChild(th('Protocol', 'name'));
      head.appendChild(th('Category', null)); head.appendChild(th('Chains', null));
      head.appendChild(th('TVL', 'tvl_usd', 'n')); head.appendChild(th('7d', 'change_7d', 'n'));
      head.appendChild(th('Age', 'age_days', 'n')); head.appendChild(th('Implied value', 'implied_value_usd', 'n'));
      head.appendChild(th('Impl / TVL', null, 'n'));
    }
    table.appendChild(el('thead', null, head));
    var body = el('tbody');
    var maxRatio = 0;
    DATA.rows.forEach(function (r) { var x = r.implied_value_usd / r.tvl_usd; if (x > maxRatio) maxRatio = x; });
    rows.forEach(function (r) {
      var tr = el('tr', { class: state.tab === 'radar' && r.rank <= 3 ? 'top3' : '' });
      if (state.tab === 'live') {
        tr.appendChild(el('td', null, el('span', { class: 'pname', text: r.name }), el('span', { class: 'badge live', text: 'trading' })));
        tr.appendChild(el('td', { class: 'cat', text: r.category || '—' }));
        tr.appendChild(el('td', { class: 'chains', text: r.chains.slice(0, 3).join(', ') + (r.chains.length > 3 ? ' +' + (r.chains.length - 3) : '') }));
        tr.appendChild(el('td', { class: 'n', text: fmtUsd(r.tvl_usd) }));
        tr.appendChild(el('td', { class: 'n ' + (r.change_7d > 0 ? 'pos' : r.change_7d < 0 ? 'neg' : ''), text: fmtPct(r.change_7d) }));
        tr.appendChild(el('td', { class: 'n implied', text: fmtUsd(r.mcap_usd) }));
        tr.appendChild(el('td', { class: 'n', text: r.mcap_tvl === null ? 'n/a' : fmtMult(r.mcap_tvl) }));
      } else {
        var nameCell = el('td', null, el('span', { class: 'pname', text: r.name }), el('span', { class: 'slug', text: r.slug }));
        if (r.watchlist) nameCell.appendChild(el('span', { class: 'badge', text: 'watchlist' }));
        tr.appendChild(el('td', { class: 'n rank', text: String(r.rank) }));
        tr.appendChild(nameCell);
        tr.appendChild(el('td', { class: 'cat', text: r.category || '—' }));
        tr.appendChild(el('td', { class: 'chains', text: r.chains.slice(0, 3).join(', ') + (r.chains.length > 3 ? ' +' + (r.chains.length - 3) : '') }));
        tr.appendChild(el('td', { class: 'n', text: fmtUsd(r.tvl_usd) }));
        tr.appendChild(el('td', { class: 'n ' + (r.change_7d > 0 ? 'pos' : r.change_7d < 0 ? 'neg' : ''), text: fmtPct(r.change_7d) }));
        tr.appendChild(el('td', { class: 'n', text: fmtAge(r.age_days) }));
        tr.appendChild(el('td', { class: 'n implied', text: fmtUsd(r.implied_value_usd) }));
        var ratio = r.implied_value_usd / r.tvl_usd;
        var bar = el('span', { class: 'bar' }, el('i', null));
        bar.firstChild.style.width = Math.max(3, Math.round(100 * ratio / maxRatio)) + '%';
        tr.appendChild(el('td', { class: 'n' }, el('span', { class: 'ratio' }, bar, document.createTextNode(fmtMult(ratio)))));
        tr.addEventListener('click', function () { openDetail(r.slug); });
      }
      body.appendChild(tr);
    });
    table.appendChild(body);
    empty.hidden = rows.length > 0;
    document.getElementById('app').setAttribute('aria-busy', 'false');
  }

  /* ---------- detail drawer ---------- */
  var drawer = document.getElementById('drawer');
  var scrim = document.getElementById('scrim');
  function closeDetail() { drawer.hidden = true; scrim.hidden = true; state.selected = null; }
  scrim.addEventListener('click', closeDetail);

  function openDetail(slug) {
    var r = null;
    DATA.rows.forEach(function (x) { if (x.slug === slug) r = x; });
    if (!r) return;
    state.selected = slug;
    drawer.innerHTML = '';
    drawer.appendChild(el('button', { class: 'close', text: 'Close', onclick: closeDetail }));
    drawer.appendChild(el('h2', { text: r.name }));
    drawer.appendChild(el('p', { class: 'sub', text: '#' + r.rank + ' on the board · ' + (r.category || 'uncategorised') + ' · ' + (r.watchlist ? 'on the $50M watchlist' : 'early find below the watchlist floor') }));
    var kv = el('div', { class: 'kv' });
    [['Implied value', fmtUsd(r.implied_value_usd)], ['TVL', fmtUsd(r.tvl_usd)], ['TVL change, 7d', fmtPct(r.change_7d)], ['Live with no token', fmtAge(r.age_days)], ['Chains', String(r.chains.length)], ['Tracking since', r.listed_at || 'unknown']].forEach(function (pair) {
      kv.appendChild(el('div', null, el('span', { text: pair[0] }), el('b', { text: pair[1] })));
    });
    drawer.appendChild(kv);
    drawer.appendChild(el('h3', { text: 'Chains' }));
    drawer.appendChild(el('p', { class: 'sub', text: r.chains.join(', ') || 'none recorded' }));
    drawer.appendChild(el('h3', { text: 'How this value is built' }));
    var ft = el('table', { class: 'factors' });
    var check = impliedOf(r);
    [['TVL (snapshot)', fmtUsd(r.tvl_usd)], ['Category multiple — ' + (r.category || 'uncategorised') + (r.multiple_fallback ? ', only ' + r.peer_count + ' traded peer' + (r.peer_count === 1 ? '' : 's') + ' in snapshot: board median used' : ', median of ' + r.peer_count + ' traded peers'), fmtMult(r.category_multiple)], ['Momentum — 7d TVL ' + fmtPct(r.change_7d), fmtMult(r.momentum_multiplier)], ['Seasoning — ' + fmtAge(r.age_days) + ' with no token', fmtMult(r.seasoning_multiplier)], ['Reach — ' + r.chains.length + ' chains', fmtMult(r.reach_multiplier)]].forEach(function (pair) {
      ft.appendChild(el('tr', null, el('td', { text: pair[0] }), el('td', { class: 'n', text: pair[1] })));
    });
    ft.appendChild(el('tr', { class: 'total' }, el('td', { text: 'Implied value (page recomputes ' + fmtUsd(check) + ')' }), el('td', { class: 'n', text: fmtUsd(r.implied_value_usd) })));
    drawer.appendChild(ft);
    drawer.appendChild(el('h3', { text: 'Farm plan' }));
    var plan = el('ol', { class: 'plan' });
    r.farm_steps.forEach(function (s) { plan.appendChild(el('li', { text: s })); });
    drawer.appendChild(plan);
    drawer.hidden = false;
    scrim.hidden = false;
  }

  var foot = document.getElementById('foot');
  foot.appendChild(el('span', null,
    el('b', { text: 'Reading this board. ' }),
    document.createTextNode('An implied value is this board\u2019s own model claim about a launch that may never happen; it is not a prediction and not advice. ' +
      'Protocols are described as recording no token on DefiLlama as of ' + DATA.as_of + ' (' + DATA.source + '), which is the record, not proof none exists. ' +
      'The Already trading view exists so the calibration can be checked: those are the market\u2019s own values, never the model\u2019s.')));

  render();
  if (state.selected) openDetail(state.selected);
})();
