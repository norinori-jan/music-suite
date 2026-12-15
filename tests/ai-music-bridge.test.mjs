import test from "node:test";
import assert from "node:assert/strict";
import bridge from "../apps/ai-music-bridge.js";

const note=(id,pitch,startBeat)=>({id,pitch,startBeat,durationBeats:1,vel:88,lyricId:"lyric-"+id});
const canvasFixture=()=>({
  project:{id:"song-1",title:"Test Song",bpm:118},
  generatedMusic:{
    key:"C",mode:"major",mood:"hope",bars:32,timeSig:4,
    sourceLyrics:"First line\nSecond line",
    structure:[{id:"verseA",label:"Verse A",startBar:5,endBar:8}],
    chords:[{bar:1,chord:"C",degree:1,tones:[0,4,7]}],
    selectedMelodyVariant:"B",
    melody:[note("b1",64,16)],
    melodyVariants:["A","B","C","D"].map(id=>({
      id,label:id+" variant",mood:id==="B"?"bright":"hope",character:"distinct",
      melody:[note(id+"-1",60+id.charCodeAt(0)%8,16)]
    }))
  }
});

test("AIMB-01 exports the actual Canvas selection and preserves all four distinct variants",()=>{
  const brief=bridge.createCanvasBrief(canvasFixture());
  assert.equal(brief.source,"composition-canvas");
  assert.equal(brief.selectedMelodyVariant,"B");
  assert.equal(brief.selectedMelody[0].id,"b1");
  assert.deepEqual(brief.melodyVariants.map(v=>v.id),["A","B","C","D"]);
  assert.equal(brief.availability.hasAllFourVariants,true);
  assert.equal(brief.project.bars,32);
});

test("AIMB-02 Canvas export preserves lyric text, chords and phrase form",()=>{
  const brief=bridge.createCanvasBrief(canvasFixture());
  assert.equal(brief.lyrics,"First line\nSecond line");
  assert.equal(brief.chords[0].chord,"C");
  assert.equal(brief.structure[0].startBar,5);
  assert.equal(brief.structure[0].endBar,8);
});

test("AIMB-03 export is read-only and does not share mutable note objects",()=>{
  const source=canvasFixture();
  const before=JSON.stringify(source);
  const brief=bridge.createCanvasBrief(source);
  brief.selectedMelody[0].pitch=1;
  brief.melodyVariants[0].melody[0].pitch=2;
  assert.equal(JSON.stringify(source),before);
});

test("AIMB-04 composition prompt contains selected melody events and preservation rules",()=>{
  const brief=bridge.createCanvasBrief(canvasFixture());
  const prompt=bridge.buildPrompt(brief);
  assert.match(prompt,/Selected variant: B/);
  assert.match(prompt,/"pitch":64/);
  assert.match(prompt,/First line/);
  assert.match(prompt,/Do not silently replace/);
});

const arrangementFixture=()=>({
  projectId:"song-2",title:"Arrangement",bpm:120,key:"G",bars:32,
  activeArrangement:"B",
  instrumentSettings:{
    melody:{enabled:true,volume:75},
    piano:{enabled:false,volume:45},
    guitar:{enabled:true,volume:35,tone:"electric"},
    bass:{enabled:true,volume:70},
    strings:{enabled:true,volume:32,tone:"warm"},
    drums:{volume:72,sampleFormat:"ogg"}
  },
  arrangements:{
    A:{tracks:{melody:{notes:[note("a-melody",60,0)]}}},
    B:{label:"Spacious",tracks:{
      melody:{notes:[note("b-melody",65,0)]},
      piano:{notes:[note("b-piano",48,0)]},
      guitar:{notes:[note("b-guitar",55,4)]},
      bass:{notes:[note("b-bass",36,0)]},
      strings:{notes:[note("b-strings",72,8)]},
      drums:{notes:[note("b-drums",36,0)]}
    }}
  }
});

test("AIMB-05 arrangement brief exports the selected A/B/C snapshot across all six instruments",()=>{
  const brief=bridge.createArrangementBrief(arrangementFixture());
  assert.equal(brief.activeArrangement,"B");
  assert.deepEqual(brief.availability.populatedTracks,bridge.tracks);
  assert.equal(brief.tracks.melody[0].id,"b-melody");
  assert.equal(brief.tracks.strings[0].id,"b-strings");
});

test("AIMB-06 explicit empty snapshot track is not replaced by stale top-level notes",()=>{
  const source=arrangementFixture();
  source.piano={notes:[note("stale-piano",44,0)]};
  source.arrangements.B.tracks.piano={notes:[]};
  const brief=bridge.createArrangementBrief(source);
  assert.deepEqual(brief.tracks.piano,[]);
});

