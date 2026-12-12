// Token Radar dashboard: renders window.RADAR (written by main.ts beside dashboard/).
// No network, no framework. Board + filters + sort + per-protocol detail + stated model.
(function () {
  var D = window.RADAR, rows = D.rows, sel = rows[0];
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s).replace(/[&<>"]/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  var money = function (x) {
    return x >= 1e9 ? '$' + (x / 1e9).toFixed(2) + 'B'
      : x >= 1e6 ? '$' + (x / 1e6).toFixed(1) + 'M' : '$' + Math.round(x / 1e3) + 'k';
  };
  var pct = function (x) { return Math.round(x * 100) + '%'; };

  $('stats').innerHTML = [
    [D.universe, 'protocols in snapshot'], [D.watchlist_size, 'watchlist, all covered'],
    [D.board_size, 'pre-token rows ranked'], [D.live_token_protocols, 'live-token, set aside'],
  ].map(function (s) { return '<div class="stat"><b>' + s[0] + '</b><span>' + s[1] + '</span></div>'; }).join('');

  var cats = Array.from(new Set(rows.map(function (r) { return r.category; }))).sort();
  $('cat').innerHTML = '<option value="">All categories</option>' + cats.map(function (c) {
    return '<option>' + esc(c) + '</option>'; }).join('');

  function filtered() {
    var q = $('q').value.toLowerCase(), cat = $('cat').value, tier = $('tier').value;
    var minP = Number($('prob').value), sort = $('sort').value;
    var out = rows.filter(function (r) {
      return (!q || (r.name + ' ' + r.slug + ' ' + r.chains.join(' ')).toLowerCase().includes(q))
        && (!cat || r.category === cat) && (!tier || r.tier === tier) && r.prob_token >= minP;
    });
    var key = { expected: 'implied_value_usd', gross: 'gross_value_usd', prob: 'prob_token',
      tvl: 'tvl_usd', growth: 'change_7d' }[sort];
    return out.sort(function (a, b) { return (b[key] ?? -999) - (a[key] ?? -999); });
  }

  function renderBoard() {
    var list = filtered();
    $('count').textContent = list.length + ' of ' + rows.length + ' protocols';
    $('rows').innerHTML = list.slice(0, 120).map(function (r) {
      var g = r.change_7d === null ? '—'
        : '<span class="' + (r.change_7d >= 0 ? 'pos' : 'neg') + '">'
          + (r.change_7d >= 0 ? '+' : '') + r.change_7d.toFixed(1) + '%</span>';
      return '<tr data-slug="' + esc(r.slug) + '" class="' + (sel && sel.slug === r.slug ? 'sel' : '') + '">'
        + '<td class="rank">' + r.rank + '</td>'
        + '<td><span class="name">' + esc(r.name) + '</span><div class="meta">' + esc(r.category)
        + ' · ' + esc(r.tier) + ' · ' + r.chains.length + ' chains</div></td>'
        + '<td class="val">' + money(r.implied_value_usd) + '</td>'
        + '<td>' + money(r.gross_value_usd) + ' × ' + pct(r.prob_token)
        + '<div class="bar"><i style="width:' + Math.round(r.prob_token * 100) + '%"></i></div></td>'
        + '<td>' + money(r.tvl_usd) + '</td><td>' + g + '</td>'
        + '<td>' + esc(r.verdict) + '</td></tr>';
    }).join('') || '<tr><td colspan="7">No protocol matches these filters.</td></tr>';
    Array.from(document.querySelectorAll('#rows tr[data-slug]')).forEach(function (tr) {
      tr.addEventListener('click', function () { select(tr.dataset.slug); });
    });
  }

  function renderDetail() {
    var r = sel; if (!r) return;
    $('detail').innerHTML =
      '<p class="eyebrow">#' + r.rank + ' · ' + esc(r.category) + ' · ' + esc(r.tier) + '</p>'
      + '<h2>' + esc(r.name) + '</h2>'
      + '<div class="big">' + money(r.implied_value_usd) + ' <span class="meta">expected value</span></div>'
      + '<p class="formula">' + money(r.gross_value_usd) + ' gross implied launch value × '
      + pct(r.prob_token) + ' P(token in ~24 months)<br>'
      + 'Gross = log-linear peer fit on capture-adjusted TVL ' + money(r.tvl_usd)
      + ' (' + r.peer_count + ' token peers in category, implied ' + r.peer_multiple.toFixed(2)
      + 'x TVL), adjusted for breadth, momentum and age. '
      + 'Honest band: roughly ' + money(r.gross_value_usd / 3.5) + '–'
      + money(r.gross_value_usd * 3.5) + '.</p>'
      + '<p><strong>' + esc(r.verdict) + '.</strong> Capital: ' + esc(r.capital)
      + '. Time: ' + esc(r.time) + '.</p>'
      + '<div>' + r.chains.map(function (c) { return '<span class="chip">' + esc(c) + '</span>'; }).join('') + '</div>'
      + '<h3>EVIDENCE FROM THE SNAPSHOT</h3><ul>'
      + r.evidence.map(function (e) { return '<li>' + esc(e) + '</li>'; }).join('') + '</ul>'
      + '<h3>FARM PLAN</h3><ol>'
      + r.farm_steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ol>'
      + '<h3>RISKS / WHAT WOULD CHANGE THIS</h3><ul>'
      + r.risks.map(function (e) { return '<li>' + esc(e) + '</li>'; }).join('') + '</ul>';
  }

  function select(slug) {
    sel = rows.find(function (r) { return r.slug === slug; }) || sel;
    renderBoard(); renderDetail();
    try { history.replaceState(null, '', '#' + sel.slug); } catch (e) { /* file:// */ }
  }

  var v = D.validation;
  $('method').innerHTML = '<h2>Model, validation, and limits</h2><div class="grid">'
    + '<p><b>Value.</b> Gross implied launch value = a log-linear peer fit, log(market cap) on '
    + 'log(TVL) with shrunk category effects, applied to capture-adjusted TVL (curator and RWA TVL '
    + 'is mostly other people\'s assets, counted at a fraction), adjusted for breadth, momentum '
    + 'and age. Expected value multiplies '
    + 'that by P(token), so a giant curator with a low token prior cannot win on TVL alone.</p>'
    + '<p><b>Probability.</b> A stated prior by business type — high for derivatives, DEXs and '
    + 'lending, low for risk curators, RWA and CeDeFi, whose value often sits in equity or a parent '
    + 'token — adjusted in logit space for scale, growth, age, breadth, single-chain concentration, '
    + 'and a haircut for above-floor names the house watchlist excluded.</p>'
    + '<p><b>Validation.</b> The peer-multiple part is measured, not asserted: deterministic 5-fold '
    + 'cross-validation over ' + v.peer_count + ' token peers gives median |log error| '
    + v.median_abs_log_error + ', ' + pct(v.within_2x_share) + ' of estimates within 2× of actual '
    + 'market cap, log-space R² ' + v.log_r2 + '. One snapshot has no launch labels, so P(token) '
    + 'is a prior and no AUC/Brier is claimed. Snapshot as of ' + esc(D.as_of) + '.</p></div>';

  ['q', 'cat', 'tier', 'prob', 'sort'].forEach(function (id) {
    $(id).addEventListener('input', renderBoard); $(id).addEventListener('change', renderBoard);
  });
  // Screenshot / deep-link states: #slug selects a protocol; ?cat=&tier=&prob=&sort=&q= pre-filters.
  var params = new URLSearchParams(location.search);
  ['q', 'cat', 'tier', 'prob', 'sort'].forEach(function (id) {
    if (params.get(id)) $(id).value = params.get(id);
  });
  var hash = params.get('slug') || location.hash.replace('#', '');
  if (hash) sel = rows.find(function (r) { return r.slug === hash; }) || sel;
  else if (params.get('cat') || params.get('tier') || params.get('q')) sel = filtered()[0] || sel;
  renderBoard(); renderDetail();
})();
