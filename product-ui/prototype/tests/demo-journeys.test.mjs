import assert from "node:assert/strict";
import test from "node:test";
import { fullJourney, quickJourney } from "../src/data.js";

const expectedFullScreens = [
  "WL-SAL03",
  "WL-ENG04",
  "WL-SAL09",
  "WL-CUS12",
  "WL-CUS03",
  "WL-CUS04",
  "WL-DSP04",
  "WL-DSP07",
  "WL-ENG08",
  "WL-CUS07",
  "WL-SUP04",
  "WL-WHS03",
  "WL-ENG09",
  "WL-CUS10",
  "WL-SUP10",
];

const expectedQuickScreens = [
  "WL-CUS04",
  "WL-CUS05",
  "WL-DSP04",
  "WL-DSP07",
  "WL-ENG02",
  "WL-ENG08",
  "WL-CUS07",
  "WL-SUP04",
  "WL-ENG10",
  "WL-WHS03",
  "WL-WHS04",
  "WL-ENG09",
  "WL-CUS10",
  "WL-SUP12",
];

test("prototype uses the canonical 15-step full journey", () => {
  assert.deepEqual(fullJourney.map((step) => step.id), expectedFullScreens);
});

test("prototype uses the canonical 14-step quick journey", () => {
  assert.deepEqual(quickJourney.map((step) => step.id), expectedQuickScreens);
});

test("every journey step carries UI evidence and blocked recovery", () => {
  for (const step of [...fullJourney, ...quickJourney]) {
    assert.match(step.label, /\S/);
    assert.match(step.evidence, /\S/);
    assert.match(step.blockedRecovery, /\S/);
    assert.ok(step.role, `${step.id} should map to a prototype role`);
  }
});
