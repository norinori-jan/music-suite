import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { Script } from "node:vm";

const here=path.dirname(fileURLToPath(import.meta.url));
const htmlPath=path.join(here,"..","apps","beat-lab.html");
const editorPath=path.join(here,"..","apps","instrument-track-editor.js");

test("six-instrument editor script parses and is loaded by BEAT//LAB",async()=>{
  const [html,editor]=await Promise.all([readFile(htmlPath,"utf8"),readFile(editorPath,"utf8")]);
  assert.doesNotThrow(()=>new Script(editor));
  assert.match(html,/<script src="instrument-track-editor\.js"><\/script>/);
  for(const id of ["melody","piano","guitar","bass","strings","drums"])assert.match(editor,new RegExp(id+":\\{label:"));
});

test("track editor exposes all six real track selectors and editable note operations",async()=>{
  const editor=await readFile(editorPath,"utf8");
  assert.match(editor,/Object\.entries\(TRACKS\)\.map\(\(\[id,t\]\)/);
  assert.match(editor,/data-track=/);
  for(const id of ["melody","piano","guitar","bass","strings","drums"])assert.match(editor,new RegExp("\\b"+id+":\\{label:"));
  for(const fn of ["selectTrack","addNote","updateNote","deleteNote","selectNote","audition","changeVariant"])assert.match(editor,new RegExp("function "+fn+"\\("));
  assert.match(editor,/track-note-pitch/);
  assert.match(editor,/track-note-start/);
  assert.match(editor,/track-note-duration/);
  assert.match(editor,/track-note-velocity/);
  assert.match(editor,/selectedIndex/);
});

test("A/B/C track editing uses canonical independent arrangement snapshots",async()=>{
  const editor=await readFile(editorPath,"utf8");
  const html=await readFile(htmlPath,"utf8");
  assert.match(editor,/APP\.arrangements\[id\]/);
  assert.match(editor,/snapshot\.tracks\[track\]\.notes=notesFor\(track\)\.slice\(\)/);
  assert.match(editor,/selectDrumCandidate\(id\)/);
  assert.match(editor,/data\.arrangements=cloneRhythmData\(APP\.arrangements\|\|\{\}\)/);
  assert.match(html,/arrangements:cloneRhythmData\(APP\.arrangements\|\|\{\}\)/);
});

test("all six playback enable switches are read live by the scheduler",async()=>{
  const html=await readFile(htmlPath,"utf8");
  assert.match(html,/if\(document\.getElementById\('drums-enabled'\)\?\.checked!==false\)\{/);
  for(const id of ["melody","bass","piano","guitar"])assert.ok(html.includes("if(document.getElementById('"+id+"-enabled').checked){"),id+" playback gate");
  assert.ok(html.includes("if(document.getElementById('strings-enabled')?.checked!==false){"),"strings playback gate");
  assert.match(html,/drumOnlyMixSnapshot=\{[\s\S]*?drums:document\.getElementById\('drums-enabled'\)\?\.checked!==false/);
  assert.match(html,/drumOnlyMixSnapshot\)\{\[\[[\s\S]*?\['drums-enabled','drums'\]/);
});

test("editor routes the drum track to the existing STEP sequencer and saves Melody edits",async()=>{
  const editor=await readFile(editorPath,"utf8");
  assert.match(editor,/stepTopbar\.parentElement!==drumHost/);
  assert.match(editor,/drumHost\.append\(stepTopbar,stepGrid\)/);
  assert.match(editor,/arrangementDrumNotesFromSections\(APP\.sections/);
  assert.match(editor,/data\.melody=\{\.\.\.\(data\.melody\|\|\{\}\),notes:cloneRhythmData\(snapshot\.tracks\?\.melody\?\.notes\|\|\[\]\)\}/);
  assert.match(editor,/data\.arrangements=cloneRhythmData\(APP\.arrangements\|\|\{\}\)/);
});
