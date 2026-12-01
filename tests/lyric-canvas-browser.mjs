import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const mime = { ".html":"text/html; charset=utf-8", ".js":"text/javascript; charset=utf-8", ".css":"text/css; charset=utf-8" };
const server = createServer(async (req,res) => {
  try {
    const pathname = decodeURIComponent(new URL(req.url,"http://127.0.0.1").pathname);
    const target = path.resolve(root,"."+pathname);
    if (target !== root && !target.startsWith(root+path.sep)) { res.writeHead(403).end("Forbidden"); return; }
    res.writeHead(200,{"Content-Type":mime[path.extname(target)]||"application/octet-stream"});
    res.end(await readFile(target));
  } catch { res.writeHead(404).end("Not Found"); }
});
let browser, listening=false;
const lines = {
  a: ["I walk through morning","The silver river shines","We carry on together"],
  b: ["The quiet city sleeps","A distant light is calling","I remember your voice"],
  chorus: ["We will find the light","Our hearts are rising","Tonight we sing again"],
  bridge: ["When shadows gather close","We hold the pieces gently","And turn toward home"]
};
try {
  await new Promise((resolve,reject)=>{ server.once("error",reject); server.listen(4173,"127.0.0.1",resolve); });
  listening=true;
  browser=await chromium.launch({headless:true});
  const page=await browser.newPage({viewport:{width:1440,height:1000}});
  const runtimeErrors=[];
  page.on("pageerror",e=>runtimeErrors.push(e.stack||e.message));
  await page.goto("http://127.0.0.1:4173/apps/composition-canvas.html",{waitUntil:"domcontentloaded"});
  await page.evaluate(()=>localStorage.clear());
  const allLines=[...lines.a,...lines.b,...lines.chorus,...lines.bridge];
  const lyricText=allLines.join("\n");
  await page.locator("#canvas-lyrics").fill(lyricText);
  const inputDebug=await page.evaluate(()=>({value:document.getElementById("canvas-lyrics").value,lines:window.LyricCompositionEngine.splitLines(lyricTextRead()),sections:lyricSectionsRead().length}));
  console.log("LYRIC_INPUT_DEBUG "+JSON.stringify(inputDebug));
  await page.locator('button[onclick="generateLyricMusicSketch()"]').click();
  await page.waitForFunction(()=>Array.isArray(window.__lyricMusicSketch?.melody)&&window.__lyricMusicSketch.melody.length>0,{},{timeout:20000});
  const generated=await page.evaluate(()=>{
    const sketch=window.__lyricMusicSketch;
    const lyricNotes=sketch.melody.filter(n=>n.lyricId);
    const phrases=[...new Set(lyricNotes.map(n=>n.phraseIndex))].sort((a,b)=>a-b);
    return {
      bars:sketch.bars,
      melodyCount:sketch.melody.length,
      lyricNoteCount:lyricNotes.length,
      phraseIndexes:phrases,
      phraseStats:phrases.map(index=>{
        const ns=lyricNotes.filter(n=>n.phraseIndex===index).sort((a,b)=>a.startBeat-b.startBeat);
        return {phrase:index,phraseId:ns[0]?.phraseId,section:ns[0]?.section,role:ns[0]?.role,noteCount:ns.length,startBeat:ns[0]?.startBeat,endBeat:Math.max(...ns.map(n=>n.startBeat+n.durationBeats))};
      }).sort((a,b)=>a.startBeat-b.startBeat),
      cardCount:document.querySelectorAll("#canvas .card").length,
      sections:window.__incomingLyricProject?.sections||null,
      expression:{
        velocityCount:lyricNotes.filter(n=>Number.isFinite(n.velocity)).length,
        velocityMin:Math.min(...lyricNotes.map(n=>n.velocity)),
        velocityMax:Math.max(...lyricNotes.map(n=>n.velocity)),
        accentCount:lyricNotes.filter(n=>n.articulation==="accent").length,
        tenutoCount:lyricNotes.filter(n=>n.articulation==="tenuto").length,
        hookPeakCount:lyricNotes.filter(n=>n.hookPeak).length,
        dynamicMarks:[...new Set(lyricNotes.map(n=>n.dynamicMark))].sort(),
        moodSensitive:sketch.melodyQuality?.moodSensitiveContour===true
      },
      handoff:(()=>{const project=buildMelodyProject("composition-canvas");return {notes:project.melody.notes.length,velocityCount:project.melody.notes.filter(n=>Number.isFinite(n.vel)).length,expressionCount:project.melody.notes.filter(n=>n.articulation&&n.dynamicMark&&n.expression).length};})(),
      sketchPackage:(()=>{const pack=buildCompositionSketchPackage();return {notes:pack.melody.notes.length,velocityCount:pack.melody.notes.filter(n=>Number.isFinite(n.vel)).length,expressionCount:pack.melody.notes.filter(n=>n.articulation&&n.dynamicMark&&n.expression).length};})()
    };
  });
  console.log("LYRIC_GENERATION_DEBUG "+JSON.stringify(generated));
  assert.equal(generated.bars,32,"generated song must retain 32-bar structure");
  assert.equal(generated.phraseIndexes.length,12,"all twelve lyric lines must become distinct phrases");
  assert.deepEqual(generated.phraseIndexes,Array.from({length:12},(_,i)=>i),"phrase indexes must be continuous and ordered");
  assert.deepEqual(generated.phraseStats.map(p=>p.phrase),Array.from({length:12},(_,i)=>i),"timeline order must match the original lyric line order");
  assert.ok(generated.phraseStats.every(p=>p.noteCount>0&&Number.isFinite(p.startBeat)&&Number.isFinite(p.endBeat)),"every phrase must have notes and a measurable start/end");
  assert.equal(generated.phraseStats.reduce((sum,p)=>sum+p.noteCount,0),generated.lyricNoteCount,"phrase note counts must account for every lyric note");
  assert.ok(generated.phraseStats.every((p,i)=>i===0||p.startBeat>=generated.phraseStats[i-1].endBeat),"phrases must not overlap when ordered by start time");
  assert.ok(generated.cardCount>0,"generated notes must be rendered as editable cards");
  assert.equal(generated.expression.velocityCount,71,"every lyric note must carry a dynamic velocity");
  assert.ok(generated.expression.velocityMin>=.28&&generated.expression.velocityMax<=.98);
  assert.ok(generated.expression.accentCount>0&&generated.expression.tenutoCount===12);
  assert.ok(generated.expression.hookPeakCount>0&&generated.expression.dynamicMarks.length>=2);
  assert.equal(generated.expression.moodSensitive,true);
  assert.equal(generated.handoff.velocityCount,generated.handoff.notes,"BEAT//LAB handoff must retain velocity for every note");
  assert.equal(generated.handoff.expressionCount,generated.handoff.notes,"BEAT//LAB handoff must retain expressive articulation metadata");
  assert.equal(generated.sketchPackage.velocityCount,generated.sketchPackage.notes,"composition sketch export must retain dynamic velocity");
  assert.equal(generated.sketchPackage.expressionCount,generated.sketchPackage.notes,"composition sketch export must retain expressive metadata");
  await page.locator('button[onclick="saveLyricCanvasProject()"]').click();
  const saved=await page.evaluate(()=>JSON.parse(localStorage.getItem("compositionLyricProject")||"null"));
  assert.ok(saved,"save button must persist the lyric composition");
  assert.equal(saved.lyrics,lyricText,"all twelve lyric lines must be saved in order");
  assert.equal(saved.generatedMusic.melody.length,generated.melodyCount,"generated melody must be saved");
  assert.ok(saved.generatedMusic.melody.filter(n=>n.lyricId).every(n=>Number.isFinite(n.velocity)&&Number.isInteger(n.vel)&&n.articulation&&n.dynamicMark&&n.expression),"save must retain melody expression metadata");
  const savedLyricNotes=saved.generatedMusic.melody.filter(n=>n.lyricId);
  assert.equal(savedLyricNotes.length,generated.lyricNoteCount,"all lyric notes must be saved");
  assert.equal(new Set(savedLyricNotes.map(n=>n.phraseIndex)).size,12,"saved melody must retain twelve phrase indexes");
  assert.ok(saved.notes.filter(n=>n.lyricId).every(n=>Number.isInteger(n.phraseIndex)&&n.phraseId),"saved editable cards must retain phrase identity");
  assert.equal(saved.notes.length,generated.cardCount,"editable note cards must be saved");
  await page.reload({waitUntil:"domcontentloaded"});
  await page.waitForFunction(()=>!!window.__savedLyricCanvasProject||!!window.__incomingLyricProject,{},{timeout:10000});
  const restored=await page.evaluate(()=>{
    const project=window.__savedLyricCanvasProject||window.__incomingLyricProject;
    return {
      sections:project?.sections||[],
      melodyCount:window.__lyricMusicSketch?.melody?.length||0,
      phraseIndexes:[...new Set((window.__lyricMusicSketch?.melody||[]).filter(n=>n.lyricId).map(n=>n.phraseIndex))].sort((a,b)=>a-b),
      cardCount:document.querySelectorAll("#canvas .card").length,
      cardPhraseIndexes:[...new Set([...document.querySelectorAll("#canvas .card")].map(card=>card.dataset.phraseIndex).filter(Boolean).map(Number))].sort((a,b)=>a-b),
      cardPhraseIds:[...new Set([...document.querySelectorAll("#canvas .card")].map(card=>card.dataset.phraseId).filter(Boolean))],
      lyrics:document.getElementById("canvas-lyrics").value
    };
  });
  assert.equal(restored.sections.length,0,"single-lyric mode should remain a single lyric block");
  assert.equal(restored.melodyCount,generated.melodyCount,"reload must restore the generated melody");
  assert.deepEqual(restored.phraseIndexes,generated.phraseIndexes,"reload must retain phrase identity");
  assert.deepEqual(restored.cardPhraseIndexes,generated.phraseIndexes,"reload must retain phrase identity on editable cards");
  assert.equal(restored.cardPhraseIds.length,12,"reload must retain twelve phrase IDs on editable cards");
  assert.equal(restored.cardCount,generated.cardCount,"reload must restore editable note cards");
  assert.equal(restored.lyrics,lyricText,"reload must restore the exact twelve lyric lines in order");
  assert.deepEqual(runtimeErrors,[],"browser runtime errors: "+runtimeErrors.join("\n"));
  console.log("LYRIC_CANVAS_BROWSER_OK "+JSON.stringify({generated,restored,runtimeErrors:runtimeErrors.length}));
} finally {
  if(browser) await browser.close();
  if(listening) await new Promise(resolve=>server.close(resolve));
}