test("AIMB-07 top-level track data is used only when snapshot track is absent",()=>{
  const source=arrangementFixture();
  delete source.arrangements.B.tracks.guitar;
  source.guitar={notes:[note("fallback-guitar",57,2)]};
  const brief=bridge.createArrangementBrief(source);
  assert.equal(brief.tracks.guitar[0].id,"fallback-guitar");
});

test("AIMB-08 arrangement prompt describes existing parts rather than asking to invent a fresh backing",()=>{
  const brief=bridge.createArrangementBrief(arrangementFixture());
  const prompt=bridge.buildPrompt(brief);
  assert.match(prompt,/CURRENT SIX-INSTRUMENT ARRANGEMENT/);
  assert.match(prompt,/b-melody/);
  assert.match(prompt,/b-strings/);
  assert.match(prompt,/Do not replace existing parts wholesale/);
  assert.match(prompt,/harmonically consonant/);
});

test("AIMB-09 arrangement prompt reports missing tracks honestly",()=>{
  const source=arrangementFixture();
  source.arrangements.B.tracks.strings={notes:[]};
  const prompt=bridge.buildPrompt(bridge.createArrangementBrief(source));
  assert.match(prompt,/strings: 0 notes/);
  assert.match(prompt,/Do not assume missing parts exist/);
});

test("AIMB-10 prompt accepts optional goals without mutating brief",()=>{
  const brief=bridge.createCanvasBrief(canvasFixture());
  const before=JSON.stringify(brief);
  const prompt=bridge.buildPrompt(brief,{goals:["Make the chorus more memorable"],avoid:["muddy bass"]});
  assert.match(prompt,/Make the chorus more memorable/);
  assert.match(prompt,/muddy bass/);
  assert.equal(JSON.stringify(brief),before);
});

test("AIMB-11 composition and arrangement briefs remain explicitly distinguishable",()=>{
  const composition=bridge.createCanvasBrief(canvasFixture());
  const arrangement=bridge.createArrangementBrief(arrangementFixture());
  assert.equal(composition.source,"composition-canvas");
  assert.equal(arrangement.source,"beat-lab");
  assert.equal(composition.selectedMelodyVariant,"B");
  assert.equal(arrangement.activeArrangement,"B");
  assert.notEqual(composition.source,arrangement.source);
});

test("AIMB-12 exports live mix enable, volume and available tone settings",()=>{
  const brief=bridge.createArrangementBrief(arrangementFixture());
  assert.equal(brief.instrumentSettings.piano.enabled,false);
  assert.equal(brief.instrumentSettings.piano.volume,45);
  assert.equal(brief.instrumentSettings.guitar.tone,"electric");
  assert.equal(brief.instrumentSettings.strings.tone,"warm");
  assert.equal(brief.instrumentSettings.drums.sampleFormat,"ogg");
  const prompt=bridge.buildPrompt(brief);
  assert.match(prompt,/electric/);
  assert.match(prompt,/warm/);
  assert.match(prompt,/"enabled":false/);
});

test("AIMB-13 invalid or unsupported instrument settings are excluded safely",()=>{
  const source=arrangementFixture();
  source.instrumentSettings={guitar:{tone:"unknown",volume:250,enabled:true},strings:{tone:"metal"}};
  const settings=bridge.createArrangementBrief(source).instrumentSettings;
  assert.deepEqual(settings.guitar,{enabled:true,volume:100});
  assert.deepEqual(settings.strings,{});
});

test("AIMB-14 arrangement brief preserves lyric, chord and section context",()=>{
  const source=arrangementFixture();
  source.lyrics="Verse\nChorus";
  source.generatedMusic={
    key:"G",mode:"major",mood:"hope",bars:32,timeSig:4,
    sourceLyrics:"Verse\nChorus",
    structure:[{id:"verse",label:"Verse",startBar:5,endBar:8}],
    chords:[{bar:1,chord:"G"},{bar:2,chord:"D"}]
  };
  const brief=bridge.createArrangementBrief(source);
  assert.equal(brief.lyrics,"Verse\nChorus");
  assert.deepEqual(brief.chords.map(x=>x.chord),["G","D"]);
  assert.equal(brief.structure[0].label,"Verse");
  assert.equal(brief.project.key,"G");
  const prompt=bridge.buildPrompt(brief);
  assert.match(prompt,/Verse/);
  assert.match(prompt,/G - D/);
  assert.match(prompt,/bars 5-8/);
});

