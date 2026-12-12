import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { Script } from "node:vm";

const here=path.dirname(fileURLToPath(import.meta.url));
const appPath=path.join(here,"..","apps","beat-lab.html");
const generatorPath=path.join(here,"..","apps","standalone-arrangement-generator.js");

test("standalone generator creates harmony and an independent instrumental melody",async()=>{
 const source=await readFile(generatorPath,"utf8");
 const context={};context.globalThis=context;
 new Script(source).runInNewContext(context);
 const project=context.MusicSuiteStandaloneArrangementGenerator.generate({bars:8,timeSig:4,key:"C"});
 assert.equal(project.source,"beat-lab-standalone");
 assert.equal(project.chords.length,8);
 assert.equal(project.generatedMusic.chords.length,8);
 assert.equal(project.melody.notes.length,32);
 assert.ok(project.melody.notes.every(note=>Number.isInteger(note.pitch)&&note.startBeat>=0&&note.startBeat<32));
 assert.deepEqual(Array.from(project.chords,x=>x.chord),["C","G","Am","F","C","G","Am","F"]);
});

test("standalone generator respects the active timeline and clamps its range",async()=>{
 const source=await readFile(generatorPath,"utf8");
 const context={};context.globalThis=context;
 new Script(source).runInNewContext(context);
 const project=context.MusicSuiteStandaloneArrangementGenerator.generate({bars:5,timeSig:3,key:"G"});
 assert.equal(project.bars,5);
 assert.equal(project.timeSig,3);
 assert.ok(project.melody.notes.every(note=>note.startBeat+note.durationBeats<=15));
 assert.ok(project.chords.every(chord=>chord.startBeat+chord.beats<=15));
});

test("BEAT//LAB seeds only a genuinely standalone launch before creating A/B/C snapshots",async()=>{
 const html=await readFile(appPath,"utf8");
 assert.ok(html.includes('<script src="standalone-arrangement-generator.js"></script>'));
 assert.ok(html.includes("let beatLabReceivedImport=false"));
 assert.ok(html.includes("beatLabReceivedImport=true"));
 assert.ok(html.includes("if(!window.__compositionBaseProject&&!beatLabReceivedImport)"));
 assert.ok(html.indexOf("window.MusicSuiteStandaloneArrangementGenerator.generate")<html.indexOf("createDrumCandidates();",html.indexOf("(function boot()")));
 assert.ok(html.includes("ensureArrangementTrackSnapshots(false)"));
});

test("standalone seeding does not alter Canvas imports or existing project snapshots",async()=>{
 const html=await readFile(appPath,"utf8");
 assert.ok(html.includes("if(data&&data.fromCompositionCanvas)window.__compositionBaseProject=data"));
 assert.ok(html.includes("repairImportedArrangementTrackSnapshots(data);"));
 assert.ok(html.includes("if(!window.__compositionBaseProject&&!beatLabReceivedImport)"));
});

test("standalone project is wired into all five melodic arrangement tracks",async()=>{
 const html=await readFile(appPath,"utf8");
 const start=html.indexOf("function buildArrangementTrackSnapshot(");
 assert.ok(start>=0);
 let brace=html.indexOf("{",start),depth=0,end=-1;
 for(let i=brace;i<html.length;i++){
  if(html[i]==="{")depth++;
  else if(html[i]==="}"&&--depth===0){end=i+1;break;}
 }
 assert.ok(end>start);
 const context={
  APP:{bars:8,timeSig:4},
  window:{MusicSuiteStringsEngine:{generate:()=>[{pitch:60,startBeat:0,durationBeats:2,vel:80}]}},
  cloneRhythmData:value=>JSON.parse(JSON.stringify(value)),
  getPlayableBassNotes:()=>[],
  buildBassNotesFromChords:()=>[{pitch:36,startBeat:0,durationBeats:1,velocity:.7}],
  buildBassVariantNotes:notes=>notes,
  getPlayableChordEvents:()=>({
   piano:[{pitches:[60,64,67],startBeat:0,durationBeats:2,velocity:.7}],
   guitar:[{pitches:[67],startBeat:1,durationBeats:1,velocity:.6}]
  }),
  arrangementDrumNotesFromSections:()=>[{pitch:36,startBeat:0,durationBeats:.2,vel:90}]
 };
 context.globalThis=context;
 new Script(html.slice(start,end)+";globalThis.__buildSnapshot=buildArrangementTrackSnapshot;").runInNewContext(context);
 const project={chords:[{chord:"C",startBeat:0,beats:4}],melody:{notes:[{pitch:60,startBeat:0,durationBeats:.5,vel:90}]}};
 const snapshot=context.__buildSnapshot(project,"A",[]);
 for(const name of ["melody","piano","guitar","bass","strings","drums"]){
  assert.ok(snapshot.tracks[name].notes.length>0,name+" should have notes");
 }
 assert.equal(snapshot.tracks.melody.notes[0].pitch,60);
 assert.equal(snapshot.tracks.bass.notes[0].pitch,36);
});
