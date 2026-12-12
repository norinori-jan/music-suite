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
 assert.ok(/if\\s*\\(data\\.fromCompositionCanvas\\)\\s*\\{\\s*repairImportedArrangementTrackSnapshots\\(data\\);/.test(html));
 assert.ok(html.includes("if(!window.__compositionBaseProject&&!beatLabReceivedImport)"));
});
