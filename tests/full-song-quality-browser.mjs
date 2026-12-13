import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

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
 await new Promise((resolve,reject)=>{server.once("error",reject);server.listen(4177,"127.0.0.1",resolve);});
 serverListening=true;
 browser=await chromium.launch({headless:true});
 const page=await browser.newPage({viewport:{width:1440,height:1000}});
 const runtimeErrors=[];
 page.on("pageerror",error=>runtimeErrors.push(error.stack||error.message));
 page.on("console",message=>{if(message.type()==="error")runtimeErrors.push("console: "+message.text());});
 await page.addInitScript(()=>{window.__fullSongErrors=[];window.addEventListener("error",event=>window.__fullSongErrors.push(event.message));});
 await page.goto("http://127.0.0.1:4177/apps/composition-canvas.html",{waitUntil:"domcontentloaded"});
 await page.waitForFunction(()=>window.LyricCompositionEngine&&typeof window.generateLyricMusicSketch==="function");
 const lyrics=[
  "Morning breaks across the quiet sea",
  "I hear the city waking slowly",
  "Every shadow finds a doorway",
  "Every heartbeat keeps me moving",
  "Hold the light against the silence",
  "We are closer than we know",
  "Let the open sky remember",
  "All the roads are leading home",
  "Even when the night is falling",
  "I can feel the dawn returning",
  "Take my hand and keep on dreaming",
  "We will rise into the blue"
 ];
 await page.locator("#canvas-lyrics").fill(lyrics.join("\n"));
 await page.locator('button[onclick="generateLyricMusicSketch()"]').click();
 await page.waitForFunction(()=>window.__lyricMusicSketch?.melodyVariants?.length===4&&document.getElementById("melody-variant-panel")?.style.display==="block");
 const generated=await page.evaluate(()=>{
  const sketch=window.__lyricMusicSketch;
  const variants=sketch.melodyVariants.map(item=>({
   id:item.id,label:item.label,notes:item.melody.length,
   phraseCount:new Set(item.melody.filter(n=>n.lyricId).map(n=>n.phraseIndex)).size,
   signature:item.melody.map(n=>[n.pitch,n.startBeat,n.durationBeats??n.length].join(":")).join("|"),
   lyricLinked:item.melody.filter(n=>n.lyricId).length
  }));
  return {key:sketch.key,bars:sketch.bars,method:sketch.variantMethod,sourceLyrics:sketch.sourceLyrics,variants};
 });
 assert.equal(generated.method,"four-melody-options-v1");
 assert.equal(generated.bars,32);
 assert.equal(generated.variants.length,4);
 assert.ok(generated.variants.every(v=>v.notes>0&&v.lyricLinked>0),"all variants must contain lyric-linked notes: "+JSON.stringify(generated.variants));
 assert.ok(generated.variants.every(v=>v.phraseCount===12),"all 12 lyric lines must remain separate phrases: "+JSON.stringify(generated.variants.map(v=>({id:v.id,phraseCount:v.phraseCount}))));
 assert.equal(new Set(generated.variants.map(v=>v.signature)).size,4,"A/B/C/D must have distinct melody contours");
 assert.equal(await page.evaluate(()=>selectMelodyVariant("D")),true);
 await page.waitForFunction(()=>window.__lyricMusicSketch?.selectedMelodyVariant==="D");
 await page.locator('button[onclick="sendToBeatLab()"]').click();
 await page.waitForTimeout(500);
 const handoff=await page.evaluate(()=>{
  const button=document.querySelector('button[onclick="sendToBeatLab()"]');
  return {
   href:location.href,
   selected:window.__lyricMusicSketch?.selectedMelodyVariant||null,
   sourceLyrics:window.__lyricMusicSketch?.sourceLyrics||"",
   
   toast:document.getElementById("toast")?.textContent||"",
   result:document.getElementById("lyric-music-result")?.textContent||"",
   buttonOnclick:button?.getAttribute("onclick"),
   buttonDisabled:button?.disabled,
   functionType:typeof window.sendToBeatLab,
   errors:window.__fullSongErrors||[]
  };
 });
 if(!handoff.href.includes("/apps/beat-lab.html")){
  await page.evaluate(()=>sendToBeatLab());
  await page.waitForTimeout(250);
 }
 const handoffAfter=await page.evaluate(()=>({href:location.href,errors:window.__fullSongErrors||[]}));
 assert.ok(handoffAfter.href.includes("/apps/beat-lab.html"),"Composition Canvas did not hand off the generated D melody: "+JSON.stringify({handoff,handoffAfter}));
 await page.waitForFunction(()=>window.__compositionBaseProject?.generatedMusic?.selectedMelodyVariant==="D"&&window.MusicSuiteTrackEditor?.getState()?.visibleTracks?.length===6&&APP.arrangements?.A?.tracks?.melody?.notes?.length>0,null,{timeout:20000});
 const legacyRepair=await page.evaluate(()=>{
  const project=window.__compositionBaseProject;
  const before=Object.fromEntries(["A","B","C"].map(id=>[id,Object.fromEntries(["piano","guitar","bass","strings"].map(track=>[track,APP.arrangements?.[id]?.tracks?.[track]?.notes?.length||0]))]));
  ["A","B","C"].forEach(id=>["piano","guitar","bass","strings"].forEach(track=>{
   APP.arrangements[id].tracks[track]={notes:[]};
  }));
  repairImportedArrangementTrackSnapshots(project);
  const after=Object.fromEntries(["A","B","C"].map(id=>[id,Object.fromEntries(["piano","guitar","bass","strings"].map(track=>[track,APP.arrangements?.[id]?.tracks?.[track]?.notes?.length||0]))]));
  return {before,after};
 });
 for(const id of ["A","B","C"])for(const track of ["piano","guitar","bass","strings"]){
  assert.ok(legacyRepair.after[id][track]>0,"legacy empty snapshot must restore "+id+" "+track+": "+JSON.stringify(legacyRepair));
 }
 const ensemble=await page.evaluate(()=>{
  const ids=["melody","piano","guitar","bass","strings","drums"];
  const variants=["A","B","C"].map(variant=>{
   const tracks=APP.arrangements?.[variant]?.tracks||{};
   return {variant,counts:Object.fromEntries(ids.map(id=>[id,tracks[id]?.notes?.length??0]))};
  });
  const project=window.__compositionBaseProject||{};
  const harmony=getPlayableChordEvents(project,APP.bars,APP.timeSig,"A").harmony;
  const strings=APP.arrangements?.A?.tracks?.strings?.notes||[];
  const pitchClass=n=>((Number(n)%12)+12)%12;
  const stringsOutsideChord=strings.filter(note=>{
   const chord=harmony.find(event=>Math.abs(Number(event.startBeat)-Number(note.startBeat))<.001);
   return !chord||!chord.pitches.some(pitch=>pitchClass(pitch)===pitchClass(note.pitch));
  });
  const stringsCrossChord=strings.filter(note=>{
   const nextChord=harmony.find(event=>Number(event.startBeat)>Number(note.startBeat)+.001);
   return nextChord&&Number(note.startBeat)+Number(note.durationBeats??note.length??0)>Number(nextChord.startBeat)+.001;
  });
  applyArrangementMix("A",{ensure:true,immediate:true});
  const buses={melody:melodyBus,piano:pianoBus,guitar:guitarBus,bass:bassBus,strings:stringsBus,drums:drumBus};
  return new Promise(resolve=>setTimeout(()=>{
   const mix=Object.fromEntries(Object.entries(buses).map(([id,bus])=>[id,{
    slider:Number(document.getElementById(id==="drums"?"drum-volume":id+"-volume")?.value),
    gain:Number(bus?.gain?.value)
   }]));
   resolve({
   selectedMelodyVariant:project.generatedMusic?.selectedMelodyVariant,
   melodyNotes:project.melody?.notes?.length||0,
   bars:APP.bars,bpm:Number(document.getElementById("bpm-sl")?.value),
   variants,stringsNotes:strings.length,harmonyEvents:harmony.length,
   stringsOutsideChord:stringsOutsideChord.slice(0,12).map(n=>({pitch:n.pitch,startBeat:n.startBeat,voice:n.voice})),
   stringsCrossChord:stringsCrossChord.slice(0,12).map(n=>({pitch:n.pitch,startBeat:n.startBeat,durationBeats:n.durationBeats,voice:n.voice})),
    mix
   });
  },80));
 });
 assert.equal(ensemble.selectedMelodyVariant,"D","selected melody D must reach BEAT//LAB");
 assert.equal(ensemble.bars,32);
 assert.ok(ensemble.melodyNotes>0);
 for(const variant of ensemble.variants){
  for(const track of ["melody","piano","guitar","bass","strings","drums"]){
   assert.ok(variant.counts[track]>0,variant.variant+" "+track+" must contain notes: "+JSON.stringify(variant));
  }
 }
 assert.ok(ensemble.harmonyEvents>0&&ensemble.stringsNotes>0);
 assert.deepEqual(ensemble.stringsOutsideChord,[],"strings must use chord tones at chord onsets");
 assert.deepEqual(ensemble.stringsCrossChord,[],"strings must release before the next chord begins");
 const toneSwitch=await page.evaluate(()=>{
  const guitar=document.getElementById('guitar-tone-select');
  const strings=document.getElementById('strings-tone-select');
  const original={guitar:guitar.value,strings:strings.value};
  const first=getStringsSynth();
  strings.value='soft';strings.dispatchEvent(new Event('change',{bubbles:true}));
  const softSynth=getStringsSynth();
  const softChanged=first!==softSynth&&selectedStringsTone()==='soft'&&localStorage.getItem('musicSuite.stringsTone')==='soft';
  strings.value='warm';strings.dispatchEvent(new Event('change',{bubbles:true}));
  const warmSynth=getStringsSynth();
  const warmChanged=softSynth!==warmSynth&&selectedStringsTone()==='warm';
  const old={getGuitarSampler,getElectricGuitarSampler,getGuitarSynth,getElectricGuitarSynth};
  const calls=[];
  window.getGuitarSampler=()=>null;window.getElectricGuitarSampler=()=>null;
  window.getGuitarSynth=()=>({triggerAttackRelease:()=>calls.push('acoustic')});
  window.getElectricGuitarSynth=()=>({triggerAttackRelease:()=>calls.push('electric')});
  window.guitarSamplerReady=false;window.electricGuitarSamplerReady=false;
  guitar.value='electric';guitar.dispatchEvent(new Event('change',{bubbles:true}));
  playGuitarEvent({instrument:'acoustic',pitches:[60],durationBeats:1,velocity:.7},Tone.now()+.1,120);
  const guitarElectric=calls.at(-1)==='electric';
  guitar.value='acoustic';guitar.dispatchEvent(new Event('change',{bubbles:true}));
  playGuitarEvent({instrument:'electric',pitches:[60],durationBeats:1,velocity:.7},Tone.now()+.1,120);
  const guitarAcoustic=calls.at(-1)==='acoustic';
  Object.assign(window,old);
  guitar.value=original.guitar;guitar.dispatchEvent(new Event('change',{bubbles:true}));
  strings.value='ensemble';strings.dispatchEvent(new Event('change',{bubbles:true}));
  return {softChanged,warmChanged,guitarElectric,guitarAcoustic,calls};
 });
 assert.ok(toneSwitch.softChanged,"switching strings to soft must rebuild the actual synth voice");
 assert.ok(toneSwitch.warmChanged,"switching strings to warm must rebuild the actual synth voice");
 assert.ok(toneSwitch.guitarElectric&&toneSwitch.guitarAcoustic,"guitar selector must override per-event tone metadata: "+JSON.stringify(toneSwitch));
 const profile={melody:1.12,bass:.92,piano:.88,guitar:.84,strings:.78,drums:.9};
 for(const [id,item] of Object.entries(ensemble.mix)){
  assert.ok(Number.isFinite(item.gain)&&item.gain>0,"mix bus "+id+" must have positive gain");
  assert.ok(Math.abs(item.gain-item.slider/100*profile[id])<.035,
   "mix bus "+id+" must apply the A profile to its slider: "+JSON.stringify({item,expected:item.slider/100*profile[id]}));
 }
 await page.locator("#tab-step").click();
 const audioTools=page.locator("#audio-tools");
 await audioTools.locator(":scope > summary").click();
 await page.locator("#drum-sample-load-btn").click();
 await page.waitForFunction(()=>["ready","error"].includes(window.__drumSampleKitDiagnostics?.status),null,{timeout:60000});
 const drumKit=await page.evaluate(()=>window.__drumSampleKitDiagnostics||null);
 assert.equal(drumKit.status,"ready","the complete-song test must use decoded CC0 drum samples: "+JSON.stringify(drumKit));
 assert.ok(drumKit.loaded>=3);
 await page.locator("#tab-tracks").click();
 await page.locator("#track-editor-fullmix").click();
 await page.waitForFunction(()=>APP.playing===true,null,{timeout:10000});
 await page.waitForTimeout(1200);
 const playback=await page.evaluate(()=>{
  const before={playing:APP.playing,activeDrumSamples:activeDrumSampleSources.size};
  stopPlay();
  return {before,after:{playing:APP.playing,activeDrumSamples:activeDrumSampleSources.size,meter:getAudioPlaybackDiagnostics().meterMonitoring}};
 });
 assert.equal(playback.before.playing,true);
 assert.equal(playback.after.playing,false);
 assert.equal(playback.after.activeDrumSamples,0,"full-song stop must release every drum sample source");
 assert.deepEqual(runtimeErrors,[],"browser runtime errors: "+runtimeErrors.join("\n\n"));
 console.log("FULL_SONG_QUALITY_BROWSER_OK "+JSON.stringify({generated,ensemble,drumKit,playback,runtimeErrors:runtimeErrors.length}));
}finally{
 if(browser)await browser.close();
 if(serverListening)await new Promise(resolve=>server.close(resolve));
}
