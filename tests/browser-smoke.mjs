import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const mime = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml"
};

const server = createServer(async (req, res) => {
  try {
    const pathname = decodeURIComponent(new URL(req.url, "http://127.0.0.1").pathname);
    const target = path.resolve(root, "." + pathname);
    if (target !== root && !target.startsWith(root + path.sep)) {
      res.writeHead(403).end("Forbidden");
      return;
    }
    const body = await readFile(target);
    res.writeHead(200, { "Content-Type": mime[path.extname(target)] || "application/octet-stream" });
    res.end(body);
  } catch {
    res.writeHead(404).end("Not Found");
  }
});

let browser;
let serverListening = false;
try {
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(4173, "127.0.0.1", resolve);
  });
  serverListening = true;
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const runtimeErrors = [];
  const consoleErrors = [];
  const consoleWarnings = [];
  const sampleFailures = [];
  const sampleHttpErrors = [];
  const sampleRequests = [];
  page.on("request", request => {
    if (/tonejs-instruments|salamander/i.test(request.url())) sampleRequests.push({ url: request.url(), method: request.method() });
  });
  page.on("requestfailed", request => {
    if (/tonejs-instruments|salamander|Tone\.js/i.test(request.url())) sampleFailures.push({ url: request.url(), error: request.failure()?.errorText });
  });
  page.on("response", response => {
    if (/tonejs-instruments|salamander/i.test(response.url()) && response.status() >= 400) sampleHttpErrors.push({ url: response.url(), status: response.status() });
  });
  page.on("pageerror", error => runtimeErrors.push(error.stack || error.message));
  page.on("console", message => {
    if (message.type() === "error") consoleErrors.push(message.text());
    if (message.type() === "warning" && message.text().includes("[music-suite]")) consoleWarnings.push(message.text());
  });

  await page.goto("http://127.0.0.1:4173/apps/composition-canvas.html", { waitUntil: "domcontentloaded" });
  await Promise.all([
    page.waitForURL(url => url.pathname.endsWith("/apps/beat-lab.html") && url.hash.includes("import="), { timeout: 15000 }),
    page.locator('button[onclick="openStandardTestSongInBeatLab()"]').click()
  ]);
  await page.waitForLoadState("domcontentloaded");
  await page.waitForFunction(() => typeof window.Tone === "function" || (window.Tone && typeof window.Tone.start === "function"), null, { timeout: 20000 });
  const toneOnBeatLab = await page.evaluate(() => typeof window.Tone !== "undefined");
  assert.equal(toneOnBeatLab, true, "Tone.js must load on BEAT//LAB");
  await page.waitForFunction(() => document.getElementById("test-route-intro")?.textContent.includes("標準テスト曲を受信"), null, { timeout: 10000 });
  await page.waitForFunction(() => document.getElementById("view-tracks")?.classList.contains("hidden") === false);
  const initialNavigation = await page.evaluate(() => ({
    activeTab: document.querySelector("#tabs .tab.active")?.id,
    cards: document.querySelectorAll("#view-tracks [data-track-card]").length,
    diagnosticVisible: document.getElementById("audio-diagnostic-panel")?.getClientRects().length > 0,
    mixVisible: document.getElementById("mixbar")?.getClientRects().length > 0,
    testPanelVisible: document.getElementById("test-route-panel")?.getClientRects().length > 0
  }));
  assert.equal(initialNavigation.activeTab, "tab-tracks", "six-track editor must be the initial active workspace");
  assert.equal(initialNavigation.cards, 6, "all six part cards must be present in the main workspace");
  assert.equal(initialNavigation.diagnosticVisible, false, "audio diagnostics must be hidden from the primary workflow");
  assert.equal(initialNavigation.mixVisible, false, "duplicate global mix controls must be hidden from the primary workflow");
  assert.equal(initialNavigation.testPanelVisible, true, "test route panel is shown only for test-mode imports");

  const audioDiagnosticReport = await page.evaluate(async () => {
    const output = await runAudioOutputDiagnostic();
    const tone = await runToneEngineDiagnostic();
    const tracks = await runTrackAudioDiagnostic();
    return { output, tone, tracks, status: document.getElementById("audio-diagnostic-status")?.textContent || "" };
  });
  assert.equal(audioDiagnosticReport.output?.rawState, "running", "Web Audio output context must be running");
  assert.equal(audioDiagnosticReport.tone?.rawState, "running", "Tone.js context must be running");
  assert.deepEqual(audioDiagnosticReport.tracks, ["メロディ", "ピアノ", "ギター", "ストリングス", "ベース", "ドラム"], "all six track diagnostics must be callable");
  await page.waitForTimeout(6400);
  const ensembleDiagnosticReport = await page.evaluate(async () => {
    const result = await runSimultaneousAudioDiagnostic();
    return { available: typeof runSimultaneousAudioDiagnostic === "function", meterAvailable: !!masterMeter, result };
  });
  assert.equal(ensembleDiagnosticReport.available, true, "six-track ensemble diagnostic must be available");
  assert.equal(ensembleDiagnosticReport.meterAvailable, true, "master output meter must be initialized");
  assert.deepEqual(ensembleDiagnosticReport.result?.tracks, ["メロディ", "ピアノ", "ギター", "ストリングス", "ベース", "ドラム"], "ensemble diagnostic must schedule all six tracks");
  await page.waitForFunction(() => !getAudioPlaybackDiagnostics().meterMonitoring, null, { timeout: 10000 });
  const audioStateAfterEnsemble = await page.evaluate(() => getAudioPlaybackDiagnostics());
  assert.equal(audioStateAfterEnsemble.meterMonitoring, false, "master meter monitor must stop after ensemble audition");

  const trackReport = await page.evaluate(() => {
    const arrangement = syncActiveArrangementTrackSnapshot();
    const tracks = arrangement?.tracks || {};
    const bassNotes = getPlayableBassNotes({ bass: tracks.bass }, APP.bars, APP.timeSig);
    const bassStarts = new Map();
    for (const note of bassNotes) {
      const key = Number(note.startBeat).toFixed(5);
      bassStarts.set(key, [...(bassStarts.get(key) || []), { id: note.id, pitch: note.pitch }]);
    }
    const duplicateBassStarts = [...bassStarts.entries()].filter(([, notes]) => notes.length > 1);
    return {
      melody: tracks.melody?.notes?.length || 0,
      piano: tracks.piano?.notes?.length || 0,
      guitar: tracks.guitar?.notes?.length || 0,
      strings: tracks.strings?.notes?.length || 0,
      bass: tracks.bass?.notes?.length || 0,
      drums: tracks.drums?.notes?.length || 0,
      bassNotes,
      duplicateBassStarts,
      bpm: document.getElementById("bpm-sl")?.value,
      imported: !!window.__compositionBaseProject
    };
  });
  assert.equal(trackReport.imported, true, "Composition Canvas project must reach BEAT//LAB");
  assert.deepEqual(trackReport.duplicateBassStarts, [], "monophonic bass must not schedule simultaneous attacks");
  for (const track of ["melody", "piano", "guitar", "strings", "bass", "drums"]) {
    assert.ok(trackReport[track] > 0, track + " track must contain playable notes; report=" + JSON.stringify(trackReport));
  }

  await page.locator('#tab-step').click();
  await page.locator('#drum-advanced-tools > summary').click();
  const playedVariants = [];
  for (const variant of ["A", "B", "C"]) {
    await page.locator("#drum-candidate-" + variant).click();
    await page.waitForFunction(expected => APP.activeDrumVariant === expected, variant, { timeout: 5000 });
    const variantTracks = await page.evaluate(() => {
      const tracks = syncActiveArrangementTrackSnapshot()?.tracks || {};
      return Object.fromEntries(["melody", "piano", "guitar", "bass", "strings", "drums"].map(name => [name, tracks[name]?.notes?.length || 0]));
    });
    for (const [name, count] of Object.entries(variantTracks)) assert.ok(count > 0, variant + " " + name + " track is empty");
    await page.locator("#play-btn").click();
    await page.waitForFunction(() => APP.playing === true, null, { timeout: 5000 });
    await page.waitForTimeout(700);
    await page.locator("#play-btn").click();
    await page.waitForFunction(() => APP.playing === false, null, { timeout: 5000 });
    playedVariants.push({ variant, tracks: variantTracks });
  }
  await page.locator("#guitar-volume").evaluate(el => { el.value = "55"; el.dispatchEvent(new Event("input", { bubbles: true })); });
  const volumeCheck = await page.evaluate(() => ({ guitar: document.getElementById("guitar-volume").value, mixStatus: document.getElementById("arrangement-mix-status")?.textContent || "" }));
  assert.equal(volumeCheck.guitar, "55", "guitar volume fader must accept live input");

  await page.locator('#tab-tracks').click();
  await page.waitForFunction(() => window.MusicSuiteTrackEditor?.getState()?.visibleTracks?.length === 6 && document.getElementById('view-tracks')?.classList.contains('hidden') === false);
  const sixTrackUi = await page.evaluate(() => ({
    cards: [...document.querySelectorAll("#view-tracks [data-track-card]")].map(card => ({
      id: card.dataset.trackCard,
      visible: card.getClientRects().length > 0,
      enabled: card.querySelector("[data-track-enabled]")?.checked,
      volume: card.querySelector("[data-track-volume]")?.value
    })),
    drumGridMounted: document.querySelector("#track-editor-drum-host #step-grid-wrap") !== null,
    drumGridRows: document.querySelectorAll("#track-editor-drum-host .step-row").length,
    selectedVariant: document.getElementById("track-editor-variant")?.value
  }));
  assert.deepEqual(sixTrackUi.cards.map(card => card.id), ["melody", "piano", "guitar", "bass", "strings", "drums"]);
  assert.ok(sixTrackUi.cards.every(card => card.visible), "all six editor cards must be simultaneously visible");
  const perPartControls = await page.evaluate(() => Object.fromEntries(
    ["melody","piano","guitar","bass","strings","drums"].map(id => {
      const card = document.querySelector('[data-track-card="'+id+'"]');
      return [id, {
        audition: !!card?.querySelector('[data-action="audition"]'),
        enabled: !!card?.querySelector('[data-track-enabled]'),
        volume: !!card?.querySelector('[data-track-volume]'),
        add: id === "drums" || !!card?.querySelector('[data-action="add"]'),
        update: id === "drums" || !!card?.querySelector('[data-action="update"]'),
        delete: id === "drums" || !!card?.querySelector('[data-action="delete"]')
      }];
    })
  ));
  assert.ok(Object.values(perPartControls).every(c => Object.values(c).every(Boolean)),
    "every part must expose its own audition, ON/OFF, volume and editing actions");
  const drumPanelPlacement = await page.evaluate(() => ({
    arranger: document.getElementById("drum-idea-panel")?.closest("#drum-advanced-tools")?.id,
    candidates: document.getElementById("drum-candidate-panel")?.closest("#drum-advanced-tools")?.id,
    variation: document.getElementById("variationbar")?.closest("#drum-advanced-tools")?.id,
    arrangement: document.getElementById("arrangementbar")?.closest("#drum-advanced-tools")?.id,
    allOutsideTrackEditor: ["drum-idea-panel","drum-candidate-panel","variationbar","arrangementbar"].every(id => !document.getElementById("view-tracks")?.contains(document.getElementById(id)))
  }));
  assert.deepEqual(
    [drumPanelPlacement.arranger,drumPanelPlacement.candidates,drumPanelPlacement.variation,drumPanelPlacement.arrangement],
    ["drum-advanced-tools","drum-advanced-tools","drum-advanced-tools","drum-advanced-tools"],
    "all drum-only panels must be descendants of the DRUM STEP advanced section"
  );
  assert.equal(drumPanelPlacement.allOutsideTrackEditor,true,
    "drum-only panels must not be rendered inside the six-track primary workspace");
  assert.ok(sixTrackUi.cards.every(card => card.enabled === true), "all six tracks must start enabled");
  assert.equal(sixTrackUi.drumGridMounted, true, "existing STEP grid must be mounted inside the drums card");
  assert.ok(sixTrackUi.drumGridRows > 0, "drum STEP rows must remain editable");
  const busMixCheck = await page.evaluate(() => {
    const ids = ["melody", "piano", "guitar", "bass", "strings", "drums"];
    const results = ids.map(id => {
      const buses = { melody: melodyBus, piano: pianoBus, guitar: guitarBus, bass: bassBus, strings: stringsBus, drums: drumBus };
      const bus = buses[id];
      const slider = document.getElementById(id === "drums" ? "drum-volume" : id+"-volume");
      if (!bus || !slider) return { id, available: false };
      const before = bus.gain.value;
      slider.value = "23";
      slider.dispatchEvent(new Event("input", { bubbles: true }));
      const profileGain = ARRANGEMENT_MIX_PROFILES[APP.activeDrumVariant || "A"].gain[id === "drums" ? "drum" : id];
      return new Promise(resolve => setTimeout(() => {
        const after = bus.gain.value;
        slider.value = "70";
        slider.dispatchEvent(new Event("input", { bubbles: true }));
        resolve({ id, available: true, before, after, expected: .23 * profileGain });
      }, 180));

    });
    return Promise.all(results);
  });
  assert.ok(busMixCheck.every(result => result.available && Math.abs(result.after - result.expected) < .08), "each volume fader must change its actual audio bus gain");
  const independentMix = await page.evaluate(() => {
    const ids = ["melody", "piano", "guitar", "bass", "strings", "drums"];
    const results = ids.map(id => {
      const card = document.querySelector('[data-track-card="'+id+'"]');
      const enabled = card.querySelector("[data-track-enabled]");
      enabled.checked = false;
      enabled.dispatchEvent(new Event("change", { bubbles: true }));
      const globalEnabled = document.getElementById(id === "drums" ? "drums-enabled" : id+"-enabled").checked;
      const volume = card.querySelector("[data-track-volume]");
      volume.value = "41";
      volume.dispatchEvent(new Event("input", { bubbles: true }));
      const globalVolume = document.getElementById(id === "drums" ? "drum-volume" : id+"-volume").value;
      enabled.checked = true;
      enabled.dispatchEvent(new Event("change", { bubbles: true }));
      volume.value = "70";
      volume.dispatchEvent(new Event("input", { bubbles: true }));
      return { id, globalEnabled, globalVolume };
    });
    const cell = document.querySelector("#track-editor-drum-host .sc");
    const cellId = cell?.id;
    const before = cellId ? APP.pattern[cellId.replace(/^sc-/, "").replace(/-(\d+)$/, ":$1")] || 0 : 0;
    cell?.click();
    const after = cellId ? APP.pattern[cellId.replace(/^sc-/, "").replace(/-(\d+)$/, ":$1")] || 0 : 0;
    return { results, drumCellChanged: after !== before };
  });
  assert.ok(independentMix.results.every(result => result.globalEnabled === false && result.globalVolume === "41"), "each card ON/OFF and volume must update its own mix controls");
  assert.equal(independentMix.drumCellChanged, true, "drum STEP clicks must edit the active pattern from the integrated card");
  const noteEditReports = await page.evaluate(() => {
    const ids = ["melody", "piano", "guitar", "bass", "strings"];
    return ids.map(id => {
      const card = document.querySelector('[data-track-card="'+id+'"]');
      const notes = APP.arrangements[APP.activeDrumVariant].tracks[id].notes;
      const before = notes.length;
      card.querySelector('[data-field="pitch"]').value = id === "bass" ? "40" : "64";
      card.querySelector('[data-field="start"]').value = "0";
      card.querySelector('[data-field="duration"]').value = "1";
      card.querySelector('[data-field="velocity"]').value = "92";
      card.querySelector('[data-action="add"]').click();
      const afterAdd = APP.arrangements[APP.activeDrumVariant].tracks[id].notes.length;
      card.querySelector('[data-field="pitch"]').value = id === "bass" ? "41" : "65";
      card.querySelector('[data-action="update"]').click();
      const updatedPitch = APP.arrangements[APP.activeDrumVariant].tracks[id].notes.at(-1).pitch;
      card.querySelector('[data-action="delete"]').click();
      const afterDelete = APP.arrangements[APP.activeDrumVariant].tracks[id].notes.length;
      return { id, before, afterAdd, updatedPitch, afterDelete };
    });
  });
  for (const report of noteEditReports) {
    assert.equal(report.afterAdd, report.before + 1, report.id + " add must update the active snapshot");
    assert.equal(report.updatedPitch, report.id === "bass" ? 41 : 65, report.id + " update must change pitch");
    assert.equal(report.afterDelete, report.before, report.id + " delete must remove the note");
  }
  const individualAuditions = await page.evaluate(async () => {
    const ids = ["melody", "piano", "guitar", "bass", "strings", "drums"];
    const results = [];
    for (const id of ids) {
      try {
        await MusicSuiteTrackEditor.audition(id);
        results.push({ id, status: "resolved" });
      } catch (error) {
        results.push({ id, status: "rejected", error: error.message });
      }
    }
    return results;
  });
  assert.ok(individualAuditions.every(result => result.status === "resolved"), "all six individual audition actions must resolve");
  const individualStopReport = await page.evaluate(async () => {
    const loaded = await loadDrumSampleKit();
    if (!loaded || !drumSamplesReady) return {
      setupFailed: true, loaded, drumSamplesReady,
      diagnostics: window.__drumSampleKitDiagnostics || null,
      audio: getAudioContextDiagnostics(),
      format: document.getElementById("drum-sample-format")?.value || null,
      status: document.getElementById("audio-diagnostic-status")?.textContent || null
    };
    const proto = AudioBufferSourceNode.prototype;
    const originalStart = proto.start;
    const originalStop = proto.stop;
    let starts = 0, stops = 0;
    proto.start = function(...args) { starts++; return originalStart.apply(this, args); };
    proto.stop = function(...args) { stops++; return originalStop.apply(this, args); };
    try {
      await MusicSuiteTrackEditor.audition("drums");
      for (let i = 0; i < 80 && starts === 0; i++) await new Promise(resolve => setTimeout(resolve, 25));
      const sampleStartsBeforeStop = starts;
      document.querySelector('[data-track-card="drums"] [data-action="stop-audition"]').click();
      await new Promise(resolve => setTimeout(resolve, 40));
      const drumSampleStops = stops;
      let synthDisposals = 0;
      const dispose = Tone.PolySynth.prototype.dispose;
      Tone.PolySynth.prototype.dispose = function(...args) { synthDisposals++; return dispose.apply(this, args); };
      try {
        await MusicSuiteTrackEditor.audition("melody");
        await new Promise(resolve => setTimeout(resolve, 100));
        document.querySelector('[data-track-card="melody"] [data-action="stop-audition"]').click();
        await new Promise(resolve => setTimeout(resolve, 40));
      } finally {
        Tone.PolySynth.prototype.dispose = dispose;
      }
      return { sampleStartsBeforeStop, drumSampleStops, synthDisposals };
    } finally {
      proto.start = originalStart;
      proto.stop = originalStop;
      MusicSuiteTrackEditor.stopPreview();
    }
  });
  assert.equal(individualStopReport.setupFailed, undefined, "CC0 sample setup diagnostics: " + JSON.stringify(individualStopReport));
  assert.ok(individualStopReport.sampleStartsBeforeStop > 0, "individual drum audition must start decoded CC0 sample sources");
  assert.ok(individualStopReport.drumSampleStops > 0, "individual stop must stop active decoded drum sample sources");
  assert.ok(individualStopReport.synthDisposals > 0, "individual stop must dispose active synth voices");

  const independentSnapshots = await page.evaluate(() => {
    const active = APP.activeDrumVariant;
    const beforeA = APP.arrangements.A.tracks.piano.notes.length;
    const beforeB = APP.arrangements.B.tracks.piano.notes.length;
    const select = document.getElementById("track-editor-variant");
    select.value = "B";
    select.dispatchEvent(new Event("change", { bubbles: true }));
    const bAfterSwitch = APP.activeDrumVariant === "B" && APP.arrangements.B.tracks.piano.notes.length === beforeB;
    const card = document.querySelector('[data-track-card="piano"]');
    card.querySelector('[data-field="pitch"]').value = "67";
    card.querySelector('[data-field="start"]').value = "1";
    card.querySelector('[data-field="duration"]').value = "1";
    card.querySelector('[data-field="velocity"]').value = "88";
    card.querySelector('[data-action="add"]').click();
    const bAfterEdit = APP.arrangements.B.tracks.piano.notes.length;
    const aUnchanged = APP.arrangements.A.tracks.piano.notes.length === beforeA;
    select.value = active;
    select.dispatchEvent(new Event("change", { bubbles: true }));
    return { active, beforeA, beforeB, bAfterSwitch, bAfterEdit, aUnchanged, restoredVariant: APP.activeDrumVariant };
  });
  assert.equal(independentSnapshots.bAfterSwitch, true, "switching to B must preserve its own piano snapshot");
  assert.equal(independentSnapshots.bAfterEdit, independentSnapshots.beforeB + 1, "B piano edit must update only B");
  assert.equal(independentSnapshots.aUnchanged, true, "editing B must not mutate A");
  assert.equal(independentSnapshots.restoredVariant, independentSnapshots.active);
  const persistenceRoundTrip = await page.evaluate(() => {
    const exported = JSON.parse(JSON.stringify(buildExportData()));
    const before = Object.fromEntries(["A", "B", "C"].map(id => [id,
      Object.fromEntries(["melody", "piano", "guitar", "bass", "strings", "drums"].map(track => [track, exported.arrangements[id].tracks[track].notes.length]))
    ]));
    restoreSongArrangement(exported.arrangement, exported);
    const after = Object.fromEntries(["A", "B", "C"].map(id => [id,
      Object.fromEntries(["melody", "piano", "guitar", "bass", "strings", "drums"].map(track => [track, APP.arrangements[id].tracks[track].notes.length]))
    ]));
    return { active: APP.activeDrumVariant, expectedActive: exported.activeArrangement, before, after };
  });
  assert.equal(persistenceRoundTrip.active, persistenceRoundTrip.expectedActive, "active A/B/C selection must survive project reload");
  assert.deepEqual(persistenceRoundTrip.after, persistenceRoundTrip.before, "JSON save/reload must preserve every track in all A/B/C snapshots");
  const legacyRepair = await page.evaluate(() => {
    const legacy = JSON.parse(JSON.stringify(buildExportData()));
    delete legacy.arrangements.B.tracks.guitar;
    legacy.arrangements.B.tracks.strings = { notes: [] };
    restoreSongArrangement(legacy.arrangement, legacy);
    return {
      missingGuitarRebuilt: APP.arrangements.B.tracks.guitar.notes.length > 0,
      explicitEmptyStringsPreserved: APP.arrangements.B.tracks.strings.notes.length === 0
    };
  });
  assert.equal(legacyRepair.missingGuitarRebuilt, true, "missing legacy track data must be reconstructed from project harmony");
  assert.equal(legacyRepair.explicitEmptyStringsPreserved, true, "an intentional empty track must not be auto-filled");
  const persistedProjectName = await page.evaluate(() => document.getElementById("project-name").value);
  const persistedBeforeReload = await page.evaluate(name => {
    const projects = JSON.parse(localStorage.getItem("msuite_projects") || "[]");
    const saved = projects.find(project => project.name === name);
    return {
      found: !!saved,
      variants: ["A", "B", "C"].map(id => Object.fromEntries(
        ["melody", "piano", "guitar", "bass", "strings", "drums"].map(track => [track, saved?.arrangements?.[id]?.tracks?.[track]?.notes?.length ?? -1])
      ))
    };
  }, persistedProjectName);
  assert.equal(persistedBeforeReload.found, true, "edited composition must be saved to the local project library");
  assert.ok(persistedBeforeReload.variants.every(variant => Object.values(variant).every(count => count >= 0)), "local save must retain all six tracks for A/B/C");
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => !!document.getElementById("project-name") && !!window.MusicSuiteTrackEditor, null, { timeout: 15000 });
  const persistedAfterReload = await page.evaluate(name => {
    const projects = JSON.parse(localStorage.getItem("msuite_projects") || "[]");
    const saved = projects.find(project => project.name === name);
    return {
      found: !!saved,
      variants: ["A", "B", "C"].map(id => Object.fromEntries(
        ["melody", "piano", "guitar", "bass", "strings", "drums"].map(track => [track, saved?.arrangements?.[id]?.tracks?.[track]?.notes?.length ?? -1])
      ))
    };
  }, persistedProjectName);
  assert.deepEqual(persistedAfterReload, persistedBeforeReload, "local project library must preserve all six A/B/C tracks across a real page reload");
  const allSnapshotExport = await page.evaluate(() => {
    const data = buildExportData();
    return {
      active: data.activeArrangement,
      variants: ["A", "B", "C"].map(id => ({
        id,
        tracks: ["melody", "piano", "guitar", "bass", "strings", "drums"].filter(name => Array.isArray(data.arrangements?.[id]?.tracks?.[name]?.notes))
      }))
    };
  });
  assert.deepEqual(allSnapshotExport.variants.map(v => v.tracks), Array(3).fill(["melody", "piano", "guitar", "bass", "strings", "drums"]), "JSON export must preserve all six tracks for A/B/C");
  await page.locator("#tab-step").click();
  await page.waitForFunction(() => document.querySelector("#view-step #step-grid-wrap") !== null);
  await page.evaluate(() => { getPianoSampler(); getGuitarSampler(); getElectricGuitarSampler(); getBassSampler(); });
  await page.waitForTimeout(20000);
  const samplerStatus = await page.evaluate(() => ({
    piano: !!pianoSamplerReady,
    acousticGuitar: !!guitarSamplerReady,
    electricGuitar: !!electricGuitarSamplerReady,
    bass: !!bassSamplerReady
  }));

  // A separate, clean browser context verifies the no-import standalone path.
  const standalonePage = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const standaloneRuntimeErrors = [];
  standalonePage.on("pageerror", error => standaloneRuntimeErrors.push(error.stack || error.message));
  await standalonePage.goto("http://127.0.0.1:4173/apps/beat-lab.html", { waitUntil: "domcontentloaded" });
  await standalonePage.waitForFunction(() =>
    !!window.MusicSuiteStandaloneArrangementGenerator &&
    !!APP.arrangements?.A?.tracks &&
    !!APP.arrangements?.B?.tracks &&
    !!APP.arrangements?.C?.tracks
  , null, { timeout: 15000 });
  const standaloneReport = await standalonePage.evaluate(() => {
    const names = ["melody", "piano", "guitar", "bass", "strings", "drums"];
    const counts = Object.fromEntries(["A", "B", "C"].map(variant => [
      variant,
      Object.fromEntries(names.map(name => [name, APP.arrangements[variant]?.tracks?.[name]?.notes?.length ?? -1]))
    ]));
    const source = window.__compositionBaseProject?.source;
    selectDrumCandidate("B");
    const switchedToB = APP.activeDrumVariant === "B";
    selectDrumCandidate("C");
    const switchedToC = APP.activeDrumVariant === "C";
    return { source, bars: APP.bars, timeSig: APP.timeSig, counts, switchedToB, switchedToC };
  });
  assert.equal(standaloneReport.source, "beat-lab-standalone", "a no-import launch must seed standalone material");
  assert.ok(standaloneReport.bars > 0 && standaloneReport.timeSig > 0, "standalone timeline must remain valid");
  for (const variant of ["A", "B", "C"]) {
    for (const track of ["melody", "piano", "guitar", "bass", "strings", "drums"]) {
      assert.ok(standaloneReport.counts[variant][track] > 0,
        "standalone " + variant + " must contain notes for " + track);
    }
  }
  assert.equal(standaloneReport.switchedToB, true, "standalone launch must switch to B");
  assert.equal(standaloneReport.switchedToC, true, "standalone launch must switch to C");
  assert.deepEqual(standaloneRuntimeErrors, [], "Standalone launch runtime errors:\\n" + standaloneRuntimeErrors.join("\\n"));
  await standalonePage.close();

  assert.deepEqual(runtimeErrors, [], "Browser runtime errors detected:\n" + runtimeErrors.join("\n\n"));
  assert.deepEqual(consoleWarnings, [], "Instrument sampler initialization warnings detected:\n" + consoleWarnings.join("\n\n"));
  assert.deepEqual(sampleFailures, [], "Instrument sample requests failed:\n" + JSON.stringify(sampleFailures));
  assert.deepEqual(sampleHttpErrors, [], "Instrument samples returned HTTP errors:\n" + JSON.stringify(sampleHttpErrors));
  assert.deepEqual(samplerStatus, { piano: true, acousticGuitar: true, electricGuitar: true, bass: true }, "all four sample instruments must finish loading");
  console.log("BROWSER_SMOKE_OK " + JSON.stringify({ toneOnBeatLab, audioDiagnosticReport, ensembleDiagnosticReport, audioStateAfterEnsemble, trackReport, playedVariants, volumeCheck, samplerStatus, standaloneReport, sampleRequests: sampleRequests.length, sampleFailures, sampleHttpErrors, runtimeErrors: runtimeErrors.length, consoleErrors, consoleWarnings }));
} finally {
  if (browser) await browser.close();
  if (serverListening) await new Promise(resolve => server.close(resolve));
}
