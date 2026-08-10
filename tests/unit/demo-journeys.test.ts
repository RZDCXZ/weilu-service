import { describe, expect, it } from "vitest";

import { demoJourneys, type DemoJourneyCollection } from "@/lib/demo-api";

const fullScreens = [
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

const quickScreens = [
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

describe("USER_FLOWS 单一导览来源", () => {
  it("以 typed JSON 固定完整 15 步与快速 14 步顺序", () => {
    const typedJourneys: DemoJourneyCollection = demoJourneys;

    expect(typedJourneys.full.steps.map((step) => step.screen)).toEqual(
      fullScreens,
    );
    expect(typedJourneys.quick.steps.map((step) => step.screen)).toEqual(
      quickScreens,
    );
    expect(typedJourneys.full.steps).toHaveLength(15);
    expect(typedJourneys.quick.steps).toHaveLength(14);
  });

  it.each(["full", "quick"] as const)(
    "%s 每一步都包含界面、身份、动作、证据与受阻恢复",
    (mode) => {
      const journey = demoJourneys[mode];
      expect(journey.entryScreen).toBe(journey.steps[0]?.screen);
      expect(journey.entryIdentity).toBe(journey.steps[0]?.identity);
      expect(journey.label).not.toBe("");
      expect(journey.duration).not.toBe("");

      for (const step of journey.steps) {
        expect(step.screen).toMatch(/^WL-/);
        expect(step.relatedScreens).toEqual(expect.any(Array));
        expect(step.identity).not.toBe("");
        expect(step.person).not.toBe("");
        expect(step.role).not.toBe("");
        expect(step.action).not.toBe("");
        expect(step.evidence).not.toBe("");
        expect(step.blockedRecovery).not.toBe("");
      }
    },
  );

  it("把同一步的补充页面保留为 relatedScreens", () => {
    expect(demoJourneys.full.steps[11]).toMatchObject({
      screen: "WL-WHS03",
      relatedScreens: ["WL-WHS04"],
    });
    expect(demoJourneys.full.steps[14]).toMatchObject({
      screen: "WL-SUP10",
      relatedScreens: ["WL-SUP12"],
    });
  });
});
