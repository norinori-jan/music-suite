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


test("individual audition can be stopped and cancels pending preview events",async()=>{
 const editor=await readFile(editorPath,"utf8");
 assert.ok(editor.includes("let focusedTrack='melody',previewGeneration=0,previewTimers=[]"));
 assert.ok(editor.includes("let focusedTrack='melody',previewGeneration=0,previewTimers=[],previewAudioSession=null"));
 assert.ok(editor.includes("function stopPreview(){"));
 assert.ok(editor.includes("previewTimers.forEach(timer=>clearTimeout(timer))"));
 assert.ok(editor.includes("previewGeneration++"));
 assert.ok(editor.includes("data-action=\"stop-audition\""));
 assert.ok(editor.includes("stopPreview();setStatus('ok','個別試聴を停止しました')"));
 assert.ok(editor.includes("selectTrack,render:renderTrackEditor,audition,stopPreview"));
});

test("decoded drum samples and drum synth previews are stopped with global playback",async()=>{
 const html=await readFile(htmlPath,"utf8");
 assert.ok(html.includes("activeDrumSampleSources=new Set()"));
 assert.ok(html.includes("activeDrumSampleSources.add(source)"));
 assert.ok(html.includes("activeDrumSampleSources.delete(source)"));
 assert.ok(html.includes("function stopDrumPreviewPlayback(){"));
 assert.ok(html.includes("activeDrumSampleSources.forEach(source=>{try{source.stop(now);}"));
 assert.ok(html.includes("window.stopDrumPreviewPlayback=stopDrumPreviewPlayback"));
 assert.ok(html.includes("stopDrumPreviewPlayback();\n  APP.playing=false"));
 assert.ok(html.includes("window.MusicSuiteTrackEditor?.stopPreview?.()"));
});

test("A/B/C selector change is delegated exactly once",async()=>{
 const editor=await readFile(editorPath,"utf8");
 assert.equal(editor.split("$"+"('track-editor-variant').addEventListener").length-1,0);
 assert.equal(editor.split("if(e.target.id==='track-editor-variant')changeVariant(e.target.value)").length-1,1);
});

test("private preview voices and isolated drum sample state",async()=>{
 const [editor,html]=await Promise.all([readFile(editorPath,"utf8"),readFile(htmlPath,"utf8")]);
 const release=editor.slice(editor.indexOf("function releasePreviewVoices(){"),editor.indexOf("function stopPreview(){"));
 assert.ok(editor.includes("function createPreviewAudioSession(track){"));
 assert.ok(!/melodySynth|melodySampler|bassSynth|bassSampler|guitarSynth|guitarSampler|pianoSynth|pianoSampler|stringsSynth|electricGuitarSynth/.test(release));
 assert.ok(release.includes("window.stopInstrumentPreviewPlayback?.(session)"));
 assert.ok(editor.includes("try{stopPreview();if(typeof selectDrumCandidate==='function')"));
 assert.ok(html.includes("function playDrumSample(pitch,velocity,when,previewSession=null)"));
 assert.ok(html.includes("const sources=previewSession?.sampleSources||activeDrumSampleSources"));
 assert.ok(html.includes("const activeOpenHat=previewSession?previewSession.openHat:activeSampleOpenHat"));
 assert.ok(html.includes("function stopInstrumentPreviewPlayback(previewSession)"));
});

test("runtime: preview stop releases private voice, not shared playback synth",async()=>{
 const editor=await readFile(editorPath,"utf8");
 let privateReleases=0,sharedReleases=0,stopped=null,nextTimer=0;
 class Voice{constructor(){this.volume={value:0};}connect(){return this;}triggerAttackRelease(){}releaseAll(){privateReleases++;}dispose(){}}
 class Base{}
 const context={
  window:{stopDrumPreviewPlayback(session){stopped=session;}},
  document:{readyState:"loading",addEventListener(){}},
  Tone:{PolySynth:Voice,Synth:Base,start:async()=>{},now:()=>0,Frequency:()=>({toNote:()=>"C4"})},
  APP:{activeDrumVariant:"A",arrangements:{A:{tracks:{melody:{notes:[{pitch:60,startBeat:0,durationBeats:.5,vel:90}]}}}}},
  getMelodyBus:()=>({}),PROJ_BPM:()=>120,setStatus(){},melodySynth:{releaseAll(){sharedReleases++;}},
  setTimeout(){return ++nextTimer;},clearTimeout(){}
 };
 new Script(editor).runInNewContext(context);
 await context.window.MusicSuiteTrackEditor.audition("melody");
 context.window.MusicSuiteTrackEditor.stopPreview();
 assert.equal(privateReleases,1);
 assert.equal(sharedReleases,0);
 assert.equal(stopped.track,"melody");
});

test("runtime: stop during Tone.start prevents stale preview voice creation",async()=>{
 const editor=await readFile(editorPath,"utf8");
 let resolveStart,created=0,nextTimer=0;
 class Voice{constructor(){this.volume={value:0};}connect(){return this;}triggerAttackRelease(){}releaseAll(){}dispose(){}}
 class Base{}
 const context={
  window:{stopDrumPreviewPlayback(){}},document:{readyState:"loading",addEventListener(){}},
  Tone:{PolySynth:class extends Voice{constructor(){super();created++;}},Synth:Base,start:()=>new Promise(resolve=>{resolveStart=resolve;}),now:()=>0,Frequency:()=>({toNote:()=>"C4"})},
  APP:{activeDrumVariant:"A",arrangements:{A:{tracks:{melody:{notes:[{pitch:60,startBeat:0,durationBeats:.5,vel:90}]}}}}},
  getMelodyBus:()=>({}),PROJ_BPM:()=>120,setStatus(){},setTimeout(){return ++nextTimer;},clearTimeout(){}
 };
 new Script(editor).runInNewContext(context);
 const pending=context.window.MusicSuiteTrackEditor.audition("melody");
 await Promise.resolve();
 context.window.MusicSuiteTrackEditor.stopPreview();
 resolveStart();
 await pending;
 assert.equal(created,0);
});
