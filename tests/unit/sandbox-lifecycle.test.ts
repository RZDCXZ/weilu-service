import { describe, expect, it } from "vitest";

import { getSandboxLifecycle } from "@/lib/sandbox-lifecycle";

const NOW = Date.parse("2026-08-10T12:00:00.000Z");
const MINUTE = 60_000;

function expiresIn(milliseconds: number) {
  return new Date(NOW + milliseconds).toISOString();
}

describe("沙箱剩余时间状态", () => {
  it.each([
    [60 * MINUTE + 1, "normal"],
    [60 * MINUTE, "hour"],
    [10 * MINUTE + 1, "hour"],
    [10 * MINUTE, "ten"],
    [1, "ten"],
    [0, "expired"],
    [-1, "expired"],
  ] as const)("剩余 %i 毫秒时进入 %s", (remaining, phase) => {
    expect(getSandboxLifecycle(expiresIn(remaining), NOW).phase).toBe(phase);
  });

  it("用显式 now 生成稳定的剩余时间和显示值", () => {
    expect(getSandboxLifecycle(expiresIn(60 * MINUTE), NOW)).toEqual({
      phase: "hour",
      remainingMs: 60 * MINUTE,
      display: "01:00",
    });
    expect(getSandboxLifecycle(expiresIn(10 * MINUTE), NOW)).toEqual({
      phase: "ten",
      remainingMs: 10 * MINUTE,
      display: "00:10",
    });
    expect(getSandboxLifecycle(expiresIn(1), NOW)).toEqual({
      phase: "ten",
      remainingMs: 1,
      display: "00:01",
    });
    expect(getSandboxLifecycle(expiresIn(0), NOW)).toEqual({
      phase: "expired",
      remainingMs: 0,
      display: "00:00",
    });
  });
});
