import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../apps/beat-lab.html", import.meta.url), "utf8");

test("AI proposal UI exposes paste, preview and explicit approval controls", () => {
  assert.match(html, /id="ai-proposal-json"/);
  assert.match(html, /id="ai-proposal-preview"/);
  assert.match(html, /id="ai-proposal-apply"/);
  assert.match(html, /function previewAIMusicProposals\(/);
  assert.match(html, /function applyAIMusicProposals\(/);
});

test("preview validates and renders text-only proposal content without applying changes", () => {
  const previewStart = html.indexOf("function previewAIMusicProposals()");
  const applyStart = html.indexOf("function applyAIMusicProposals()");
  assert.ok(previewStart >= 0 && applyStart > previewStart);
  const preview = html.slice(previewStart, applyStart);
  assert.match(preview, /createProposalReview/);
  assert.match(preview, /textContent/);
  assert.doesNotMatch(preview, /applyApprovedProposals|msRegister|buildExportData\(\)/);
});

test("only the explicit approval handler applies selected proposal IDs", () => {
  const applyStart = html.indexOf("function applyAIMusicProposals()");
  const handlerEnd = html.indexOf("document.getElementById('ai-proposal-preview')", applyStart);
  assert.ok(applyStart >= 0 && handlerEnd > applyStart);
  const apply = html.slice(applyStart, handlerEnd);
  assert.match(apply, /applyApprovedProposals/);
  assert.match(apply, /querySelectorAll/);
  assert.match(apply, /buildExportData\(\)/);
});

test("review is invalidated when the pasted AI JSON changes", () => {
  assert.match(html, /ai-proposal-json.*addEventListener\('input'/s);
  assert.match(html, /aiProposalReviewState=null;document\.getElementById\('ai-proposal-apply'\)\.disabled=true/);
});

test("approval rejects any arrangement data changed after preview", () => {
  assert.match(html, /function aiProposalSnapshotFingerprint\(brief\)/);
  assert.match(html, /snapshotFingerprint:aiProposalSnapshotFingerprint\(brief\)/);
  assert.match(html, /aiProposalSnapshotFingerprint\(brief\)!==aiProposalReviewState\.snapshotFingerprint/);
  assert.match(html, /instrumentSettings:brief\.instrumentSettings,project:brief\.project,lyrics:brief\.lyrics,structure:brief\.structure/);
});
