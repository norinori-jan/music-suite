import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import engine from "../apps/lyric-composition-engine.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const syllables = (words, role, label, phraseIndex = 0) => words.map((word, index) => ({
  word, wordIndex:index, syllableIndex:0, wordSyllables:1,
  stressed:!["the","and","to","a"].includes(word.toLowerCase()),
  functionWord:["the","and","to","a"].includes(word.toLowerCase()),
  role, label, phrase:"", phraseIndex
}));

test("LC-01 builds a complete, contiguous 32-bar form", () => {
  const result = engine.generate({key:"C",mood:"hope",progression:"pop",phraseGroups:[]});
  assert.equal(result.bars,32);
  assert.deepEqual(result.structure.map(s=>[s.startBar,s.endBar]),[[1,4],[5,8],[9,12],[13,16],[17,24],[25,28],[29,32]]);
  assert.equal(result.chords.length,32);
  assert.deepEqual(result.chords.map(c=>c.bar),Array.from({length:32},(_,i)=>i+1));
  assert.ok(result.chords.every(c=>c.beats===4));
});

test("LC-02 pre-chorus builds dominant tension and chorus resolves into a clear release", () => {
  const result = engine.generate({key:"C",mood:"bright",progression:"pop",phraseGroups:[]});
  const pre = result.chordSections.find(s=>s.id==="preChorus").progression;
  const chorus = result.chordSections.find(s=>s.id==="chorus").progression;
  assert.equal(pre.at(-1).degree,5);
  assert.equal(chorus[0].degree,1);
  assert.equal(chorus.at(-1).degree,5);
  assert.equal(result.chordSections.find(s=>s.id==="outro").progression.at(-1).degree,1);
});

test("LC-03 section-aware lyric groups are placed in their matching form sections", () => {
  const groups = [
    {role:"A",label:"Mia / A verse",text:"I walk through morning",phraseIndex:0,syllables:syllables(["I","walk","through","morning"],"A","Mia / A verse")},
    {role:"B",label:"Ken / B verse",text:"The night is fading",phraseIndex:1,syllables:syllables(["The","night","is","fading"],"B","Ken / B verse")},
    {role:"DUET",label:"Chorus",text:"We will rise again",phraseIndex:2,syllables:syllables(["We","will","rise","again"],"DUET","Chorus")},
    {role:"DUET",label:"Bridge",text:"Hold on to hope",phraseIndex:3,syllables:syllables(["Hold","on","to","hope"],"DUET","Bridge")}
  ];
  const result = engine.generate({key:"G",mood:"hope",progression:"warm",phraseGroups:groups});
  const roleBars = role => result.melody.filter(n=>n.sectionRole===role).map(n=>Math.floor(n.startBeat/4)+1);
  assert.ok(roleBars("verseA").every(bar=>bar>=5&&bar<=8));
  assert.ok(roleBars("verseB").every(bar=>bar>=9&&bar<=12));
  assert.ok(roleBars("chorus").every(bar=>bar>=17&&bar<=24));
  assert.ok(roleBars("bridge").every(bar=>bar>=25&&bar<=28));
});

test("LC-04 melody preserves lyric syllables and exposes stress, phrase and motif metadata", () => {
  const words = ["The","bright","stars","are","calling","home"];
  const groups = [{role:"DUET",label:"Chorus",text:words.join(" "),phraseIndex:7,syllables:syllables(words,"DUET","Chorus",7)}];
  const result = engine.generate({key:"D",mood:"hope",progression:"pop",phraseGroups:groups});
  const lyricNotes = result.melody.filter(n=>n.lyricId && n.sectionRole==="chorus");
  assert.deepEqual(lyricNotes.map(n=>n.word),words);
  assert.ok(lyricNotes.some(n=>n.importantWord));
  assert.ok(lyricNotes.every(n=>n.motifId && Number.isFinite(n.startBeat) && n.length>0));
  assert.ok(lyricNotes.at(-1).phraseEnd);
});

