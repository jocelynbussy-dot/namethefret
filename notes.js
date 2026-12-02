/* Instruments, tunings and note maths. No page code here, so the same file is checked by tests/check-notes.js.
   A tuning is written the way players say it: string N (thickest) first, string 1 (thinnest) last.
   Example: guitar standard "E2 A2 D3 G3 B3 E4" means string 6 = E2 ... string 1 = E4.
   drone: the first written string is a short 5th string that starts at fret 5 (5-string banjo). */
(function (root) {
  var SHARP = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
  var FLAT = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B'];
  var NATURAL = [true, false, true, false, true, true, false, true, false, true, false, true];
  var LETTER = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

  var INSTRUMENTS = {
    guitar: {
      name: 'Guitar', maxFret: 24, range: [0, 12],
      inlays: [3, 5, 7, 9, 12, 15, 17, 19, 21, 24], doubles: [12, 24],
      tunings: [
        ['Standard (E A D G B E)', 'E2 A2 D3 G3 B3 E4'],
        ['Drop D (D A D G B E)', 'D2 A2 D3 G3 B3 E4'],
        ['Half step down (E♭ A♭ D♭ G♭ B♭ E♭)', 'Eb2 Ab2 Db3 Gb3 Bb3 Eb4'],
        ['D standard (D G C F A D)', 'D2 G2 C3 F3 A3 D4'],
        ['Drop C (C G C F A D)', 'C2 G2 C3 F3 A3 D4'],
        ['DADGAD', 'D2 A2 D3 G3 A3 D4'],
        ['Open G (D G D G B D)', 'D2 G2 D3 G3 B3 D4'],
        ['Open D (D A D F♯ A D)', 'D2 A2 D3 F#3 A3 D4'],
        ['Open E (E B E G♯ B E)', 'E2 B2 E3 G#3 B3 E4'],
        ['Open C (C G C G C E)', 'C2 G2 C3 G3 C4 E4'],
        ['7-string (B E A D G B E)', 'B1 E2 A2 D3 G3 B3 E4'],
        ['Baritone guitar, B standard (B E A D F♯ B)', 'B1 E2 A2 D3 F#3 B3'],
        ['Baritone guitar, A standard (A D G C E A)', 'A1 D2 G2 C3 E3 A3']
      ]
    },
    bass: {
      name: 'Bass', maxFret: 24, range: [0, 12],
      inlays: [3, 5, 7, 9, 12, 15, 17, 19, 21, 24], doubles: [12, 24],
      tunings: [
        ['4-string standard (E A D G)', 'E1 A1 D2 G2'],
        ['4-string drop D (D A D G)', 'D1 A1 D2 G2'],
        ['4-string D standard (D G C F)', 'D1 G1 C2 F2'],
        ['5-string (B E A D G)', 'B0 E1 A1 D2 G2'],
        ['5-string high C (E A D G C)', 'E1 A1 D2 G2 C3'],
        ['6-string (B E A D G C)', 'B0 E1 A1 D2 G2 C3']
      ]
    },
    ukulele: {
      name: 'Ukulele', maxFret: 19, range: [0, 12],
      inlays: [5, 7, 10, 12, 15], doubles: [12],
      tunings: [
        ['Soprano, concert, tenor: high G (G C E A)', 'G4 C4 E4 A4'],
        ['Low G (G C E A)', 'G3 C4 E4 A4'],
        ['D tuning (A D F♯ B)', 'A4 D4 F#4 B4'],
        ['Baritone ukulele (D G B E)', 'D3 G3 B3 E4']
      ]
    },
    mandolin: {
      name: 'Mandolin', maxFret: 20, range: [0, 12],
      inlays: [3, 5, 7, 10, 12, 15, 17], doubles: [12],
      tunings: [
        ['Standard (G D A E)', 'G3 D4 A4 E5'],
        ['Cross tuning (A E A E)', 'A3 E4 A4 E5'],
        ['Mandola (C G D A)', 'C3 G3 D4 A4'],
        ['Octave mandolin (G D A E)', 'G2 D3 A3 E4']
      ]
    },
    banjo: {
      name: 'Banjo', maxFret: 22, range: [0, 12],
      inlays: [3, 5, 7, 10, 12, 15, 17, 19, 22], doubles: [12],
      tunings: [
        ['5-string, open G (g D G B D)', 'G4 D3 G3 B3 D4', true],
        ['5-string, double C (g C G C D)', 'G4 C3 G3 C4 D4', true],
        ['5-string, C tuning (g C G B D)', 'G4 C3 G3 B3 D4', true],
        ['5-string, sawmill (g D G C D)', 'G4 D3 G3 C4 D4', true],
        ['5-string, open D (f♯ D F♯ A D)', 'F#4 D3 F#3 A3 D4', true],
        ['Tenor banjo (C G D A)', 'C3 G3 D4 A4'],
        ['Tenor banjo, Irish (G D A E)', 'G2 D3 A3 E4']
      ]
    }
  };

  function parseNote(s) {
    var m = /^([A-G])([#b]?)(-?\d)$/.exec(s);
    if (!m) throw new Error('bad note ' + s);
    var pc = LETTER[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
    return 12 * (parseInt(m[3], 10) + 1) + pc;
  }

  /* strings[0] is string 1 (thinnest / last written). Each: {num, midi, start} */
  function stringsOf(instKey, tuningIndex) {
    var t = INSTRUMENTS[instKey].tunings[tuningIndex];
    var written = t[1].split(' ');
    var n = written.length, out = [];
    for (var i = n - 1; i >= 0; i--) {
      var num = n - i;
      out.push({ num: num, midi: parseNote(written[i]), start: (t[2] && i === 0) ? 5 : 0 });
    }
    return out;
  }

  /* Pitch at a fret, or null where the string does not exist (short banjo string below fret 5). */
  function midiAt(str, fret) {
    if (fret < str.start) return null;
    return str.midi + fret - str.start;
  }

  function pitchClass(m) { return ((m % 12) + 12) % 12; }

  function noteName(pc, naming) {
    if (naming === 'flats') return FLAT[pc];
    if (naming === 'both' && !NATURAL[pc]) return SHARP[pc] + '/' + FLAT[pc];
    return SHARP[pc];
  }

  function freq(midi) { return 440 * Math.pow(2, (midi - 69) / 12); }

  var api = { SHARP: SHARP, FLAT: FLAT, NATURAL: NATURAL, INSTRUMENTS: INSTRUMENTS, parseNote: parseNote,
    stringsOf: stringsOf, midiAt: midiAt, pitchClass: pitchClass, noteName: noteName, freq: freq };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.FretNotes = api;
})(this);
