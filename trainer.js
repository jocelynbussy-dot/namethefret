/* Fretboard trainer: page code. Needs notes.js first. Nothing leaves the browser: settings and progress live in localStorage. */
(function () {
  'use strict';
  var N = window.FretNotes, I = N.INSTRUMENTS;
  var ROUND = 20, KEY = 'fretTrainer.v1';
  var app = document.getElementById('trainer');
  if (!app) return;
  var $ = function (id) { return document.getElementById(id); };

  /* ---------- storage (never throws, page works without it) ---------- */
  function isObj(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
  function load() { try { var v = JSON.parse(localStorage.getItem(KEY)); return isObj(v) ? v : {}; } catch (e) { return {}; } }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(store)); } catch (e) { /* private mode or full: keep going */ } }
  var store = load();
  if (!isObj(store.set)) store.set = {};
  if (!isObj(store.stats)) store.stats = {};
  store.rounds = (Array.isArray(store.rounds) ? store.rounds : []).filter(function (r) {
    return isObj(r) && typeof r.k === 'string' && isFinite(r.ok) && isFinite(r.n) && +r.n > 0;
  }).map(function (r) { return { d: String(r.d).replace(/[^0-9-]/g, ''), k: r.k, m: r.m, ok: +r.ok, n: +r.n, a: +r.a || 0 }; });

  var S = store.set;
  var pageInst = app.getAttribute('data-instrument') || 'guitar';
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
  S.heat = !!S.heat;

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
  /* ---------- beginner setup: standard tuning, the two lowest full strings, frets 0 to 5, natural notes ---------- */
  function beginnerStrings() {
    return N.stringsOf(S.instrument, 0).filter(function (s) { return s.start === 0; })
      .sort(function (a, b) { return a.midi - b.midi; }).slice(0, 2)
      .map(function (s) { return s.num; }).sort(function (a, b) { return b - a; });
  }
  function isBeginner() {
    var r = range(), ch = chosenStrings().slice().sort(), want = beginnerStrings().slice().sort();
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
      if (isBeginner() && S.instrument === pageInst) u.searchParams.set('setup', 'beginner'); else u.searchParams.delete('setup');
      if (u.href !== window.location.href) window.history.replaceState(null, '', u.href);
    } catch (e) { /* old browser: the setup still works, only the link does not carry it */ }
  }
  try { if (new URL(window.location.href).searchParams.get('setup') === 'beginner') setBeginner(true); } catch (e) { /* ignore */ }

  function name(pc) { return N.noteName(pc, S.naming); }
  function stringLabel(s) {
    return 'string ' + s.num + ' (' + N.noteName(N.pitchClass(s.midi), S.naming === 'both' ? 'sharps' : S.naming) + ')';
  }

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

  /* ---------- positions ---------- */
  function positions() {
    var r = range(), ch = chosenStrings(), out = [];
    strs().forEach(function (s) {
      if (ch.indexOf(s.num) < 0) return;
      for (var f = r[0]; f <= r[1]; f++) {
        var m = N.midiAt(s, f);
        if (m === null) continue;
        if (S.naturals && !N.NATURAL[N.pitchClass(m)]) continue;
        out.push({ s: s, f: f, midi: m, pc: N.pitchClass(m) });
      }
    });
    return out;
  }
  function statOf(s, f) { var t = isObj(store.stats[tKey()]) ? store.stats[tKey()] : {}; var e = t[s + ':' + f]; return isObj(e) && e.n > 0 ? e : null; }
  function record(s, f, ok, ms) {
    var t = store.stats[tKey()] = isObj(store.stats[tKey()]) ? store.stats[tKey()] : {};
    var e = t[s + ':' + f] = isObj(t[s + ':' + f]) ? t[s + ':' + f] : { n: 0, ok: 0, ms: 0 };
    e.n++; if (ok) { e.ok++; e.ms += ms; }
  }
  /* weaker spots come up more often */
  function pick(list, last) {
    var w = list.map(function (p) {
      var e = statOf(p.s.num, p.f);
      if (last && p.s.num === last.s.num && p.f === last.f) return 0;
      if (!e) return 3;
      var miss = e.n - e.ok, avg = e.ok ? e.ms / e.ok : 6000;
      return 1 + miss * 2 / e.n * 3 + (avg > 3000 ? 1 : 0);
    });
    var tot = w.reduce(function (a, b) { return a + b; }, 0), x = Math.random() * tot;
    for (var i = 0; i < list.length; i++) { x -= w[i]; if (x <= 0) return list[i]; }
    return list[list.length - 1];
  }

  /* ---------- game state ---------- */
  var tmr = 0;
  var G = { on: false, q: null, n: 0, ok: 0, streak: 0, best: 0, ms: 0, t0: 0, lock: false, marks: {} };

  /* ---------- neck drawing ---------- */
  function upright() {
    if (S.neck === 'across') return false;
    if (S.neck === 'upright') return true;
    return window.innerWidth < 700 && window.innerHeight > window.innerWidth;
  }
  function drawNeck() {
    var neck = $('neck'), r = range(), all = strs(), up = upright(), left = S.hand === 'left';
    var frets = []; for (var f = r[0]; f <= r[1]; f++) frets.push(f);
    var hasOpen = r[0] === 0;
    /* string order across the neck */
    var order = all.slice();                       /* string 1 first */
    if (up) { if (!left) order.reverse(); }        /* upright, right hand: thick string on the left */
    else if (S.view === 'player') order.reverse(); /* across: thick string on top when looking down at it */
    /* fret order along the neck: nut first, mirrored for left hand when across */
    var fo = frets.slice(); if (!up && left) fo.reverse();
    var weights = fo.map(function (f) { return f === 0 ? (up ? 1 : 0.7) : 1; });
    var W = weights.reduce(function (a, b) { return a + b; }, 0);
    var startOf = [], acc = 0; weights.forEach(function (w) { startOf.push(acc / W); acc += w; });
    var nS = order.length, nF = fo.length;

    neck.className = 'neck ' + (up ? 'up' : 'across') + (left ? ' left' : '') + (S.heat ? ' heat' : '');
    var cell = up ? Math.max(30, Math.min(50, Math.floor((window.innerHeight - (S.mode === 'name' ? 290 : 170)) / nF))) : 0;
    neck.style.setProperty('--n', nF);
    if (up) { neck.style.height = (cell * nF) + 'px'; neck.style.width = ''; }
    else { neck.style.height = (nS * 42) + 'px'; }
    var tmpl = weights.map(function (w) { return w + 'fr'; }).join(' ');
    var grid = up ? 'grid-template-rows:' + tmpl + ';grid-template-columns:repeat(' + nS + ',1fr)'
      : 'grid-template-columns:' + tmpl + ';grid-template-rows:repeat(' + nS + ',1fr)';

    var h = ['<div class="wood"></div>'];
    /* fret wires and nut */
    fo.forEach(function (f, i) {
      var pos = up ? startOf[i] + weights[i] / W : (left ? startOf[i] : startOf[i] + weights[i] / W);
      if (i === nF - 1 && !(left && !up)) return;
      if (left && !up && i === 0) return;
      var nut = f === 0;
      h.push('<i class="fw' + (nut ? ' nut' : '') + '" style="' + (up ? 'top' : 'left') + ':' + (pos * 100).toFixed(3) + '%"></i>');
    });
    /* inlays */
    fo.forEach(function (f, i) {
      if (inst().inlays.indexOf(f) < 0) return;
      var c = ((startOf[i] + weights[i] / W / 2) * 100).toFixed(3) + '%';
      var spots = inst().doubles.indexOf(f) >= 0 ? ['30%', '70%'] : ['50%'];
      spots.forEach(function (sp) {
        h.push('<i class="dot" style="' + (up ? 'top:' + c + ';left:' + sp : 'left:' + c + ';top:' + sp) + '"></i>');
      });
    });
    /* strings */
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
      var tg = G.on && S.mode === 'find' && G.q && G.q.s.num === s.num;
      h.push('<i class="str' + (tg ? ' target' : '') + '" style="' + st + '"></i>');
    });
    /* tap targets */
    h.push('<div class="cells" style="' + grid + '">');
    var lines = up ? fo.length : order.length, cols = up ? order.length : fo.length;
    for (var a = 0; a < lines; a++) for (var b = 0; b < cols; b++) {
      var s = up ? order[b] : order[a], fr = up ? fo[a] : fo[b];
      var m = N.midiAt(s, fr);
      if (m === null) { h.push('<span class="cell off"></span>'); continue; }
      var e = S.heat ? statOf(s.num, fr) : null, cls = '';
      if (S.heat) cls = !e ? ' h0' : (e.ok / e.n < 0.6 ? ' h1' : (e.ok / e.n < 0.9 || e.ms / Math.max(1, e.ok) > 3000) ? ' h2' : ' h3');
      if (S.mode !== 'explore' && chosenStrings().indexOf(s.num) < 0) cls += ' rest';
      var openLabel = fr === s.start ? 'open' : 'fret ' + fr;
      h.push('<button type="button" class="cell' + cls + '" data-s="' + s.num + '" data-f="' + fr +
        '" aria-label="String ' + s.num + ', ' + openLabel + '"><b></b></button>');
    }
    h.push('</div>');
    neck.innerHTML = h.join('');

    /* fret numbers, same order and widths as the neck */
    var nums = $('fretnums');
    nums.className = 'fretnums ' + (up ? 'up' : 'across');
    nums.style.cssText = up ? 'grid-template-rows:' + tmpl + ';height:' + neck.style.height : 'grid-template-columns:' + tmpl;
    nums.innerHTML = fo.map(function (f) {
      return '<span class="' + (inst().inlays.indexOf(f) >= 0 ? 'mk' : '') + '">' + f + '</span>';
    }).join('');
    var sn = $('strnames');
    sn.className = 'strnames ' + (up ? 'up' : 'across');
    sn.style.cssText = up ? 'grid-template-columns:repeat(' + nS + ',1fr)' : 'grid-template-rows:repeat(' + nS + ',1fr);height:' + neck.style.height;
    sn.innerHTML = order.map(function (s) {
      return '<span>' + s.num + '<small>' + N.noteName(N.pitchClass(s.midi), S.naming === 'both' ? 'sharps' : S.naming) + '</small></span>';
    }).join('');
    $('neckwrap').className = 'neckwrap ' + (up ? 'up' : 'across') + (left ? ' left' : '');
    paintMarks();
  }

  function cellAt(s, f) { return $('neck').querySelector('.cell[data-s="' + s + '"][data-f="' + f + '"]'); }
  function paintMarks() {
    var all = $('neck').querySelectorAll('button.cell');
    for (var i = 0; i < all.length; i++) {
      var c = all[i], s = +c.getAttribute('data-s'), f = +c.getAttribute('data-f');
      var k = s + ':' + f, mk = G.marks[k];
      c.classList.remove('ask', 'good', 'bad', 'show');
      var label = '';
      if (mk) { c.classList.add(mk); if (mk !== 'ask') label = name(midiOf(s, f) % 12); }
      else if (S.mode === 'explore' || S.showNotes) { c.classList.add('show'); label = name(midiOf(s, f) % 12); }
      c.firstChild.textContent = label;
    }
  }
  function midiOf(s, f) {
    var st = strs().filter(function (x) { return x.num === s; })[0];
    return N.midiAt(st, f);
  }

  /* ---------- prompt, pad, score ---------- */
  function setPrompt(big, small, cls) {
    $('qbig').textContent = big; $('qsmall').textContent = small;
    $('prompt').className = 'prompt' + (cls ? ' ' + cls : '');
  }
  function drawPad() {
    var pad = $('pad');
    if (S.mode !== 'name') { pad.hidden = true; pad.innerHTML = ''; return; }
    pad.hidden = false;
    var pcs = []; for (var i = 0; i < 12; i++) if (!S.naturals || N.NATURAL[i]) pcs.push(i);
    pad.className = 'pad n' + pcs.length;
    pad.innerHTML = pcs.map(function (pc) {
      return '<button type="button" data-pc="' + pc + '"' + (G.on ? '' : ' disabled') + '>' + name(pc) + '</button>';
    }).join('');
  }
  function drawScore() {
    var avg = G.ok ? (G.ms / G.ok / 1000).toFixed(1) + ' s' : 'none yet';
    $('score').innerHTML = G.on || G.n
      ? '<span><b>' + G.n + '</b> of ' + ROUND + ' done</span><span>Right <b>' + G.ok +
        '</b></span><span>Missed <b>' + (G.n - G.ok) + '</b></span><span>Average time <b>' + avg + '</b></span><span>Streak <b>' + G.streak + '</b></span>'
      : '';
  }
  function setStart() {
    var b = $('start');
    if (S.mode === 'explore') { b.hidden = true; return; }
    b.hidden = false; b.textContent = G.on ? 'Stop' : (G.n ? 'Play again' : 'Start');
    b.className = G.on ? 'start stop' : 'start';
  }

  /* ---------- round ---------- */
  function startRound() {
    clearTimeout(tmr);
    var list = positions();
    if (!list.length) { setPrompt('No notes here', 'These strings and frets have no notes to practise. Widen the fret range or pick more strings.'); return; }
    G = { on: true, q: null, n: 0, ok: 0, streak: 0, best: 0, ms: 0, t0: 0, lock: false, marks: {} };
    $('summary').hidden = true;
    drawPad(); setStart();
    $('trainer').classList.add('playing');
    drawNeck();
    var pl = $('prompt').parentNode, top = pl.getBoundingClientRect().top;
    if (top < 0 || top > 140) window.scrollTo({ top: window.pageYOffset + top - 8, behavior: 'smooth' });
    next();
  }
  function stopRound(done) {
    clearTimeout(tmr);
    G.on = false; G.q = null; G.marks = {};
    $('trainer').classList.remove('playing');
    if (done && G.n) {
      var avg = G.ok ? G.ms / G.ok : 0;
      var prev = store.rounds.filter(function (r) { return r.k === tKey() && r.m === S.mode; });
      var bestBefore = prev.reduce(function (a, r) { return Math.max(a, r.ok); }, -1);
      store.rounds.push({ d: new Date().toISOString().slice(0, 10), k: tKey(), m: S.mode, ok: G.ok, n: G.n, a: Math.round(avg) });
      if (store.rounds.length > 200) store.rounds = store.rounds.slice(-200);
      save();
      var msg = G.ok + ' of ' + G.n + ' right';
      if (avg) msg += ', ' + (avg / 1000).toFixed(1) + ' s on average';
      msg += '. Best streak: ' + G.best + '.';
      if (bestBefore >= 0 && G.ok > bestBefore) msg += ' Your best round so far on this tuning.';
      $('summary').textContent = msg; $('summary').hidden = false;
      setPrompt('Round done', 'Press Play again for another 20, or look at your progress below.', '');
    } else {
      idlePrompt();
    }
    paintMarks(); drawPad(); setStart(); drawScore(); drawProgress();
  }
  function next() {
    if (G.n >= ROUND) { stopRound(true); return; }
    var list = positions();
    G.q = pick(list, G.q); G.lock = false; G.marks = {};
    if (S.mode === 'find') {
      setPrompt(name(G.q.pc), 'on ' + stringLabel(G.q.s) + ', the highlighted string', 'find');
      drawNeck();
    } else {
      G.marks[G.q.s.num + ':' + G.q.f] = 'ask';
      setPrompt('?', stringLabel(G.q.s).replace(/^s/, 'S') + ', ' + (G.q.f === G.q.s.start ? 'open' : 'fret ' + G.q.f), 'name');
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
      $('qsmall').textContent = S.mode === 'find'
        ? 'Not quite: you tapped ' + name(midiOf(+tappedKey.split(':')[0], +tappedKey.split(':')[1]) % 12) + ' on string ' + tappedKey.split(':')[0] + '. Green: ' + name(G.q.pc) + ' on ' + stringLabel(G.q.s) + '.'
        : 'Not quite: this fret is ' + name(G.q.pc) + '.';
    }
    clearTimeout(tmr); tmr = setTimeout(function () { if (G.on) next(); }, ok ? 550 : 1700);
  }

  /* ---------- taps ---------- */
  $('neck').addEventListener('click', function (ev) {
    var c = ev.target.closest('.cell'); if (!c || c.classList.contains('off')) return;
    var s = +c.getAttribute('data-s'), f = +c.getAttribute('data-f'), m = midiOf(s, f);
    if (S.mode === 'explore') {
      pluck(m);
      setPrompt(name(m % 12), 'String ' + s + ', ' + (f === strs().filter(function (x) { return x.num === s; })[0].start ? 'open' : 'fret ' + f), 'explore');
      G.marks = {}; G.marks[s + ':' + f] = 'good'; paintMarks(); G.marks = {};
      return;
    }
    if (!G.on || G.lock || S.mode !== 'find') return;
    pluck(m);
    var ok = s === G.q.s.num && m % 12 === G.q.pc;
    var r = range(), reveal = [];
    for (var x = r[0]; x <= r[1]; x++) { var mm = N.midiAt(G.q.s, x); if (mm !== null && mm % 12 === G.q.pc) reveal.push(G.q.s.num + ':' + x); }
    answer(ok, ok ? [s + ':' + f] : reveal, s + ':' + f);
  });
  $('pad').addEventListener('click', function (ev) {
    var b = ev.target.closest('button'); if (!b || !G.on || G.lock || S.mode !== 'name') return;
    var pc = +b.getAttribute('data-pc'), ok = pc === G.q.pc;
    b.classList.add(ok ? 'good' : 'bad'); setTimeout(function () { b.classList.remove('good', 'bad'); }, 600);
    answer(ok, [G.q.s.num + ':' + G.q.f], null);
  });
  $('start').addEventListener('click', function () { if (G.on) stopRound(false); else startRound(); });

  /* ---------- progress ---------- */
  function drawProgress() {
    var t = isObj(store.stats[tKey()]) ? store.stats[tKey()] : {}, seen = 0, ok = 0, n = 0, ms = 0, okc = 0, weak = [];
    var allPos = [];
    strs().forEach(function (s) { for (var f = s.start; f <= inst().maxFret; f++) allPos.push([s, f]); });
    allPos.forEach(function (p) {
      var e = t[p[0].num + ':' + p[1]]; if (!isObj(e) || !(e.n > 0)) return;
      seen++; n += e.n; ok += e.ok; ms += e.ms; okc += e.ok;
      if (e.n >= 2 && e.ok / e.n < 0.75) weak.push({ s: p[0], f: p[1], r: e.ok / e.n });
    });
    weak.sort(function (a, b) { return a.r - b.r; });
    var rounds = store.rounds.filter(function (r) { return r.k === tKey() && r.m === S.mode; }).slice(-12);
    var h = [];
    h.push('<p class="pline"><b>' + inst().name + ', ' + inst().tunings[tIdx()][0] + '</b></p>');
    if (!n) h.push('<p>No answers yet on this tuning. Play a round and your progress shows here.</p>');
    else {
      h.push('<div class="stats"><span><b>' + seen + '</b> frets tried</span><span><b>' + Math.round(ok / n * 100) + '%</b> right</span><span><b>' +
        (okc ? (ms / okc / 1000).toFixed(1) + ' s' : 'none') + '</b> average time</span><span><b>' + rounds.length + '</b> recent rounds</span></div>');
      if (weak.length) h.push('<p>To work on: ' + weak.slice(0, 4).map(function (w) {
        return name(N.midiAt(w.s, w.f) % 12) + ' on string ' + w.s.num + ' (' + (w.f === w.s.start ? 'open' : 'fret ' + w.f) + ')';
      }).join(', ') + '. They come up more often in your rounds.</p>');
      if (rounds.length) {
        h.push('<div class="bars" aria-label="Right answers in your last rounds">');
        rounds.forEach(function (r) {
          h.push('<span title="' + r.d + ': ' + r.ok + ' of ' + r.n + '"><i style="height:' + Math.round(r.ok / r.n * 100) + '%"></i><small>' + r.ok + '</small></span>');
        });
        h.push('</div><p class="hint">Right answers in your last ' + rounds.length + ' rounds, oldest on the left.</p>');
      }
    }
    $('progress').innerHTML = h.join('');
    $('heat').checked = S.heat;
  }

  /* ---------- settings ---------- */
  function fillSettings() {
    $('instrument').innerHTML = Object.keys(I).map(function (k) {
      return '<option value="' + k + '"' + (k === S.instrument ? ' selected' : '') + '>' + I[k].name + '</option>';
    }).join('');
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
      return '<button type="button" class="chip' + (on ? ' on' : '') + '" aria-pressed="' + on + '" data-n="' + s.num + '">' + s.num +
        ' <small>' + N.noteName(N.pitchClass(s.midi), S.naming === 'both' ? 'sharps' : S.naming) + '</small></button>';
    }).join('');
    ['hand', 'view', 'neck', 'naming'].forEach(function (k) {
      var b = document.querySelectorAll('[data-set="' + k + '"] button');
      for (var i = 0; i < b.length; i++) { var on = b[i].getAttribute('data-v') === S[k]; b[i].classList.toggle('on', on); b[i].setAttribute('aria-pressed', on); }
    });
    $('naturals').checked = S.naturals; $('sound').checked = S.sound; $('shownotes').checked = S.showNotes;
    var m = document.querySelectorAll('.modes button');
    for (var j = 0; j < m.length; j++) { var on2 = m[j].getAttribute('data-mode') === S.mode; m[j].classList.toggle('on', on2); m[j].setAttribute('aria-selected', on2); }
    $('viewrow').hidden = upright();
    drawBeginner();
  }
  function drawBeginner() {
    var on = isBeginner(), b = $('beginner'), ss = beginnerStrings();
    b.classList.toggle('on', on); b.setAttribute('aria-pressed', on);
    b.textContent = on ? 'Beginner setup: on' : 'Beginner setup';
    var what = 'strings ' + ss[0] + ' and ' + ss[1] + ', frets 0 to 5, natural notes only';
    var h = $('beginhint');
    if (!on) { h.textContent = 'One tap: ' + what + '.'; return; }
    if (S.instrument !== pageInst) { h.textContent = what.charAt(0).toUpperCase() + what.slice(1) + '. To share it, open the ' + inst().name + ' tab at the top first.'; return; }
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
  function changed(keepRound) {
    save(); syncUrl();
    if (G.on && !keepRound) stopRound(false);
    fillSettings(); drawNeck(); drawPad(); drawScore(); setStart(); drawProgress();
    if (!G.on) idlePrompt();
  }
  function idlePrompt() {
    if (S.mode === 'explore') setPrompt('Explore', 'Tap any fret to see' + (S.sound ? ' and hear' : '') + ' its note. No score here.', 'explore');
    else if (!G.n) setPrompt('Ready', S.mode === 'find' ? 'Press Start. A note appears: tap a fret that plays it, on the highlighted string. A fret is the space between two metal bars.' : 'Press Start. A fret lights up: tap its note name below the neck.');
  }

  $('instrument').addEventListener('change', function () { S.instrument = this.value; changed(); });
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
    S[this.getAttribute('data-set')] = b.getAttribute('data-v'); changed(true);
  });
  $('naturals').addEventListener('change', function () { S.naturals = this.checked; changed(); });
  $('sound').addEventListener('change', function () { S.sound = this.checked; save(); if (S.sound) pluck(57); idlePrompt(); });
  $('shownotes').addEventListener('change', function () { S.showNotes = this.checked; save(); paintMarks(); });
  $('heat').addEventListener('change', function () { S.heat = this.checked; save(); drawNeck(); });
  $('reset').addEventListener('click', function () {
    if (!window.confirm('Erase your progress for ' + inst().name + ', ' + inst().tunings[tIdx()][0] + '? This cannot be undone.')) return;
    delete store.stats[tKey()];
    store.rounds = store.rounds.filter(function (r) { return r.k !== tKey(); });
    save(); drawProgress(); drawNeck();
  });
  var modes = document.querySelectorAll('.modes button');
  for (var mi = 0; mi < modes.length; mi++) modes[mi].addEventListener('click', function () {
    S.mode = this.getAttribute('data-mode'); if (G.on) stopRound(false); G.n = 0; changed();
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
  fillSettings(); drawNeck(); drawPad(); drawScore(); setStart(); drawProgress(); idlePrompt();
})();
