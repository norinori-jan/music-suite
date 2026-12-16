(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (root) root.MusicSuiteStringsEngine = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const FORMS = [
    { startBar: 1, endBar: 4, role: "intro" },
    { startBar: 5, endBar: 8, role: "verseA" },
    { startBar: 9, endBar: 12, role: "verseB" },
    { startBar: 13, endBar: 16, role: "preChorus" },
    { startBar: 17, endBar: 24, role: "chorus" },
    { startBar: 25, endBar: 28, role: "bridge" },
    { startBar: 29, endBar: 32, role: "outro" }
  ];

  const clamp = (n, min, max) => Math.max(min, Math.min(max, n));

  function sectionForBar(bar, structure) {
    const sections = Array.isArray(structure) && structure.length
      ? structure : FORMS;

    const section = sections.find(s => {
      const start = Number(s.startBar ?? s.start);
      const end = Number(s.endBar ?? s.end);
      return bar >= start && bar <= end;
    });

    if (!section) return "verseA";

    const text = [
      section.role, section.id, section.label, section.name
    ].filter(Boolean).join(" ").toLowerCase();

    if (/intro|前奏/.test(text)) return "intro";
    if (/outro|ending|終奏/.test(text)) return "outro";
    if (/pre.?chorus|prechorus|buildup/.test(text)) return "preChorus";
    if (/chorus|hook|refrain|サビ/.test(text)) return "chorus";
    if (/bridge|ブリッジ/.test(text)) return "bridge";
    if (/verse.?b/.test(text)) return "verseB";
    if (/verse|ヴァース/.test(text)) return "verseA";
    return section.role || section.id || "verseA";
  }

  function fitPitch(pitch, low, high, previous) {
    let candidates = [];
    for (let octave = -4; octave <= 4; octave++) {
      const p = pitch + octave * 12;
      if (p >= low && p <= high) candidates.push(p);
    }
    if (!candidates.length) return clamp(pitch, low, high);

    candidates.sort((a, b) => {
      const scoreA = previous == null ? Math.abs(a - (low + high) / 2) : Math.abs(a - previous);
      const scoreB = previous == null ? Math.abs(b - (low + high) / 2) : Math.abs(b - previous);
      return scoreA - scoreB;
    });
    return candidates[0];
  }

  function sectionGain(role, variant) {
    const gains = {
      A: { intro: .30, verseA: .38, verseB: .40, preChorus: .55, chorus: .62, bridge: .38, outro: .27 },
      B: { intro: .42, verseA: .48, verseB: .50, preChorus: .72, chorus: .86, bridge: .55, outro: .40 },
      C: { intro: .34, verseA: .44, verseB: .46, preChorus: .54, chorus: .64, bridge: .36, outro: .30 }
    };
    return gains[variant][role] ?? .4;
  }

  function generate({
    chords = [],
    bars = 32,
    timeSig = 4,
    variant = "A",
    melody = [],
    structure = []
  } = {}) {
    const id = ["A", "B", "C"].includes(variant) ? variant : "A";
    const beatsPerBar = Math.max(1, Number(timeSig) || 4);
    const limit = Math.max(1, Number(bars) || 32) * beatsPerBar;

    const source = (chords || [])
      .map(event => ({
        startBeat: Number(event.startBeat),
        durationBeats: Number(event.durationBeats),
        rootPitchClass: event.rootPitchClass,
        thirdPitchClass: event.thirdPitchClass,
        fifthPitchClass: event.fifthPitchClass,
        pitches: (event.pitches || []).map(Number)
          .filter(p => Number.isInteger(p) && p >= 36 && p <= 96)
          .sort((a, b) => a - b)
      }))
      .filter(e =>
        Number.isFinite(e.startBeat) &&
        Number.isFinite(e.durationBeats) &&
        e.startBeat >= 0 &&
        e.startBeat < limit &&
        e.durationBeats > 0 &&
        e.pitches.length >= 2
      )
      .sort((a, b) => a.startBeat - b.startBeat);

    const notes = [];
    const previous = { cello: null, viola: null, violin: null };

    let eventVoices = {};
    const add = (voice, pitch, event, role, gain, durationRatio, velocity) => {
      const ranges = {
        cello: [40, 59],
        viola: [52, 72],
        violin: [64, 88]
      };
      let [low, high] = ranges[voice];
      // Keep the inner voices in order instead of allowing octave choices
      // to make viola cross cello or violin collapse into viola.
      if (voice === "viola" && Number.isFinite(eventVoices.cello)) {
        low = Math.max(low, eventVoices.cello + 3);
      }
      if (voice === "violin" && Number.isFinite(eventVoices.viola)) {
        low = Math.max(low, eventVoices.viola + 3);
      }
      // Generate only octave-equivalent chord tones inside this voice's range.
      // If the register cannot satisfy both voice order and melody clearance,
      // omit the note rather than forcing a dissonant cluster.
      if (low > high) return;
      const candidates = [];
      for (let octave = -4; octave <= 4; octave++) {
        const candidate = pitch + octave * 12;
        if (candidate >= low && candidate <= high) candidates.push(candidate);
      }
      if (!candidates.length) return;
      const start = Number(event.startBeat);
      const end = start + Number(event.durationBeats);
      const activeMelody = melody.filter(m => {
        const ms = Number(m.startBeat);
        const me = ms + Number(m.durationBeats ?? m.length ?? .25);
        return Number.isFinite(ms) && ms < end && me > start &&
          Number.isFinite(Number(m.pitch));
      });
      const clearCandidates = candidates.filter(candidate =>
        !activeMelody.some(m => Math.abs(Number(m.pitch) - candidate) <= 2)
      );
      if (!clearCandidates.length) return;
      clearCandidates.sort((a, b) => {
        const score = value => previous[voice] == null
          ? Math.abs(value - pitch) + Math.abs(value - (low + high) / 2) * .08
          : Math.abs(value - previous[voice]) + Math.abs(value - pitch) * .04;
        return score(a) - score(b);
      });
      const fitted = clearCandidates[0];

      // Never sustain a chord tone across the next harmony change.
      // The source event may overlap the following event, so clip its usable
      // window before creating any of the three string voices.
      const duration = Math.min(
        event.durationBeats * durationRatio,
        limit - event.startBeat
      );

      if (!Number.isFinite(duration) || duration <= .05) return;

      notes.push({
        pitch: fitted,
        startBeat: +event.startBeat.toFixed(4),
        durationBeats: +duration.toFixed(4),
        vel: Math.round(clamp(velocity * gain, .05, .95) * 127),
        voice,
        instrument: voice,
        articulation: voice === "cello" ? "legato" : "sustain",
        sectionRole: role,
        variant: id
      });
      previous[voice] = fitted;
      eventVoices[voice] = fitted;
    };

    source.forEach((event, index) => {
      const nextEvent = source[index + 1];
      if (nextEvent) {
        const untilNextChord = nextEvent.startBeat - event.startBeat;
        event = {
          ...event,
          durationBeats: Math.min(event.durationBeats, untilNextChord)
        };
      }
      const bar = Math.floor(event.startBeat / beatsPerBar) + 1;
      const role = sectionForBar(bar, structure);
      eventVoices = {};
      const pitches = event.pitches;
      const pitchClass = pitch => ((Number(pitch) % 12) + 12) % 12;
      const selectTone = (target, fallback) => {
        if (!Number.isInteger(Number(target))) return fallback;
        const match = pitches.filter(pitch => pitchClass(pitch) === Number(target));
        return match.length ? match.sort((a, b) => Math.abs(a - 64) - Math.abs(b - 64))[0] : fallback;
      };
      const root = selectTone(event.rootPitchClass, pitches[0]);
      const third = selectTone(event.thirdPitchClass, pitches[1] ?? root + 4);
      const fifth = selectTone(event.fifthPitchClass, pitches[2] ?? root + 7);
      const durationRatio = id === "B" ? .98 : id === "C" ? .82 : .90;
      const gain = sectionGain(role, id);

      if (id === "A") {
        add("cello", root - 12, event, role, gain, durationRatio, .58);
        add("viola", third, event, role, gain, durationRatio, .39);
        add("violin", fifth + 12, event, role, gain, durationRatio, .36);
      } else if (id === "B") {
        add("cello", root - 12, event, role, gain, durationRatio, .68);
        add("viola", third, event, role, gain, durationRatio, .58);
        add("violin", fifth + 12, event, role, gain, durationRatio, .68);

        if (role === "chorus" || role === "preChorus") {
          add("violin", root + 24, event, role, gain, durationRatio, .30);
        }
      } else {
        add("cello", root - 12, event, role, gain, durationRatio, .70);

        if (bar % 2 === 1 || role === "chorus") {
          add("viola", third, event, role, gain, durationRatio * .85, .32);
        }

        if (role === "chorus" && bar % 2 === 1) {
          add("violin", fifth + 12, event, role, gain, durationRatio, .28);
        }
      }
    });

    return notes.sort((a, b) =>
      a.startBeat - b.startBeat || a.pitch - b.pitch
    );
  }

  return { generate, sectionForBar };
});
