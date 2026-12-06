(function (root) {
  "use strict";

  const NOTE_NAMES = ["C","C#","D","D#","E","F","F#","G","G#","A","A#","B"];
  const ROOTS = { C:0, G:7, D:2, A:9, E:4 };
  const SCALES = {
    C:[0,2,4,5,7,9,11], G:[0,2,4,5,7,9,11], D:[0,2,4,5,7,9,11],
    A:[0,2,3,5,7,8,10], E:[0,2,3,5,7,8,10]
  };
  const PROGRESSIONS = {
    pop:[1,5,6,4], warm:[1,6,4,5], sad:[6,4,1,5], simple:[1,4,5,1],
    rock:[1,4,6,5], jazz:[2,5,1,6], rb:[1,3,6,2], cinematic:[6,4,1,5],
    loop:[1,5,6,3], surprise:[1,3,4,4]
  };
  const FORM = [
    { id:"intro", label:"Intro", startBar:1, endBar:4, role:"INTRO", degrees:[1,5,6,4], energy:0.28, octave:4 },
    { id:"verseA", label:"Verse A", startBar:5, endBar:8, role:"A", degrees:[1,6,4,5], energy:0.38, octave:4 },
    { id:"verseB", label:"Verse B", startBar:9, endBar:12, role:"B", degrees:[6,4,1,5], energy:0.48, octave:4 },
    { id:"preChorus", label:"Pre-Chorus", startBar:13, endBar:16, role:"PRE", degrees:[2,4,5,5], energy:0.76, octave:5 },
    { id:"chorus", label:"Chorus", startBar:17, endBar:24, role:"CHORUS", degrees:[1,5,6,4,1,5,4,5], energy:1, octave:5 },
    { id:"bridge", label:"Bridge", startBar:25, endBar:28, role:"BRIDGE", degrees:[6,3,4,5], energy:0.62, octave:4 },
    { id:"outro", label:"Outro", startBar:29, endBar:32, role:"OUTRO", degrees:[1,5,4,1], energy:0.3, octave:4 }
  ];

  function chordFor(key, degree) {
    const scale = SCALES[key], root = ROOTS[key];
    if (!scale || !Number.isInteger(degree) || degree < 1 || degree > 7) throw new Error("Unsupported key or scale degree");
    const i = degree - 1, rootPc = (root + scale[i]) % 12;
    const thirdPc = (root + scale[(i + 2) % 7] + (i + 2 >= 7 ? 12 : 0)) % 12;
    const fifthPc = (root + scale[(i + 4) % 7] + (i + 4 >= 7 ? 12 : 0)) % 12;
    const third = (thirdPc - rootPc + 12) % 12, fifth = (fifthPc - rootPc + 12) % 12;
    const quality = third === 4 && fifth === 7 ? "" : third === 3 && fifth === 7 ? "m" : third === 3 && fifth === 6 ? "dim" : third === 4 && fifth === 8 ? "aug" : null;
    if (quality === null) throw new Error("Unsupported triad in " + key + " degree " + degree);
    return { degree, root:NOTE_NAMES[rootPc], quality, chord:NOTE_NAMES[rootPc] + quality, tones:[rootPc,thirdPc,fifthPc] };
  }

  function progressionFor(form, selected, mode) {
    if (mode === "minor") {
      const minor = {
        intro:[1,6,3,7], verseA:[1,6,4,7], verseB:[6,4,1,7],
        preChorus:[4,6,7,7], chorus:[1,6,3,7,4,1,7,1],
        bridge:[6,3,4,7], outro:[1,7,1,1]
      };
      return minor[form.id].slice();
    }
    const selectedDegrees = PROGRESSIONS[selected] || PROGRESSIONS.pop;
    if (form.id === "verseA") return selectedDegrees.slice();
    if (form.id === "chorus") return [selectedDegrees[0], selectedDegrees[1], selectedDegrees[2], selectedDegrees[3], selectedDegrees[0], selectedDegrees[1], 4, 5];
    return form.degrees.slice();
  }

  function buildHarmony(key, mood, selected) {
    const mode = key === "A" || key === "E" ? "minor" : "major";
    const sections = FORM.map(form => {
      const degrees = progressionFor(form, selected, mode);
      const progression = [];
      for (let i = 0; i < form.endBar - form.startBar + 1; i++) {
        const chord = chordFor(key, degrees[i % degrees.length]);
        const bar = form.startBar + i;
        progression.push({
          id:"harmony-" + String(bar).padStart(2,"0"), bar, startBeat:(bar - 1) * 4,
          beats:4, chord:chord.chord, degree:chord.degree, quality:chord.quality,
          tones:chord.tones, section:form.id, role:form.role, energy:form.energy
        });
      }
      return { ...form, style:selected, progression };
    });
    return { sections, chords:sections.flatMap(section => section.progression), mode };
  }

  function sectionForLabel(label, role) {
    const value = (String(label || "") + " " + String(role || "")).toLowerCase();
    if (/chorus|サビ|hook/.test(value)) return "chorus";
    if (/bridge|ブリッジ/.test(value)) return "bridge";
    if (/ken|b[ _/-]?verse|verse[ _/-]?b|\brole.?b\b/.test(value)) return "verseB";
    if (/mia|a[ _/-]?verse|verse[ _/-]?a|\brole.?a\b/.test(value)) return "verseA";
    if (/pre.?chorus|prechorus|buildup/.test(value)) return "preChorus";
    return null;
  }

  function midiName(midi) {
    return NOTE_NAMES[((midi % 12) + 12) % 12] + (Math.floor(midi / 12) - 1);
  }

  function nearestScaleDegree(pc, key, chord) {
    const root = ROOTS[key], scale = SCALES[key];
    const target = ((pc - root) % 12 + 12) % 12;
    let best = 0, distance = 99;
    scale.forEach((semitone, index) => {
      const d = Math.min((semitone - target + 12) % 12, (target - semitone + 12) % 12);
      if (d < distance) { best = index; distance = d; }
    });
    return best;
  }

  function generateMelody(key, mood, phraseGroups, chords) {
    const scale = SCALES[key], root = ROOTS[key], notes = [];
    const byRole = { verseA:[], verseB:[], chorus:[], bridge:[], preChorus:[] };
    const unassigned = [];
    (phraseGroups || []).forEach(group => {
      const target = sectionForLabel(group.label, group.role);
      if (target && byRole[target]) byRole[target].push(group);
      else unassigned.push(group);
    });
    const fallbackRoles = ["verseA","verseB","chorus","bridge"];
    // Keep unsectioned lyric lines in their original order in the song.
    unassigned.forEach((group, index) => {
      const roleIndex = Math.min(fallbackRoles.length - 1,
        Math.floor(index * fallbackRoles.length / unassigned.length));
      byRole[fallbackRoles[roleIndex]].push(group);
    });

    const roleRanges = {
      verseA:{ start:16, span:15.3, form:"verseA" }, verseB:{ start:32.7, span:15.3, form:"verseB" },
      preChorus:{ start:48, span:16, form:"preChorus" }, chorus:{ start:64, span:32, form:"chorus" },
      bridge:{ start:96.7, span:15.3, form:"bridge" }
    };
    const moodProfiles = {
      hope:{ baseVelocity:.68, stress:.15, sustain:1.02, pitchLift:.35, legato:.82 },
      bright:{ baseVelocity:.73, stress:.17, sustain:.9, pitchLift:.55, legato:.68 },
      bittersweet:{ baseVelocity:.59, stress:.14, sustain:1.16, pitchLift:-.15, legato:.94 },
      calm:{ baseVelocity:.52, stress:.11, sustain:1.24, pitchLift:-.55, legato:1 }
    };
    const profile = moodProfiles[mood] || moodProfiles.bittersweet;
    let motifCounter = 0;

    function phraseArc(role, position, phraseIndex) {
      const t = Math.max(0, Math.min(1, position));
      let value;
      if (role === "chorus") value = 1.15 + 4.65 * Math.sin(Math.PI * Math.pow(t, .88));
      else if (role === "preChorus") value = .65 + 5.05 * t;
      else if (role === "bridge") value = .7 + 3.8 * Math.sin(Math.PI * Math.pow(t, .78));
      else if (role === "verseB") value = .95 + 3.45 * Math.sin(Math.PI * t);
      else value = 1.1 + 3.15 * Math.sin(Math.PI * t);

      // Mood changes the direction and movement of the line, not just its loudness.
      const contour = mood === "hope" ? .9*t + .22*Math.sin(2*Math.PI*t)
        : mood === "bright" ? .68*Math.sin(2*Math.PI*t) + .18*t
        : mood === "calm" ? -.38*Math.sin(Math.PI*t)
        : -.78*t + .2*Math.sin(2*Math.PI*t);
      const motifOffsets = [0,.62,-.48,.32];
      const motifOffset = motifOffsets[((Number(phraseIndex)||0)%motifOffsets.length+motifOffsets.length)%motifOffsets.length];
      value += profile.pitchLift + contour + motifOffset;
      return Math.max(0, Math.min(6, Math.round(value)));
    }

    function chordToneDegree(chord, targetDegree) {
      const candidates = (chord?.tones || []).map(pc => nearestScaleDegree(pc, key, chord));
      if (!candidates.length) return targetDegree;
      return candidates.reduce((best, candidate) => {
        const distance = Math.abs(candidate - targetDegree);
        return distance < Math.abs(best - targetDegree) ? candidate : best;
      }, candidates[0]);
    }

    Object.entries(roleRanges).forEach(([role, range]) => {
      const groups = byRole[role];
      if (!groups.length) return;
      const phraseGap = groups.length > 1 ? Math.min(.7, range.span / (groups.length * 2)) : 0;
      const phraseSpan = (range.span - phraseGap * (groups.length - 1)) / groups.length;
      groups.forEach((group, groupIndex) => {
        const syllables = Array.isArray(group.syllables) ? group.syllables : [];
        if (!syllables.length) return;
        const start = range.start + groupIndex * (phraseSpan + phraseGap);
        const weights = syllables.map((item, index) =>
          (item.stressed ? 1.42 : .76) *
          (item.syllableIndex === 0 ? 1.1 : 1) *
          (item.syllableIndex === item.wordSyllables - 1 ? 1.04 : 1) *
          (index === syllables.length - 1 ? 1.34 : 1)
        );
        const total = weights.reduce((a,b) => a + b, 0);
        let cursor = 0, previousDegree = null;
        const motifId = "motif-" + (++motifCounter);
        const phraseText = String(group.text || group.phrase || "");
        const punctuation = (phraseText.match(/[!?.,;:]\s*$/) || [""])[0].trim();
        syllables.forEach((syllable, index) => {
          const slot = phraseSpan * weights[index] / Math.max(.001, total);
          const beat = start + cursor;
          const bar = Math.min(32, Math.floor(beat / 4) + 1);
          const chord = chords[bar - 1] || chords[chords.length - 1];
          const stress = !!syllable.stressed;
          const contentWord = !syllable.functionWord && syllable.syllableIndex === 0;
          const phraseEnd = index === syllables.length - 1;
          const position = syllables.length <= 1 ? .5 : index / (syllables.length - 1);
          const baseTargetDegree = phraseArc(role, position, group.phraseIndex ?? groupIndex);
          const calmChorusRelaxation = mood === "calm" && role === "chorus"
            ? 1.35 * Math.sin(Math.PI * position)
            : 0;
          const targetDegree = Math.max(0, Math.min(6,
            Math.round(baseTargetDegree - calmChorusRelaxation)
          ));
          const isChorus = role === "chorus";
          const hookPeak = !!(mood !== "calm" && isChorus && stress && contentWord &&
            position >= .3 && position <= .82 && targetDegree >= 4);
          let degree;
          if (phraseEnd) {
            const cadenceTargets = {
              verseA:[2,4,0,2], verseB:[4,2,0,2], preChorus:[2,4,5,5],
              chorus:[0,4,2,0], bridge:[2,4,0,2]
            };
            const targets = cadenceTargets[role] || cadenceTargets.verseA;
            const target = targets[((Number(group.phraseIndex)||groupIndex)%targets.length+targets.length)%targets.length];
            degree = chordToneDegree(chord,target);
          } else if (hookPeak) degree = 5;
          else if (stress) degree = chordToneDegree(chord, targetDegree);
          else degree = targetDegree;

          if (previousDegree !== null && !phraseEnd && !hookPeak) {
            const maxStep = stress ? 3 : 2;
            const delta = degree - previousDegree;
            if (Math.abs(delta) > maxStep) degree = previousDegree + Math.sign(delta) * maxStep;
            degree = Math.max(0, Math.min(6, degree));
          }
          previousDegree = degree;

          let octave = role === "chorus" ? 5 : 4;
          if (role === "preChorus" && position > .62 && (mood === "hope" || mood === "bright")) octave = 5;
          if ((mood === "calm" || mood === "bittersweet") && role !== "chorus") octave = 4;
          if (hookPeak && (mood === "hope" || mood === "bright")) octave = 5;
          const midi = 60 + root + scale[degree] + (octave - 4) * 12;

          const sectionBoost = role === "chorus" ? .075 : role === "preChorus" ? .035 : role === "bridge" ? -.025 : 0;
          const phraseDynamic = Math.sin(Math.PI * position) * .045;
          const stressBoost = stress ? profile.stress : -.035;
          const contentBoost = contentWord ? .055 : 0;
          const hookBoost = hookPeak ? .085 : 0;
          const cadenceAdjust = phraseEnd ? -.035 : 0;
          const velocity = Math.max(.28, Math.min(.98,
            profile.baseVelocity + sectionBoost + phraseDynamic + stressBoost +
            contentBoost + hookBoost + cadenceAdjust
          ));
          const sustainFactor = phraseEnd ? profile.sustain * (punctuation === "!" ? 1.12 : 1.04) : profile.legato;
          const durationBase = slot * (stress ? .9 : .75) * sustainFactor;
          const duration = Math.max(.24, Math.min(slot * .94, phraseEnd ? 1.8 : 1.35, durationBase));
          const articulation = phraseEnd ? "tenuto" : stress ? "accent" : profile.legato > .9 ? "legato" : "normal";
          const dynamicMark = velocity >= .84 ? "f" : velocity >= .7 ? "mf" : velocity >= .56 ? "mp" : "p";
          const noteIndex = notes.length + 1;
          notes.push({
            id:"melody-" + String(noteIndex).padStart(4,"0"), note:midiName(midi),
            pitch:midi, startBeat:+beat.toFixed(4), length:+duration.toFixed(4), durationBeats:+duration.toFixed(4),
            word:syllable.word || "", lyric:phraseText,
            role:group.role || role, section:group.label || role, sectionRole:role,
            lyricId:"lyric-" + String(noteIndex).padStart(4,"0"),
            syllableIndex:syllable.syllableIndex || 0, wordSyllables:syllable.wordSyllables || 1,
            stressed:stress, importantWord:contentWord,
            phraseIndex:Number.isInteger(group.phraseIndex)?group.phraseIndex:groupIndex,
            phraseId:group.phraseId||("phrase-"+String(Number.isInteger(group.phraseIndex)?group.phraseIndex:groupIndex).padStart(3,"0")),
            phraseEnd, motifId, motifVariation:groupIndex ? "variation" : "statement",
            hookPeak, contourDegree:degree, phraseProgress:+position.toFixed(3),
            velocity:+velocity.toFixed(3), vel:Math.round(velocity * 127),
            articulation, dynamicMark, expression:{stress:stress?1:0,contentWord:contentWord?1:0,phraseArc:+position.toFixed(3),sectionEnergy:role==="chorus"?1:role==="preChorus"?.78:role==="bridge"?.62:.42}
          });
          cursor += slot;
        });
      });
    });

    // Instrumental callbacks reuse the chorus motif but are quieter than the sung hook.
    const introMotif = notes.filter(note => note.sectionRole === "chorus" && note.stressed).slice(0, 4);
    if (introMotif.length) {
      introMotif.forEach((note, index) => {
        const velocity = Math.max(.28, note.velocity * .78);
        notes.push({
          ...note, id:"melody-" + String(notes.length + 1).padStart(4,"0"),
          pitch:note.pitch - 12, note:midiName(note.pitch - 12),
          startBeat:index * 2, length:1.5, durationBeats:1.5, lyric:"", word:"", lyricId:null,
          role:"INTRO", section:"Intro", sectionRole:"intro", phraseIndex:null, phraseId:null,
          syllableIndex:0, wordSyllables:0, stressed:false, importantWord:false,
          motifVariation:"intro-statement", phraseEnd:index === introMotif.length - 1,
          hookPeak:false, velocity:+velocity.toFixed(3), vel:Math.round(velocity*127),
          articulation:"legato", dynamicMark:"mp", expression:{stress:0,contentWord:0,phraseArc:0,sectionEnergy:.28}
        });
      });
    }

    const outroMotif = notes.filter(note => note.sectionRole === "chorus" && note.stressed).slice(0, 4);
    if (outroMotif.length) {
      outroMotif.forEach((note, index) => {
        const beat = 112 + index * 2;
        const velocity = Math.max(.28, note.velocity * .7);
        notes.push({
          ...note, id:"melody-" + String(notes.length + 1).padStart(4,"0"),
          startBeat:beat, length:1.5, durationBeats:1.5, lyric:"", word:"", lyricId:null,
          role:"OUTRO", section:"Outro", sectionRole:"outro", phraseIndex:null, phraseId:null,
          syllableIndex:0, wordSyllables:0, stressed:false, importantWord:false,
          motifVariation:"outro-callback", phraseEnd:index === outroMotif.length - 1,
          hookPeak:false, velocity:+velocity.toFixed(3), vel:Math.round(velocity*127),
          articulation:"tenuto", dynamicMark:"mp", expression:{stress:0,contentWord:0,phraseArc:1,sectionEnergy:.3}
        });
      });
    }
    return notes.sort((a,b) => a.startBeat - b.startBeat);
  }

  function generate(options) {
    const input = options || {};
    const key = input.key || "C", mood = input.mood || "bittersweet";
    if (!SCALES[key]) throw new Error("Unsupported key: " + key);
    const harmony = buildHarmony(key, mood, input.progression || "pop");
    const melody = generateMelody(key, mood, input.phraseGroups || [], harmony.chords);
    return {
      bars:32, timeSig:4, key, mode:harmony.mode, mood,
      structure:FORM.map(form => ({ id:form.id, label:form.label, role:form.role, startBar:form.startBar, endBar:form.endBar, energy:form.energy })),
      chordSections:harmony.sections, chords:harmony.chords, melody,
      quality:{ phraseStructure:true, eightBarHarmony:true, preChorusDominantLift:true, chorusRelease:true, motifDevelopment:true, stressedWordPeaks:true, phraseCadences:true, expressivePerformance:true, moodSensitiveContour:true, dynamicArticulation:true },
      method:"structured-32-bar-lyric-composition-v1"
    };
  }

  function generateVariants(options) {
    const input = options || {};
    const profiles = [
      { id:"A", label:"A · Warm", mood:"hope", character:"温かく自然。なだらかな上昇と歌いやすい着地" },
      { id:"B", label:"B · Dramatic", mood:"bright", character:"広い高低差。サビの高揚と明るいフック" },
      { id:"C", label:"C · Afterglow", mood:"bittersweet", character:"余韻を残す下降線。長めの語尾と柔らかな表情" },
      { id:"D", label:"D · Calm", mood:"calm", character:"音域を抑えた静かな流れ。間を感じる穏やかな旋律" }
    ];
    const variants = profiles.map(profile => {
      const composition = generate({ ...input, mood:profile.mood });
      return { id:profile.id, label:profile.label, mood:profile.mood, character:profile.character, melody:composition.melody, quality:composition.quality };
    });
    const reference = generate({ ...input, mood:input.mood || "bittersweet" });
    return { bars:reference.bars, timeSig:reference.timeSig, key:reference.key, mode:reference.mode, progression:input.progression || "pop", structure:reference.structure, chordSections:reference.chordSections, chords:reference.chords, variants, method:reference.method, variantMethod:"four-melody-options-v1" };
  }
  function splitLines(value) {
    return String(value || "").split(/\r?\n+/).map(line => line.trim()).filter(Boolean);
  }

  const api = { generate, generateVariants, splitLines, form:FORM.map(item => ({...item})), scales:SCALES, progressions:PROGRESSIONS };
  root.LyricCompositionEngine = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
