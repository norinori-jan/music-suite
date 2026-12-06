/* BEAT//LAB six-instrument track editor. Uses canonical A/B/C snapshots and the existing STEP sequencer. */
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
let selected='melody',selectedIndex=-1,previewGeneration=0,stepTopbar=null,stepGrid=null,stepView=null,drumHost=null;
const $=id=>document.getElementById(id);
const variant=()=>['A','B','C'].includes(APP.activeDrumVariant)?APP.activeDrumVariant:'A';
const clamp=(n,min,max)=>Math.max(min,Math.min(max,n));
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function ensureSnapshot(){
 if(typeof ensureArrangementTrackSnapshots==='function')ensureArrangementTrackSnapshots(false);
 const id=variant();
 if(!APP.arrangements||typeof APP.arrangements!=='object')APP.arrangements={};
 if(!APP.arrangements[id]&&typeof captureArrangementTrackSnapshot==='function')captureArrangementTrackSnapshot(id,APP.sections,true);
 return APP.arrangements[id]||null;
}
function notesFor(track=selected){
 if(track==='drums')return typeof arrangementDrumNotesFromSections==='function'?arrangementDrumNotesFromSections(APP.sections,window.__compositionBaseProject||{}):[];
 const notes=ensureSnapshot()?.tracks?.[track]?.notes;
 return Array.isArray(notes)?notes:[];
}
function enabledControl(track=selected){return $(TRACKS[track].enabled);}
function setEnabled(track,value){const control=enabledControl(track);if(control){control.checked=!!value;control.dispatchEvent(new Event('change',{bubbles:true}));}}
function activeSnapshot(){const snapshot=ensureSnapshot();if(!snapshot.tracks)snapshot.tracks={};return snapshot;}
function persistTrack(track=selected){
 if(track!=='drums'){
  const snapshot=activeSnapshot();snapshot.tracks[track]=snapshot.tracks[track]||{notes:[]};snapshot.tracks[track].notes=notesFor(track).slice();
 }else{
  const section=APP.sections?.find(x=>x.id===APP.activeSectionId);if(section)section.pattern=cloneRhythmData(APP.pattern);
  if(APP.drumVariants?.[variant()])APP.drumVariants[variant()].sections=cloneRhythmData(APP.sections||[]);
  if(typeof syncActiveArrangementTrackSnapshot==='function')syncActiveArrangementTrackSnapshot();
 }
 try{const data=buildExportData();if(typeof msRegister==='function')msRegister(data);}catch(error){console.warn('[track-editor] project sync deferred',error);}
 renderTrackEditor();
}
function setField(id,value){const el=$(id);if(el)el.value=String(value??'');}
function readForm(){
 const pitch=Number($('track-note-pitch')?.value),startBeat=Number($('track-note-start')?.value),durationBeats=Number($('track-note-duration')?.value),vel=Number($('track-note-velocity')?.value),end=APP.bars*APP.timeSig;
 if(!Number.isInteger(pitch)||pitch<0||pitch>127)throw new Error('音程はMIDI 0〜127で入力してください');
 if(!Number.isFinite(startBeat)||startBeat<0||startBeat>=end)throw new Error('開始位置が曲の範囲外です');
 if(!Number.isFinite(durationBeats)||durationBeats<=0||startBeat+durationBeats>end+1e-6)throw new Error('音符の長さが曲の範囲外です');
 if(!Number.isInteger(vel)||vel<1||vel>127)throw new Error('ベロシティは1〜127で入力してください');
 return {pitch,startBeat,durationBeats,vel};
}
function selectNote(index){
 const notes=notesFor();if(!Number.isInteger(index)||index<0||index>=notes.length)return;
 selectedIndex=index;const n=notes[index];
 setField('track-note-pitch',Number(n.pitch)||TRACKS[selected].pitch);setField('track-note-start',Number(n.startBeat)||0);
 setField('track-note-duration',Number(n.durationBeats)||.5);setField('track-note-velocity',Number(n.vel)||90);
 if($('track-note-instrument'))$('track-note-instrument').value=n.instrument||'acoustic';
 renderNoteRows();
}
function renderNoteRows(){
 const body=$('track-note-rows');if(!body)return;
 const notes=notesFor().map((note,index)=>({note,index})).sort((a,b)=>(Number(a.note.startBeat)||0)-(Number(b.note.startBeat)||0)||a.index-b.index);
 body.innerHTML=notes.map(({note,index})=>'<tr data-note-index="'+index+'" class="'+(index===selectedIndex?'selected':'')+'"><td>'+(index+1)+'</td><td>'+esc(Number(note.startBeat).toFixed(3))+'</td><td>'+esc(note.pitch??'—')+'</td><td>'+esc(Number(note.durationBeats||0).toFixed(3))+'</td><td>'+esc(note.vel??90)+'</td><td>'+esc(note.instrument||note.articulation||'')+'</td></tr>').join('');
 const count=$('track-note-count');if(count)count.textContent=notes.length+' notes';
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
 if(!TRACKS[track])return;if(selected!==track)selectedIndex=-1;selected=track;
 const isDrums=track==='drums';if(isDrums)mountStepGrid();else restoreStepGrid();
 const controls=$('track-note-controls'),list=$('track-note-list'),help=$('track-drum-help');
 if(controls)controls.style.display=isDrums?'none':'';if(list)list.style.display=isDrums?'none':'';if(help)help.style.display=isDrums?'block':'none';
 if(!isDrums&&selectedIndex<0){setField('track-note-pitch',TRACKS[track].pitch);setField('track-note-start',0);setField('track-note-duration',.5);setField('track-note-velocity',90);}
 const label=$('track-editor-title');if(label)label.textContent=TRACKS[track].icon+' '+TRACKS[track].label;
 const en=enabledControl(track);if($('track-editor-enabled'))$('track-editor-enabled').checked=en?en.checked:true;
 const vol=$(TRACKS[track].volume);if($('track-editor-volume'))$('track-editor-volume').value=vol?.value??70;
 const desc=$('track-editor-description');if(desc)desc.textContent=isDrums?'既存STEPシーケンサーを使用します。編集内容は選択中のA/B/C候補に反映されます。':'選択中のA/B/C候補の音符を直接編集します。同じ開始位置に複数音を置くと和音になります。';
 document.querySelectorAll('.track-select-btn').forEach(b=>b.classList.toggle('active',b.dataset.track===track));
 renderNoteRows();
}
function renderTrackEditor(){
 if(!$('view-tracks'))return;const v=$('track-editor-variant');if(v&&v.value!==variant())v.value=variant();selectTrack(selected);renderNoteRows();
}
function addNote(){
 if(selected==='drums')return;const notes=notesFor().slice(),end=APP.bars*APP.timeSig;
 const start=clamp(Number($('track-note-start')?.value)||0,0,Math.max(0,end-.25));
 const pitch=Number($('track-note-pitch')?.value)||TRACKS[selected].pitch;
 const durationBeats=Math.max(.0625,Number($('track-note-duration')?.value)||.5);
 const vel=clamp(Number($('track-note-velocity')?.value)||90,1,127);
 if(!Number.isInteger(pitch)||pitch<0||pitch>127||start+durationBeats>end)throw new Error('音符の位置・音程・長さを確認してください');
 const note={id:'track-note-'+Date.now()+'-'+notes.length,pitch,startBeat:start,durationBeats,vel};
 if(selected==='guitar')note.instrument=$('track-note-instrument')?.value||'acoustic';
 notes.push(note);activeSnapshot().tracks[selected]={...(activeSnapshot().tracks[selected]||{}),notes};selectedIndex=notes.length-1;
 setField('track-note-pitch',note.pitch);setField('track-note-start',note.startBeat);setField('track-note-duration',note.durationBeats);setField('track-note-velocity',note.vel);
 persistTrack(selected);selectNote(selectedIndex);
}
function updateNote(){
 if(selected==='drums'||selectedIndex<0)throw new Error('先に編集する音符を選択してください');
 const values=readForm(),notes=notesFor().slice(),old=notes[selectedIndex];if(!old)throw new Error('選択した音符が見つかりません');
 notes[selectedIndex]={...old,...values};if(selected==='guitar')notes[selectedIndex].instrument=$('track-note-instrument')?.value||old.instrument||'acoustic';
 activeSnapshot().tracks[selected]={...(activeSnapshot().tracks[selected]||{}),notes};persistTrack(selected);
}
function deleteNote(){
 if(selected==='drums'||selectedIndex<0)throw new Error('先に削除する音符を選択してください');
 const notes=notesFor().slice();if(!notes[selectedIndex])return;notes.splice(selectedIndex,1);
 activeSnapshot().tracks[selected]={...(activeSnapshot().tracks[selected]||{}),notes};selectedIndex=-1;persistTrack(selected);
}
function groupChordNotes(notes){
 const map=new Map();notes.forEach(n=>{const key=[Number(n.startBeat),Number(n.durationBeats)].join('|'),item=map.get(key)||{startBeat:Number(n.startBeat),durationBeats:Number(n.durationBeats),pitches:[],velocity:0,instrument:n.instrument||'acoustic'};
 item.pitches.push(Number(n.pitch));item.velocity=Math.max(item.velocity,(Number(n.vel)||90)/127);map.set(key,item);});
 return [...map.values()].sort((a,b)=>a.startBeat-b.startBeat);
}
async function audition(){
 const track=selected,token=++previewGeneration;try{await Tone.start();}catch(error){setStatus('err','音声を開始できません: '+error.message);return;}
 const bpm=PROJ_BPM(),beatSeconds=60/bpm,firstAt=Tone.now()+.08,notes=notesFor(track);
 if(!notes.length){setStatus('err',TRACKS[track].label+'に試聴できる音符がありません');return;}
 setStatus('gen',TRACKS[track].label+'を個別試聴中…');
 try{
  if(track==='drums')notes.forEach(n=>playHit(Number(n.pitch),clamp((Number(n.vel)||90)/127,.08,1),firstAt+Number(n.startBeat)*beatSeconds,false));
  else if(track==='piano'||track==='guitar')groupChordNotes(notes).forEach(event=>{const at=firstAt+event.startBeat*beatSeconds;if(track==='piano')playPianoEvent({...event,durationSeconds:Math.max(.08,event.durationBeats*beatSeconds),velocity:Math.max(.05,event.velocity)},at);else playGuitarEvent({...event,velocity:Math.max(.05,event.velocity)},at,bpm);});
  else notes.forEach(n=>{
   const pitch=Number(n.pitch);if(!Number.isInteger(pitch))return;const at=firstAt+Number(n.startBeat)*beatSeconds,duration=Math.max(.06,Number(n.durationBeats||.5)*beatSeconds),velocity=clamp((Number(n.vel)||90)/127,.035,1);
   if(track==='bass')playBassNote({pitch,velocity},duration,at,null,variant());
   else if(track==='strings')getStringsSynth().triggerAttackRelease(Tone.Frequency(pitch,'midi').toNote(),duration,at,Math.min(.72,velocity));
   else if(melodySamplerReady&&melodySampler)melodySampler.triggerAttackRelease(Tone.Frequency(pitch,'midi').toNote(),duration,at,velocity);
   else getMelodySynth().triggerAttackRelease(Tone.Frequency(pitch,'midi').toNote(),duration,at,velocity);
  });
  const last=Math.max(...notes.map(n=>(Number(n.startBeat)||0)+(Number(n.durationBeats)||.25)));
  setTimeout(()=>{if(token===previewGeneration)setStatus('ok',TRACKS[track].label+'個別試聴が終了しました');},Math.max(500,(last+.5)*beatSeconds*1000));
 }catch(error){setStatus('err',TRACKS[track].label+'試聴エラー: '+error.message);}
}
function setVolume(value){const target=$(TRACKS[selected].volume);if(target){target.value=String(value);target.dispatchEvent(new Event('input',{bubbles:true}));}}
function changeVariant(id){
 if(!['A','B','C'].includes(id))return;
 try{if(typeof selectDrumCandidate==='function')selectDrumCandidate(id);else APP.activeDrumVariant=id;selectedIndex=-1;renderTrackEditor();}
 catch(error){setStatus('err','候補の切替に失敗しました: '+error.message);}
}
function withError(fn){try{fn();}catch(error){setStatus('err',error.message);}}
function addUi(){
 const tabs=$('tabs'),libTab=$('tab-lib'),views=$('views'),libView=$('view-lib');if(!tabs||!libTab||!views||!libView)return;
 const tab=document.createElement('button');tab.className='tab';tab.id='tab-tracks';tab.type='button';tab.textContent='🎼 TRACKS';tab.addEventListener('click',()=>switchView('tracks'));tabs.insertBefore(tab,libTab);
 const view=document.createElement('div');view.className='view hidden';view.id='view-tracks';
 const trackButtons=Object.entries(TRACKS).map(([id,t])=>'<button type="button" class="track-select-btn" data-track="'+id+'">'+t.icon+' '+t.label+'</button>').join('');
 view.innerHTML=
 '<div class="track-editor-head"><div><div class="lbl">SIX INSTRUMENTS · A/B/C</div><strong id="track-editor-title">🎤 Melody</strong><div id="track-editor-description"></div></div>'+
 '<div class="track-editor-head-controls"><label>候補 <select id="track-editor-variant" class="inp"><option value="A">A</option><option value="B">B</option><option value="C">C</option></select></label>'+
 '<label><input type="checkbox" id="track-editor-enabled" checked> ON</label><label>音量 <input id="track-editor-volume" type="range" min="0" max="100" value="70"></label>'+
 '<button class="btn" id="track-editor-audition" type="button">▶ 個別試聴</button><button class="btn pri" id="track-editor-fullmix" type="button">▶ 全体再生</button></div></div>'+
 '<div class="track-editor-body"><aside class="track-editor-sidebar">'+trackButtons+'</aside><section class="track-editor-main">'+
 '<div id="track-note-controls" class="track-note-controls"><div class="track-note-fields">'+
 '<label>Pitch (MIDI)<input class="inp" id="track-note-pitch" type="number" min="0" max="127" value="60"></label>'+
 '<label>Start (beat)<input class="inp" id="track-note-start" type="number" min="0" step="0.25" value="0"></label>'+
 '<label>Duration<input class="inp" id="track-note-duration" type="number" min="0.0625" step="0.25" value="0.5"></label>'+
 '<label>Velocity<input class="inp" id="track-note-velocity" type="number" min="1" max="127" value="90"></label>'+
 '<label id="track-instrument-field">Guitar voice<select class="inp" id="track-note-instrument"><option value="acoustic">Acoustic</option><option value="electric">Electric</option></select></label></div>'+
 '<div class="track-note-actions"><button class="btn" id="track-note-add" type="button">＋ 音符を追加</button><button class="btn pri" id="track-note-update" type="button">選択音符を更新</button><button class="btn danger" id="track-note-delete" type="button">選択音符を削除</button><span id="track-note-count"></span></div></div>'+
 '<div id="track-note-list" class="track-note-list"><table><thead><tr><th>#</th><th>Beat</th><th>Pitch</th><th>Length</th><th>Vel</th><th>Voice</th></tr></thead><tbody id="track-note-rows"></tbody></table></div>'+
 '<div id="track-drum-help" class="track-drum-help" style="display:none"><strong>Drums — 既存STEPシーケンサー</strong><p>下のグリッドは通常のSTEP画面と同じ編集データを使います。編集内容は選択中のA/B/C候補とJSON保存に反映されます。</p><div id="track-editor-drum-host"></div></div>'+
 '</section></div>';
 views.insertBefore(view,libView);
 const style=document.createElement('style');style.textContent=
 '#view-tracks{background:var(--bg);min-height:0}.track-editor-head{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:10px 12px;background:var(--s1);border-bottom:1px solid var(--bd2);flex-wrap:wrap}'+
 '.track-editor-head strong{font:700 13px Unbounded,sans-serif;color:var(--acc)}#track-editor-description{font-size:9px;color:var(--mu);margin-top:5px;max-width:540px}'+
 '.track-editor-head-controls{display:flex;align-items:center;gap:10px;flex-wrap:wrap;font-size:9px}.track-editor-head-controls label{display:flex;align-items:center;gap:5px}#track-editor-volume{width:85px}'+
 '.track-editor-body{display:flex;flex:1;min-height:0;overflow:hidden}.track-editor-sidebar{width:132px;flex:0 0 132px;padding:8px;background:var(--s1);border-right:1px solid var(--bd2);display:flex;flex-direction:column;gap:5px}'+
 '.track-select-btn{padding:10px 8px;text-align:left;background:var(--s2);border:1px solid var(--bd2);border-radius:4px;color:var(--tx);font:10px "Space Mono",monospace;cursor:pointer}.track-select-btn.active{border-color:var(--acc);background:rgba(85,239,196,.1);color:var(--acc)}'+
 '.track-editor-main{display:flex;flex:1;min-width:0;min-height:0;flex-direction:column;overflow:hidden}.track-note-controls{padding:12px;border-bottom:1px solid var(--bd2);background:var(--s1)}'+
 '.track-note-fields{display:flex;gap:8px;flex-wrap:wrap}.track-note-fields label{display:flex;flex-direction:column;gap:4px;font-size:8px;color:var(--mu)}.track-note-fields input,.track-note-fields select{width:105px}'+
 '.track-note-actions{display:flex;align-items:center;gap:7px;flex-wrap:wrap;margin-top:10px}#track-note-count{font-size:9px;color:var(--mu);margin-left:auto}'+
 '.track-note-list{flex:1;overflow:auto;padding:8px 12px}.track-note-list table{border-collapse:collapse;width:100%;font-size:10px}.track-note-list th,.track-note-list td{padding:7px 9px;text-align:left;border-bottom:1px solid var(--bd)}'+
 '.track-note-list th{position:sticky;top:0;background:var(--s1);color:var(--mu)}.track-note-list tbody tr{cursor:pointer}.track-note-list tbody tr.selected{background:rgba(85,239,196,.13);outline:1px solid var(--acc)}'+
 '.track-drum-help{display:flex;flex:1;min-height:0;flex-direction:column;overflow:hidden;padding:10px}.track-drum-help>strong{font:700 11px Unbounded,sans-serif;color:var(--acc)}.track-drum-help>p{font-size:9px;color:var(--mu);padding:6px 0}'+
 '#track-editor-drum-host{display:flex;flex:1;min-height:0;flex-direction:column;overflow:hidden}#track-editor-drum-host .step-grid-wrap{min-height:0}'+
 '@media(max-width:700px){.track-editor-head{align-items:flex-start}.track-editor-head-controls{gap:6px}.track-editor-sidebar{width:92px;flex-basis:92px;padding:5px}.track-select-btn{font-size:8px;padding:9px 5px}.track-note-fields input,.track-note-fields select{width:85px}.track-note-list th,.track-note-list td{padding:6px 4px;font-size:8px}}';
 document.head.appendChild(style);
 stepView=$('view-step');stepTopbar=stepView?.querySelector('.step-topbar');stepGrid=$('step-grid-wrap');drumHost=$('track-editor-drum-host');
 $('track-editor-variant').addEventListener('change',e=>changeVariant(e.target.value));
 $('track-editor-enabled').addEventListener('change',e=>setEnabled(selected,e.target.checked));
 $('track-editor-volume').addEventListener('input',e=>setVolume(e.target.value));
 $('track-editor-audition').addEventListener('click',audition);
 $('track-editor-fullmix').addEventListener('click',()=>togglePlay());
 $('track-note-add').addEventListener('click',()=>withError(addNote));
 $('track-note-update').addEventListener('click',()=>withError(updateNote));
 $('track-note-delete').addEventListener('click',()=>withError(deleteNote));
 $('track-note-rows').addEventListener('click',e=>{const row=e.target.closest('tr[data-note-index]');if(row)selectNote(Number(row.dataset.noteIndex));});
 view.querySelectorAll('[data-track]').forEach(button=>button.addEventListener('click',()=>selectTrack(button.dataset.track)));
 const mix=$('mixbar');
 if(mix&&!$('drums-enabled')){const label=document.createElement('label');label.style.cssText='display:flex;align-items:center;gap:5px';label.innerHTML='<input type="checkbox" id="drums-enabled" checked> 🥁 ドラム';const drumVolume=$('drum-volume')?.closest('label');mix.insertBefore(label,drumVolume||mix.firstChild);}
 Object.values(TRACKS).forEach(track=>{const enabled=$(track.enabled);if(enabled)enabled.addEventListener('change',()=>{if(selected===Object.keys(TRACKS).find(k=>TRACKS[k]===track)&&$('track-editor-enabled'))$('track-editor-enabled').checked=enabled.checked;});});
 const oldSwitch=window.switchView;window.switchView=function(viewName){if(viewName!=='tracks')restoreStepGrid();oldSwitch(viewName);if(viewName==='tracks')renderTrackEditor();};
 const oldBuild=window.buildExportData;window.buildExportData=function(){const data=oldBuild(),snapshot=activeSnapshot();data.melody={...(data.melody||{}),notes:cloneRhythmData(snapshot.tracks?.melody?.notes||[])};data.arrangements=cloneRhythmData(APP.arrangements||{});data.activeArrangement=variant();return data;};
 renderTrackEditor();
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',addUi,{once:true});else addUi();
window.MusicSuiteTrackEditor={selectTrack,render:renderTrackEditor,audition,getState:()=>({track:selected,variant:variant(),counts:Object.fromEntries(Object.keys(TRACKS).map(k=>[k,notesFor(k).length]))})};
})();