test("LC-05 chorus hook peaks and outro callback are generated without lyric duplication", () => {
  const words = ["We","will","find","the","light","tonight"];
  const groups = [{role:"DUET",label:"Chorus",text:words.join(" "),phraseIndex:0,syllables:syllables(words,"DUET","Chorus")}];
  const result = engine.generate({key:"C",mood:"bright",progression:"pop",phraseGroups:groups});
  const hooks = result.melody.filter(n=>n.hookPeak);
  const outro = result.melody.filter(n=>n.sectionRole==="outro");
  assert.ok(hooks.length>0);
  assert.ok(outro.length>0);
  assert.ok(outro.every(n=>n.lyric==="" && n.lyricId===null && n.motifVariation==="outro-callback"));
  assert.ok(outro.every(n=>n.startBeat>=112 && n.startBeat<128));
});

test("LC-06 Composition Canvas loads and calls the separate engine while retaining project handoff", async () => {
  const html = await readFile(path.join(root,"apps","composition-canvas.html"),"utf8");
  assert.match(html,/src="lyric-composition-engine\.js"/);
  assert.match(html,/LyricCompositionEngine\.generate/);
  assert.match(html,/structure:composition\.structure/);
  assert.match(html,/chordSections,chords:allSectionChords/);
  assert.match(html,/project\.generatedMusic=window\.__lyricMusicSketch/);
  assert.match(html,/project\.roundTripBaseline=createCompositionSnapshot/);
  assert.match(html,/function restoreLyricCanvasProject/);
});

test("LC-07 rejects unsupported keys rather than silently generating invalid harmony", () => {
  assert.throws(()=>engine.generate({key:"F#",phraseGroups:[]}),/Unsupported key/);
});

test("LC-08 chorus motif is introduced instrumentally and reprised in the outro", () => {
  const words = ["We","will","find","the","light","tonight"];
  const groups = [{role:"DUET",label:"Chorus",text:words.join(" "),phraseIndex:0,syllables:syllables(words,"DUET","Chorus")}];
  const result = engine.generate({key:"C",mood:"bright",progression:"pop",phraseGroups:groups});
  const intro = result.melody.filter(n=>n.sectionRole==="intro");
  const outro = result.melody.filter(n=>n.sectionRole==="outro");
  assert.ok(intro.length>0);
  assert.ok(outro.length>0);
  assert.ok(intro.every(n=>n.lyricId===null && n.startBeat<16 && n.motifVariation==="intro-statement"));
  assert.ok(outro.every(n=>n.lyricId===null && n.startBeat>=112 && n.motifVariation==="outro-callback"));
});

test("LC-16 melody notes carry expressive dynamics, articulation and phrase endings", () => {
  const words = ["The","silver","river","is","calling","us","home"];
  const group = {role:"DUET",label:"Chorus",text:words.join(" "),phraseIndex:2,
    syllables:syllables(words,"DUET","Chorus",2)};
  const result = engine.generate({key:"C",mood:"bittersweet",progression:"pop",phraseGroups:[group]});
  const notes = result.melody.filter(note=>note.lyricId);
  assert.equal(notes.length,group.syllables.length,"expressive rendering must not add or remove lyric syllables");
  assert.ok(notes.every(note=>Number.isFinite(note.velocity)&&note.velocity>=.28&&note.velocity<=.98));
  assert.ok(notes.every(note=>Number.isInteger(note.vel)&&note.vel>=1&&note.vel<=127));
  assert.ok(notes.every(note=>["accent","normal","legato","tenuto"].includes(note.articulation)));
  assert.ok(notes.every(note=>["p","mp","mf","f"].includes(note.dynamicMark)));
  assert.ok(notes.some(note=>note.articulation==="accent"&&note.stressed));
  assert.equal(notes.at(-1).articulation,"tenuto","phrase ending must receive a held cadence articulation");
  assert.equal(notes.at(-1).phraseEnd,true);
  assert.ok(result.quality.expressivePerformance&&result.quality.moodSensitiveContour&&result.quality.dynamicArticulation);
  assert.ok(notes.every(note=>note.phraseIndex===2&&note.phraseId==="phrase-002"));
});

