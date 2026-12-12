(function(root){
'use strict';
const PROGRESSIONS={C:['C','G','Am','F'],G:['G','D','Em','C'],D:['D','A','Bm','G'],Am:['Am','F','C','G']};
const CHORD_TONES={
 C:[60,64,67,72],G:[59,62,67,71],Am:[57,60,64,69],F:[57,60,65,69],
 D:[62,66,69,74],A:[61,64,69,73],Em:[59,62,67,71],Bm:[59,62,66,71]
};
function generate(options={}){
 const bars=Math.max(1,Math.min(32,Math.floor(Number(options.bars)||8)));
 const timeSig=Math.max(1,Math.min(16,Math.floor(Number(options.timeSig)||4)));
 const key=PROGRESSIONS[options.key]?options.key:'C';
 const progression=PROGRESSIONS[key],limit=bars*timeSig;
 const chords=[],melody=[];
 for(let bar=0;bar<bars;bar++){
  const chord=progression[bar%progression.length],startBeat=bar*timeSig;
  chords.push({id:'standalone-chord-'+(bar+1),bar:bar+1,startBeat,beats:timeSig,chord,degree:bar%4+1,quality:chord.includes('m')?'minor':'major',section:bar<2?'intro':bar>=bars-2?'outro':'verse',role:'harmony',energy:.62});
  const tones=CHORD_TONES[chord]||CHORD_TONES.C;
  const rhythm=timeSig>=4?[0,.75,2,3]:[0,Math.max(.5,timeSig/2)];
  const indexes=[0,2,1,3];
  rhythm.forEach((offset,i)=>{
   const at=startBeat+offset;if(at>=limit)return;
   const pitch=tones[indexes[i%indexes.length]]+(bar%4===2?0:0);
   melody.push({
    id:'standalone-melody-'+(bar+1)+'-'+(i+1),pitch,note:pitch,startBeat:at,
    durationBeats:Math.min(i===2?.72:.48,limit-at),length:Math.min(i===2?.72:.48,limit-at),
    vel:[.76,.58,.68,.54][i%4]*127,velocity:[.76,.58,.68,.54][i%4],
    role:bar>=Math.max(0,bars-2)?'outro':'verse',section:bar>=Math.max(0,bars-2)?'Outro':'Verse',
    articulation:'legato',dynamicMark:i===0?'mf':'mp'
   });
  });
 }
 const structure=[
  {id:'intro',role:'intro',startBar:1,endBar:Math.max(1,Math.floor(bars*.0)+1)},
  {id:'verse',role:'verse',startBar:Math.min(2,bars),endBar:Math.max(2,Math.floor(bars*.5))},
  {id:'chorus',role:'chorus',startBar:Math.min(bars,Math.floor(bars*.5)+1),endBar:Math.max(1,Math.floor(bars*.75))},
  {id:'outro',role:'outro',startBar:Math.max(1,bars-1),endBar:bars}
 ].filter((part,index,array)=>part.startBar<=part.endBar&&array.findIndex(x=>x.id===part.id)===index);
 return {
  source:'beat-lab-standalone',name:'Untitled Beat',bars,timeSig,key,mode:'major',
  chords:chords.map(item=>({...item})),
  melody:{notes:melody.map(note=>({...note}))},
  generatedMusic:{bars,timeSig,key,mode:'major',chords:chords.map(item=>({...item})),melody:melody.map(note=>({...note})),structure,chordSections:[]}
 };
}
root.MusicSuiteStandaloneArrangementGenerator={generate};
})(globalThis);
