import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

// End-to-end verification for edited Melody/Strings returning to Composition Canvas.
const here=path.dirname(fileURLToPath(import.meta.url));
const root=path.resolve(here,"..");
const mime={".html":"text/html; charset=utf-8",".js":"text/javascript; charset=utf-8",".json":"application/json; charset=utf-8",".css":"text/css; charset=utf-8"};
const server=createServer(async(req,res)=>{
 try{
  const pathname=decodeURIComponent(new URL(req.url,"http://127.0.0.1").pathname);
  const target=path.resolve(root,"."+pathname);
  if(target!==root&&!target.startsWith(root+path.sep)){res.writeHead(403).end("Forbidden");return;}
  res.writeHead(200,{"Content-Type":mime[path.extname(target)]||"application/octet-stream"});
  res.end(await readFile(target));
 }catch{res.writeHead(404).end("Not Found");}
});
let browser,serverListening=false;
try{
 await new Promise((resolve,reject)=>{server.once("error",reject);server.listen(4175,"127.0.0.1",resolve);});
 serverListening=true;
 browser=await chromium.launch({headless:true});
 const page=await browser.newPage({viewport:{width:1440,height:1000}});
 const errors=[];
 page.on("pageerror",error=>errors.push(error.stack||error.message));
 await page.route("**/tests/fixtures/composition-testline-v1.json",async route=>{
  const response=await route.fetch();
  const project=await response.json();
  project.lyricProject={
   version:3,
   projectId:project.projectId,
   sections:project.lyrics.sections,
   notes:[{id:"mel-001",lyricId:"lyric-intro",lyric:"夜明け前",role:"A",section:"Intro",phraseIndex:0,phraseId:"phrase-000"}]
  };
  const trackNames=["melody","piano","guitar","bass","strings","drums"];
  project.arrangements=Object.fromEntries(["A","B","C"].map((variant,index)=>{
   const tracks={};
   trackNames.forEach((track,trackIndex)=>{
    let notes=[];
    if(track==="melody")notes=structuredClone(project.melody.notes);
    else if(track!=="drums")notes=[{id:variant+"-"+track+"-001",pitch:track==="bass"?36:60+index+trackIndex,startBeat:index*4+trackIndex,durationBeats:0.5,vel:88}];
    tracks[track]={notes};
   });
   return [variant,{version:1,id:variant,label:variant,tracks,sections:project.arrangement?.sections||[]}];
  }));
  await route.fulfill({response,body:JSON.stringify(project)});
 });
 await page.goto("http://127.0.0.1:4175/apps/composition-canvas.html",{waitUntil:"domcontentloaded"});
 await page.waitForFunction(()=>typeof window.openStandardTestSongInBeatLab==="function");
 await Promise.all([
  page.waitForURL(url=>url.pathname.endsWith("/apps/beat-lab.html")&&url.hash.includes("import="),{timeout:15000}),
  page.locator('button[onclick="openStandardTestSongInBeatLab()"]').click()
 ]);
 await page.waitForFunction(()=>window.MusicSuiteTrackEditor?.getState()?.visibleTracks?.length===6,null,{timeout:15000});
 await page.waitForFunction(()=>window.__compositionBaseProject?.roundTripBaseline&&APP.arrangements?.A?.tracks?.strings?.notes?.length>0,null,{timeout:15000});
 const initial=await page.evaluate(()=>({
  active:APP.activeDrumVariant,
  counts:Object.fromEntries(["melody","piano","guitar","bass","strings","drums"].map(id=>[id,APP.arrangements.A?.tracks?.[id]?.notes?.length??-1])),
  lyricLink:APP.arrangements.A?.tracks?.melody?.notes?.find(note=>note.id==="mel-001")?.lyricId,
  baseline:window.__compositionBaseProject.roundTripBaseline
 }));
 assert.equal(initial.lyricLink,"lyric-intro","the fixture melody note must retain its lyric link");
 assert.ok(["melody","piano","guitar","bass","strings"].every(track=>initial.counts[track]>0),"all pitched A tracks must be populated before edits: "+JSON.stringify(initial.counts));
 assert.ok(Array.isArray(APP.arrangements.A.tracks.drums.notes),"A drums snapshot must exist even when its note projection is empty");
 await page.locator("#track-editor-variant").selectOption("A");
 for(const track of ["melody","strings"]){
  const card=page.locator('[data-track-card="'+track+'"]');
  await card.locator(".track-edit-details > summary").click();
  await card.locator("tbody tr[data-note-index]").first().click();
  const before=await page.evaluate(id=>{
   const note=APP.arrangements.A.tracks[id].notes[0];
   return {id:note.id,pitch:Number(note.pitch),startBeat:Number(note.startBeat),durationBeats:Number(note.durationBeats),lyricId:note.lyricId||null};
  },track);
  await card.locator('[data-field="pitch"]').fill(String(Math.min(100,before.pitch+2)));
  await card.locator('[data-field="start"]').fill(String(before.startBeat+0.25));
  await card.locator('[data-action="update"]').click();
  const after=await page.evaluate(id=>({...APP.arrangements.A.tracks[id].notes[0]}),track);
  assert.equal(after.id,before.id,track+" note identity must survive edit");
  assert.equal(Number(after.pitch),Math.min(100,before.pitch+2),track+" pitch edit must reach the active A snapshot");
  assert.equal(Number(after.startBeat),before.startBeat+0.25,track+" start edit must reach the active A snapshot");
  if(track==="melody")assert.equal(after.lyricId,"lyric-intro","editing melody pitch/rhythm must not detach its lyric assignment");
 }
 const editedBeforeReturn=await page.evaluate(()=>({
  melody:APP.arrangements.A.tracks.melody.notes[0],
  strings:APP.arrangements.A.tracks.strings.notes[0],
  active:APP.activeDrumVariant
 }));
 assert.equal(editedBeforeReturn.active,"A");
 await page.evaluate(()=>returnToCompositionCanvas());
 await page.waitForURL(url=>url.pathname.endsWith("/apps/composition-canvas.html")&&url.hash.includes("import="),{timeout:15000});
 await page.waitForFunction(()=>window.__lastDrumProject?.roundTripBaseline&&typeof window.compareCompositionSnapshot==="function",null,{timeout:15000});
 const returned=await page.evaluate(()=>{
  const project=window.__lastDrumProject;
  const comparison=compareCompositionSnapshot(project.roundTripBaseline,project,{allowedChanges:["instrumentTracks"]});
  const current=createCompositionSnapshot(project);
  return {
   comparison,
   baseline:project.roundTripBaseline,
   current,
   melody:project.arrangements?.A?.tracks?.melody?.notes?.[0],
   strings:project.arrangements?.A?.tracks?.strings?.notes?.[0],
   topLevelMelody:project.melody?.notes?.[0],
   lyrics:project.lyrics,
   sections:project.sections,
   chords:project.chords,
   timeline:{bpm:project.bpm,timeSig:project.timeSig,bars:project.bars,div:project.div},
   lyricCard:document.querySelector('#canvas .card[data-note-id="mel-001"]')?.dataset.lyricId,
   status:document.getElementById("beatlab-return-status")?.textContent||""
  };
 });
 if(!returned.comparison.ok)console.log("ROUNDTRIP_DIFF "+JSON.stringify({errors:returned.comparison.errors,baselineLyrics:returned.baseline.lyrics,currentLyrics:returned.current.lyrics,baselineAssignments:returned.baseline.lyricAssignments,currentAssignments:returned.current.lyricAssignments}));
 assert.equal(returned.comparison.ok,true,"Canvas must report protected composition data unchanged: "+JSON.stringify(returned.comparison.errors));
 assert.ok(returned.comparison.changedTracks.some(item=>item.variant==="A"&&item.track==="melody"),"the A Melody edit must be reported as an intentional instrument change");
 assert.ok(returned.comparison.changedTracks.some(item=>item.variant==="A"&&item.track==="strings"),"the A Strings edit must be reported as an intentional instrument change");
 assert.equal(returned.melody.id,editedBeforeReturn.melody.id);
 assert.equal(Number(returned.melody.pitch),Number(editedBeforeReturn.melody.pitch));
 assert.equal(Number(returned.melody.startBeat),Number(editedBeforeReturn.melody.startBeat));
 assert.equal(returned.melody.lyricId,"lyric-intro","Melody lyric linkage must survive the return trip");
 assert.equal(returned.strings.id,editedBeforeReturn.strings.id);
 assert.equal(Number(returned.strings.pitch),Number(editedBeforeReturn.strings.pitch));
 assert.equal(Number(returned.strings.startBeat),Number(editedBeforeReturn.strings.startBeat));
 assert.equal(returned.topLevelMelody.id,"mel-001","active Melody must also be available to the Canvas note-card path");
 assert.equal(returned.lyricCard,"lyric-intro","Canvas must restore the original note-to-lyric card assignment");
 assert.deepEqual(returned.current.timeline,returned.baseline.timeline,"tempo, meter, bars and division must remain protected");
 assert.deepEqual(returned.current.lyrics,returned.baseline.lyrics,"lyric text and sections must remain protected");
 assert.deepEqual(returned.current.lyricAssignments,returned.baseline.lyricAssignments,"lyric assignments must remain protected");
 assert.deepEqual(returned.current.melodyLyricLinks,returned.baseline.melodyLyricLinks,"Melody lyric links must remain protected");
 assert.deepEqual(returned.current.chords,returned.baseline.chords,"the chord progression must remain protected");
 assert.ok(returned.status.includes("基準データは保持されています"),"Canvas must show successful protected-data comparison: "+returned.status);
 assert.deepEqual(errors,[],"Browser runtime errors: "+errors.join("\n\n"));
 console.log("SIX_TRACK_CANVAS_ROUNDTRIP_OK "+JSON.stringify({
  active:editedBeforeReturn.active,
  melody:{id:returned.melody.id,pitch:returned.melody.pitch,startBeat:returned.melody.startBeat,lyricId:returned.melody.lyricId},
  strings:{id:returned.strings.id,pitch:returned.strings.pitch,startBeat:returned.strings.startBeat},
  changedTracks:returned.comparison.changedTracks,
  protected:["timeline","lyrics","lyricAssignments","melodyLyricLinks","chords"],
  runtimeErrors:errors.length
 }));
}finally{
 if(browser)await browser.close();
 if(serverListening)await new Promise(resolve=>server.close(resolve));
}