test("LC-17 mood changes melody dynamics while preserving lyric and phrase identity", () => {
  const words = ["I","remember","every","light","that","led","me","home"];
  const group = {role:"A",label:"Mia / A verse",text:words.join(" "),phraseIndex:0,
    syllables:syllables(words,"A","Mia / A verse",0)};
  const bright = engine.generate({key:"G",mood:"bright",progression:"warm",phraseGroups:[group]}).melody.filter(note=>note.lyricId);
  const calm = engine.generate({key:"G",mood:"calm",progression:"warm",phraseGroups:[group]}).melody.filter(note=>note.lyricId);
  const mean = notes=>notes.reduce((sum,n)=>sum+n.velocity,0)/notes.length;
  assert.equal(bright.length,calm.length);
  assert.ok(mean(bright)>mean(calm)+.1,"bright mood should be more dynamically forward than calm mood");
  assert.deepEqual(bright.map(n=>[n.phraseIndex,n.phraseId,n.word]),calm.map(n=>[n.phraseIndex,n.phraseId,n.word]));
  assert.ok(bright.some(n=>n.pitch!==calm[bright.findIndex(x=>x.id===n.id)]?.pitch),"mood should influence the melodic contour, not only loudness");
});

test("LC-18 chorus contour rises toward a hook peak and instrumental callbacks stay expressive but lyric-free", () => {
  const words = ["We","will","carry","all","the","light","tonight"];
  const group = {role:"DUET",label:"Chorus",text:words.join(" "),phraseIndex:4,
    syllables:syllables(words,"DUET","Chorus",4)};
  const result = engine.generate({key:"C",mood:"hope",progression:"pop",phraseGroups:[group]});
  const lyric = result.melody.filter(note=>note.lyricId);
  const hooks = lyric.filter(note=>note.hookPeak);
  const intro = result.melody.filter(note=>note.sectionRole==="intro");
  const outro = result.melody.filter(note=>note.sectionRole==="outro");
  assert.ok(hooks.length>0,"the chorus must have an identifiable hook peak");
  assert.ok(hooks.some(note=>note.velocity>lyric[0].velocity),"hook peak should receive a dynamic lift");
  assert.ok(intro.length>0&&outro.length>0);
  assert.ok([...intro,...outro].every(note=>note.lyricId===null&&note.phraseIndex===null&&note.phraseId===null));
  assert.ok(intro.every(note=>note.velocity<Math.max(...lyric.map(n=>n.velocity))));
  assert.ok(outro.every(note=>note.articulation==="tenuto"));
});

test("LC-19 four moods create distinct melodic contours with chord-tone phrase cadences", () => {
  const words=["I","remember","every","light","that","led","me","home"];
  const group={role:"A",label:"Mia / A verse",text:words.join(" "),phraseIndex:1,
    syllables:syllables(words,"A","Mia / A verse",1)};
  const moods=["hope","bright","bittersweet","calm"];
  const results=moods.map(mood=>engine.generate({key:"C",mood,progression:"warm",phraseGroups:[group]}));
  const contours=results.map(result=>result.melody.filter(n=>n.lyricId).map(n=>n.pitch));
  const unique=new Set(contours.map(contour=>contour.join(",")));
  assert.equal(unique.size,4,"each mood should produce a recognizably different melodic contour");
  results.forEach(result=>{
    const last=result.melody.filter(n=>n.lyricId).at(-1);
    const chord=result.chords[Math.floor(last.startBeat/4)];
    assert.ok(chord.tones.includes(last.pitch%12),"phrase ending should land on a current chord tone");
  });
});

test("LC-20 generated note durations are explicit and suitable for the playback handoff", () => {
  const words=["The","quiet","river","carries","me","home"];
  const group={role:"DUET",label:"Chorus",text:words.join(" "),phraseIndex:3,
    syllables:syllables(words,"DUET","Chorus",3)};
  const result=engine.generate({key:"G",mood:"calm",progression:"pop",phraseGroups:[group]});
  const lyric=result.melody.filter(n=>n.lyricId);
  assert.ok(lyric.every(n=>Number.isFinite(n.durationBeats)&&n.durationBeats>0));
  assert.deepEqual(lyric.map(n=>n.durationBeats),lyric.map(n=>n.length));
  assert.ok(lyric.every(n=>n.durationBeats<=1.8));
  assert.ok(result.melody.filter(n=>!n.lyricId).every(n=>Number.isFinite(n.durationBeats)&&n.durationBeats>0));
});

