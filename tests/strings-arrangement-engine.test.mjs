import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import StringsEngine from "../apps/strings-arrangement-engine.js";
const root = new URL("../", import.meta.url);

test("strings identify chord tones by pitch class in an inverted voicing", () => {
  const notes = StringsEngine.generate({chords:[{startBeat:0,durationBeats:4,pitches:[64,67,72],rootPitchClass:0,thirdPitchClass:4,fifthPitchClass:7}],bars:1,timeSig:4,variant:"A"});
  const byVoice = Object.fromEntries(notes.map(note => [note.voice, note.pitch]));
  assert.equal(byVoice.cello % 12, 0);
  assert.equal(byVoice.viola % 12, 4);
  assert.equal(byVoice.violin % 12, 7);
});

test("all string voices avoid close melody clashes using octave-equivalent chord tones", () => {
  const melody = [
    {pitch:40,startBeat:0,durationBeats:4},
    {pitch:56,startBeat:0,durationBeats:4},
    {pitch:71,startBeat:0,durationBeats:4}
  ];
  const chords = [{
    startBeat:0,durationBeats:4,pitches:[52,56,59],
    rootPitchClass:4,thirdPitchClass:8,fifthPitchClass:11
  }];
  const notes = StringsEngine.generate({chords,bars:1,timeSig:4,variant:"A",melody});
  assert.ok(notes.length > 0);
  for (const note of notes) {
    assert.ok(
      melody.every(m => Math.abs(m.pitch-note.pitch) > 2),
      note.voice+" clashes with melody: "+JSON.stringify(note)
    );
    assert.ok(chords[0].pitches.some(p => ((p-note.pitch)%12+12)%12===0),
      note.voice+" must remain a chord tone");
  }
  const byVoice = Object.fromEntries(notes.map(note=>[note.voice,note.pitch]));
  assert.ok(byVoice.cello > 40, "cello should move to a clear octave");
  assert.ok(byVoice.viola > 56, "viola should move to a clear octave");
  assert.ok(byVoice.violin > 71, "violin should move to a clear octave");
});

test("strings release before the next chord even when source events overlap", () => {
  const chords = [
    {startBeat:0,durationBeats:4,pitches:[60,64,67],rootPitchClass:0,thirdPitchClass:4,fifthPitchClass:7},
    {startBeat:2,durationBeats:4,pitches:[62,65,69],rootPitchClass:2,thirdPitchClass:5,fifthPitchClass:9},
    {startBeat:6,durationBeats:2,pitches:[65,69,72],rootPitchClass:5,thirdPitchClass:9,fifthPitchClass:0}
  ];
  for (const variant of ["A","B","C"]) {
    const notes = StringsEngine.generate({chords,bars:2,timeSig:4,variant});
    for (const note of notes) {
      const nextChord = chords.find(chord => chord.startBeat > note.startBeat);
      if (nextChord) {
        assert.ok(
          note.startBeat + note.durationBeats <= nextChord.startBeat + 1e-9,
          variant + " " + note.voice + " sustains across chord change: " + JSON.stringify(note)
        );
      }
      const chord = [...chords].reverse().find(item => item.startBeat <= note.startBeat);
      assert.ok(chord.pitches.some(pitch => ((pitch % 12) + 12) % 12 === ((note.pitch % 12) + 12) % 12));
    }
  }
});

test("strings keep cello viola and violin in separated vertical registers", () => {
  const chords = Array.from({length:8}, (_, index) => {
    const roots = [48,50,53,55,57,52,55,48];
    const root = roots[index];
    const quality = [4,3,4,4,3,4,4,4][index];
    return {
      startBeat:index*2,
      durationBeats:2,
      pitches:[root,root+quality,root+7],
      rootPitchClass:root%12,
      thirdPitchClass:(root+quality)%12,
      fifthPitchClass:(root+7)%12
    };
  });
  for (const variant of ["A","B","C"]) {
    const notes=StringsEngine.generate({chords,bars:4,timeSig:4,variant});
    const byStart=new Map();
    for (const note of notes) {
      const group=byStart.get(note.startBeat)||{};
      group[note.voice]=group[note.voice]||[];
      group[note.voice].push(note.pitch);
      byStart.set(note.startBeat,group);
    }
    for (const [start,voices] of byStart) {
      if (voices.cello?.length&&voices.viola?.length) {
        assert.ok(Math.min(...voices.viola)>=Math.max(...voices.cello)+3,
          variant+" viola crosses cello at beat "+start+": "+JSON.stringify(voices));
      }
      if (voices.viola?.length&&voices.violin?.length) {
        assert.ok(Math.min(...voices.violin)>=Math.max(...voices.viola)+3,
          variant+" violin crosses viola at beat "+start+": "+JSON.stringify(voices));
      }
    }
  }
});

test("legacy chord events without pitch-class metadata retain fallback", () => {
  const notes = StringsEngine.generate({chords:[{startBeat:0,durationBeats:4,pitches:[60,64,67]}],bars:1,timeSig:4,variant:"A"});
  assert.deepEqual(notes.map(note => note.voice).sort(), ["cello","viola","violin"]);
});

test("BEAT//LAB separates full harmony from melody-filtered piano voicings", async () => {
  const html = await readFile(new URL("apps/beat-lab.html", root), "utf8");
  assert.match(html, /function chordSymbolPitchClasses/);
  assert.match(html, /harmony\.push\(\{/);
  assert.match(html, /return \{\.\.\.playable,harmony\}/);
  assert.match(html, /:chords\.harmony/);
});

test("drum sample diagnostics expose loading progress and terminal state", async () => {
  const html = await readFile(new URL("apps/beat-lab.html", root), "utf8");
  assert.match(html, /report\('loading'\)/);
  assert.match(html, /report\('ready'\)/);
  assert.match(html, /report\('error',error\.message\)/);
});
