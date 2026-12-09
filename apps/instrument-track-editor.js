/* BEAT//LAB: six instruments visible and editable at the same time. */
(function(){
'use strict';
const TRACKS={
 melody:{label:'Melody',icon:'🎤',enabled:'melody-enabled',volume:'melody-volume',pitch:60},
 piano:{label:'Piano',icon:'🎹',enabled:'piano-enabled',volume:'piano-volume',pitch:60},
 guitar:{label:'Guitar',icon:'🎸',enabled:'guitar-enabled',volume:'guitar-volume',pitch:55},
 bass:{label:'Bass',icon:'🎸',enabled:'bass-enabled',volume:'bass-volume',pitch:36},
 strings:{label:'Strings',icon:'🎻',enabled:'strings-enabled',volume:'strings-volume',pitch:60},
 drums:{label:'Drums',icon:'🥁',enabled:'drums-enabled',volume:'drum-volume',pitch:36}
};
const TRACK_IDS=Object.keys(TRACKS);
const selectedIndexes={melody:-1,piano:-1,guitar:-1,bass:-1,strings:-1,drums:-1};
let focusedTrack='melody',previewGeneration=0,previewTimers=[],stepTopbar=null,stepGrid=null,stepView=null,drumHost=null,editorView=null;
const $=id=>document.getElementById(id);
const variant=()=>['A','B','C'].includes(APP.activeDrumVariant)?APP.activeDrumVariant:'A';
const clamp=(n,min,max)=>Math.max(min,Math.min(max,n));
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function ensureSnapshot(){
 if(typeof ensureArrangementTrackSnapshots==='function')ensureArrangementTrackSnapshots(false);
 const id=variant();
 if(!APP.arrangements||typeof APP.arrangements!=='object')APP.arrangements={};
 if(!APP.arrangements[id]&&typeof captureArrangementTrackSnapshot==='function')captureArrangementTrackSnapshot(id,APP.sections,true);
 const snapshot=APP.arrangements[id]||null;
 if(snapshot&&(!snapshot.tracks||typeof snapshot.tracks!=='object'))snapshot.tracks={};
 return snapshot;
}
function notesFor(track){
 if(track==='drums')return typeof arrangementDrumNotesFromSections==='function'?arrangementDrumNotesFromSections(APP.sections,window.__compositionBaseProject||{}):[];
 const notes=ensureSnapshot()?.tracks?.[track]?.notes;
 return Array.isArray(notes)?notes:[];
}
function activeSnapshot(){const snapshot=ensureSnapshot();if(!snapshot)throw new Error('A/B/Cトラックデータを初期化できません');return snapshot;}
function enabledControl(track){return $(TRACKS[track].enabled);}
function persistTrack(track){
 if(track==='drums'){
  const section=APP.sections?.find(x=>x.id===APP.activeSectionId);
  if(section)section.pattern=cloneRhythmData(APP.pattern);
  if(APP.drumVariants?.[variant()])APP.drumVariants[variant()].sections=cloneRhythmData(APP.sections||[]);
  if(typeof syncActiveArrangementTrackSnapshot==='function')syncActiveArrangementTrackSnapshot();
 }else{
  const snapshot=activeSnapshot();
  snapshot.tracks[track]={...(snapshot.tracks[track]||{}),notes:notesFor(track).slice()};
 }
 try{const data=buildExportData();if(typeof msRegister==='function')msRegister(data);}catch(error){console.warn('[track-editor] project sync deferred',error);}
 renderTrackCards();
}
function card(track){return editorView?.querySelector('[data-track-card="'+track+'"]');}
function field(track,name){return card(track)?.querySelector('[data-field="'+name+'"]');}
function readForm(track){
 const pitch=Number(field(track,'pitch')?.value),startBeat=Number(field(track,'start')?.value),durationBeats=Number(field(track,'duration')?.value),vel=Number(field(track,'velocity')?.value),end=APP.bars*APP.timeSig;
 const pitchMin=track==='bass'?24:0,pitchMax=track==='bass'?60:127;
 if(!Number.isInteger(pitch)||pitch<pitchMin||pitch>pitchMax)throw new Error(TRACKS[track].label+'の音程はMIDI '+pitchMin+'〜'+pitchMax+'で入力してください');
 if(!Number.isFinite(startBeat)||startBeat<0||startBeat>=end)throw new Error('開始位置が曲の範囲外です');
 if(!Number.isFinite(durationBeats)||durationBeats<=0||startBeat+durationBeats>end+1e-6)throw new Error('音符の長さが曲の範囲外です');
 if(!Number.isInteger(vel)||vel<1||vel>127)throw new Error('ベロシティは1〜127で入力してください');
 return {pitch,startBeat,durationBeats,vel};
}
function selectNote(track,index){
 const notes=notesFor(track);if(!Number.isInteger(index)||index<0||index>=notes.length)return;
 selectedIndexes[track]=index;const n=notes[index];
 [['pitch',Number(n.pitch)||TRACKS[track].pitch],['start',Number(n.startBeat)||0],['duration',Number(n.durationBeats)||.5],['velocity',Number(n.vel)||90]].forEach(([key,value])=>{const el=field(track,key);if(el)el.value=String(value);});
 const instrument=field(track,'instrument');if(instrument)instrument.value=n.instrument||'acoustic';
 renderTrackNotes(track);
}
function renderTrackNotes(track){
 const body=card(track)?.querySelector('[data-note-rows]');if(!body)return;
 const notes=notesFor(track).map((note,index)=>({note,index})).sort((a,b)=>(Number(a.note.startBeat)||0)-(Number(b.note.startBeat)||0)||a.index-b.index);
 body.innerHTML=notes.map(({note,index})=>'<tr data-note-index="'+index+'" class="'+(index===selectedIndexes[track]?'selected':'')+'"><td>'+(index+1)+'</td><td>'+esc(Number(note.startBeat||0).toFixed(3))+'</td><td>'+esc(note.pitch??'—')+'</td><td>'+esc(Number(note.durationBeats||0).toFixed(3))+'</td><td>'+esc(note.vel??90)+'</td><td>'+esc(note.instrument||note.voice||note.articulation||'')+'</td></tr>').join('');
 const count=card(track)?.querySelector('[data-note-count]');if(count)count.textContent=notes.length+' notes';
  const hasSelection=selectedIndexes[track]>=0;
  ['update','delete'].forEach(action=>{const button=card(track)?.querySelector('[data-action="'+action+'"]');if(button)button.disabled=!hasSelection;});
}
function renderTrackCards(){
 if(!editorView)return;
 TRACK_IDS.forEach(track=>{
  const c=card(track);if(!c)return;
  const enabled=enabledControl(track),volume=$(TRACKS[track].volume);
  const on=c.querySelector('[data-track-enabled]');if(on)on.checked=enabled?enabled.checked:true;
  const vol=c.querySelector('[data-track-volume]');if(vol&&volume)vol.value=volume.value;
  const count=c.querySelector('[data-note-count]');if(track==='drums'&&count)count.textContent=notesFor(track).length+' hits · STEP grid';
  if(track!=='drums')renderTrackNotes(track);
  c.classList.toggle('track-focused',focusedTrack===track);
 });
 const v=$('track-editor-variant');if(v&&v.value!==variant())v.value=variant();
}
function mountStepGrid(){
 if(!stepTopbar||!stepGrid||!drumHost)return;
 if(stepTopbar.parentElement!==drumHost)drumHost.append(stepTopbar,stepGrid);
 drumHost.style.display='flex';
}
function restoreStepGrid(){
 if(!stepTopbar||!stepGrid||!stepView)return;
 if(stepTopbar.parentElement!==stepView)stepView.insertBefore(stepTopbar,stepView.firstChild);
 if(stepGrid.parentElement!==stepView)stepView.appendChild(stepGrid);
 if(drumHost)drumHost.style.display='none';
}
function selectTrack(track){
 if(!TRACKS[track])return;
 focusedTrack=track;
 editorView?.querySelectorAll('[data-track-card]').forEach(c=>c.classList.toggle('track-focused',c.dataset.trackCard===track));
 card(track)?.scrollIntoView?.({block:'nearest',behavior:'smooth'});
 return track;
}
function renderTrackEditor(){if(!editorView)return;renderTrackCards();}
function addNote(track){
 if(!TRACKS[track]||track==='drums')return;
 const values=readForm(track),notes=notesFor(track).slice();
 const note={id:'track-note-'+track+'-'+Date.now()+'-'+notes.length,...values};
 if(track==='guitar')note.instrument=field(track,'instrument')?.value||'acoustic';
 notes.push(note);activeSnapshot().tracks[track]={...(activeSnapshot().tracks[track]||{}),notes};selectedIndexes[track]=notes.length-1;
 persistTrack(track);selectNote(track,selectedIndexes[track]);
}
function updateNote(track){
 const index=selectedIndexes[track];if(track==='drums'||index<0)throw new Error('先に編集する音符を選択してください');
 const values=readForm(track),notes=notesFor(track).slice(),old=notes[index];if(!old)throw new Error('選択した音符が見つかりません');
 notes[index]={...old,...values};if(track==='guitar')notes[index].instrument=field(track,'instrument')?.value||old.instrument||'acoustic';
 activeSnapshot().tracks[track]={...(activeSnapshot().tracks[track]||{}),notes};persistTrack(track);
}
function deleteNote(track){
 const index=selectedIndexes[track];if(track==='drums'||index<0)throw new Error('先に削除する音符を選択してください');
 const notes=notesFor(track).slice();if(!notes[index])return;notes.splice(index,1);
 activeSnapshot().tracks[track]={...(activeSnapshot().tracks[track]||{}),notes};selectedIndexes[track]=-1;persistTrack(track);
}
function groupChordNotes(notes){
 const map=new Map();notes.forEach(n=>{const key=[Number(n.startBeat),Number(n.durationBeats)].join('|'),item=map.get(key)||{startBeat:Number(n.startBeat),durationBeats:Number(n.durationBeats),pitches:[],velocity:0,instrument:n.instrument||'acoustic'};
 item.pitches.push(Number(n.pitch));item.velocity=Math.max(item.velocity,(Number(n.vel)||90)/127);map.set(key,item);});
 return [...map.values()].sort((a,b)=>a.startBeat-b.startBeat);
}
function releasePreviewVoices(){
 const nodes=[melodySynth,melodySampler,bassSynth,bassSampler,guitarSynth,guitarSampler,electricGuitarSampler,bassSubSynth,bassAttackSynth,pianoSynth,pianoSampler,stringsSynth,electricGuitarSynth];
 nodes.forEach(node=>{try{if(node?.releaseAll)node.releaseAll();else if(node?.triggerRelease)node.triggerRelease();}catch(error){}});
 try{window.stopDrumPreviewPlayback?.();}catch(error){}
}
function stopPreview(){
 previewGeneration++;
 previewTimers.forEach(timer=>clearTimeout(timer));
 previewTimers.length=0;
 releasePreviewVoices();
}
function schedulePreviewEvent(token,delayMs,callback){
 const timer=setTimeout(()=>{
  if(token!==previewGeneration)return;
  try{callback(Tone.now()+.025);}
  catch(error){setStatus('err','個別試聴エラー: '+error.message);}
 },Math.max(0,delayMs));
 previewTimers.push(timer);
}
async function audition(track){
 if(!TRACKS[track])return;
 stopPreview();
 const token=previewGeneration;
 try{await Tone.start();}catch(error){setStatus('err','音声を開始できません: '+error.message);return;}
 if(token!==previewGeneration)return;
 const bpm=PROJ_BPM(),beatSeconds=60/bpm,notes=notesFor(track);
 if(!notes.length){setStatus('err',TRACKS[track].label+'に試聴できる音符がありません');return;}
 setStatus('gen',TRACKS[track].label+'を個別試聴中…');
 try{
  if(track==='drums'){
   notes.forEach(n=>schedulePreviewEvent(token,Math.max(0,Number(n.startBeat)||0)*beatSeconds*1000,at=>playHit(Number(n.pitch),clamp((Number(n.vel)||90)/127,.08,1),at,false)));
  }else if(track==='piano'||track==='guitar'){
   groupChordNotes(notes).forEach(event=>schedulePreviewEvent(token,Math.max(0,event.startBeat)*beatSeconds*1000,at=>{
    if(track==='piano')playPianoEvent({...event,durationSeconds:Math.max(.08,event.durationBeats*beatSeconds),velocity:Math.max(.05,event.velocity)},at);
    else playGuitarEvent({...event,velocity:Math.max(.05,event.velocity)},at,bpm);
   }));
  }else{
   notes.forEach(n=>schedulePreviewEvent(token,Math.max(0,Number(n.startBeat)||0)*beatSeconds*1000,at=>{
    const pitch=Number(n.pitch);if(!Number.isInteger(pitch))return;
    const duration=Math.max(.06,Number(n.durationBeats||.5)*beatSeconds),velocity=clamp((Number(n.vel)||90)/127,.035,1);
    if(track==='bass')playBassNote({pitch,velocity},duration,at,null,variant());
    else if(track==='strings')getStringsSynth().triggerAttackRelease(Tone.Frequency(pitch,'midi').toNote(),duration,at,Math.min(.72,velocity));
    else if(melodySamplerReady&&melodySampler)melodySampler.triggerAttackRelease(Tone.Frequency(pitch,'midi').toNote(),duration,at,velocity);
    else getMelodySynth().triggerAttackRelease(Tone.Frequency(pitch,'midi').toNote(),duration,at,velocity);
   }));
  }
  const last=Math.max(...notes.map(n=>(Number(n.startBeat)||0)+(Number(n.durationBeats)||.25)));
  schedulePreviewEvent(token,Math.max(500,(last+.5)*beatSeconds*1000),()=>{
   if(token===previewGeneration)setStatus('ok',TRACKS[track].label+'個別試聴が終了しました');
  });
 }catch(error){setStatus('err',TRACKS[track].label+'試聴エラー: '+error.message);}
}
function setTrackEnabled(track,value){
 const control=enabledControl(track);if(control){control.checked=!!value;control.dispatchEvent(new Event('change',{bubbles:true}));}
}
function setTrackVolume(track,value){
 const target=$(TRACKS[track].volume);if(target){target.value=String(value);target.dispatchEvent(new Event('input',{bubbles:true}));}
}
function changeVariant(id){
 if(!['A','B','C'].includes(id))return;
 try{if(typeof selectDrumCandidate==='function')selectDrumCandidate(id);else APP.activeDrumVariant=id;
  TRACK_IDS.forEach(k=>selectedIndexes[k]=-1);renderTrackEditor();
 }catch(error){setStatus('err','候補の切替に失敗しました: '+error.message);}
}
function withError(fn){try{fn();}catch(error){setStatus('err',error.message);}}
function ensureDrumToggle(){
 const mix=$('mixbar');
 if(mix&&!$('drums-enabled')){
  const label=document.createElement('label');label.style.cssText='display:flex;align-items:center;gap:5px';
  label.innerHTML='<input type="checkbox" id="drums-enabled" checked> 🥁 ドラム';
  const drumVolume=$('drum-volume')?.closest('label');mix.insertBefore(label,drumVolume||mix.firstChild);
 }
}
function addUi(){
 const tabs=$('tabs'),libTab=$('tab-lib'),views=$('views'),libView=$('view-lib');if(!tabs||!libTab||!views||!libView)return;
 const tab=document.createElement('button');tab.className='tab';tab.id='tab-tracks';tab.type='button';tab.textContent='🎼 6楽器';tab.addEventListener('click',()=>switchView('tracks'));tabs.insertBefore(tab,$('tab-step')||libTab);
 const more=document.createElement('details');more.id='more-tools-menu';more.innerHTML='<summary>その他</summary><div class="more-tools-items"></div>';
 const moreItems=more.querySelector('.more-tools-items');
 ['tab-lib','tab-ai','tab-export'].forEach(id=>{const item=$(id);if(item)moreItems.appendChild(item);});
 tabs.appendChild(more);
 const view=document.createElement('div');view.className='view hidden';view.id='view-tracks';editorView=view;
 const cards=TRACK_IDS.map(track=>{
  const t=TRACKS[track],isDrums=track==='drums';
  const editor=isDrums?
   '<div class="track-drum-help"><p>既存のSTEPシーケンサーをここに常時表示します。通常のSTEP画面と同じパターンデータを編集します。</p><div id="track-editor-drum-host"></div></div>':
   '<details class="track-edit-details"><summary>音符を編集・一覧を見る</summary><div class="track-note-controls"><div class="track-note-fields">'+
   '<label>Pitch (MIDI)<input class="inp" data-field="pitch" type="number" min="'+(track==='bass'?24:0)+'" max="'+(track==='bass'?60:127)+'" value="'+t.pitch+'"></label>'+
   '<label>Start (beat)<input class="inp" data-field="start" type="number" min="0" step="0.25" value="0"></label>'+
   '<label>Duration<input class="inp" data-field="duration" type="number" min="0.0625" step="0.25" value="0.5"></label>'+
   '<label>Velocity<input class="inp" data-field="velocity" type="number" min="1" max="127" value="90"></label>'+
   (track==='guitar'?'<label>Guitar voice<select class="inp" data-field="instrument"><option value="acoustic">Acoustic</option><option value="electric">Electric</option></select></label>':'')+
   '</div><div class="track-note-actions"><button class="btn pri" type="button" data-action="add">＋ 音符を追加</button><button class="btn" type="button" data-action="update" disabled>選択音符を更新</button><button class="btn danger" type="button" data-action="delete" disabled>選択音符を削除</button><span data-note-count>0 notes</span></div>'+
   '<div class="track-note-list"><table><thead><tr><th>#</th><th>Beat</th><th>Pitch</th><th>Length</th><th>Vel</th><th>Voice</th></tr></thead><tbody data-note-rows></tbody></table></div></div></details>';
  return '<section class="track-card" data-track-card="'+track+'"><header class="track-card-head"><div class="track-card-title"><span>'+t.icon+'</span><strong>'+t.label+'</strong><small data-note-count>0 notes</small></div><div class="track-card-controls"><label><input type="checkbox" data-track-enabled checked> ON</label><label>VOL <input type="range" min="0" max="100" value="70" data-track-volume></label><button class="btn" type="button" data-action="audition">▶ 個別試聴</button><button class="btn" type="button" data-action="stop-audition">■ 停止</button></div></header>'+editor+'</section>';
 }).join('');
 view.innerHTML='<div class="track-editor-head"><div><div class="lbl">ALL SIX TRACKS · A/B/C SNAPSHOTS</div><strong>6楽器 同時編集</strong><div class="track-editor-description">6つの編集領域を常時表示。各トラックのON/OFF・音量・個別試聴・音符編集は独立しています。</div></div><div class="track-editor-head-controls"><label>候補 <select id="track-editor-variant" class="inp"><option value="A">A</option><option value="B">B</option><option value="C">C</option></select></label><button class="btn pri" id="track-editor-fullmix" type="button">▶ 6楽器を同時再生</button></div></div><div id="track-editor-grid">'+cards+'</div>';
 views.insertBefore(view,libView);
 const style=document.createElement('style');style.textContent=
 '#view-tracks{background:var(--bg);min-height:0;height:100%;overflow:auto}'+
 '#drum-advanced-tools,#audio-tools{margin:8px 10px;border:1px solid var(--bd2);border-radius:7px;background:var(--s1)}#drum-advanced-tools>summary,#audio-tools>summary{cursor:pointer;list-style:none;padding:10px 12px;font-size:11px;font-weight:700;color:var(--acc)}#drum-advanced-tools>summary::-webkit-details-marker,#audio-tools>summary::-webkit-details-marker{display:none}#drum-advanced-tools[open]>summary,#audio-tools[open]>summary{border-bottom:1px solid var(--bd2)}.drum-advanced-content,#audio-tools .audio-tools-content{display:flex;flex-direction:column}#audio-tools #audio-diagnostic-panel,#audio-tools #mixbar{border:0;border-bottom:1px solid var(--bd)}'+
 '#more-tools-menu{position:relative;margin-left:auto;align-self:center;font-size:11px}#more-tools-menu>summary{cursor:pointer;list-style:none;padding:7px 12px;border:1px solid var(--bd);border-radius:6px;color:var(--mu);font-weight:700}#more-tools-menu>summary::-webkit-details-marker{display:none}#more-tools-menu[open] .more-tools-items{position:absolute;right:0;top:calc(100% + 5px);z-index:30;display:flex;flex-direction:column;min-width:150px;padding:6px;background:var(--s1);border:1px solid var(--bd2);border-radius:7px;box-shadow:0 8px 24px #0005}#more-tools-menu .tab{width:100%;text-align:left;justify-content:flex-start}'+
 '.track-edit-details{padding:0 9px 9px}.track-edit-details>summary{cursor:pointer;list-style:none;display:inline-flex;align-items:center;gap:6px;padding:6px 9px;border:1px solid var(--bd);border-radius:5px;color:var(--acc);font-size:10px;font-weight:700}.track-edit-details>summary::-webkit-details-marker{display:none}.track-edit-details[open]>summary{margin-bottom:8px;background:var(--s2)}.track-edit-details .track-note-controls{padding:4px 0 0}.track-note-actions button:disabled{opacity:.35;cursor:not-allowed}'+
 '.track-editor-head{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:10px 12px;background:var(--s1);border-bottom:1px solid var(--bd2);flex-wrap:wrap;position:sticky;top:0;z-index:5}'+
 '.track-editor-head strong{font:700 13px Unbounded,sans-serif;color:var(--acc)}.track-editor-description{font-size:9px;color:var(--mu);margin-top:5px}'+
 '.track-editor-head-controls{display:flex;align-items:center;gap:10px;flex-wrap:wrap;font-size:10px}.track-editor-head-controls label{display:flex;align-items:center;gap:5px}'+
 '#track-editor-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;padding:10px;align-items:stretch}'+
 '.track-card{min-width:0;border:1px solid var(--bd2);border-radius:7px;background:var(--s1);display:flex;flex-direction:column;overflow:hidden;scroll-margin-top:70px}'+
 '.track-card.track-focused{border-color:var(--acc);box-shadow:0 0 0 1px var(--acc)}.track-card-head{display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;padding:9px 10px;background:var(--s2);border-bottom:1px solid var(--bd2)}'+
 '.track-card-title{display:flex;align-items:center;gap:7px}.track-card-title strong{font:700 11px Unbounded,sans-serif;color:var(--acc)}.track-card-title small{font-size:9px;color:var(--mu)}'+
 '.track-card-controls{display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:9px}.track-card-controls label{display:flex;align-items:center;gap:4px}.track-card-controls input[type=range]{width:70px}'+
 '.track-note-controls{padding:9px;display:flex;flex-direction:column;gap:8px}.track-note-fields{display:flex;gap:7px;flex-wrap:wrap}.track-note-fields label{display:flex;flex-direction:column;gap:3px;font-size:8px;color:var(--mu)}.track-note-fields input,.track-note-fields select{width:84px}'+
 '.track-note-actions{display:flex;align-items:center;gap:6px;flex-wrap:wrap}.track-note-actions [data-note-count]{font-size:9px;color:var(--mu);margin-left:auto}.track-note-list{max-height:180px;overflow:auto}.track-note-list table{border-collapse:collapse;width:100%;font-size:9px}.track-note-list th,.track-note-list td{padding:5px 7px;text-align:left;border-bottom:1px solid var(--bd)}.track-note-list th{position:sticky;top:0;background:var(--s1);color:var(--mu)}.track-note-list tbody tr{cursor:pointer}.track-note-list tbody tr.selected{background:rgba(85,239,196,.13);outline:1px solid var(--acc)}'+
 '.track-drum-help{padding:9px;display:flex;flex-direction:column;gap:6px}.track-drum-help>p{font-size:9px;color:var(--mu)}#track-editor-drum-host{display:flex;min-height:260px;flex-direction:column;overflow:auto}#track-editor-drum-host .step-grid-wrap{min-height:0}'+
 '@media(max-width:850px){#track-editor-grid{grid-template-columns:1fr}}@media(max-width:520px){.track-editor-head{align-items:flex-start}.track-card-head{align-items:flex-start}.track-card-controls{gap:5px}.track-note-fields input,.track-note-fields select{width:76px}.track-note-list th,.track-note-list td{padding:5px 3px;font-size:8px}}';
 document.head.appendChild(style);
 stepView=$('view-step');
  const advanced=document.createElement('details');advanced.id='drum-advanced-tools';
  advanced.innerHTML='<summary>リズム・曲展開の詳細設定</summary><div class="drum-advanced-content"></div>';
  const advancedContent=advanced.querySelector('.drum-advanced-content');
  ['variationbar','arrangementbar','drum-idea-panel','drum-candidate-panel'].forEach(id=>{const panel=$(id);if(panel)advancedContent.appendChild(panel);});
  stepView.insertBefore(advanced,stepView.firstChild);
  const audioTools=document.createElement('details');audioTools.id='audio-tools';
  audioTools.innerHTML='<summary>音響・ミックス設定／診断</summary><div class="audio-tools-content"></div>';
  const audioContent=audioTools.querySelector('.audio-tools-content');
  ['audio-diagnostic-panel','mixbar'].forEach(id=>{const panel=$(id);if(panel)audioContent.appendChild(panel);});
  stepView.insertBefore(audioTools,stepView.firstChild);
  stepTopbar=stepView?.querySelector('.step-topbar');stepGrid=$('step-grid-wrap');drumHost=$('track-editor-drum-host');
 ensureDrumToggle();
 $('track-editor-fullmix').addEventListener('click',()=>togglePlay());
 view.addEventListener('click',e=>{
  const action=e.target.closest('[data-action]');
  if(action){const c=action.closest('[data-track-card]'),track=c?.dataset.trackCard;if(!track)return;
   if(action.dataset.action==='audition')audition(track);
   else if(action.dataset.action==='stop-audition'){stopPreview();setStatus('ok','個別試聴を停止しました');}
   else if(action.dataset.action==='add')withError(()=>addNote(track));
   else if(action.dataset.action==='update')withError(()=>updateNote(track));
   else if(action.dataset.action==='delete')withError(()=>deleteNote(track));
   return;
  }
  const drumCell=e.target.closest('#track-editor-drum-host .sc');
  if(drumCell){persistTrack('drums');selectTrack('drums');return;}
  const row=e.target.closest('tr[data-note-index]');if(row){const c=row.closest('[data-track-card]');if(c)selectNote(c.dataset.trackCard,Number(row.dataset.noteIndex));}
  const c=e.target.closest('[data-track-card]');if(c)selectTrack(c.dataset.trackCard);
 });
 view.addEventListener('contextmenu',e=>{
  if(e.target.closest('#track-editor-drum-host .sc'))persistTrack('drums');
 });
 view.addEventListener('change',e=>{
  if(e.target.matches('[data-track-enabled]')){const c=e.target.closest('[data-track-card]');if(c)setTrackEnabled(c.dataset.trackCard,e.target.checked);}
  if(e.target.id==='track-editor-variant')changeVariant(e.target.value);
 });
 view.addEventListener('input',e=>{
  if(e.target.matches('[data-track-volume]')){const c=e.target.closest('[data-track-card]');if(c)setTrackVolume(c.dataset.trackCard,e.target.value);}
 });
 TRACK_IDS.forEach(track=>{
  const enabled=enabledControl(track),volume=$(TRACKS[track].volume);
  if(enabled)enabled.addEventListener('change',()=>{const el=card(track)?.querySelector('[data-track-enabled]');if(el)el.checked=enabled.checked;});
  if(volume)volume.addEventListener('input',()=>{const el=card(track)?.querySelector('[data-track-volume]');if(el)el.value=volume.value;});
 });
 const oldSwitch=window.switchView;window.switchView=function(viewName){
  if(viewName!=='tracks')restoreStepGrid();
  oldSwitch(viewName);
  if(viewName==='tracks'){mountStepGrid();renderTrackEditor();}
 };
 const oldBuild=window.buildExportData;window.buildExportData=function(){
  const data=oldBuild(),snapshot=activeSnapshot();
  data.melody={...(data.melody||{}),notes:cloneRhythmData(snapshot.tracks?.melody?.notes||[])};
  data.arrangements=cloneRhythmData(APP.arrangements||{});data.activeArrangement=variant();
  return data;
 };
 restoreStepGrid();renderTrackEditor();
  window.switchView('tracks');
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',addUi,{once:true});else addUi();
window.MusicSuiteTrackEditor={
 selectTrack,render:renderTrackEditor,audition,stopPreview,
 getState:()=>({focusedTrack,variant:variant(),visibleTracks:TRACK_IDS.slice(),counts:Object.fromEntries(TRACK_IDS.map(k=>[k,notesFor(k).length]))})
};
})();