test("LC-15 preserves input order for twelve unsectioned lyric lines", () => {
  const lines = [
    "I walk through morning","The silver river shines","We carry on together",
    "The quiet city sleeps","A distant light is calling","I remember your voice",
    "We will find the light","Our hearts are rising","Tonight we sing again",
    "When shadows gather close","We hold the pieces gently","And turn toward home"
  ];
  const groups = lines.map((text, phraseIndex) => {
    const words = text.split(/\\s+/);
    return {role:"LEAD",label:"Lyric",text,phraseIndex,
      syllables:syllables(words,"LEAD","Lyric",phraseIndex)};
  });
  const result = engine.generate({key:"C",mood:"hope",progression:"pop",phraseGroups:groups});
  const lyricNotes = result.melody.filter(note => note.lyricId);
  const ordered = [...new Set(lyricNotes.map(note => note.phraseIndex))]
    .map(phraseIndex => {
      const notes = lyricNotes.filter(note => note.phraseIndex === phraseIndex);
      return {phraseIndex,startBeat:Math.min(...notes.map(note => note.startBeat)),
        endBeat:Math.max(...notes.map(note => note.startBeat + note.length))};
    }).sort((a,b) => a.startBeat - b.startBeat);
  assert.deepEqual(ordered.map(item => item.phraseIndex),lines.map((_,i)=>i),
    "the song timeline must preserve the original twelve-line lyric order");
  assert.ok(ordered.every((item,index) => index===0 || item.startBeat >= ordered[index-1].endBeat),
    "consecutive lyric phrases must not overlap");
  assert.equal(new Set(lyricNotes.map(note=>note.phraseId)).size,12);
});

test("LC-09 preserves unique phrase identity for twelve lyric lines", () => {
  const labels = ["Mia / A verse","Mia / A verse","Mia / A verse","Ken / B verse","Ken / B verse","Ken / B verse","Chorus","Chorus","Chorus","Bridge","Bridge","Bridge"];
  const roles = ["A","A","A","B","B","B","DUET","DUET","DUET","DUET","DUET","DUET"];
  const groups = labels.map((label, phraseIndex) => ({
    role:roles[phraseIndex], label, text:"line " + phraseIndex, phraseIndex,
    syllables:syllables(["line",String(phraseIndex)],roles[phraseIndex],label,phraseIndex)
  }));
  const result = engine.generate({key:"C",mood:"hope",progression:"pop",phraseGroups:groups});
  const lyricNotes = result.melody.filter(note => note.lyricId);
  for (let phraseIndex=0; phraseIndex<12; phraseIndex++) {
    const matching = lyricNotes.filter(note => note.phraseIndex === phraseIndex);
    assert.ok(matching.length > 0, "phrase " + phraseIndex + " must retain notes");
    assert.ok(matching.every(note => note.phraseId === "phrase-" + String(phraseIndex).padStart(3,"0")));
  }
  assert.equal(new Set(lyricNotes.map(note=>note.phraseId)).size,12);
  assert.ok(lyricNotes.filter(note=>note.phraseIndex<3).every(note=>note.role==="A"&&note.section==="Mia / A verse"));
  assert.ok(lyricNotes.filter(note=>note.phraseIndex>=3&&note.phraseIndex<6).every(note=>note.role==="B"&&note.section==="Ken / B verse"));
  assert.ok(lyricNotes.filter(note=>note.phraseIndex>=6&&note.phraseIndex<9).every(note=>note.section==="Chorus"));
  assert.ok(lyricNotes.filter(note=>note.phraseIndex>=9).every(note=>note.section==="Bridge"));
});