test("AIMB-15 disabled instruments remain visible in settings but are not mistaken for missing note data",()=>{
  const source=arrangementFixture();
  source.instrumentSettings.piano.enabled=false;
  source.arrangements.B.tracks.piano={notes:[note("muted-piano",48,0)]};
  const brief=bridge.createArrangementBrief(source);
  assert.equal(brief.tracks.piano.length,1);
  assert.equal(brief.instrumentSettings.piano.enabled,false);
  assert.match(bridge.buildPrompt(brief),/piano: 1 notes; mix=/);
});


test("AIMB-16 parses JSON proposal payloads without applying them",()=>{
  const parsed=bridge.parseProposalPayload(JSON.stringify({schemaVersion:1,proposals:[]}));
  assert.equal(parsed.ok,true);
  assert.equal(bridge.parseProposalPayload("not json").error,"invalid-json");
});

test("AIMB-17 accepts a targeted proposal only when its before values match the active snapshot",()=>{
  const brief=bridge.createArrangementBrief(arrangementFixture());
  const result=bridge.validateArrangementProposals(brief,{schemaVersion:1,activeArrangement:"B",proposals:[{
    id:"p1",track:"strings",operation:"modify",target:{noteId:"b-strings"},
    before:{pitch:72},after:{pitch:71},reason:"resolve clash",expectedEffect:"smoother sustain"
  }]});
  assert.equal(result.ok,true);
  assert.equal(result.proposals.length,1);
  assert.equal(result.proposals[0].status,"ready");
  assert.equal(brief.tracks.strings[0].pitch,72);
});

test("AIMB-18 rejects stale active arrangements and stale before values",()=>{
  const brief=bridge.createArrangementBrief(arrangementFixture());
  assert.equal(bridge.validateArrangementProposals(brief,{schemaVersion:1,activeArrangement:"A",proposals:[]}).error,"stale-arrangement");
  const stale=bridge.validateArrangementProposals(brief,{schemaVersion:1,activeArrangement:"B",proposals:[{
    track:"strings",operation:"modify",target:{noteId:"b-strings"},before:{pitch:70},after:{pitch:71}
  }]});
  assert.equal(stale.ok,false);
  assert.match(stale.issues[0].reason,/before values do not match/);
});

test("AIMB-19 rejects unknown tracks, unsupported fields and out-of-range pitches",()=>{
  const brief=bridge.createArrangementBrief(arrangementFixture());
  const result=bridge.validateArrangementProposals(brief,{schemaVersion:1,activeArrangement:"B",proposals:[
    {track:"vocals",operation:"modify",target:{noteId:"x"},before:{pitch:1},after:{pitch:2}},
    {track:"piano",operation:"add",after:{pitch:200,startBeat:0,durationBeats:1}},
    {track:"bass",operation:"add",after:{pitch:40,volume:90}}
  ]});
  assert.equal(result.ok,false);
  assert.equal(result.proposals.length,0);
  assert.equal(result.issues.length,3);
});

test("AIMB-20 accepts explicit additions and deletions as review-only proposals",()=>{
  const brief=bridge.createArrangementBrief(arrangementFixture());
  const result=bridge.validateArrangementProposals(brief,{schemaVersion:1,activeArrangement:"B",proposals:[
    {id:"add-1",track:"piano",operation:"add",after:{pitch:52,startBeat:12,durationBeats:2,velocity:80}},
    {id:"del-1",track:"guitar",operation:"delete",target:{noteId:"b-guitar"},before:{pitch:55}}
  ]});
  assert.equal(result.ok,true);
  assert.deepEqual(result.proposals.map(p=>p.operation),["add","delete"]);
  assert.equal(brief.tracks.piano.length,1);
  assert.equal(brief.tracks.guitar.length,1);
});

test("AIMB-21 duplicate target note ids are rejected as ambiguous",()=>{
  const source=arrangementFixture();
  source.arrangements.B.tracks.strings.notes.push(note("b-strings",74,9));
  const brief=bridge.createArrangementBrief(source);
  const result=bridge.validateArrangementProposals(brief,{schemaVersion:1,activeArrangement:"B",proposals:[{
    track:"strings",operation:"modify",target:{noteId:"b-strings"},before:{pitch:72},after:{pitch:71}
  }]});
  assert.equal(result.ok,false);
  assert.match(result.issues[0].reason,/ambiguous/);
});


