/* Fretboard trainer: page code. Needs notes.js first. Nothing leaves the browser: settings and progress live in localStorage.
   03.12.2026: one door (pick the instrument once, then Practice: about 2 minutes, levels that open as you learn),
   progress kept per fret, days in a row. Storage format 2, same key; format 1 is migrated in place (nothing dropped). */
(function () {
  'use strict';
  var N = window.FretNotes, I = N.INSTRUMENTS;
  var ROUND = 20, PRACTICE_MS = 120000, KEY = 'fretTrainer.v1', FORMAT = 2;
  var app = document.getElementById('trainer');
  if (!app) return;
  var $ = function (id) { return document.getElementById(id); };

  /* ---------- storage (never throws, page works without it) ---------- */
  function isObj(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
  var DAY = /^\d{4}-\d{2}-\d{2}$/;
  function realDay(d) {  /* a date that exists in the calendar: 2026-02-30 does not */
    if (typeof d !== 'string' || !DAY.test(d)) return false;
    var x = new Date(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10), 12);
    return x.getFullYear() === +d.slice(0, 4) && x.getMonth() === +d.slice(5, 7) - 1 && x.getDate() === +d.slice(8, 10);
  }
  function load() { try { var v = JSON.parse(localStorage.getItem(KEY)); return isObj(v) ? v : {}; } catch (e) { return {}; } }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(store)); } catch (e) { /* private mode or full: keep going */ } }
  var store = load();
  if (!isObj(store.set)) store.set = {};
  if (!isObj(store.stats)) store.stats = {};
  store.rounds = (Array.isArray(store.rounds) ? store.rounds : []).filter(function (r) {
    return isObj(r) && typeof r.k === 'string' && isFinite(r.ok) && isFinite(r.n) && +r.n >= 1;
  }).map(function (r) { var n = Math.round(+r.n); return { d: realDay(r.d) ? r.d : '', k: r.k, m: r.m, ok: Math.min(n, Math.max(0, Math.round(+r.ok))), n: n, a: Math.max(0, +r.a || 0) }; });
  /* format 1 had no days: rebuild them from the rounds already played */
  if (!(+store.v >= 2)) store.days = store.rounds.map(function (r) { return r.d; });
  store.days = (Array.isArray(store.days) ? store.days : []).filter(realDay)
    .filter(function (d, i, a) { return a.indexOf(d) === i; }).sort().slice(-400);
  if (!(+store.v >= FORMAT)) store.v = FORMAT;  /* a newer format is kept as it is: only the fields read here are used */
  Object.keys(store.stats).forEach(function (k) {
    var t = store.stats[k]; if (!isObj(t)) { delete store.stats[k]; return; }
    Object.keys(t).forEach(function (p) {
      var e = t[p]; if (!isObj(e)) { delete t[p]; return; }
      e.n = Math.max(0, +e.n || 0); e.ok = Math.min(e.n, Math.max(0, +e.ok || 0)); e.ms = Math.max(0, +e.ms || 0);
      if (e.r !== undefined && !(typeof e.r === 'string' && /^[01]{0,8}$/.test(e.r))) delete e.r;
    });
  });

  var S = store.set;
  var pageInst = app.getAttribute('data-instrument') || 'guitar';
  var root = app.getAttribute('data-root') || './';
  function pathOf(k) { return root + (k === 'guitar' ? '' : k + '-fretboard-trainer/'); }
  S.home = I[S.home] ? S.home : undefined;   /* the instrument you last practised */

  /* Back from the Home Screen or from a bookmark on the guitar page, with another instrument picked: open its page.
     Not when you came from a tab of this site (you asked for guitar), nor with a teacher's ?setup link. */
  try {
    var sameSite = document.referrer && new URL(document.referrer).host === window.location.host;
    if (pageInst === 'guitar' && S.home && S.home !== 'guitar' && !sameSite && !new URL(window.location.href).search) {
      window.location.replace(pathOf(S.home)); return;
    }
  } catch (e) { /* stay here */ }

  S.instrument = pageInst;           /* the page you land on decides the instrument */
  function oneOf(v, list) { return list.indexOf(v) >= 0 ? v : list[0]; }
  if (!isObj(S.tuning)) S.tuning = {};
  if (!isObj(S.range)) S.range = {};
  if (!isObj(S.strings)) S.strings = {};
  S.hand = oneOf(S.hand, ['right', 'left']);
  S.view = oneOf(S.view, ['tab', 'player']);
  S.neck = oneOf(S.neck, ['auto', 'across', 'upright']);
  S.naming = oneOf(S.naming, ['sharps', 'flats', 'both']);
  S.naturals = !!S.naturals;
  S.sound = !!S.sound;
  S.mode = oneOf(S.mode, ['find', 'name', 'explore']);
  S.showNotes = !!S.showNotes;

  function inst() { return I[S.instrument]; }
  function tIdx() { var t = S.tuning[S.instrument] | 0; return t < inst().tunings.length ? t : 0; }
  function tKey() { return S.instrument + ':' + tIdx(); }
  function strs() { return N.stringsOf(S.instrument, tIdx()); }
  function range() {
    var r = Array.isArray(S.range[S.instrument]) ? S.range[S.instrument] : inst().range, m = inst().maxFret;
    var a = Math.max(0, Math.min(m, r[0] | 0)), b = Math.max(0, Math.min(m, r[1] | 0));
    return a <= b ? [a, b] : [b, a];
  }
  function chosenStrings() {
    var all = strs().map(function (s) { return s.num; });
    var c = (Array.isArray(S.strings[tKey()]) ? S.strings[tKey()] : all).filter(function (n) { return all.indexOf(n) >= 0; });
    return c.length ? c : all;
  }

  /* ---------- game state ---------- */
  var tmr = 0;
  var G = { on: false, ex: false, practice: false, q: null, n: 0, ok: 0, streak: 0, best: 0, ms: 0, t0: 0, start: 0, lock: false, marks: {} };
  function mode() { return G.practice ? 'find' : S.mode; }

  /* ---------- levels for Practice: worked out from what you know, nothing to set ---------- */
  function levels() {
    var all = strs(), full = all.filter(function (s) { return s.start === 0; }).sort(function (a, b) { return a.midi - b.midi; });
    var nums = function (list) { return list.map(function (s) { return s.num; }).sort(function (a, b) { return b - a; }); };
    var out = [{ strings: nums(full.slice(0, 2)), from: 0, to: 5, naturals: true }, { strings: nums(full.slice(0, 2)), from: 0, to: 12, naturals: true }];
    for (var k = 3; k <= full.length; k++) out.push({ strings: nums(full.slice(0, k)), from: 0, to: 12, naturals: true });
    out.push({ strings: nums(all), from: 0, to: 12, naturals: false });
    return out;
  }
  function levelText(L) {
    var s = L.strings.length === strs().length ? 'all strings' : (L.strings.length === 2 ? 'strings ' + L.strings[0] + ' and ' + L.strings[1] : 'strings ' + L.strings.slice(0, -1).join(', ') + ' and ' + L.strings[L.strings.length - 1]);
    return s + ', frets ' + L.from + ' to ' + L.to + ', ' + (L.naturals ? 'natural notes' : 'sharps and flats too');
  }
  function poolOf(stringNums, from, to, naturals) {
    var out = [];
    strs().forEach(function (s) {
      if (stringNums.indexOf(s.num) < 0) return;
      for (var f = from; f <= to; f++) {
        var m = N.midiAt(s, f);
        if (m === null) continue;
        if (naturals && !N.NATURAL[N.pitchClass(m)]) continue;
        out.push({ s: s, f: f, midi: m, pc: N.pitchClass(m) });
      }
    });
    return out;
  }
  function levelPool(L) { return poolOf(L.strings, L.from, L.to, L.naturals); }
  function knownShare(list) { return list.length ? list.filter(function (p) { return grade(statOf(p.s.num, p.f)) === 'known'; }).length / list.length : 0; }
  function levelNow() {
    var ls = levels();
    for (var i = 0; i < ls.length - 1; i++) if (knownShare(levelPool(ls[i])) < 0.8) return i;
    return ls.length - 1;
  }

  /* ---------- per-fret memory ---------- */
  function statOf(s, f) { var t = isObj(store.stats[tKey()]) ? store.stats[tKey()] : {}; var e = t[s + ':' + f]; return isObj(e) && e.n > 0 ? e : null; }
  function acc(e) {
    if (typeof e.r === 'string' && e.r.length >= 2) return e.r.split('').filter(function (c) { return c === '1'; }).length / e.r.length;
    return e.ok / e.n;
  }
  /* known: right at least twice lately, 80 % of the last answers, under 5 s on average; weak: under 60 % */
  function grade(e) {
    if (!e) return 'new';
    var a = acc(e), t = e.ok ? e.ms / e.ok : 99999;
    if (e.ok >= 2 && a >= 0.8 && t < 5000) return 'known';
    if (e.n >= 2 && a < 0.6) return 'weak';
    if (e.n === 1 && !e.ok) return 'weak';
    return 'shaky';
  }
  function record(s, f, ok, ms) {
    var t = store.stats[tKey()] = isObj(store.stats[tKey()]) ? store.stats[tKey()] : {};
    var e = t[s + ':' + f] = isObj(t[s + ':' + f]) ? t[s + ':' + f] : { n: 0, ok: 0, ms: 0 };
    e.n++; if (ok) { e.ok++; e.ms += ms; }
    e.r = ((typeof e.r === 'string' ? e.r : '') + (ok ? '1' : '0')).slice(-8);
  }
  /* weaker spots come up more often */
  function pick(list, last) {
    var w = list.map(function (p) {
      var e = statOf(p.s.num, p.f);
      if (last && p.s.num === last.s.num && p.f === last.f && list.length > 1) return 0;
      if (!e) return 3;
      var g = grade(e), avg = e.ok ? e.ms / e.ok : 6000;
      return (g === 'known' ? 0.6 : g === 'weak' ? 5 : 2.5) + (avg > 3000 ? 1 : 0);
    });
    var tot = w.reduce(function (a, b) { return a + b; }, 0), x = Math.random() * tot;
    for (var i = 0; i < list.length; i++) { x -= w[i]; if (x <= 0) return list[i]; }
    return list[list.length - 1];
  }

  /* ---------- days in a row (local dates) ---------- */
  function dayOf(d) { var p = function (n) { return (n < 10 ? '0' : '') + n; }; return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); }
  function shift(d, k) { var x = new Date(d.getFullYear(), d.getMonth(), d.getDate() + k, 12); return x; }
  function markToday() { var t = dayOf(new Date()); if (store.days.indexOf(t) < 0) { store.days.push(t); store.days = store.days.sort().slice(-400); } }
  function run() {
    var now = new Date(), has = function (d) { return store.days.indexOf(dayOf(d)) >= 0; }, today = has(now), n = 0;
    var d = today ? now : shift(now, -1);
    while (has(d) && n < 400) { n++; d = shift(d, -1); }
    return { n: n, today: today };
  }

  /* ---------- beginner setup (free practice): standard tuning, the two lowest full strings, frets 0 to 5, natural notes ---------- */
  function beginnerStrings() { return levels()[0].strings; }
  function isBeginner() {
    var r = range(), ch = chosenStrings().slice().sort(), want = N.stringsOf(S.instrument, 0).filter(function (s) { return s.start === 0; })
      .sort(function (a, b) { return a.midi - b.midi; }).slice(0, 2).map(function (s) { return s.num; }).sort();
    return tIdx() === 0 && r[0] === 0 && r[1] === 5 && S.naturals && ch.join() === want.join();
  }
  function setBeginner(on) {
    var k = S.instrument + ':0';
    S.tuning[S.instrument] = 0;
    if (on) { S.range[S.instrument] = [0, 5]; S.naturals = true; S.strings[k] = beginnerStrings(); }
    else { S.range[S.instrument] = inst().range.slice(); S.naturals = false; delete S.strings[k]; }
  }
  function syncUrl() {
    try {
      var u = new URL(window.location.href);
      if (isBeginner()) u.searchParams.set('setup', 'beginner'); else u.searchParams.delete('setup');
      if (u.href !== window.location.href) window.history.replaceState(null, '', u.href);
    } catch (e) { /* old browser: the setup still works, only the link does not carry it */ }
  }
  try { if (new URL(window.location.href).searchParams.get('setup') === 'beginner') setBeginner(true); } catch (e) { /* ignore */ }

  function name(pc) { return N.noteName(pc, S.naming); }
  function openName(s) { return N.noteName(N.pitchClass(s.midi), S.naming === 'both' ? 'sharps' : S.naming); }
  function stringLabel(s) { return 'string ' + s.num + ' (' + openName(s) + ')'; }
  function where(s, f) { return f === s.start ? 'open' : 'fret ' + f; }

  /* ---------- sound: plucked string (Karplus-Strong), made on the device ---------- */
  var actx = null, cache = {};
  function pluck(midi) {
    if (!S.sound) return;
    try {
      if (!actx) actx = new (window.AudioContext || window.webkitAudioContext)();
      if (actx.state === 'suspended') actx.resume();
      var buf = cache[midi];
      if (!buf) {
        var sr = actx.sampleRate, len = Math.floor(sr * 1.6), f = N.freq(midi);
        var p = Math.max(2, Math.round(sr / f)), d = new Float32Array(len), i;
        for (i = 0; i < p; i++) d[i] = Math.random() * 2 - 1;
        var damp = f < 110 ? 0.998 : 0.996;
        for (i = p; i < len; i++) d[i] = damp * 0.5 * (d[i - p] + d[i - p + 1]);
        for (i = 0; i < 200 && i < len; i++) d[i] *= i / 200;
        buf = actx.createBuffer(1, len, sr); buf.getChannelData(0).set(d); cache[midi] = buf;
      }
      var src = actx.createBufferSource(), g = actx.createGain();
      g.gain.value = 0.5; src.buffer = buf; src.connect(g); g.connect(actx.destination); src.start();
    } catch (e) { /* no audio on this device: silent */ }
  }

  /* ---------- what the neck shows: Practice uses its level, free practice its settings ---------- */
  var LV = null;   /* level of the running practice */
  function curRange() { return G.practice && LV ? [LV.from, LV.to] : range(); }
  function curStrings() { return G.practice && LV ? LV.strings : chosenStrings(); }
  function curNaturals() { return G.practice && LV ? LV.naturals : S.naturals; }
  function positions() { var r = curRange(); return poolOf(curStrings(), r[0], r[1], curNaturals()); }

  /* ---------- neck drawing ---------- */
  function upright() {
    if (S.neck === 'across') return false;
    if (S.neck === 'upright') return true;
    return window.innerWidth < 700 && window.innerHeight > window.innerWidth;
  }
  function drawNeck() {
    var neck = $('neck'), r = curRange(), all = strs(), up = upright(), left = S.hand === 'left';
    var frets = []; for (var f = r[0]; f <= r[1]; f++) frets.push(f);
    /* string order across the neck */
    var order = all.slice();                       /* string 1 first */
    if (up) { if (!left) order.reverse(); }        /* upright, right hand: thick string on the left */
    else if (S.view === 'player') order.reverse(); /* across: thick string on top when looking down at it */
    /* fret order along the neck: nut first, mirrored for left hand when across */
    var fo = frets.slice(); if (!up && left) fo.reverse();
    var weights = fo.map(function (f) { return f === 0 ? (up ? 1 : 0.7) : 1; });
    var W = weights.reduce(function (a, b) { return a + b; }, 0);
    var startOf = [], acc2 = 0; weights.forEach(function (w) { startOf.push(acc2 / W); acc2 += w; });
    var nS = order.length, nF = fo.length;

    neck.className = 'neck ' + (up ? 'up' : 'across') + (left ? ' left' : '');
    var cell = up ? Math.max(30, Math.min(50, Math.floor((window.innerHeight - (mode() === 'name' ? 290 : 190)) / nF))) : 0;
    neck.style.setProperty('--n', nF);
    if (up) { neck.style.height = (cell * nF) + 'px'; neck.style.width = ''; }
    else { neck.style.height = (nS * 42) + 'px'; }
    var tmpl = weights.map(function (w) { return w + 'fr'; }).join(' ');
    var grid = up ? 'grid-template-rows:' + tmpl + ';grid-template-columns:repeat(' + nS + ',1fr)'
      : 'grid-template-columns:' + tmpl + ';grid-template-rows:repeat(' + nS + ',1fr)';

    var h = ['<div class="wood"></div>'];
    fo.forEach(function (f, i) {
      var pos = up ? startOf[i] + weights[i] / W : (left ? startOf[i] : startOf[i] + weights[i] / W);
      if (i === nF - 1 && !(left && !up)) return;
      if (left && !up && i === 0) return;
      h.push('<i class="fw' + (f === 0 ? ' nut' : '') + '" style="' + (up ? 'top' : 'left') + ':' + (pos * 100).toFixed(3) + '%"></i>');
    });
    fo.forEach(function (f, i) {
      if (inst().inlays.indexOf(f) < 0) return;
      var c = ((startOf[i] + weights[i] / W / 2) * 100).toFixed(3) + '%';
      var spots = inst().doubles.indexOf(f) >= 0 ? ['30%', '70%'] : ['50%'];
      spots.forEach(function (sp) {
        h.push('<i class="dot" style="' + (up ? 'top:' + c + ';left:' + sp : 'left:' + c + ';top:' + sp) + '"></i>');
      });
    });
    order.forEach(function (s, k) {
      var c = ((k + 0.5) / nS * 100).toFixed(3) + '%';
      var th = Math.max(1, Math.min(4, Math.round((60 - s.midi) / 9) + 1));
      var from = 0, to = 100;
      if (s.start > 0) {                            /* short banjo string: starts at fret 5 */
        var i5 = fo.indexOf(s.start), p;
        if (i5 < 0) { if (r[1] < s.start) return; p = 0; } else p = (startOf[i5] + weights[i5] / W / 2) * 100;
        if (!up && left) { to = i5 < 0 ? 100 : p; } else from = i5 < 0 ? 0 : p;
      }
      var st = up ? 'left:' + c + ';top:' + from + '%;height:' + (to - from) + '%;width:' + th + 'px'
        : 'top:' + c + ';left:' + from + '%;width:' + (to - from) + '%;height:' + th + 'px';
      var tg = G.on && mode() === 'find' && G.q && G.q.s.num === s.num;
      h.push('<i class="str' + (tg ? ' target' : '') + '" style="' + st + '"></i>');
    });
    h.push('<div class="cells" style="' + grid + '">');
    var lines = up ? fo.length : order.length, cols = up ? order.length : fo.length, ch = curStrings();
    for (var a = 0; a < lines; a++) for (var b = 0; b < cols; b++) {
      var s = up ? order[b] : order[a], fr = up ? fo[a] : fo[b];
      var m = N.midiAt(s, fr);
      if (m === null) { h.push('<span class="cell off"></span>'); continue; }
      var cls = (!G.ex && ch.indexOf(s.num) < 0) ? ' rest' : '';
      h.push('<button type="button" class="cell' + cls + '" data-s="' + s.num + '" data-f="' + fr +
        '" aria-label="String ' + s.num + ', ' + where(s, fr) + '"><b></b></button>');
    }
    h.push('</div>');
    neck.innerHTML = h.join('');

    var nums = $('fretnums');
    nums.className = 'fretnums ' + (up ? 'up' : 'across');
    nums.style.cssText = up ? 'grid-template-rows:' + tmpl + ';height:' + neck.style.height : 'grid-template-columns:' + tmpl;
    nums.innerHTML = fo.map(function (f) { return '<span class="' + (inst().inlays.indexOf(f) >= 0 ? 'mk' : '') + '">' + f + '</span>'; }).join('');
    var sn = $('strnames');
    sn.className = 'strnames ' + (up ? 'up' : 'across');
    sn.style.cssText = up ? 'grid-template-columns:repeat(' + nS + ',1fr)' : 'grid-template-rows:repeat(' + nS + ',1fr);height:' + neck.style.height;
    sn.innerHTML = order.map(function (s) { return '<span>' + s.num + '<small>' + openName(s) + '</small></span>'; }).join('');
    $('neckwrap').className = 'neckwrap ' + (up ? 'up' : 'across') + (left ? ' left' : '');
    paintMarks();
  }
  function paintMarks() {
    var all = $('neck').querySelectorAll('button.cell');
    for (var i = 0; i < all.length; i++) {
      var c = all[i], s = +c.getAttribute('data-s'), f = +c.getAttribute('data-f');
      var mk = G.marks[s + ':' + f];
      c.classList.remove('ask', 'good', 'bad', 'show');
      var label = '';
      if (mk) { c.classList.add(mk); if (mk !== 'ask') label = name(midiOf(s, f) % 12); }
      else if (G.ex || S.showNotes) { c.classList.add('show'); label = name(midiOf(s, f) % 12); }
      c.firstChild.textContent = label;
    }
  }
  function midiOf(s, f) { var st = strs().filter(function (x) { return x.num === s; })[0]; return N.midiAt(st, f); }

  /* ---------- prompt, pad, score ---------- */
  function setPrompt(big, small, cls) {
    $('qbig').textContent = big; $('qsmall').textContent = small;
    $('prompt').className = 'prompt' + (cls ? ' ' + cls : '');
  }
  function drawPad() {
    var pad = $('pad');
    if (mode() !== 'name' || !G.on) { pad.hidden = true; pad.innerHTML = ''; return; }
    pad.hidden = false;
    var pcs = []; for (var i = 0; i < 12; i++) if (!curNaturals() || N.NATURAL[i]) pcs.push(i);
    pad.className = 'pad n' + pcs.length;
    pad.innerHTML = pcs.map(function (pc) { return '<button type="button" data-pc="' + pc + '">' + name(pc) + '</button>'; }).join('');
  }
  function drawScore() {
    if (!G.on) { $('score').innerHTML = ''; return; }
    var avg = G.ok ? (G.ms / G.ok / 1000).toFixed(1) + ' s' : 'none yet';
    $('score').innerHTML = (G.practice ? '' : '<span><b>' + G.n + '</b> of ' + ROUND + ' done</span>') + '<span>Right <b>' + G.ok +
      '</b></span><span>Missed <b>' + (G.n - G.ok) + '</b></span><span>Average time <b>' + avg + '</b></span><span>Streak <b>' + G.streak + '</b></span>';
  }
  function setButtons() {
    $('start').textContent = G.ex ? 'Close' : 'Stop';
    $('freestart').textContent = S.mode === 'explore' ? 'Open the neck' : 'Start 20 questions';
    var hints = { find: 'A note appears: tap a fret that plays it, on the highlighted string.', name: 'A fret lights up: tap its note name below the neck.', explore: 'Tap any fret to see and hear its note. No score.' };
    $('freehint').textContent = hints[S.mode];
  }
  function setState() {
    app.classList.toggle('playing', G.on || G.ex);
    app.classList.toggle('practising', G.practice && G.on);
  }

  /* ---------- rounds ---------- */
  function scrollToPlay() {
    var top = $('prompt').getBoundingClientRect().top;
    if (top < 0 || top > 140) window.scrollTo({ top: window.pageYOffset + top - 8, behavior: 'smooth' });
  }
  var levelBefore = 0;
  function startRound(practice) {
    clearTimeout(tmr);
    $('summary').hidden = true;
    if (!practice && S.mode === 'explore') {
      G = { on: false, ex: true, practice: false, q: null, n: 0, ok: 0, streak: 0, best: 0, ms: 0, t0: 0, start: 0, lock: false, marks: {} };
      setState(); setButtons(); drawNeck(); drawPad(); drawScore();
      setPrompt('Explore', 'Tap any fret to see' + (S.sound ? ' and hear' : '') + ' its note.', 'explore');
      scrollToPlay(); return;
    }
    if (practice) { levelBefore = levelNow(); LV = levels()[levelBefore]; S.home = S.instrument; save(); }
    G = { on: true, ex: false, practice: !!practice, q: null, n: 0, ok: 0, streak: 0, best: 0, ms: 0, t0: 0, start: Date.now(), lock: false, marks: {} };
    if (!positions().length) {
      G.on = false; G.practice = false; setState();
      showSummary('<b>No notes here.</b> These strings and frets have no notes to practice. Widen the fret range or pick more strings.');
      return;
    }
    setState(); setButtons(); drawPad(); drawNeck();
    var fill = $('timefill');
    fill.style.transition = 'none'; fill.style.width = '0%';
    if (practice) { void fill.offsetWidth; fill.style.transition = 'width ' + (PRACTICE_MS / 1000) + 's linear'; fill.style.width = '100%'; }
    scrollToPlay();
    next();
  }
  function showSummary(html) { var s = $('summary'); s.innerHTML = html; s.hidden = false; }
  function stopRound(done) {
    clearTimeout(tmr);
    var wasPractice = G.practice, wasEx = G.ex;
    G.on = false; G.ex = false; G.q = null; G.marks = {};
    var avg = G.ok ? G.ms / G.ok : 0;
    if (G.n && (done || G.n >= 10)) {
      var m = wasPractice ? 'practice' : S.mode;
      var prev = store.rounds.filter(function (r) { return r.k === tKey() && r.m === m; });
      var bestBefore = prev.reduce(function (a, r) { return Math.max(a, r.ok); }, -1);
      store.rounds.push({ d: dayOf(new Date()), k: tKey(), m: m, ok: G.ok, n: G.n, a: Math.round(avg) });
      if (store.rounds.length > 200) store.rounds = store.rounds.slice(-200);
      markToday(); save();
      var h = '<b>' + (wasPractice ? 'Session done: ' : 'Round done: ') + G.ok + ' of ' + G.n + ' right</b>';
      if (avg) h += ', ' + (avg / 1000).toFixed(1) + ' s on average';
      h += '.';
      if (!wasPractice && bestBefore >= 0 && G.ok > bestBefore) h += ' Your best round so far on this tuning.';
      var rr = run();
      h += '<span class="sline">' + (rr.n > 1 ? rr.n + ' days in a row. Come back tomorrow to make it ' + (rr.n + 1) + '.' : 'Day 1. Come back tomorrow to start a run.') + '</span>';
      if (wasPractice) {
        var after = levelNow(), ls = levels();
        if (after > levelBefore) h += '<span class="sline up">New level unlocked: ' + levelText(ls[after]) + '.</span>';
        var pool = levelPool(ls[after]), k = pool.filter(function (p) { return grade(statOf(p.s.num, p.f)) === 'known'; }).length;
        if (after < ls.length - 1) h += '<span class="sline">Level ' + (after + 1) + ': ' + k + ' of ' + pool.length + ' frets known. The next level opens at ' + Math.ceil(pool.length * 0.8) + '.</span>';
      }
      showSummary(h);
    } else if (wasPractice && G.n) {
      showSummary('Stopped after ' + G.n + (G.n === 1 ? ' note' : ' notes') + '. Your answers are kept. Ten notes or a full session count as a day of practice.');
    }
    LV = null; G.practice = false;
    setState(); paintMarks(); drawPad(); drawScore(); drawDoor(); drawProgress();
    if (!wasEx) app.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }
  function next() {
    if (G.practice ? (G.n && Date.now() - G.start >= PRACTICE_MS) : G.n >= ROUND) { stopRound(true); return; }
    var list = positions();
    G.q = pick(list, G.q); G.lock = false; G.marks = {};
    if (mode() === 'find') {
      setPrompt(name(G.q.pc), 'on ' + stringLabel(G.q.s) + ', the highlighted string' + (G.practice && LV && LV.to === 5 && G.n < 3 ? '. 0 is the open string, nothing pressed.' : ''), 'find');
      drawNeck();
    } else {
      G.marks[G.q.s.num + ':' + G.q.f] = 'ask';
      setPrompt('?', stringLabel(G.q.s).replace(/^s/, 'S') + ', ' + where(G.q.s, G.q.f), 'name');
      pluck(G.q.midi);
    }
    paintMarks(); drawScore();
    G.t0 = performance.now();
  }
  function answer(ok, revealKeys, tappedKey) {
    var ms = performance.now() - G.t0;
    G.lock = true; G.n++;
    record(G.q.s.num, G.q.f, ok, ms);
    if (ok) { G.ok++; G.ms += ms; G.streak++; G.best = Math.max(G.best, G.streak); }
    else G.streak = 0;
    save();
    G.marks = {};
    revealKeys.forEach(function (k) { G.marks[k] = 'good'; });
    if (tappedKey && !ok) G.marks[tappedKey] = 'bad';
    paintMarks(); drawScore();
    $('prompt').className = 'prompt ' + (ok ? 'right' : 'wrong');
    if (!ok) {
      var ts = tappedKey ? tappedKey.split(':') : null;
      $('qsmall').textContent = mode() === 'find'
        ? 'Not quite: you tapped ' + name(midiOf(+ts[0], +ts[1]) % 12) + ' on string ' + ts[0] + '. Green: ' + name(G.q.pc) + ' on ' + stringLabel(G.q.s) + '.'
        : 'Not quite: this fret is ' + name(G.q.pc) + '.';
    }
    clearTimeout(tmr); tmr = setTimeout(function () { if (G.on) next(); }, ok ? 550 : 2300);
  }

  /* ---------- taps ---------- */
  $('neck').addEventListener('click', function (ev) {
    var c = ev.target.closest('.cell'); if (!c || c.classList.contains('off')) return;
    var s = +c.getAttribute('data-s'), f = +c.getAttribute('data-f'), m = midiOf(s, f);
    if (G.ex) {
      pluck(m);
      setPrompt(name(m % 12), 'String ' + s + ', ' + where(strs().filter(function (x) { return x.num === s; })[0], f), 'explore');
      G.marks = {}; G.marks[s + ':' + f] = 'good'; paintMarks(); G.marks = {};
      return;
    }
    if (!G.on || G.lock || mode() !== 'find') return;
    pluck(m);
    var ok = s === G.q.s.num && m % 12 === G.q.pc;
    var r = curRange(), reveal = [];
    for (var x = r[0]; x <= r[1]; x++) { var mm = N.midiAt(G.q.s, x); if (mm !== null && mm % 12 === G.q.pc) reveal.push(G.q.s.num + ':' + x); }
    answer(ok, ok ? [s + ':' + f] : reveal, s + ':' + f);
  });
  $('pad').addEventListener('click', function (ev) {
    var b = ev.target.closest('button'); if (!b || !G.on || G.lock || mode() !== 'name') return;
    var pc = +b.getAttribute('data-pc'), ok = pc === G.q.pc;
    b.classList.add(ok ? 'good' : 'bad'); setTimeout(function () { b.classList.remove('good', 'bad'); }, 600);
    answer(ok, [G.q.s.num + ':' + G.q.f], null);
  });
  $('start').addEventListener('click', function () { stopRound(false); });
  $('practice').addEventListener('click', function () { startRound(true); });
  $('freestart').addEventListener('click', function () { $('free').open = false; startRound(false); });

  /* ---------- the door: your instrument once, then Practice ---------- */
  var ART = {
    guitar: '<rect x="17" y="1" width="10" height="13" rx="2" fill="#3b251b"/><rect x="19.5" y="13" width="5" height="40" fill="#4a2f22"/>' +
      '<path d="M22 49c-7 0-11 4-11 9 0 3 2 5 2 7-4 2-6 6-6 11 0 9 7 15 15 15s15-6 15-15c0-5-2-9-6-11 0-2 2-4 2-7 0-5-4-9-11-9z" fill="#c07a3e"/>' +
      '<circle cx="22" cy="65" r="4.5" fill="#2a1a12"/><rect x="16" y="81" width="12" height="3" rx="1" fill="#3b251b"/>' +
      '<path d="M20.5 3v80M22 3v80M23.5 3v80" stroke="#efe6d0" stroke-width=".6"/>',
    bass: '<rect x="18" y="0" width="8" height="11" rx="2" fill="#3b251b"/><rect x="19.5" y="10" width="5" height="50" fill="#4a2f22"/>' +
      '<path d="M15 56c-4-4-7-3-6 2l2 8c-4 3-5 7-5 11 0 9 7 15 16 15s16-6 16-15c0-5-2-9-6-12l3-7c1-5-3-6-6-2-2 2-4 3-7 3s-5-1-7-3z" fill="#2f5d8a"/>' +
      '<rect x="16" y="68" width="12" height="3" rx="1" fill="#1d2230"/><rect x="16" y="77" width="12" height="3" rx="1" fill="#1d2230"/>' +
      '<path d="M20.5 2v84M22 2v84M23.5 2v84" stroke="#efe6d0" stroke-width=".6"/>',
    ukulele: '<rect x="18" y="16" width="8" height="10" rx="2" fill="#3b251b"/><rect x="19.5" y="25" width="5" height="30" fill="#4a2f22"/>' +
      '<path d="M22 52c-5 0-8 3-8 7 0 2 1 4 2 5-3 2-5 5-5 9 0 7 5 12 11 12s11-5 11-12c0-4-2-7-5-9 1-1 2-3 2-5 0-4-3-7-8-7z" fill="#d9a55b"/>' +
      '<circle cx="22" cy="65" r="3.5" fill="#2a1a12"/><rect x="17" y="77" width="10" height="2.5" rx="1" fill="#3b251b"/>' +
      '<path d="M21 18v60M23 18v60" stroke="#efe6d0" stroke-width=".6"/>',
    mandolin: '<rect x="18" y="12" width="8" height="10" rx="2" fill="#3b251b"/><rect x="19.5" y="21" width="5" height="30" fill="#4a2f22"/>' +
      '<path d="M22 48c-4 0-8 3-10 8-3 5-5 10-5 16 0 9 7 16 15 16s15-7 15-16c0-6-2-11-5-16-2-5-6-8-10-8z" fill="#a8472b"/>' +
      '<ellipse cx="22" cy="66" rx="3" ry="4.5" fill="#2a1a12"/><rect x="17" y="79" width="10" height="2.5" rx="1" fill="#efe6d0"/>' +
      '<path d="M21 14v66M23 14v66" stroke="#efe6d0" stroke-width=".6"/>',
    banjo: '<rect x="18" y="0" width="8" height="11" rx="2" fill="#3b251b"/><rect x="19.5" y="10" width="5" height="47" fill="#4a2f22"/>' +
      '<circle cx="23" cy="30" r="1.6" fill="#efe6d0"/>' +
      '<circle cx="22" cy="72" r="19" fill="#8a93a4"/><circle cx="22" cy="72" r="16" fill="#efe8d8"/>' +
      '<rect x="17" y="80" width="10" height="2.5" rx="1" fill="#3b251b"/>' +
      '<path d="M20.5 2v86M22 2v86M23.5 2v86" stroke="#7a6a50" stroke-width=".6"/><path d="M24.5 30v58" stroke="#7a6a50" stroke-width=".6"/>'
  };
  function art(k, cls) { return '<svg class="' + (cls || 'art') + '" viewBox="0 0 44 92" aria-hidden="true" focusable="false">' + ART[k] + '</svg>'; }
  var pickOpen = false;
  function drawDoor() {
    var showPick = pickOpen || S.home !== pageInst;
    $('pick').hidden = !showPick;
    $('picks').innerHTML = Object.keys(I).map(function (k) {
      var on = k === pageInst;
      return '<button type="button" class="pickbtn' + (on ? ' on' : '') + '" data-k="' + k + '" aria-pressed="' + on + '">' + art(k) + '<span>' + I[k].name + '</span></button>';
    }).join('');
    var tn = inst().tunings[tIdx()][0].replace(/ \(.*\)$/, '');
    var c = $('chosen');
    c.hidden = showPick;
    c.innerHTML = art(pageInst, 'art mini') + '<span><b>' + inst().name + '</b> ' + tn + (S.hand === 'left' ? ', left-handed' : '') + '</span>';
    var ch = document.createElement('button'); ch.type = 'button'; ch.className = 'linkbtn'; ch.id = 'change'; ch.textContent = 'Change';
    c.appendChild(ch);
    var rr = run(), lv = levelNow(), nl = levels().length, played = store.rounds.some(function (r) { return r.k === tKey(); });
    $('practice').firstChild.textContent = played ? 'Practice' : 'Start practicing';
    $('practicesub').textContent = played ? '2 minutes, level ' + (lv + 1) + ' of ' + nl : '2 minutes, starts easy';
    var t = '';
    if (rr.n && rr.today) t = '<b>' + rr.n + (rr.n === 1 ? ' day' : ' days') + ' in a row.</b> Play more any time; come back tomorrow to keep it going.';
    else if (rr.n) t = '<b>' + rr.n + (rr.n === 1 ? ' day' : ' days') + ' in a row.</b> Practice today to keep it going.';
    else if (played) t = 'Two minutes a day does more than one long session a week.';
    $('today').innerHTML = t; $('today').hidden = !t || !$('summary').hidden;
  }
  $('picks').addEventListener('click', function (ev) {
    var b = ev.target.closest('.pickbtn'); if (!b) return;
    var k = b.getAttribute('data-k');
    S.home = k; save();
    if (k !== pageInst) { window.location.href = pathOf(k); return; }
    pickOpen = false; drawDoor();
    $('practice').focus();
  });
  $('chosen').addEventListener('click', function (ev) { if (ev.target.closest('#change')) { pickOpen = true; drawDoor(); $('picks').querySelector('.on').focus(); } });
  $('moreopts').addEventListener('click', function () {
    var f = $('firstrow'), open = f.hidden; f.hidden = !open; this.setAttribute('aria-expanded', open);
  });

  /* ---------- progress ---------- */
  function mapSvg() {
    /* small neck, frets 0 to 12, string 1 on top like tab: each fret coloured by how well you know it */
    var all = strs(), nS = all.length, cw = 26, rh = 22, x0 = 30, w = x0 + 13 * cw + 4, h = nS * rh + 22, o = [];
    o.push('<svg class="map" viewBox="0 0 ' + w + ' ' + h + '" role="img" aria-label="Map of the neck, frets 0 to 12, coloured by how well you know each fret">');
    o.push('<rect x="' + (x0 + cw) + '" y="2" width="' + (12 * cw) + '" height="' + (nS * rh) + '" rx="3" fill="#4a2f22"/>');
    for (var f = 1; f <= 12; f++) o.push('<rect x="' + (x0 + cw * (f + 1) - 1) + '" y="2" width="' + (f === 12 ? 0 : 2) + '" height="' + (nS * rh) + '" fill="#c9cdd4"/>');
    o.push('<rect x="' + (x0 + cw - 3) + '" y="2" width="4" height="' + (nS * rh) + '" fill="#efe8d8"/>');
    inst().inlays.filter(function (f) { return f <= 12; }).forEach(function (f) {
      o.push('<text x="' + (x0 + cw * f + cw / 2) + '" y="' + (nS * rh + 17) + '" class="mn mk">' + f + '</text>');
    });
    o.push('<text x="' + (x0 + cw / 2) + '" y="' + (nS * rh + 17) + '" class="mn">0</text>');
    all.forEach(function (s, i) {
      var y = 2 + i * rh + rh / 2;
      o.push('<text x="' + (x0 - 8) + '" y="' + (y + 5) + '" class="sn">' + openName(s) + '</text>');
      o.push('<line x1="' + (x0 + (s.start ? cw * s.start + cw / 2 : 4)) + '" x2="' + (x0 + 13 * cw) + '" y1="' + y + '" y2="' + y + '" stroke="#e9dfc6" stroke-width="' + (1 + i * 0.25) + '"/>');
      for (var f2 = s.start; f2 <= 12; f2++) {
        var g = grade(statOf(s.num, f2)), cx = x0 + cw * f2 + cw / 2;
        o.push('<circle cx="' + cx + '" cy="' + y + '" r="7.5" class="g-' + g + '"><title>' + name(N.midiAt(s, f2) % 12) + ' on string ' + s.num + ', ' + where(s, f2) + ': ' + ({ known: 'known', shaky: 'getting there', weak: 'often missed', 'new': 'not tried yet' })[g] + '</title></circle>');
        if (g === 'weak') o.push('<path d="M' + (cx - 3) + ' ' + (y - 3) + 'l6 6m0-6l-6 6" stroke="#fff" stroke-width="1.8"/>');
      }
    });
    o.push('</svg>');
    return o.join('');
  }
  function drawProgress() {
    var t = isObj(store.stats[tKey()]) ? store.stats[tKey()] : {}, seen = 0, ok = 0, n = 0, ms = 0, weak = [], known = 0, total = 0;
    strs().forEach(function (s) {
      for (var f = s.start; f <= inst().maxFret; f++) {
        var e = t[s.num + ':' + f], g = grade(isObj(e) && e.n > 0 ? e : null);
        if (f <= 12) { total++; if (g === 'known') known++; }
        if (g === 'new') continue;
        seen++; n += e.n; ok += e.ok; ms += e.ms;
        if (g === 'weak') weak.push({ s: s, f: f, r: acc(e) });
      }
    });
    weak.sort(function (a, b) { return a.r - b.r; });
    var rounds = store.rounds.filter(function (r) { return r.k === tKey(); }).slice(-12);
    var rr = run(), lv = levelNow(), ls = levels(), h = [];
    h.push('<p class="pline"><b>' + inst().name + ', ' + inst().tunings[tIdx()][0] + '</b></p>');
    /* days: the last 14, today on the right */
    var now = new Date(), dots = [];
    for (var i = 13; i >= 0; i--) {
      var d = shift(now, -i), on = store.days.indexOf(dayOf(d)) >= 0;
      dots.push('<i class="' + (on ? 'on' : '') + (i === 0 ? ' now' : '') + '" title="' + dayOf(d) + (on ? ': practiced' : '') + '"></i>');
    }
    var fresh = !n && !store.days.length;   /* first visit: no 0 days, no level 1 of 7 yet */
    if (!fresh) h.push('<div class="days"><span class="dnum"><b>' + rr.n + '</b>' + (rr.n === 1 ? 'day' : 'days') + ' in a row</span><span class="dots" role="img" aria-label="Days practiced in the last two weeks, today on the right">' + dots.join('') + '</span></div>');
    if (!fresh) h.push('<p class="lvl"><b>Level ' + (lv + 1) + ' of ' + ls.length + '</b>: ' + levelText(ls[lv]) + '.</p>');
    if (!fresh) h.push('<div class="lbar" aria-hidden="true">' + ls.map(function (L, k) { return '<i class="' + (k < lv ? 'done' : k === lv ? 'now' : '') + '"></i>'; }).join('') + '</div>');
    h.push(mapSvg());
    h.push('<p class="legend"><span><i class="g-known"></i>known</span><span><i class="g-shaky"></i>getting there</span><span><i class="g-weak"></i>often missed</span><span><i class="g-new"></i>not tried yet</span></p>');
    if (!n) h.push('<p>No answers yet on this tuning. Press the green button: the frets you learn turn green here.</p>');
    else {
      h.push('<div class="stats"><span><b>' + known + '</b> of ' + total + ' frets known</span><span><b>' + Math.round(ok / n * 100) + '%</b> right</span><span><b>' +
        (ok ? (ms / ok / 1000).toFixed(1) + ' s' : 'none') + '</b> average time</span></div>');
      if (weak.length) h.push('<p>To work on: ' + weak.slice(0, 4).map(function (w) {
        return name(N.midiAt(w.s, w.f) % 12) + ' on string ' + w.s.num + ' (' + where(w.s, w.f) + ')';
      }).join(', ') + '. They come up more often.</p>');
      if (rounds.length) {
        h.push('<div class="bars" aria-label="Share of right answers in your last sessions and rounds">');
        rounds.forEach(function (r) {
          h.push('<span title="' + r.d + ': ' + r.ok + ' of ' + r.n + '"><i style="height:' + Math.round(r.ok / r.n * 100) + '%"></i><small>' + r.ok + '</small></span>');
        });
        h.push('</div><p class="hint">Right answers in your last ' + rounds.length + ' sessions and rounds, oldest on the left.</p>');
      }
    }
    $('progress').innerHTML = h.join('');
  }

  /* ---------- free practice settings ---------- */
  function fillSettings() {
    $('tuning').innerHTML = inst().tunings.map(function (t, i) {
      return '<option value="' + i + '"' + (i === tIdx() ? ' selected' : '') + '>' + t[0] + '</option>';
    }).join('');
    var r = range(), opts = function (sel) {
      var o = []; for (var f = 0; f <= inst().maxFret; f++) o.push('<option' + (f === sel ? ' selected' : '') + '>' + f + '</option>'); return o.join('');
    };
    $('from').innerHTML = opts(r[0]); $('to').innerHTML = opts(r[1]);
    var ch = chosenStrings();
    $('strings').innerHTML = strs().slice().reverse().map(function (s) {
      var on = ch.indexOf(s.num) >= 0;
      return '<button type="button" class="chip' + (on ? ' on' : '') + '" aria-pressed="' + on + '" data-n="' + s.num + '">' + s.num + ' <small>' + openName(s) + '</small></button>';
    }).join('');
    ['hand', 'view', 'neck', 'naming'].forEach(function (k) {
      var b = document.querySelectorAll('[data-set="' + k + '"] button');
      for (var i = 0; i < b.length; i++) { var on = b[i].getAttribute('data-v') === S[k]; b[i].classList.toggle('on', on); b[i].setAttribute('aria-pressed', on); }
    });
    $('naturals').checked = S.naturals; $('sound').checked = S.sound; $('shownotes').checked = S.showNotes;
    var m = document.querySelectorAll('.modes button');
    for (var j = 0; j < m.length; j++) { var on2 = m[j].getAttribute('data-mode') === S.mode; m[j].classList.toggle('on', on2); m[j].setAttribute('aria-selected', on2); }
    $('viewrow').hidden = upright();
    drawBeginner(); setButtons();
  }
  function drawBeginner() {
    var on = isBeginner(), b = $('beginner'), ss = beginnerStrings();
    b.classList.toggle('on', on); b.setAttribute('aria-pressed', on);
    b.textContent = on ? 'Beginner setup: on' : 'Beginner setup';
    var what = 'strings ' + ss[0] + ' and ' + ss[1] + ', frets 0 to 5, natural notes only';
    var h = $('beginhint');
    if (!on) { h.textContent = 'One tap: ' + what + '.'; return; }
    h.innerHTML = '';
    h.appendChild(document.createTextNode(what.charAt(0).toUpperCase() + what.slice(1) + '. Teachers: this page\'s address opens with the same setup. '));
    var c = document.createElement('button'); c.type = 'button'; c.className = 'linkbtn'; c.id = 'copylink'; c.textContent = 'Copy the link';
    h.appendChild(c);
  }
  $('beginner').addEventListener('click', function () { setBeginner(!isBeginner()); changed(); });
  $('beginhint').addEventListener('click', function (ev) {
    var c = ev.target.closest('#copylink'); if (!c) return;
    var url = window.location.href;
    var done = function () { c.textContent = 'Link copied'; }, fail = function () { c.replaceWith(document.createTextNode(url)); };
    try { navigator.clipboard.writeText(url).then(done, fail); } catch (e) { fail(); }
  });
  function changed() {
    save(); syncUrl();
    if (G.on || G.ex) stopRound(false);
    fillSettings(); drawNeck(); drawPad(); drawScore(); drawDoor(); drawProgress();
  }
  $('tuning').addEventListener('change', function () { S.tuning[S.instrument] = +this.value; changed(); });
  $('from').addEventListener('change', function () { S.range[S.instrument] = [+this.value, range()[1]]; changed(); });
  $('to').addEventListener('change', function () { S.range[S.instrument] = [range()[0], +this.value]; changed(); });
  $('strings').addEventListener('click', function (ev) {
    var b = ev.target.closest('.chip'); if (!b) return;
    var n = +b.getAttribute('data-n'), ch = chosenStrings().slice(), i = ch.indexOf(n);
    if (i >= 0) { if (ch.length === 1) return; ch.splice(i, 1); } else ch.push(n);
    S.strings[tKey()] = ch; changed();
  });
  var groups = document.querySelectorAll('[data-set]');
  for (var gi = 0; gi < groups.length; gi++) groups[gi].addEventListener('click', function (ev) {
    var b = ev.target.closest('button'); if (!b) return;
    S[this.getAttribute('data-set')] = b.getAttribute('data-v'); save(); fillSettings(); drawNeck(); drawDoor();
  });
  $('naturals').addEventListener('change', function () { S.naturals = this.checked; changed(); });
  $('sound').addEventListener('change', function () { S.sound = this.checked; save(); if (S.sound) pluck(57); });
  $('shownotes').addEventListener('change', function () { S.showNotes = this.checked; save(); paintMarks(); });
  $('reset').addEventListener('click', function () {
    if (!window.confirm('Erase your progress for ' + inst().name + ', ' + inst().tunings[tIdx()][0] + '? This cannot be undone. Your days in a row stay.')) return;
    delete store.stats[tKey()];
    store.rounds = store.rounds.filter(function (r) { return r.k !== tKey(); });
    save(); drawProgress(); drawDoor();
  });
  var modes = document.querySelectorAll('.modes button');
  for (var mi = 0; mi < modes.length; mi++) modes[mi].addEventListener('click', function () {
    S.mode = this.getAttribute('data-mode'); save(); fillSettings();
  });
  var rt = 0, lastUp = upright(), lastH = window.innerHeight;
  window.addEventListener('resize', function () {
    clearTimeout(rt); rt = setTimeout(function () {
      var u = upright();
      if (u !== lastUp) { lastUp = u; lastH = window.innerHeight; fillSettings(); drawNeck(); }
      else if (u && Math.abs(window.innerHeight - lastH) > 80) { lastH = window.innerHeight; drawNeck(); }
    }, 150);
  });

  save(); syncUrl();
  fillSettings(); drawNeck(); drawPad(); drawScore(); setState(); drawDoor(); drawProgress();
})();