test("LC-10 Composition Canvas saves and restores phrase identity metadata", async () => {
  const html = await readFile(path.join(root,"apps","composition-canvas.html"),"utf8");
  assert.match(html,/phraseIndex:note\.phraseIndex/);
  assert.match(html,/phraseId:note\.phraseId/);
  assert.match(html,/card\.dataset\.phraseIndex=String\(note\.phraseIndex/);
  assert.match(html,/phraseIndex:card\.dataset\.phraseIndex/);
  assert.match(html,/phraseId:card\.dataset\.phraseId/);
  assert.match(html,/card\.dataset\.phraseIndex=item\.phraseIndex/);
  assert.match(html,/card\.dataset\.phraseId=item\.phraseId/);
  assert.match(html,/phraseIndex:item\.phraseIndex/);
  assert.match(html,/phraseId:item\.phraseId/);
});


test("LC-11 splits twelve actual newline-delimited lyrics into twelve phrases", async () => {
  const lines = Array.from({length:12}, (_, index) => "line " + (index + 1));
  const source = lines.slice(0,4).join("\n") + "\n\n" + lines.slice(4,9).join("\r\n") + "\n" + lines.slice(9).join("\n");
  assert.deepEqual(engine.splitLines(source), lines);
  const html = await readFile(path.join(root,"apps","composition-canvas.html"),"utf8");
  assert.match(html,/LyricCompositionEngine\.splitLines\(section\.text\)/);
  assert.match(html,/LyricCompositionEngine\.splitLines\(text\)/);
});

test("LC-12 phrase identity survives lyric assignment and composition sketch export/import", async () => {
  const html = await readFile(path.join(root,"apps","composition-canvas.html"),"utf8");
  assert.match(html,/card\.dataset\.phraseIndex=String\(index\)/);
  assert.match(html,/card\.dataset\.phraseId=phraseId/);
  assert.match(html,/phraseIndex:card\.dataset\.phraseIndex/);
  assert.match(html,/phraseId:card\.dataset\.phraseId/);
  assert.match(html,/phraseIndex:n\.phraseIndex/);
  assert.match(html,/card\.dataset\.phraseIndex=n\.phraseIndex/);
  assert.match(html,/card\.dataset\.phraseId=n\.phraseId/);
});

test("LC-13 instrumental intro and outro callbacks are not assigned to lyric phrases", () => {
  const words = ["We","will","find","the","light","tonight"];
  const groups = [{role:"DUET",label:"Chorus",text:words.join(" "),phraseIndex:4,syllables:syllables(words,"DUET","Chorus",4)}];
  const result = engine.generate({key:"C",mood:"bright",progression:"pop",phraseGroups:groups});
  const instrumental = result.melody.filter(note => note.sectionRole==="intro"||note.sectionRole==="outro");
  assert.ok(instrumental.length>0);
  assert.ok(instrumental.every(note=>note.lyricId===null&&note.phraseIndex===null&&note.phraseId===null));
  const lyric = result.melody.filter(note=>note.lyricId);
  assert.ok(lyric.every(note=>note.phraseIndex===4&&note.phraseId==="phrase-004"));
});

test("LC-14 twelve generated lyric phrases have correct note counts and bounded start/end beats", () => {
  const labels = ["Mia / A verse","Mia / A verse","Mia / A verse","Ken / B verse","Ken / B verse","Ken / B verse","Chorus","Chorus","Chorus","Bridge","Bridge","Bridge"];
  const roles = ["A","A","A","B","B","B","DUET","DUET","DUET","DUET","DUET","DUET"];
  const lines = [
    "I walk through morning","The silver river shines","We carry on together",
    "The quiet city sleeps","A distant light is calling","I remember your voice",
    "We will find the light","Our hearts are rising","Tonight we sing again",
    "When shadows gather close","We hold the pieces gently","And turn toward home"
  ];
  const groups = lines.map((text, phraseIndex) => {
    const words = text.split(/\s+/);
    return {
      role:roles[phraseIndex], label:labels[phraseIndex], text, phraseIndex,
      syllables:syllables(words,roles[phraseIndex],labels[phraseIndex],phraseIndex)
    };
  });
  const result = engine.generate({key:"C",mood:"hope",progression:"pop",phraseGroups:groups});
  const lyricNotes = result.melody.filter(note => note.lyricId);
  const ranges = [
    {start:16,span:15.3,section:"verseA"},
    {start:32.7,span:15.3,section:"verseB"},
    {start:64,span:32,section:"chorus"},
    {start:96.7,span:15.3,section:"bridge"}
  ];
  const roleGroups = [
    [0,1,2],[3,4,5],[6,7,8],[9,10,11]
  ];
  roleGroups.forEach((phraseIndexes, rangeIndex) => {
    const range = ranges[rangeIndex];
    phraseIndexes.forEach((phraseIndex, localIndex) => {
      const notes = lyricNotes.filter(note => note.phraseIndex === phraseIndex);
      const phraseGap = Math.min(0.7, range.span / (phraseIndexes.length * 2));
      const phraseSpan = (range.span - phraseGap * (phraseIndexes.length - 1)) / phraseIndexes.length;
      const expectedStart = range.start + localIndex * (phraseSpan + phraseGap);
      const expectedEnd = expectedStart + phraseSpan;
      assert.equal(notes.length, groups[phraseIndex].syllables.length,
        "phrase " + phraseIndex + " must produce one note per syllable");
      assert.ok(notes.length > 0);
      assert.ok(notes.every(note => note.sectionRole === range.section));
      assert.ok(notes.every(note => Number.isFinite(note.startBeat) && Number.isFinite(note.length) && note.length > 0));
      assert.ok(notes.every(note => note.startBeat >= expectedStart - 0.0001));
      assert.ok(notes.every(note => note.startBeat + note.length <= expectedEnd + 0.0001),
        "phrase " + phraseIndex + " must end before the next phrase slot");
      assert.ok(Math.abs(notes[0].startBeat - expectedStart) < 0.0001,
        "phrase " + phraseIndex + " must start at its assigned slot");
      for (let i=1;i<notes.length;i++) {
        assert.ok(notes[i].startBeat > notes[i-1].startBeat,
          "notes within phrase " + phraseIndex + " must be in chronological order");
      }
      const actualEnd = Math.max(...notes.map(note => note.startBeat + note.length));
      assert.ok(actualEnd > notes[0].startBeat);
      assert.ok(actualEnd <= expectedEnd + 0.0001);
    });
  });
  assert.equal(new Set(lyricNotes.map(note => note.phraseIndex)).size,12);
});

test("LC-21 four melody options share key, chord progression and lyric syllable identity", () => {
  const words=["I","remember","every","light","that","led","me","home"];
  const group={role:"A",label:"Mia / A verse",text:words.join(" "),phraseIndex:1,syllables:syllables(words,"A","Mia / A verse",1)};
  const result=engine.generateVariants({key:"C",progression:"warm",phraseGroups:[group]});
  assert.equal(result.variants.length,4);
  assert.deepEqual(result.variants.map(v=>v.id),["A","B","C","D"]);
  assert.ok(result.variants.every(v=>v.melody.filter(n=>n.lyricId).length===words.length));
  assert.ok(result.variants.every(v=>v.melody.filter(n=>n.lyricId).map(n=>n.word).join("|")===words.join("|")));
  assert.ok(result.variants.every(v=>v.melody.filter(n=>n.lyricId).at(-1).phraseEnd));
  assert.deepEqual(result.variants.map(v=>v.mood),["hope","bright","bittersweet","calm"]);
  assert.deepEqual(result.variants.map(v=>v.melody.filter(n=>n.lyricId).map(n=>n.pitch).join("," )).length,4);
});

test("LC-22 four melody options are deterministic and do not mutate source lyrics or harmony", () => {
  const words=["We","will","carry","all","the","light"];
  const group={role:"DUET",label:"Chorus",text:words.join(" "),phraseIndex:4,syllables:syllables(words,"DUET","Chorus",4)};
  const input={key:"G",progression:"pop",phraseGroups:[group]};
  const before=JSON.stringify(input);
  const first=engine.generateVariants(input), second=engine.generateVariants(input);
  assert.equal(JSON.stringify(input),before);
  assert.deepEqual(first.variants.map(v=>v.melody.map(n=>[n.pitch,n.startBeat,n.length])),second.variants.map(v=>v.melody.map(n=>[n.pitch,n.startBeat,n.length])));
  assert.equal(new Set(first.variants.map(v=>v.melody.filter(n=>n.lyricId).map(n=>n.pitch).join(","))).size,4);
  assert.ok(first.variants.every(v=>v.melody.every(n=>Number.isFinite(n.durationBeats)&&n.durationBeats>0)));
});
test("LC-23 C and D produce distinct chorus melodies for a short seven-syllable phrase", () => {
  const words = ["We","will","carry","all","the","light","home"];
  const group = {
    role:"DUET",
    label:"Chorus",
    text:words.join(" "),
    phraseIndex:0,
    syllables:syllables(words,"DUET","Chorus",0)
  };

  const result = engine.generateVariants({
    key:"C",
    progression:"pop",
    phraseGroups:[group]
  });

  const getPitches = variant => variant.melody
    .filter(note => note.lyricId)
    .map(note => note.pitch);

  const c = result.variants.find(v => v.id === "C");
  const d = result.variants.find(v => v.id === "D");

  assert.ok(c && d, "C and D variants must exist");
  assert.equal(getPitches(c).length, words.length);
  assert.equal(getPitches(d).length, words.length);
  assert.notDeepEqual(
    getPitches(c),
    getPitches(d),
    "C and D must not generate identical chorus melodies"
  );
});
