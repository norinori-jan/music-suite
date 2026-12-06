import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { Script } from "node:vm";

const here=path.dirname(fileURLToPath(import.meta.url));
const htmlPath=path.join(here,"..","apps","beat-lab.html");
const editorPath=path.join(here,"..","apps","instrument-track-editor.js");
const ids=["melody","piano","guitar","bass","strings","drums"];

test("six-track editor script parses and is loaded by BEAT//LAB",async()=>{
 const [html,editor]=await Promise.all([readFile(htmlPath,"utf8"),readFile(editorPath,"utf8")]);
 assert.doesNotThrow(()=>new Script(editor));
 assert.match(html,/<script src="instrument-track-editor\\.js"><\\/script>/);
 for(const id of ids)assert.match(editor,new RegExp(id+":\\\\{label:"));
});

test("all six instrument cards are created together, without selector-only UI",async()=>{
 const editor=await readFile(editorPath,"utf8");
 assert.match(editor,/const TRACK_IDS=Object\.keys\(TRACKS\)/);
 assert.match(editor,/const cards=TRACK_IDS\.map\(track=>/);
 assert.match(editor,/data-track-card=/);
 assert.match(editor,/#track-editor-grid\{display:grid/);
 assert.doesNotMatch(editor,/track-select-btn/);
 for(const id of ids)assert.match(editor,new RegExp(id+":\\\\{label:"));
});

test("each card has independent ON/OFF, volume, audition, and note editing controls",async()=>{
 const editor=await readFile(editorPath,"utf8");
 for(const token of ["data-track-enabled","data-track-volume",'data-action="audition"','data-action="add"','data-action="update"','data-action="delete"'])assert.ok(editor.includes(token),token);
 for(const field of ["pitch","start","duration","velocity"])assert.ok(editor.includes('data-field="'+field+'"'),field);
 for(const fn of ["addNote","updateNote","deleteNote","selectNote","audition"])assert.match(editor,new RegExp("function "+fn+"\\("));
 assert.match(editor,/selectedIndexes=\{melody:-1,piano:-1,guitar:-1,bass:-1,strings:-1,drums:-1\}/);
 assert.match(editor,/notes\[index\]=\{\.\.\.old,\.\.\.values\}/);
});

test("A/B/C edits stay in canonical independent arrangement snapshots",async()=>{
 const [editor,html]=await Promise.all([readFile(editorPath,"utf8"),readFile(htmlPath,"utf8")]);
 assert.match(editor,/APP\.arrangements\[id\]/);
 assert.match(editor,/activeSnapshot\(\)\.tracks\[track\]=/);
 assert.match(editor,/selectDrumCandidate\(id\)/);
 assert.match(editor,/data\.arrangements=cloneRhythmData\(APP\.arrangements\|\|\{\}\)/);
 assert.match(html,/arrangements:cloneRhythmData\(APP\.arrangements\|\|\{\}\)/);
 assert.match(editor,/data\.activeArrangement=variant\(\)/);
});

test("all six live playback gates and existing drum STEP editor are retained",async()=>{
 const [html,editor]=await Promise.all([readFile(htmlPath,"utf8"),readFile(editorPath,"utf8")]);
 for(const id of ids){
  const optional=id==="strings"||id==="drums";
  const re=optional?new RegExp("if\\(document\\.getElementById\\('"+id+"-enabled'\\)\\?\\.checked!==false\\)"):new RegExp("if\\(document\\.getElementById\\('"+id+"-enabled'\\)\\.checked\\)");
  assert.match(html,re,id+" playback gate");
 }
 assert.match(editor,/stepTopbar,stepGrid\)/);
 assert.match(editor,/stepView\.insertBefore\(stepTopbar/);
 assert.match(editor,/arrangementDrumNotesFromSections\(APP\.sections/);
 assert.match(editor,/id="track-editor-drum-host"/);
});

test("track edits sync export data and preserve all A/B/C snapshots",async()=>{
 const editor=await readFile(editorPath,"utf8");
 assert.match(editor,/function persistTrack\(track\)/);
 assert.match(editor,/const data=buildExportData\(\)/);
 assert.match(editor,/data\.melody=\{\.\.\.\(data\.melody\|\|\{\}\),notes:cloneRhythmData\(snapshot\.tracks\?\.melody\?\.notes\|\|\[\]\)\}/);
 assert.match(editor,/data\.arrangements=cloneRhythmData\(APP\.arrangements\|\|\{\}\)/);
 assert.match(editor,/visibleTracks:TRACK_IDS\.slice\(\)/);
});
