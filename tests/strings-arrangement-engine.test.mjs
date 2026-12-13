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

test("legacy chord events without pitch-class metadata retain fallback", () => {
  const notes = StringsEngine.generate({chords:[{startBeat:0,durationBeats:4,pitches:[60,64,67]}],bars:1,timeSig:4,variant:"A"});
  assert.deepEqual(notes.map(note => note.voice).sort(), ["cello","viola","violin"]);
});

test("BEAT//LAB separates full harmony from melody-filtered piano voicings", async () => {
  const html = await readFile(new URL("apps/beat-lab.html", root), "utf8");
  assert.match(html, /pitches\.rootPitchClass=rootPitchClass/);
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
