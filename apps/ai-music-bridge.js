/* AI Music Bridge: read-only export and prompt preparation for music-suite.
 * No network access, storage writes, or mutation of source project data.
 */
(function (root) {
  "use strict";

  const TRACKS = ["melody", "piano", "guitar", "bass", "strings", "drums"];
  const own = (value, key) => Object.prototype.hasOwnProperty.call(value || {}, key);
  const asArray = value => Array.isArray(value) ? value : [];
  const finite = (value, fallback = null) => Number.isFinite(Number(value)) ? Number(value) : fallback;
  const text = value => value == null ? "" : String(value);

  function copyNote(note) {
    const source = note && typeof note === "object" ? note : {};
    const result = {};
    ["id", "note", "word", "lyric", "lyricId", "phraseId", "section", "sectionRole",
      "role", "articulation", "dynamicMark", "motifId", "motifVariation"].forEach(key => {
      if (source[key] != null) result[key] = source[key];
    });
    const pitch = finite(source.pitch, finite(source.midi));
    const startBeat = finite(source.startBeat, finite(source.start));
    const durationBeats = finite(source.durationBeats, finite(source.length, finite(source.duration)));
    const velocity = finite(source.velocity, finite(source.vel));
    if (pitch != null) result.pitch = pitch;
    if (startBeat != null) result.startBeat = startBeat;
    if (durationBeats != null) result.durationBeats = durationBeats;
    if (velocity != null) result.velocity = velocity;
    if (source.bar != null) result.bar = finite(source.bar, source.bar);
    return result;
  }

  function copyChords(chords) {
    return asArray(chords).map(chord => {
      const item = chord && typeof chord === "object" ? chord : {};
      const result = {};
      ["id", "chord", "degree", "quality", "section", "role"].forEach(key => {
        if (item[key] != null) result[key] = item[key];
      });
      ["bar", "startBeat", "beats", "energy"].forEach(key => {
        const value = finite(item[key]);
        if (value != null) result[key] = value;
      });
      if (Array.isArray(item.tones)) result.tones = item.tones.map(value => finite(value)).filter(value => value != null);
      return result;
    });
  }

  function copyStructure(structure) {
    return asArray(structure).map(section => {
      const item = section && typeof section === "object" ? section : {};
      return {
        id: text(item.id),
        label: text(item.label || item.id),
        role: text(item.role),
        startBar: finite(item.startBar),
        endBar: finite(item.endBar)
      };
    });
  }

  function resolveCanvasInput(input) {
    const source = input && typeof input === "object" ? input : {};
    const project = source.project && typeof source.project === "object" ? source.project : source;
    const generated = source.generatedMusic || project.generatedMusic || source.sketch || project;
    return { source, project, generated };
  }

  function createCanvasBrief(input) {
    const { source, project, generated } = resolveCanvasInput(input);
    const variants = asArray(generated.melodyVariants).map(variant => ({
      id: text(variant.id),
      label: text(variant.label),
      mood: text(variant.mood),
      character: text(variant.character),
      melody: asArray(variant.melody).map(copyNote)
    })).filter(variant => variant.id);
    const selectedId = text(generated.selectedMelodyVariant || project.selectedMelodyVariant ||
      (variants[0] && variants[0].id) || "");
    const selectedVariant = variants.find(variant => variant.id === selectedId);
    const selectedMelody = asArray(generated.melody).length
      ? asArray(generated.melody).map(copyNote)
      : selectedVariant ? selectedVariant.melody.map(copyNote) : [];
    const lyrics = text(generated.sourceLyrics || project.lyrics || project.original || source.lyrics);
    const chords = copyChords(generated.chords || project.chords);
    return {
      schemaVersion: 1,
      source: "composition-canvas",
      project: {
        id: text(project.projectId || project.id),
        title: text(project.title || project.name || project.projectName),
        emotion: text(project.emotion || generated.mood),
        bpm: finite(project.bpm, finite(generated.bpm, 120)),
        key: text(generated.key || project.key),
        mode: text(generated.mode || project.mode),
        mood: text(generated.mood || project.mood),
        timeSig: text(generated.timeSig || project.timeSig || "4/4"),
        bars: finite(generated.bars, finite(project.bars, 32))
      },
      lyrics,
      structure: copyStructure(generated.structure || project.structure),
      chords,
      selectedMelodyVariant: selectedId,
      selectedMelody,
      melodyVariants: variants,
      availability: {
        hasLyrics: Boolean(lyrics.trim()),
        hasChords: chords.length > 0,
        hasSelectedMelody: selectedMelody.length > 0,
        hasAllFourVariants: ["A", "B", "C", "D"].every(id => variants.some(variant => variant.id === id))
      }
    };
  }

  function resolveArrangement(data) {
    const source = data && typeof data === "object" ? data : {};
    const activeId = text(source.activeArrangement || source.activeDrumVariant || "A");
    const arrangement = source.arrangements && source.arrangements[activeId]
      ? source.arrangements[activeId] : null;
    const snapshotTracks = arrangement && arrangement.tracks && typeof arrangement.tracks === "object"
      ? arrangement.tracks : {};
    const tracks = {};
    TRACKS.forEach(track => {
      const hasSnapshotTrack = own(snapshotTracks, track);
      let notes = hasSnapshotTrack
        ? asArray(snapshotTracks[track] && snapshotTracks[track].notes)
        : asArray(source[track] && source[track].notes);
      if (!hasSnapshotTrack && track === "melody" && !notes.length) {
        notes = asArray(source.melody && source.melody.notes);
      }
      tracks[track] = notes.map((note, index) => {
        const copied = copyNote(note);
        // Older generated accompaniment events often have no persistent IDs.
        // Give the exported snapshot a deterministic, non-mutating address so
        // AI can target an exact event in this exact snapshot.
        if (!copied.id) copied.id = track + "-snapshot-" + (index + 1);
        return copied;
      });
    });
    return { source, activeId, arrangement, tracks };
  }

  function copyInstrumentSettings(settings) {
    const source = settings && typeof settings === "object" ? settings : {};
    const result = {};
    TRACKS.forEach(track => {
      const item = source[track];
      if (!item || typeof item !== "object") return;
      const value = {};
      if (typeof item.enabled === "boolean") value.enabled = item.enabled;
      const volume = finite(item.volume);
      if (volume != null) value.volume = Math.max(0, Math.min(100, volume));
      if (track === "guitar" && ["acoustic", "electric"].includes(item.tone)) value.tone = item.tone;
      if (track === "strings" && ["ensemble", "soft", "warm"].includes(item.tone)) value.tone = item.tone;
      if (track === "drums" && ["wav", "ogg"].includes(item.sampleFormat)) value.sampleFormat = item.sampleFormat;
      result[track] = value;
    });
    return result;
  }

  function createArrangementBrief(data) {
    const { source, activeId, arrangement, tracks } = resolveArrangement(data);
    const counts = {};
    TRACKS.forEach(track => { counts[track] = tracks[track].length; });
    return {
      schemaVersion: 1,
      source: "beat-lab",
      project: {
        id: text(source.projectId || source.id),
        title: text(source.title || source.name || source.projectName),
        bpm: finite(source.bpm, 120),
        key: text(source.key || source.generatedMusic && source.generatedMusic.key),
        mode: text(source.generatedMusic && source.generatedMusic.mode),
        mood: text(source.generatedMusic && source.generatedMusic.mood),
        timeSig: text(source.timeSig || "4/4"),
        bars: finite(source.bars, finite(source.generatedMusic && source.generatedMusic.bars, 32))
      },
      lyrics: text(source.lyrics || source.generatedMusic && source.generatedMusic.sourceLyrics),
      structure: copyStructure(source.generatedMusic && source.generatedMusic.structure || source.sections),
      chords: copyChords(source.chords || source.generatedMusic && source.generatedMusic.chords),
      activeArrangement: activeId,
      arrangementLabel: text(arrangement && arrangement.label),
      tracks,
      instrumentSettings: copyInstrumentSettings(source.instrumentSettings),
      trackNoteCounts: counts,
      availability: {
        hasAnyInstrumentNotes: TRACKS.some(track => counts[track] > 0),
        populatedTracks: TRACKS.filter(track => counts[track] > 0)
      }
    };
  }

  function buildPrompt(brief, options) {
    const data = brief && typeof brief === "object" ? brief : {};
    const opts = options && typeof options === "object" ? options : {};
    const goals = asArray(opts.goals).map(text).filter(Boolean);
    const preserve = asArray(opts.preserve).map(text).filter(Boolean);
    const avoid = asArray(opts.avoid).map(text).filter(Boolean);
    const project = data.project || {};
    const isArrangement = data.source === "beat-lab";
    const sections = asArray(data.structure).map(section =>
      section.label + " (bars " + section.startBar + "-" + section.endBar + ")").join("; ");
    const chordLine = asArray(data.chords).map(chord => chord.chord || "?").join(" - ");
    const selected = text(data.selectedMelodyVariant || "");
    const melody = asArray(data.selectedMelody);
    const lines = [
      isArrangement
        ? "Review and improve the EXISTING music-suite six-instrument arrangement. Propose targeted changes; do not replace the song wholesale."
        : "Create or improve a complete, coherent song using the supplied music-suite composition specification.",
      isArrangement
        ? "The current arrangement snapshot is authoritative. Treat empty tracks as intentionally empty; do not invent existing notes for them."
        : "Treat the supplied lyrics, selected melody, key, chords, and song form as source material to preserve unless a requested change explicitly permits otherwise.",
      "",
      "PROJECT",
      "Title: " + text(project.title || "Untitled"),
      "Tempo: " + text(project.bpm || 120) + " BPM",
      "Key / mode: " + text(project.key || "unspecified") + " " + text(project.mode || ""),
      "Mood: " + text(project.mood || project.emotion || "unspecified"),
      "Meter: " + text(project.timeSig || "4/4") + "; bars: " + text(project.bars || 32)
    ];

    if (isArrangement) {
      lines.push(
        "",
        "CURRENT SIX-INSTRUMENT ARRANGEMENT",
        "Active arrangement: " + text(data.activeArrangement || "A") +
          (data.arrangementLabel ? " (" + text(data.arrangementLabel) + ")" : ""),
        ...TRACKS.map(track => {
          const notes = asArray(data.tracks && data.tracks[track]);
          const setting = data.instrumentSettings && data.instrumentSettings[track];
          const settingText = setting ? "; mix=" + JSON.stringify(setting) : "";
          return track + ": " + notes.length + " notes" + settingText + "; events=" + JSON.stringify(notes);
        }),
        "",
        "LYRICS (preserve exact wording and order)",
        text(data.lyrics || "(No lyrics supplied.)"),
        "CHORD PROGRESSION",
        asArray(data.chords).map(chord => chord.chord || "?").join(" - ") || "(No chord progression supplied.)",
        "SONG STRUCTURE",
        asArray(data.structure).map(section => section.label + " (bars " + section.startBar + "-" + section.endBar + ")").join("; ") || "(No section map supplied.)",
        "",
        "Keep the six instrument roles complementary. Melody carries the lead; piano and guitar must not crowd each other; bass supports harmony and pulse; strings provide consonant sustained or moving support; drums shape groove without masking the melody.",
        "Keep strings harmonically consonant with the chord at each moment. Avoid harsh sustained clashes, muddy low frequencies, unnecessary doubling, and competing attacks.",
        "Do not replace existing parts wholesale. Identify exact track and note/event references for each proposed change.",
        "Do not assume missing parts exist; explicitly label any proposed new material as NEW."
      );
    } else {
      lines.push(
        "Structure: " + (sections || "Use a clear verse / pre-chorus / chorus / bridge / outro form."),
        "",
        "LYRICS (preserve exact wording and order)",
        text(data.lyrics || "(No lyrics supplied.)"),
        "",
        "CHORD PROGRESSION",
        chordLine || "(No chord progression supplied.)",
        "",
        "SELECTED MELODY",
        "Selected variant: " + (selected || "not selected"),
        "Selected melody events: " + JSON.stringify(melody),
        "Preserve its phrase identity, contour, rhythm, and lyric alignment. Do not silently replace it with a generic melody.",
        "",
        "ALTERNATE MELODY OPTIONS (reference only; do not substitute unless asked)",
        ...asArray(data.melodyVariants).map(variant =>
          variant.id + " / " + variant.label + " / " + variant.mood + ": " +
          JSON.stringify(asArray(variant.melody).map(note => ({
            pitch: note.pitch, startBeat: note.startBeat, durationBeats: note.durationBeats,
            lyricId: note.lyricId, phraseId: note.phraseId
          })))
        ),
        "",
        "ARRANGEMENT",
        "Use piano, guitar, bass, strings, and drums to support the selected melody. Give each instrument a distinct role and leave space for the vocal.",
        "Keep strings harmonically consonant with the current chord at each moment; avoid harsh sustained clashes and unnecessary doubling."
      );
    }

    lines.push(
      "",
      "REQUESTED IMPROVEMENTS",
      ...(goals.length ? goals.map(item => "- " + item) : ["- Improve the musical coherence and emotional development of the full song."]),
      "",
      "MUST PRESERVE",
      ...(preserve.length ? preserve.map(item => "- " + item) : isArrangement ? [
        "- Current active arrangement and all existing note events unless a targeted change is explicitly requested.",
        "- Existing melody and its relationship to the lyrics.",
        "- Tempo, key, chord progression, and song length."
      ] : [
        "- Exact lyric text and phrase order.",
        "- Selected melody variant " + (selected || "(if provided)") + " and its identity.",
        "- Supplied key, chord progression, and section boundaries."
      ]),
      "",
      "AVOID",
      ...(avoid.length ? avoid.map(item => "- " + item) : [
        "- Rewriting lyrics without permission.",
        "- Changing the selected melody when only accompaniment changes are requested.",
        "- Dissonant string sustains, muddy bass, and competing piano/guitar parts."
      ]),
      "",
      "Return proposals only, not a claim that the project has been edited. For each proposal include target track, bar/beat or note id, current value, suggested value, musical reason, and expected audible effect.",
      "If a requested change conflicts with a preservation rule, explain the conflict and ask before changing the protected material.",
      "",
      "OUTPUT FORMAT — return exactly one valid JSON object and no Markdown fences or surrounding commentary:",
      JSON.stringify({
        schemaVersion: 1,
        activeArrangement: text(data.activeArrangement || "A"),
        proposals: [{
          id: "proposal-001", track: "strings", operation: "modify",
          target: { noteId: "EXACT_EXISTING_NOTE_ID" },
          before: { pitch: 72 }, after: { pitch: 71 },
          reason: "musical reason", expectedEffect: "audible result"
        }]
      }, null, 2),
      "Allowed tracks: melody, piano, guitar, bass, strings, drums. Allowed operations: modify, delete, add.",
      "Allowed note fields: pitch (integer 0-127), startBeat (0-4096), durationBeats (>0-256), velocity (0-127).",
      "For modify/delete, target.noteId must exactly match an existing note id and before must contain the exact current values. For add, omit target and before.",
      "Do not invent note ids. If no safe exact target is available, return an empty proposals array and explain the limitation outside the JSON only if explicitly requested."
    );
    return lines.join("\n");
  }



  // Validate AI proposals against the exact active arrangement snapshot.
  // This function is deliberately pure: it never applies or mutates project data.
  const EDITABLE_NOTE_FIELDS = ["pitch", "startBeat", "durationBeats", "velocity"];

  function parseProposalPayload(input) {
    if (typeof input === "string") {
      try { input = JSON.parse(input); }
      catch (error) { return { ok: false, error: "invalid-json", message: "AI response is not valid JSON." }; }
    }
    if (!input || typeof input !== "object" || Array.isArray(input)) {
      return { ok: false, error: "invalid-payload", message: "Proposal payload must be an object." };
    }
    if (input.schemaVersion !== 1 || !Array.isArray(input.proposals)) {
      return { ok: false, error: "unsupported-schema", message: "Expected schemaVersion 1 and a proposals array." };
    }
    if (input.proposals.length > 100) {
      return { ok: false, error: "too-many-proposals", message: "At most 100 proposals can be reviewed at once." };
    }
    return { ok: true, payload: input };
  }

  function validateArrangementProposals(brief, input) {
    const parsed = parseProposalPayload(input);
    if (!parsed.ok) return { ok: false, error: parsed.error, message: parsed.message, proposals: [], issues: [] };
    const payload = parsed.payload;
    if (!brief || brief.source !== "beat-lab" || !brief.tracks) {
      return { ok: false, error: "invalid-brief", message: "An arrangement brief is required.", proposals: [], issues: [] };
    }
    if (payload.activeArrangement != null && text(payload.activeArrangement) !== text(brief.activeArrangement)) {
      return { ok: false, error: "stale-arrangement", message: "The active arrangement has changed. Export a fresh brief before reviewing these proposals.", proposals: [], issues: [] };
    }

    const accepted = [], issues = [], seenProposalIds = new Set(), seenTargets = new Set();
    const validNumber = (field, value) => {
      if (!Number.isFinite(Number(value))) return false;
      const n = Number(value);
      if (field === "pitch") return Number.isInteger(n) && n >= 0 && n <= 127;
      if (field === "startBeat") return n >= 0 && n <= 4096;
      if (field === "durationBeats") return n > 0 && n <= 256;
      if (field === "velocity") return n >= 0 && n <= 127;
      return false;
    };
    const sameValue = (a, b) => typeof a === "number" && typeof b === "number" ? a === b : a === b;

    payload.proposals.forEach((raw, index) => {
      const reject = reason => issues.push({ index, id: text(raw && raw.id), reason });
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) return reject("proposal must be an object");
      const proposalId = text(raw.id);
      if (proposalId && seenProposalIds.has(proposalId)) return reject("duplicate proposal id");
      if (proposalId) seenProposalIds.add(proposalId);
      const track = text(raw.track);
      if (!TRACKS.includes(track)) return reject("unknown track");
      const operation = text(raw.operation);
      if (!["modify", "delete", "add"].includes(operation)) return reject("unsupported operation");
      if (!raw.after || typeof raw.after !== "object" || Array.isArray(raw.after)) {
        if (operation !== "delete") return reject("after values are required");
      }
      const after = raw.after && typeof raw.after === "object" ? raw.after : {};
      const fields = Object.keys(after);
      if (operation !== "delete" && (!fields.length || fields.some(field => !EDITABLE_NOTE_FIELDS.includes(field)))) {
        return reject("after contains no editable fields or contains unsupported fields");
      }
      if (fields.some(field => !validNumber(field, after[field]))) return reject("after contains an out-of-range note value");

      const notes = asArray(brief.tracks[track]);
      const targetId = text(raw.target && raw.target.noteId);
      let target = null;
      if (operation !== "add") {
        if (!targetId) return reject("target.noteId is required");
        const matches = notes.filter(note => text(note.id) === targetId);
        if (matches.length !== 1) return reject(matches.length ? "target note id is ambiguous" : "target note no longer exists");
        target = matches[0];
        const targetKey = track + ":" + targetId;
        if (seenTargets.has(targetKey)) return reject("multiple proposals target the same note; split them into one proposal");
        seenTargets.add(targetKey);
        const before = raw.before;
        if (!before || typeof before !== "object" || Array.isArray(before)) return reject("before values are required");
        const beforeFields = Object.keys(before);
        if (!beforeFields.length || beforeFields.some(field => !EDITABLE_NOTE_FIELDS.includes(field))) return reject("before contains unsupported fields");
        if (beforeFields.some(field => !sameValue(target[field], before[field]))) return reject("before values do not match the current note; refresh the AI brief");
      }
      if (operation === "add" && fields.some(field => !["pitch", "startBeat", "durationBeats", "velocity"].includes(field))) return reject("new note contains unsupported fields");
      if (operation === "add" && raw.target != null) return reject("add proposals must not specify a target");
      accepted.push({
        id: text(raw.id) || "proposal-" + (index + 1), track, operation,
        target: operation === "add" ? {} : { noteId: targetId },
        before: operation === "add" ? null : Object.fromEntries(Object.keys(raw.before).map(key => [key, raw.before[key]])),
        after: Object.fromEntries(fields.map(key => [key, Number(after[key])])),
        reason: text(raw.reason), expectedEffect: text(raw.expectedEffect),
        status: "ready"
      });
    });
    return { ok: issues.length === 0, proposals: accepted, issues, activeArrangement: text(brief.activeArrangement) };
  }



  function createProposalReview(brief, input) {
    const validation = validateArrangementProposals(brief, input);
    if (!validation.ok) return { ok: false, issues: validation.issues, error: validation.error, rows: [] };
    const rows = validation.proposals.map(proposal => {
      const current = proposal.operation === "add" ? null : asArray(brief.tracks[proposal.track]).find(note => text(note.id) === proposal.target.noteId);
      return {
        id: proposal.id, track: proposal.track, operation: proposal.operation,
        target: proposal.target, before: proposal.before,
        current: current ? copyNote(current) : null,
        after: proposal.after, reason: proposal.reason, expectedEffect: proposal.expectedEffect,
        status: "pending"
      };
    });
    return { ok: true, activeArrangement: validation.activeArrangement, rows, issues: [] };
  }

  // Produce a new track snapshot; never mutate the supplied brief or source project.
  // Only proposal IDs explicitly listed in approvedIds are applied.
  function applyApprovedProposals(brief, input, approvedIds) {
    const validation = validateArrangementProposals(brief, input);
    if (!validation.ok) return { ok: false, error: validation.error || "invalid-proposals", issues: validation.issues || [], appliedIds: [], tracks: null };
    const approved = new Set(asArray(approvedIds).map(text));
    const selected = validation.proposals.filter(proposal => approved.has(proposal.id));
    const tracks = {};
    TRACKS.forEach(track => { tracks[track] = asArray(brief.tracks[track]).map(copyNote); });
    const appliedIds = [];
    for (const proposal of selected) {
      const notes = tracks[proposal.track];
      if (proposal.operation === "add") {
        const noteId = "ai-" + proposal.id;
        if (notes.some(note => text(note.id) === noteId)) {
          return { ok: false, error: "generated-note-id-conflict", issues: [{ id: proposal.id, reason: "generated note id already exists" }], appliedIds: [], tracks: null };
        }
        notes.push({ id: noteId, ...proposal.after });
      } else {
        const index = notes.findIndex(note => text(note.id) === proposal.target.noteId);
        if (index < 0) return { ok: false, error: "stale-target", issues: [{ id: proposal.id, reason: "target note disappeared" }], appliedIds: [], tracks: null };
        if (proposal.operation === "delete") notes.splice(index, 1);
        else notes[index] = { ...notes[index], ...proposal.after };
      }
      appliedIds.push(proposal.id);
    }
    return { ok: true, activeArrangement: validation.activeArrangement, appliedIds, rejectedIds: validation.proposals.filter(p => !approved.has(p.id)).map(p => p.id), tracks };
  }

  const api = { createCanvasBrief, createArrangementBrief, buildPrompt, parseProposalPayload, validateArrangementProposals, createProposalReview, applyApprovedProposals, tracks: TRACKS.slice() };
  root.AIMusicBridge = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
