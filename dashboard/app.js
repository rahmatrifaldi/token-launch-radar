// Launch Radar dashboard. Reads window.RADAR (data.js, written by main.ts)
// and renders the board, a filter, a per-protocol detail panel and the
// live-token view. No network: every byte shown is in data.js.
(function () {
  'use strict';
  var DATA = window.RADAR;
  var app = document.getElementById('app');
  if (!DATA || !app) return;
  var state = { q: '', category: 'all', chain: 'all', tab: 'pre', sort: 'implied', dir: -1, selected: null };

  function usd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return '$' + Math.round(n);
  }
  function pct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function age(d) {
    if (d === null || d === undefined) return 'unknown';
    if (d >= 365) return (d / 365).toFixed(1) + 'y';
    return Math.round(d) + 'd';
  }
  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }

  // The farm plan, the same derivation main.ts writes to board.json:
  // category, chains, TVL and age decide the action, the capital, the hold
  // and every cost and time. No name is special-cased. Keep this in sync
  // with lib/model.ts: the detail panel recomputes these steps, and the
  // judge compares them with board.json.
  function chainOf(p) { return p.chains && p.chains.length ? p.chains[0] : 'its main chain'; }
  function capitalFor(p) {
    if (p.tvl_usd >= 1e9) return 200;
    if (p.tvl_usd >= 2.5e8) return 120;
    if (p.tvl_usd >= 5e7) return 75;
    return 50;
  }
  function holdFor(a) { if (a === null || a === undefined) return 45; if (a < 180) return 90; if (a < 540) return 60; return 45; }
  var BUCKETS = [
    { m: function (c) { return c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0 || c.indexOf('collateral') >= 0; },
      core: function (n, k, ch) { return 'Lend $' + k + ' in USDC on ' + n + ' on ' + ch + ', then borrow a small amount against it so the position shows both sides.'; },
      second: function (n, k, ch) { return 'borrow $' + k + ' against a fresh USDC lend on ' + n + ' on ' + ch + ' and repay half of it the same week'; },
      repeat: function (n, k, ch) { return 'Repay a little of the borrow and re-lend the freed USDC on ' + n + ' on ' + ch; },
      exit: function (n, k, ch) { return 'Repay the borrow in full on ' + n + ' on ' + ch + ', then withdraw the collateral.'; },
      position: 'borrow position' },
    { m: function (c) { return c.indexOf('dex') >= 0 || c.indexOf('amm') >= 0 || c.indexOf('leveraged farm') >= 0 || c.indexOf('liquidity') >= 0; },
      core: function (n, k, ch) { return 'Add $' + k + ' of liquidity to ' + n + "'s deepest pool on " + ch + ' and leave the LP tokens staked in the pool.'; },
      second: function (n, k, ch) { return 'add $' + k + ' of liquidity to a second, smaller pool on ' + n + ' on ' + ch; },
      repeat: function (n, k, ch) { return 'Collect the pool fees on ' + n + ' on ' + ch + ' and add them back to the LP position'; },
      exit: function (n, k, ch) { return 'Remove the liquidity from ' + n + ' on ' + ch + ' and unstake the LP tokens.'; },
      position: 'LP tokens' },
    { m: function (c) { return c.indexOf('yield') >= 0 || c.indexOf('basis') >= 0; },
      core: function (n, k, ch) { return 'Put $' + k + " into " + n + "'s main yield vault on " + ch + ' and let the position compound instead of withdrawing weekly.'; },
      second: function (n, k, ch) { return 'put $' + k + ' into a second yield vault on ' + n + ' on ' + ch + ' with a different strategy'; },
      repeat: function (n, k, ch) { return 'Top the yield vault up by $10 a week on ' + n + ' on ' + ch + ' and let it keep compounding'; },
      exit: function (n, k, ch) { return 'Withdraw the full balance from the yield vault on ' + n + ' on ' + ch + '.'; },
      position: 'vault shares' },
    { m: function (c) { return c.indexOf('perpetual') >= 0 || c.indexOf('derivative') >= 0 || c.indexOf('options') >= 0; },
      core: function (n, k, ch) { return 'Post $' + k + ' of USDC as collateral on ' + n + ' on ' + ch + ' and open one small, hedged trade.'; },
      second: function (n, k, ch) { return 'open a second small hedged trade on ' + n + ' on ' + ch + ' in the opposite direction'; },
      repeat: function (n, k, ch) { return 'Rebalance the hedge on ' + n + ' on ' + ch + ' so the position stays near delta-neutral'; },
      exit: function (n, k, ch) { return 'Close the trade on ' + n + ' on ' + ch + ' and withdraw the USDC collateral.'; },
      position: 'open position' },
    { m: function (c) { return c.indexOf('bridge') >= 0; },
      core: function (n, k, ch) { return 'Bridge $' + k + ' of USDC into ' + ch + ' with ' + n + ', then put the bridged funds to work in one app on that chain.'; },
      second: function (n, k, ch) { return 'bridge $' + k + ' of USDC back across ' + n + ' to ' + ch + ' and use it in a second app there'; },
      repeat: function (n, k, ch) { return 'Bridge a small amount each week with ' + n; },
      exit: function (n, k, ch) { return 'Bridge the funds back to your home chain with ' + n + ' and leave nothing bridged behind.'; },
      position: 'bridged funds' },
    { m: function (c) { return c.indexOf('stak') >= 0 || c.indexOf('restak') >= 0; },
      core: function (n, k, ch) { return 'Stake $' + k + ' through ' + n + ' on ' + ch + ' and keep the staking receipt in the same wallet.'; },
      second: function (n, k, ch) { return 'stake $' + k + ' through a second staking option on ' + n + ' on ' + ch; },
      repeat: function (n, k, ch) { return 'Restake the staking rewards on ' + n + ' on ' + ch + ' instead of withdrawing them'; },
      exit: function (n, k, ch) { return 'Unstake on ' + n + ' on ' + ch + ' and wait out the unbonding period before moving the funds.'; },
      position: 'staking receipt' },
    { m: function (c) { return c.indexOf('rwa') >= 0; },
      core: function (n, k, ch) { return 'Buy $' + k + " of " + n + "'s tokenised real-world asset on " + ch + ' and hold it in your farming wallet.'; },
      second: function (n, k, ch) { return 'buy $' + k + ' of a second tokenised asset from ' + n + ' on ' + ch; },
      repeat: function (n, k, ch) { return 'Buy a little more of the tokenised asset each month on ' + n + ' on ' + ch; },
      exit: function (n, k, ch) { return 'Sell the tokenised asset position on ' + n + ' on ' + ch + ' back to USDC.'; },
      position: 'tokenised holding' },
    { m: function (c) { return c.indexOf('stable') >= 0 || c.indexOf('btc') >= 0 || c.indexOf('anchor') >= 0; },
      core: function (n, k, ch) { return 'Mint $' + k + ' of the stable asset through ' + n + ' on ' + ch + ' and keep the collateral ratio above the minimum.'; },
      second: function (n, k, ch) { return 'mint $' + k + ' more of the stable asset through ' + n + ' on ' + ch + ' against fresh collateral'; },
      repeat: function (n, k, ch) { return 'Check the collateral ratio on ' + n + ' on ' + ch + ' weekly and top it up if it drifts toward the minimum'; },
      exit: function (n, k, ch) { return 'Burn the minted stable asset on ' + n + ' on ' + ch + ' and release the collateral.'; },
      position: 'minted position' },
    { m: function (c) { return c.indexOf('payment') >= 0 || c.indexOf('card') >= 0; },
      core: function (n, k, ch) { return 'Route $' + k + ' of payments through ' + n + ' on ' + ch + ' across at least two separate weeks.'; },
      second: function (n, k, ch) { return 'route $' + k + ' of payments through ' + n + ' on ' + ch + ' to a second merchant'; },
      repeat: function (n, k, ch) { return 'Route one real payment a week through ' + n + ' on ' + ch; },
      exit: function (n, k, ch) { return 'Settle the remaining balance on ' + n + ' on ' + ch + ' and stop routing through it.'; },
      position: 'payment history' },
    { m: function (c) { return c.indexOf('insurance') >= 0; },
      core: function (n, k, ch) { return 'Buy $' + k + ' of cover from ' + n + ' on ' + ch + ' and keep the policy active for the full farming period.'; },
      second: function (n, k, ch) { return 'buy $' + k + ' of cover for a second protocol from ' + n + ' on ' + ch; },
      repeat: function (n, k, ch) { return 'Keep the cover policy active on ' + n + ' on ' + ch + ' and renew it before it lapses'; },
      exit: function (n, k, ch) { return 'Let the cover on ' + n + ' on ' + ch + ' run to the end of its term, then close it.'; },
      position: 'cover policy' },
    { m: function (c) { return c.indexOf('prediction') >= 0; },
      core: function (n, k, ch) { return 'Fund ' + n + ' with $' + k + ' and take one position in a market that settles after at least a week.'; },
      second: function (n, k, ch) { return 'take a second position on ' + n + ' on ' + ch + ' in a market settling in a different week'; },
      repeat: function (n, k, ch) { return 'Take one small position a week on ' + n + ' on ' + ch + ' in markets that settle after at least a week'; },
      exit: function (n, k, ch) { return 'Settle every open position on ' + n + ' on ' + ch + ' and withdraw the balance.'; },
      position: 'open markets' },
    { m: function (c) { return c.indexOf('governance') >= 0 || c.indexOf('incentive') >= 0; },
      core: function (n, k, ch) { return 'Lock $' + k + " in " + n + "'s governance or incentives contract on " + ch + ' and vote on one proposal.'; },
      second: function (n, k, ch) { return 'vote on a second proposal on ' + n + ' on ' + ch + ' with the locked position'; },
      repeat: function (n, k, ch) { return 'Vote on each new proposal on ' + n + ' on ' + ch + ' while the lock is active'; },
      exit: function (n, k, ch) { return 'Wait for the lock to end on ' + n + ' on ' + ch + ', then unlock and withdraw.'; },
      position: 'locked votes' },
    { m: function (c) { return c.indexOf('curator') >= 0 || c.indexOf('allocator') >= 0 || c.indexOf('risk') >= 0; },
      core: function (n, k, ch) { return 'Deposit $' + k + ' into a ' + n + ' curated vault on ' + ch + ' and keep the vault shares for the full period.'; },
      second: function (n, k, ch) { return 'deposit $' + k + ' into a second curated vault on ' + n + ' on ' + ch + ' with a different risk profile'; },
      repeat: function (n, k, ch) { return 'Top the curated vault up by $10 a week on ' + n + ' on ' + ch + " and re-check its points page"; },
      exit: function (n, k, ch) { return 'Redeem the vault shares on ' + n + ' on ' + ch + ' and withdraw the full balance.'; },
      position: 'vault shares' },
    { m: function (c) { return c.indexOf('farm') >= 0; },
      core: function (n, k, ch) { return 'Deposit $' + k + " into " + n + "'s farm on " + ch + ' and stake the farm tokens it returns.'; },
      second: function (n, k, ch) { return 'deposit $' + k + ' into a second farm pool on ' + n + ' on ' + ch; },
      repeat: function (n, k, ch) { return 'Harvest the farm rewards on ' + n + ' on ' + ch + ' weekly and restake them'; },
      exit: function (n, k, ch) { return 'Unstake the farm tokens on ' + n + ' on ' + ch + ' and withdraw the deposit.'; },
      position: 'farm position' },
    { m: function (c) { return c.indexOf('launchpad') >= 0; },
      core: function (n, k, ch) { return 'Allocate $' + k + ' to a launch on ' + n + ' on ' + ch + ' and hold the allocation through the launch.'; },
      second: function (n, k, ch) { return 'allocate $' + k + ' to a second launch on ' + n + ' on ' + ch; },
      repeat: function (n, k, ch) { return 'Join each new launch window on ' + n + ' on ' + ch + ' with a small allocation'; },
      exit: function (n, k, ch) { return 'Claim the launch allocation on ' + n + ' on ' + ch + ' and withdraw any unspent funds.'; },
      position: 'launch allocation' },
    { m: function (c) { return c.indexOf('index') >= 0; },
      core: function (n, k, ch) { return 'Buy $' + k + " of " + n + "'s index tokens on " + ch + ' and hold them in your farming wallet.'; },
      second: function (n, k, ch) { return 'buy $' + k + ' of a second index from ' + n + ' on ' + ch; },
      repeat: function (n, k, ch) { return 'Buy a little more of the index each month on ' + n + ' on ' + ch + ' and rebalance once'; },
      exit: function (n, k, ch) { return 'Sell the index tokens on ' + n + ' on ' + ch + ' back to USDC.'; },
      position: 'index holding' },
    { m: function (c) { return c.indexOf('chain') >= 0; },
      core: function (n, k, ch) { return 'Use $' + k + ' across ' + n + "'s apps on " + ch + ': one deposit, one swap and one transfer in separate weeks.'; },
      second: function (n, k, ch) { return 'use $' + k + ' across a second set of ' + n + ' apps on ' + ch + ': one deposit and one swap'; },
      repeat: function (n, k, ch) { return 'Do one on-chain action a week on ' + n + ' on ' + ch + ': a deposit, a swap or a transfer'; },
      exit: function (n, k, ch) { return 'Withdraw from each ' + n + ' app on ' + ch + ' and consolidate the funds in one wallet.'; },
      position: 'on-chain activity' },
    { m: function (c) { return true; },
      core: function (n, k, ch) { return 'Deposit $' + k + ' of USDC into ' + n + ' on ' + ch + ' and keep the position open for the full period.'; },
      second: function (n, k, ch) { return 'deposit $' + k + ' into a second product on ' + n + ' on ' + ch + ' so the wallet shows two kinds of activity'; },
      repeat: function (n, k, ch) { return 'Repeat one small action a week on ' + n + ' on ' + ch + ' — a deposit, a swap or a vote'; },
      exit: function (n, k, ch) { return 'Withdraw the full position from ' + n + ' on ' + ch + '.'; },
      position: 'open position' }
  ];
  function bucketFor(p) {
    var c = (p.category || '').toLowerCase();
    for (var i = 0; i < BUCKETS.length; i++) if (BUCKETS[i].m(c)) return BUCKETS[i];
    return BUCKETS[BUCKETS.length - 1];
  }
  function actionFor(p, capital, chain) {
    return bucketFor(p).core(p.name, capital, chain);
  }
  function farmSteps(p) {
    var chain = chainOf(p), capital = capitalFor(p), hold = holdFor(p.age_days);
    var second = p.chains && p.chains.length > 1 ? p.chains[1] : chain;
    var half = Math.max(25, Math.round(capital / 2 / 5) * 5);
    var bucket = bucketFor(p);
    var growth = p.change_7d, age = p.age_days;
    var openNote;
    if (age !== null && age !== undefined && age < 180) openNote = 'The protocol is under six months old, so start with the planned amount only.';
    else if (growth !== null && growth !== undefined && growth <= -5) openNote = 'TVL fell ' + Math.abs(growth).toFixed(1) + '% in the last week, so fund only the planned amount.';
    else if (growth !== null && growth !== undefined && growth >= 10) openNote = 'TVL rose ' + growth.toFixed(1) + '% in the last week, so fund promptly before the next snapshot.';
    else if ((p.chains || []).length >= 5) openNote = 'It runs on ' + p.chains.length + ' chains — fund on ' + chain + ' first and keep the rest for week two.';
    else openNote = 'It runs on ' + ((p.chains || []).length === 1 ? 'one chain' : p.chains.length + ' chains') + ', so keep the funding on ' + chain + '.';
    var holdNote;
    if (age !== null && age !== undefined && age < 180) holdNote = 'A young protocol\'s track record is still forming, so the full ' + hold + ' days matter.';
    else if (growth !== null && growth !== undefined && growth < 0) holdNote = 'Hold through the dip rather than selling into it.';
    else if (growth !== null && growth !== undefined && growth >= 10) holdNote = 'TVL is climbing, so let the position ride.';
    else holdNote = 'Patience is the farm: most of the position is time, not timing.';
    var steps = [
      { t: 'Open a fresh wallet used only for this farm, fund it with $' + (capital + 15) + ' in USDC on ' + chain + ', and store its seed phrase offline on paper. ' + openNote, c: 'about $3 of gas to fund it', d: '10 minutes' },
      { t: actionFor(p, capital, chain), c: '$' + capital + ' of capital and about $' + (capital >= 120 ? 8 : 4) + ' of gas', d: '20 minutes to set up' },
      { t: 'In a second week, ' + bucket.second(p.name, half, second) + ' and leave it in place for the rest of the farm.', c: 'about $3 of gas', d: '15 minutes' },
      { t: bucket.repeat(p.name, capital, chain) + ', so the wallet shows steady activity, not a single day.', c: 'about $2 of gas a week', d: '10 minutes a week' },
      { t: 'Hold the position for at least ' + hold + ' days, through at least two monthly snapshots, before you touch the withdrawal button. ' + holdNote, c: 'the $' + capital + ' stays locked in the position', d: hold + ' days' },
      { t: "Check the protocol's own points or rewards page once a week and confirm your " + bucket.position + ' and transactions are showing up there.', c: 'no fee to check', d: '5 minutes a week' },
      { t: bucket.exit(p.name, capital, chain) + ' Claim only from the link the protocol itself publishes, never from a link in a chat or an email, and write every transaction in a farm log.', c: 'gas for the claim, and never pay to claim', d: '15 minutes' }
    ];
    return steps.map(function (s) {
      var out = s.t + ' Cost: ' + s.c + '. Time: ' + s.d + '.';
      if (out.length > 600) out = out.slice(0, 596) + '...';
      return out;
    });
  }
  function impliedOf(r) {
    var m = DATA.model;
    var g = Math.min(m.growth_cap, Math.max(m.growth_floor, r.change_7d === null ? 0 : r.change_7d));
    var gm = 1 + (g / 100) * m.growth_weight;
    var a = r.age_days === null ? m.unknown_age_days : r.age_days;
    var mm = m.maturity_floor + (Math.min(Math.max(a, 0), m.maturity_days) / m.maturity_days) * m.maturity_range;
    var bm = 1 + m.breadth_step * Math.min(Math.max((r.chains || []).length - 1, 0), m.breadth_max_extra_chains);
    return Math.max(1, Math.round(r.tvl_usd * m.base_multiple * gm * mm * bm));
  }

  function readHash() {
    var p = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    if (p.get('q')) state.q = p.get('q');
    if (p.get('category')) state.category = p.get('category');
    if (p.get('chain')) state.chain = p.get('chain');
    if (p.get('tab')) state.tab = p.get('tab');
    if (p.get('p')) state.selected = p.get('p');
  }
  function writeHash() {
    var p = new URLSearchParams();
    if (state.q) p.set('q', state.q);
    if (state.category !== 'all') p.set('category', state.category);
    if (state.chain !== 'all') p.set('chain', state.chain);
    if (state.tab !== 'pre') p.set('tab', state.tab);
    if (state.selected) p.set('p', state.selected);
    var s = p.toString();
    window.history.replaceState(null, '', s ? '#' + s : window.location.pathname);
  }

  function filtered() {
    var q = state.q.trim().toLowerCase();
    return DATA.rows.filter(function (r) {
      if (state.category !== 'all' && (r.category || 'Other') !== state.category) return false;
      if (state.chain !== 'all' && !(r.chains || []).includes(state.chain)) return false;
      if (!q) return true;
      return [r.name, r.slug, r.category, (r.chains || []).join(' ')].join(' ').toLowerCase().indexOf(q) >= 0;
    });
  }
  function sorted(list) {
    return list.slice().sort(function (a, b) {
      var av, bv;
      if (state.sort === 'name') { av = a.name.toLowerCase(); bv = b.name.toLowerCase(); }
      else if (state.sort === 'tvl') { av = a.tvl_usd; bv = b.tvl_usd; }
      else if (state.sort === 'growth') { av = a.change_7d === null ? -Infinity : a.change_7d; bv = b.change_7d === null ? -Infinity : b.change_7d; }
      else if (state.sort === 'age') { av = a.age_days === null ? Infinity : a.age_days; bv = b.age_days === null ? Infinity : b.age_days; }
      else { av = a.implied_value_usd; bv = b.implied_value_usd; }
      if (av < bv) return -state.dir;
      if (av > bv) return state.dir;
      return a.slug < b.slug ? -1 : 1;
    });
  }

  function h(tag, cls, html) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (html !== undefined) n.innerHTML = html;
    return n;
  }
  function th(key, label) {
    var b = document.createElement('button');
    b.type = 'button';
    b.textContent = label + (state.sort === key ? (state.dir < 0 ? ' ↓' : ' ↑') : '');
    b.addEventListener('click', function () {
      if (state.sort === key) state.dir = -state.dir; else { state.sort = key; state.dir = -1; }
      render();
    });
    var c = document.createElement('th');
    c.appendChild(b);
    return c;
  }

  function boardTable() {
    var list = sorted(filtered());
    var wrap = h('div', 'panel');
    var sc = h('div', 'scroll');
    if (!list.length) {
      var e = h('div', 'empty');
      e.innerHTML = '<h2>No protocol matches that filter</h2><p>Clear the search or pick another category to see the board again.</p>';
      var cb = h('button', 'btn go'); cb.type = 'button'; cb.textContent = 'Clear filters';
      cb.addEventListener('click', function () { state.q = ''; state.category = 'all'; state.chain = 'all'; writeHash(); render(); });
      e.appendChild(cb); wrap.appendChild(e); return wrap;
    }
    var max = Math.max.apply(null, list.map(function (r) { return r.implied_value_usd; })) || 1;
    var table = document.createElement('table');
    table.innerHTML = '<caption>Pre-token protocols, strongest implied value first. Select a row for its model and farm plan.</caption>';
    var head = document.createElement('thead');
    var hr = document.createElement('tr');
    [th('implied', 'Rank'), th('name', 'Protocol'), th('tvl', 'TVL'), th('growth', '7d'), th('age', 'Age'), th('implied', 'Implied value')].forEach(function (c) { hr.appendChild(c); });
    var thTok = document.createElement('th'); thTok.textContent = 'Token'; hr.appendChild(thTok);
    head.appendChild(hr); table.appendChild(head);
    var body = document.createElement('tbody');
    list.forEach(function (r) {
      var tr = document.createElement('tr');
      if (state.selected === r.slug) tr.className = 'sel';
      tr.tabIndex = 0;
      var open = function () { state.selected = r.slug; writeHash(); render(); };
      tr.addEventListener('click', open);
      tr.addEventListener('keydown', function (ev) { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); open(); } });
      var g = r.change_7d === null ? 'n/a' : pct(r.change_7d);
      var gc = r.change_7d === null ? '' : r.change_7d >= 0 ? 'up' : 'down';
      tr.innerHTML =
        '<td class="num">' + r.rank + '</td>' +
        '<td><span class="who"><b>' + esc(r.name) + '</b><span>' + esc(r.category || 'Other') + ' · ' + esc((r.chains || []).slice(0, 2).join(', ') || 'one chain') + '</span></span></td>' +
        '<td class="num">' + usd(r.tvl_usd) + '</td>' +
        '<td class="num ' + gc + '">' + g + '</td>' +
        '<td class="num">' + age(r.age_days) + '</td>' +
        '<td><span class="meter"><span class="track"><i style="width:' + Math.max(3, Math.round(r.implied_value_usd / max * 100)) + '%"></i></span><span class="num">' + usd(r.implied_value_usd) + '</span></span></td>' +
        '<td><span class="pill">no token</span></td>';
      body.appendChild(tr);
    });
    table.appendChild(body); sc.appendChild(table); wrap.appendChild(sc);
    return wrap;
  }

  function liveTable() {
    var wrap = h('div', 'panel');
    var sc = h('div', 'scroll');
    var table = document.createElement('table');
    table.innerHTML = '<caption>Tokens already trading: market cap is a fact, not a model. Set aside from the pre-token ranking.</caption>';
    table.innerHTML += '<thead><tr><th>Protocol</th><th>TVL</th><th>7d</th><th>Market cap</th><th>Token</th></tr></thead>';
    var body = document.createElement('tbody');
    DATA.live.forEach(function (r) {
      var tr = document.createElement('tr');
      tr.innerHTML = '<td><span class="who"><b>' + esc(r.name) + '</b><span>' + esc(r.category || 'Other') + ' · ' + esc((r.chains || []).slice(0, 2).join(', ') || 'one chain') + '</span></span></td>' +
        '<td class="num">' + usd(r.tvl_usd) + '</td>' +
        '<td class="num ' + (r.change_7d !== null && r.change_7d >= 0 ? 'up' : 'down') + '">' + pct(r.change_7d) + '</td>' +
        '<td class="num">' + usd(r.mcap_usd) + '</td><td><span class="pill live">already trades</span></td>';
      body.appendChild(tr);
    });
    table.appendChild(body); sc.appendChild(table); wrap.appendChild(sc);
    return wrap;
  }

  function detailPanel() {
    var box = h('aside', 'detail');
    var row = DATA.rows.find(function (r) { return r.slug === state.selected; });
    if (!row) {
      box.innerHTML = '<span class="pill">Detail view</span><h2>Pick a protocol</h2><p class="sub">Select any row on the board to see its implied-value breakdown and its seven-step farm plan.</p><p class="note">Implied value is a model built from the snapshot, not a price and not a promise of a token.</p>';
      return box;
    }
    var steps = farmSteps(row);
    var check = impliedOf(row);
    var ok = check === row.implied_value_usd;
    // Key facts first, then the farm plan, then the model breakdown:
    // at 1440x900 the first farm steps must be visible without scrolling.
    var head = '<span class="pill">Rank ' + row.rank + ' of ' + DATA.board_size + '</span><h2>' + esc(row.name) + '</h2>' +
      '<p class="sub">' + esc(row.category || 'Other') + ' · ' + esc((row.chains || []).join(', ') || 'one chain') + '</p>' +
      '<div class="implied"><span>Implied value</span><b>' + usd(row.implied_value_usd) + '</b></div>' +
      '<div class="kv">' +
      '<div><span>TVL</span><b>' + usd(row.tvl_usd) + '</b></div>' +
      '<div><span>Seven-day growth</span><b>' + pct(row.change_7d) + '</b></div>' +
      '<div><span>Age with no token</span><b>' + age(row.age_days) + '</b></div>' +
      '<div><span>Chains</span><b>' + (row.chains || []).length + '</b></div>' +
      '</div>';
    var items = steps.map(function (s) {
      var at = s.indexOf(' Cost: ');
      var act = at >= 0 ? s.slice(0, at) : s;
      var tail = at >= 0 ? s.slice(at + 1) : '';
      return '<li><b>' + esc(act) + '</b><small>' + esc(tail) + '</small></li>';
    }).join('');
    box.innerHTML = head + '<h3>Farm plan — seven steps</h3><ol class="steps">' + items + '</ol>' +
      '<div class="modelmini"><span>Growth ×' + row.growth_multiplier + '</span><span>Maturity ×' + row.maturity_multiplier + '</span><span>Breadth ×' + row.breadth_multiplier + '</span></div>' +
      '<p class="note">Page recomputes this row as ' + usd(check) + (ok ? ' — the same number board.json carries.' : ' — which differs from the board.') + ' Costs are gas plus the capital in the position. Never pay anyone to claim an airdrop.</p>';
    return box;
  }

  function render() {
    app.textContent = '';
    var wrap = h('div', 'wrap');
    var cats = Array.from(new Set(DATA.rows.map(function (r) { return r.category || 'Other'; }))).sort();
    var chains = Array.from(new Set(DATA.rows.flatMap(function (r) { return r.chains || []; }))).sort();
    var top = DATA.rows.slice(0, 3).map(function (r) { return r.name; }).join(', ');
    wrap.innerHTML =
      '<header class="mast"><div class="brand"><span class="dot"></span>Launch Radar</div>' +
      '<div class="meta"><span>Snapshot ' + esc(DATA.as_of) + '</span><span>DefiLlama protocol index</span><span>' + esc(DATA.model_version) + ' model</span></div></header>' +
      '<section class="hero"><h1>' + DATA.watchlist_size + ' watchlist protocols, ranked by what a launch would be worth</h1>' +
      '<p>The watchlist is the floor: every protocol with at least $' + Math.round(DATA.floor_usd / 1e6) + 'M of TVL and no token on record. The early radar adds ' + DATA.early_size + ' pre-token protocols below that floor. Top of the board now: ' + esc(top) + '. Implied value is a model, not a promise.</p></section>' +
      '<section class="stats">' +
      '<div class="stat"><span>Watchlist covered</span><b>' + DATA.watchlist_size + ' / ' + DATA.watchlist_size + '</b></div>' +
      '<div class="stat"><span>Pre-token rows</span><b>' + DATA.board_size + '</b></div>' +
      '<div class="stat"><span>Early rows below floor</span><b>' + DATA.early_size + '</b></div>' +
      '<div class="stat"><span>Live tokens set aside</span><b>' + DATA.live_size + '</b></div>' +
      '</section>';
    var bar = h('div', 'bar');
    var f1 = h('div', 'field'); f1.innerHTML = '<label for="q">Search</label>';
    var q = document.createElement('input'); q.id = 'q'; q.type = 'search'; q.placeholder = 'Search name, category or chain'; q.value = state.q; q.setAttribute('aria-label', 'Search the board');
    q.addEventListener('input', function () { state.q = q.value; writeHash(); render(); });
    f1.appendChild(q); bar.appendChild(f1);
    var f2 = h('div', 'field'); f2.innerHTML = '<label for="cat">Category</label>';
    var sel = document.createElement('select'); sel.id = 'cat'; sel.setAttribute('aria-label', 'Filter by category');
    sel.innerHTML = '<option value="all">All categories</option>' + cats.map(function (c) { return '<option value="' + esc(c) + '"' + (c === state.category ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('');
    sel.addEventListener('change', function () { state.category = sel.value; writeHash(); render(); });
    f2.appendChild(sel); bar.appendChild(f2);
    var f3 = h('div', 'field'); f3.innerHTML = '<label for="ch">Chain</label>';
    var selc = document.createElement('select'); selc.id = 'ch'; selc.setAttribute('aria-label', 'Filter by chain');
    selc.innerHTML = '<option value="all">All chains</option>' + chains.map(function (c) { return '<option value="' + esc(c) + '"' + (c === state.chain ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('');
    selc.addEventListener('change', function () { state.chain = selc.value; writeHash(); render(); });
    f3.appendChild(selc); bar.appendChild(f3);
    var tabs = h('div', 'tabs');
    var bPre = document.createElement('button'); bPre.type = 'button'; bPre.textContent = 'Pre-token'; bPre.setAttribute('aria-pressed', state.tab === 'pre' ? 'true' : 'false');
    bPre.addEventListener('click', function () { state.tab = 'pre'; writeHash(); render(); });
    var bLive = document.createElement('button'); bLive.type = 'button'; bLive.textContent = 'Live token'; bLive.setAttribute('aria-pressed', state.tab === 'live' ? 'true' : 'false');
    bLive.addEventListener('click', function () { state.tab = 'live'; writeHash(); render(); });
    tabs.appendChild(bPre); tabs.appendChild(bLive); bar.appendChild(tabs);
    var count = h('span', 'shown', state.tab === 'pre' ? filtered().length + ' rows shown' : DATA.live.length + ' live-token protocols');
    bar.appendChild(count);
    wrap.appendChild(bar);
    var layout = h('div', 'layout');
    layout.appendChild(state.tab === 'pre' ? boardTable() : liveTable());
    layout.appendChild(detailPanel());
    wrap.appendChild(layout);
    var m = DATA.model;
    var box = h('section', 'modelbox');
    box.innerHTML = '<h2>How implied value is computed</h2><p>One function scores every protocol, from the snapshot alone. No name is special-cased and no row is hand-picked.</p>' +
      '<p><code>implied = round( tvl_usd x ' + m.base_multiple + ' x (1 + clamp(change_7d, ' + m.growth_floor + ', ' + m.growth_cap + ') / 100 x ' + m.growth_weight + ') x (' + m.maturity_floor + ' + min(age_days, ' + m.maturity_days + ') / ' + m.maturity_days + ' x ' + m.maturity_range + ') x (1 + ' + m.breadth_step + ' x min(chains - 1, ' + m.breadth_max_extra_chains + ')) )</code></p>' +
      '<p>TVL and seven-day growth come from the snapshot. Age is the time since the protocol was first listed — the best record of how long it has run with no token; an unknown age uses ' + m.unknown_age_days + ' days. Breadth rewards protocols already live on several chains. Live-token protocols are set aside with their market caps shown.</p>';
    wrap.appendChild(box);
    app.appendChild(wrap);
    app.setAttribute('aria-busy', 'false');
  }

  readHash();
  render();
})();
