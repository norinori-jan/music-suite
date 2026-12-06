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
 assert.ok(html.includes('<script src="instrument-track-editor.js"></script>'));
 for(const id of ids)assert.ok(editor.includes(id+":{label:"),id);
});

test("all six instrument cards are created together, without selector-only UI",async()=>{
 const editor=await readFile(editorPath,"utf8");
 assert.ok(editor.includes("const TRACK_IDS=Object.keys(TRACKS)"));
 assert.ok(editor.includes("const cards=TRACK_IDS.map(track=>"));
 assert.ok(editor.includes('data-track-card="'));
 assert.ok(editor.includes("#track-editor-grid{display:grid"));
 assert.ok(!editor.includes("track-select-btn"));
 for(const id of ids)assert.ok(editor.includes(id+":{label:"),id);
});

test("bass note editor enforces the playable 24-60 MIDI range",async()=>{
 const editor=await readFile(editorPath,"utf8");
 assert.ok(editor.includes("const pitchMin=track==='bass'?24:0,pitchMax=track==='bass'?60:127"));
 assert.ok(editor.includes("min=\"'+(track==='bass'?24:0)+'\" max=\"'+(track==='bass'?60:127)+'\""));
});
test("each card has independent ON/OFF, volume, audition, and note editing controls",async()=>{
 const editor=await readFile(editorPath,"utf8");
 for(const token of ["data-track-enabled","data-track-volume",'data-action="audition"','data-action="add"','data-action="update"','data-action="delete"'])assert.ok(editor.includes(token),token);
 for(const field of ["pitch","start","duration","velocity"])assert.ok(editor.includes('data-field="'+field+'"'),field);
 for(const fn of ["addNote","updateNote","deleteNote","selectNote","audition"])assert.ok(editor.includes("function "+fn+"("),fn);
 assert.ok(editor.includes("selectedIndexes={melody:-1,piano:-1,guitar:-1,bass:-1,strings:-1,drums:-1}"));
 assert.ok(editor.includes("notes[index]={...old,...values}"));
});

test("A/B/C edits stay in canonical independent arrangement snapshots",async()=>{
 const [editor,html]=await Promise.all([readFile(editorPath,"utf8"),readFile(htmlPath,"utf8")]);
 assert.ok(editor.includes("APP.arrangements[id]"));
 assert.ok(editor.includes("activeSnapshot().tracks[track]="));
 assert.ok(editor.includes("selectDrumCandidate(id)"));
 assert.ok(editor.includes("data.arrangements=cloneRhythmData(APP.arrangements||{})"));
 assert.ok(html.includes("arrangements:cloneRhythmData(APP.arrangements||{})"));
 assert.ok(editor.includes("data.activeArrangement=variant()"));
});

test("all six live playback gates and existing drum STEP editor are retained",async()=>{
 const [html,editor]=await Promise.all([readFile(htmlPath,"utf8"),readFile(editorPath,"utf8")]);
 for(const id of ids){
  const gate=id==="strings"||id==="drums"
   ?"if(document.getElementById('"+id+"-enabled')?.checked!==false)"
   :"if(document.getElementById('"+id+"-enabled').checked)";
  assert.ok(html.includes(gate),id+" playback gate");
 }
 assert.ok(editor.includes("drumHost.append(stepTopbar,stepGrid)"));
 assert.ok(editor.includes("stepView.insertBefore(stepTopbar"));
 assert.ok(editor.includes("arrangementDrumNotesFromSections(APP.sections"));
 assert.ok(editor.includes('id="track-editor-drum-host"'));
});

test("track edits sync export data and preserve all A/B/C snapshots",async()=>{
 const editor=await readFile(editorPath,"utf8");
 assert.ok(editor.includes("function persistTrack(track)"));
 assert.ok(editor.includes("const data=buildExportData()"));
 assert.ok(editor.includes("data.melody={...(data.melody||{}),notes:cloneRhythmData(snapshot.tracks?.melody?.notes||[])}"));
 assert.ok(editor.includes("data.arrangements=cloneRhythmData(APP.arrangements||{})"));
 assert.ok(editor.includes("visibleTracks:TRACK_IDS.slice()"));
});