test("AIMB-22 arrangement prompt requires the exact validated JSON proposal schema",()=>{
  const prompt=bridge.buildPrompt(bridge.createArrangementBrief(arrangementFixture()));
  assert.match(prompt,/OUTPUT FORMAT/);
  assert.match(prompt,/"schemaVersion": 1/);
  assert.match(prompt,/"activeArrangement": "B"/);
  assert.match(prompt,/"target": \{/);
  assert.match(prompt,/EXACT_EXISTING_NOTE_ID/);
  assert.match(prompt,/Allowed tracks: melody, piano, guitar, bass, strings, drums/);
  assert.match(prompt,/before must contain the exact current values/);
});


test("AIMB-23 builds a before/after review without mutating the arrangement",()=>{
  const brief=bridge.createArrangementBrief(arrangementFixture());
  const before=JSON.stringify(brief);
  const review=bridge.createProposalReview(brief,{schemaVersion:1,activeArrangement:"B",proposals:[{
    id:"review-1",track:"strings",operation:"modify",target:{noteId:"b-strings"},before:{pitch:72},after:{pitch:71},reason:"avoid clash",expectedEffect:"smoother"
  }]});
  assert.equal(review.ok,true);
  assert.equal(review.rows[0].current.pitch,72);
  assert.equal(review.rows[0].after.pitch,71);
  assert.equal(review.rows[0].status,"pending");
  assert.equal(JSON.stringify(brief),before);
});

test("AIMB-24 applies only explicitly approved proposals to a copied six-track snapshot",()=>{
  const brief=bridge.createArrangementBrief(arrangementFixture());
  const before=JSON.stringify(brief);
  const payload={schemaVersion:1,activeArrangement:"B",proposals:[
    {id:"change-1",track:"strings",operation:"modify",target:{noteId:"b-strings"},before:{pitch:72},after:{pitch:71}},
    {id:"add-1",track:"piano",operation:"add",after:{pitch:52,startBeat:12,durationBeats:2,velocity:80}},
    {id:"delete-1",track:"guitar",operation:"delete",target:{noteId:"b-guitar"},before:{pitch:55}}
  ]};
  const result=bridge.applyApprovedProposals(brief,payload,["change-1","add-1"]);
  assert.equal(result.ok,true);
  assert.deepEqual(result.appliedIds,["change-1","add-1"]);
  assert.deepEqual(result.rejectedIds,["delete-1"]);
  assert.equal(result.tracks.strings[0].pitch,71);
  assert.equal(result.tracks.piano.length,2);
  assert.equal(result.tracks.piano[1].id,"ai-add-1");
  assert.equal(result.tracks.guitar.length,1);
  assert.equal(JSON.stringify(brief),before);
});

test("AIMB-25 refuses duplicate proposal ids and multiple edits to one note",()=>{
  const brief=bridge.createArrangementBrief(arrangementFixture());
  const duplicateId=bridge.validateArrangementProposals(brief,{schemaVersion:1,activeArrangement:"B",proposals:[
    {id:"same",track:"strings",operation:"modify",target:{noteId:"b-strings"},before:{pitch:72},after:{pitch:71}},
    {id:"same",track:"guitar",operation:"modify",target:{noteId:"b-guitar"},before:{pitch:55},after:{pitch:56}}
  ]});
  assert.equal(duplicateId.ok,false);
  const duplicateTarget=bridge.validateArrangementProposals(brief,{schemaVersion:1,activeArrangement:"B",proposals:[
    {id:"one",track:"strings",operation:"modify",target:{noteId:"b-strings"},before:{pitch:72},after:{pitch:71}},
    {id:"two",track:"strings",operation:"modify",target:{noteId:"b-strings"},before:{pitch:72},after:{pitch:70}}
  ]});
  assert.equal(duplicateTarget.ok,false);
  assert.match(duplicateTarget.issues[0].reason,/multiple proposals target/);
});


test("AIMB-26 gives legacy generated notes stable snapshot-only ids without mutating source",()=>{
  const source=arrangementFixture();
  const legacy=source.arrangements.B.tracks.strings.notes[0];
  delete legacy.id;
  const before=JSON.stringify(source);
  const brief=bridge.createArrangementBrief(source);
  assert.equal(brief.tracks.strings[0].id,"strings-snapshot-1");
  assert.equal(JSON.stringify(source),before);
});

test("AIMB-27 snapshot ids can safely target a generated accompaniment note",()=>{
  const source=arrangementFixture();
  delete source.arrangements.B.tracks.strings.notes[0].id;
  const brief=bridge.createArrangementBrief(source);
  const result=bridge.validateArrangementProposals(brief,{schemaVersion:1,activeArrangement:"B",proposals:[{
    id:"legacy-note-fix",track:"strings",operation:"modify",target:{noteId:"strings-snapshot-1"},
    before:{pitch:72},after:{pitch:71}
  }]});
  assert.equal(result.ok,true);
  assert.equal(result.proposals[0].target.noteId,"strings-snapshot-1");
});
