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
 await new Promise((resolve,reject)=>{server.once("error",reject);server.listen(4174,"127.0.0.1",resolve);});
 serverListening=true;
 browser=await chromium.launch({headless:true});
 const page=await browser.newPage({viewport:{width:1440,height:1000}});
 const errors=[];
 page.on("pageerror",error=>errors.push(error.stack||error.message));
 await page.goto("http://127.0.0.1:4174/apps/composition-canvas.html",{waitUntil:"domcontentloaded"});
 await page.waitForFunction(()=>!!window.LyricCompositionEngine);
 const lyrics=[
  "I walk through morning",
  "The sunlight finds my way",
  "I hear the world awake",
  "The night is fading",
  "I leave the past behind",
  "And follow every light",
  "We will rise again",
  "Our voices fill the sky",
  "Together we are strong",
  "Hold on to hope",
  "Even when we fall",
  "We will find our way"
 ].join("\n");
 await page.locator("#canvas-lyrics").fill(lyrics);
 await page.locator('button[onclick="generateLyricMusicSketch()"]').click();
 await page.waitForFunction(()=>Array.isArray(window.__lyricMusicSketch?.melody)&&window.__lyricMusicSketch.melody.length>0);
 const report=await page.evaluate(()=>{
  const notes=window.__lyricMusicSketch.melody.filter(note=>note.lyricId);
  const phraseIndexes=[...new Set(notes.map(note=>Number(note.phraseIndex)))].sort((a,b)=>a-b);
  const perPhrase=phraseIndexes.map(index=>({index,count:notes.filter(note=>Number(note.phraseIndex)===index).length,words:[...new Set(notes.filter(note=>Number(note.phraseIndex)===index).map(note=>note.word))]}));
  return {
   totalNotes:window.__lyricMusicSketch.melody.length,
   lyricNotes:notes.length,
   phraseIndexes,
   perPhrase,
   cardCount:document.querySelectorAll("#canvas .card").length,
   structure:window.__lyricMusicSketch.structure?.length||0,
   chordCount:window.__lyricMusicSketch.chords?.length||0
  };
 });
 assert.deepEqual(report.phraseIndexes,Array.from({length:12},(_,i)=>i),"the 12 lyric lines must remain 12 independent phrases");
 assert.equal(report.perPhrase.length,12);
 assert.ok(report.perPhrase.every(phrase=>phrase.count>0),"each lyric phrase must have at least one note");
 assert.ok(report.cardCount>=report.lyricNotes,"generated lyric notes must be represented by editable note cards");
 assert.equal(report.structure,7,"the 32-bar form must retain its seven sections");
 assert.equal(report.chordCount,32,"the 32-bar harmony must contain 32 chord bars");
 assert.deepEqual(errors,[],"Composition Canvas runtime errors: "+errors.join("\n"));
 console.log("TWELVE_LINE_CANVAS_OK "+JSON.stringify(report));
}finally{
 if(browser)await browser.close();
 if(serverListening)await new Promise(resolve=>server.close(resolve));
}
