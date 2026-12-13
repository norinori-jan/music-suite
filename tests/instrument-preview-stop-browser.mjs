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
 }catch{if(!res.headersSent&&!res.destroyed)res.writeHead(404).end("Not Found");}
});
let browser,serverListening=false;
try{
 await new Promise((resolve,reject)=>{server.once("error",reject);server.listen(4176,"127.0.0.1",resolve);});
 serverListening=true;
 browser=await chromium.launch({headless:true});
 const page=await browser.newPage({viewport:{width:1440,height:1000}});
 const errors=[];
 page.on("pageerror",error=>errors.push(error.stack||error.message));
 await page.goto("http://127.0.0.1:4176/apps/composition-canvas.html",{waitUntil:"domcontentloaded"});
 await Promise.all([
  page.waitForURL(url=>url.pathname.endsWith("/apps/beat-lab.html")&&url.hash.includes("import="),{timeout:15000}),
  page.locator('button[onclick="openStandardTestSongInBeatLab()"]').click()
 ]);
 await page.waitForFunction(()=>window.MusicSuiteTrackEditor?.getState()?.visibleTracks?.length===6,null,{timeout:15000});
  await page.evaluate(()=>{
   const original=window.stopInstrumentPreviewPlayback;
   window.__previewStopReports=[];
   window.stopInstrumentPreviewPlayback=session=>{
    window.__previewStopReports.push({track:session?.track,nodes:session?.nodes?.length||0,sampleSources:session?.sampleSources?.size||0});
    return original?.(session);
   };
  });
  // The audio diagnostic panel is global and visible in every view.
  // Start Web Audio directly from its real browser click to satisfy autoplay policy.
  // The diagnostic panel is inside the STEP view, not a global page panel.
  await page.locator("#tab-step").click();
  const audioTools=page.locator("#audio-tools");
  await audioTools.locator(":scope > summary").click();
  const sampleLoadButton=page.locator("#drum-sample-load-btn");
  const panelState=await sampleLoadButton.evaluate(el=>{
   const chain=[];
   for(let node=el;node&&chain.length<8;node=node.parentElement){
    const style=getComputedStyle(node),rect=node.getBoundingClientRect();
    chain.push({tag:node.tagName,id:node.id,className:String(node.className||""),
     display:style.display,visibility:style.visibility,opacity:style.opacity,
     rect:{x:rect.x,y:rect.y,width:rect.width,height:rect.height}});
   }
   return {chain,bodyClass:document.body.className,readyState:document.readyState};
  });
  assert.ok(panelState.chain.every(item=>item.display!=="none"&&item.visibility!=="hidden"&&item.rect.width>0&&item.rect.height>0),
   "Drum sample loader must be visible in BEAT//LAB: "+JSON.stringify(panelState));
  await sampleLoadButton.click();
  await page.waitForTimeout(150);
  const loaderStart=await page.evaluate(()=>({
   diagnostics:window.__drumSampleKitDiagnostics||null,
   buttonDisabled:document.getElementById("drum-sample-load-btn")?.disabled,
   onclick:document.getElementById("drum-sample-load-btn")?.getAttribute("onclick"),
   loaderType:typeof window.loadDrumSampleKit,
   status:document.getElementById("audio-diagnostic-status")?.textContent||"",
   runtimeErrors:window.__testRuntimeErrors||[]
  }));
  assert.ok(loaderStart.diagnostics,
   "Drum sample loader click did not enter loader: "+JSON.stringify(loaderStart));
  // Capture the actual loader stage after a bounded wait; avoid losing diagnostics
  // behind a generic 60-second timeout when fetch/decode stalls.
  await page.waitForTimeout(10000);
  const sampleKit=await page.evaluate(()=>({
   ...(window.__drumSampleKitDiagnostics||{}),
   buttonDisabled:document.getElementById("drum-sample-load-btn")?.disabled,
   statusText:document.getElementById("audio-diagnostic-status")?.textContent||"",
   audioContextState:Tone.getContext()?.rawContext?.state||Tone.getContext()?._context?.state||"unknown"
  }));
  assert.ok(sampleKit.status==="ready"||sampleKit.status==="error",
   "Drum sample loader did not finish: "+JSON.stringify(sampleKit));
  assert.ok(sampleKit&&sampleKit.status==="ready"&&!sampleKit.error&&sampleKit.loaded>=3,
   "CC0 drum samples must finish loading: "+JSON.stringify(sampleKit));
  await page.locator("#tab-tracks").click();
 const reports=[];
 for(const track of ["melody","piano","guitar","bass","strings","drums"]){
  await page.locator('[data-track-card="'+track+'"] [data-action="audition"]').click();
  await page.waitForTimeout(180);
  const beforeStop=await page.evaluate(id=>({
   track:id,
   status:document.getElementById("track-editor-status")?.textContent||"",
   playing:window.MusicSuiteTrackEditor.getState().focusedTrack===id
  }),track);
  await page.locator('[data-track-card="'+track+'"] [data-action="stop-audition"]').click();
  const stopped=await page.evaluate(()=>window.__previewStopReports.at(-1)||null);
  assert.ok(stopped,track+" stop must release its private preview session");
  assert.equal(stopped.track,track,track+" stop must target the active instrument session");
  assert.ok(stopped.nodes>0,track+" preview must create private audio voices");
  if(track==="drums")assert.ok(stopped.sampleSources>0,"drum audition must start decoded sample sources before stop");
  reports.push({track,...stopped,beforeStop});
 }
  // The full-mix button invokes Tone.start() synchronously from a real click.
  await page.locator("#track-editor-fullmix").click();
  await page.waitForFunction(()=>APP.playing===true,null,{timeout:10000});
  const globalStop=await page.evaluate(()=>{
   const before={playing:APP.playing,sampleSources:activeDrumSampleSources.size};
   stopPlay();
   return {before,after:{playing:APP.playing,sampleSources:activeDrumSampleSources.size,meter:getAudioPlaybackDiagnostics().meterMonitoring}};
  });
 assert.equal(globalStop.before.playing,true,"ensemble playback must be running before global stop");
 assert.equal(globalStop.after.playing,false,"global stop must stop ensemble playback");
 assert.equal(globalStop.after.sampleSources,0,"global stop must release active decoded drum samples");
 assert.equal(globalStop.after.meter,false,"global stop must stop the output meter monitor");
 assert.deepEqual(errors,[],"Browser runtime errors: "+errors.join("\n\n"));
 console.log("SIX_TRACK_PREVIEW_STOP_OK "+JSON.stringify({reports,globalStop,runtimeErrors:errors.length}));
}finally{
 if(browser)await browser.close();
 if(serverListening)await new Promise(resolve=>server.close(resolve));
}
