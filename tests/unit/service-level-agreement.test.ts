import { describe, expect, it } from "vitest";

import {
  addServiceMinutes,
  calculateSlaProgress,
  getSlaTargets,
  isAllowedRestorationPauseReason,
  serviceMinutesBetween,
} from "@/src/server/sla/service-level-agreement";

describe("服务日历", () => {
  it.each([
    [
      "标准日历开门前",
      "2026-08-10T00:00:00.000Z",
      60,
      "standard-v1",
      "2026-08-10T02:00:00.000Z",
    ],
    [
      "标准日历恰在开门",
      "2026-08-10T01:00:00.000Z",
      60,
      "standard-v1",
      "2026-08-10T02:00:00.000Z",
    ],
    [
      "标准日历恰在关门",
      "2026-08-10T10:00:00.000Z",
      60,
      "standard-v1",
      "2026-08-11T02:00:00.000Z",
    ],
    [
      "标准日历周日",
      "2026-08-16T02:00:00.000Z",
      60,
      "standard-v1",
      "2026-08-17T02:00:00.000Z",
    ],
    [
      "优先日历开门前",
      "2026-08-10T23:00:00.000Z",
      60,
      "priority-v1",
      "2026-08-11T01:00:00.000Z",
    ],
    [
      "优先日历恰在关门",
      "2026-08-11T14:00:00.000Z",
      60,
      "priority-v1",
      "2026-08-12T01:00:00.000Z",
    ],
    [
      "优先日历周日照常营业",
      "2026-08-16T00:00:00.000Z",
      60,
      "priority-v1",
      "2026-08-16T01:00:00.000Z",
    ],
    [
      "安全日历跨午夜",
      "2026-08-16T23:30:00.000Z",
      60,
      "safety-24x7-v1",
      "2026-08-17T00:30:00.000Z",
    ],
  ] as const)(
    "穷举营业边界：%s",
    (_label, startedAt, minutes, calendar, dueAt) => {
      expect(
        addServiceMinutes(new Date(startedAt), minutes, calendar).toISOString(),
      ).toBe(dueAt);
    },
  );

  it("标准服务在周六下班后从周一营业开始继续计算", () => {
    expect(
      addServiceMinutes(
        new Date("2026-08-15T10:30:00.000Z"),
        4 * 60,
        "standard-v1",
      ).toISOString(),
    ).toBe("2026-08-17T05:00:00.000Z");
  });

  it("优先服务跨日时只消耗每日 08:00–22:00", () => {
    expect(
      addServiceMinutes(
        new Date("2026-08-11T13:30:00.000Z"),
        2 * 60,
        "priority-v1",
      ).toISOString(),
    ).toBe("2026-08-12T01:30:00.000Z");
  });

  it("安全危险按全天候自然分钟计算", () => {
    expect(
      addServiceMinutes(
        new Date("2026-08-15T15:55:00.000Z"),
        8 * 60,
        "safety-24x7-v1",
      ).toISOString(),
    ).toBe("2026-08-15T23:55:00.000Z");
  });

  it("已用服务分钟排除标准日历的周日和非营业时段", () => {
    expect(
      serviceMinutesBetween(
        new Date("2026-08-15T09:00:00.000Z"),
        new Date("2026-08-17T02:00:00.000Z"),
        "standard-v1",
      ),
    ).toBe(120);
  });
});

describe("恢复 SLA 暂停", () => {
  it.each([
    "customer_access_unavailable",
    "customer_rescheduled",
    "awaiting_paid_repair_decision",
    "external_power_outage",
  ])("允许有据的客户或外部依赖理由：%s", (reason) => {
    expect(isAllowedRestorationPauseReason(reason)).toBe(true);
  });

  it.each([
    "engineer_unavailable",
    "dispatch_omission",
    "provider_approval",
    "inventory_shortage",
    "procurement_wait",
  ])("服务商内部延误不能暂停：%s", (reason) => {
    expect(isAllowedRestorationPauseReason(reason)).toBe(false);
  });

  it("只从恢复时限扣除获批暂停并顺延截止", () => {
    expect(
      calculateSlaProgress({
        clock: "restoration",
        startedAt: new Date("2026-08-10T01:00:00.000Z"),
        targetMinutes: 240,
        calendarVersion: "standard-v1",
        asOf: new Date("2026-08-10T04:00:00.000Z"),
        pauses: [
          {
            startedAt: new Date("2026-08-10T02:00:00.000Z"),
            endedAt: new Date("2026-08-10T03:00:00.000Z"),
          },
        ],
      }),
    ).toEqual({
      elapsedMinutes: 120,
      remainingMinutes: 120,
      pausedMinutes: 60,
      threshold: "on_track",
      dueAt: new Date("2026-08-10T06:00:00.000Z"),
    });
  });

  it("响应时限永不扣除暂停", () => {
    expect(
      calculateSlaProgress({
        clock: "response",
        startedAt: new Date("2026-08-10T01:00:00.000Z"),
        targetMinutes: 240,
        calendarVersion: "standard-v1",
        asOf: new Date("2026-08-10T04:00:00.000Z"),
        pauses: [
          {
            startedAt: new Date("2026-08-10T02:00:00.000Z"),
            endedAt: new Date("2026-08-10T03:00:00.000Z"),
          },
        ],
      }),
    ).toMatchObject({
      elapsedMinutes: 180,
      remainingMinutes: 60,
      pausedMinutes: 0,
      threshold: "warning",
      dueAt: new Date("2026-08-10T05:00:00.000Z"),
    });
  });
});

describe("SLA 矩阵", () => {
  it.each([
    ["safety_hazard", "standard", 15, 480, "safety-24x7-v1"],
    ["unavailable", "standard", 240, 960, "standard-v1"],
    ["unavailable", "priority", 60, 480, "priority-v1"],
    ["degraded", "standard", 480, 1_920, "standard-v1"],
    ["degraded", "priority", 120, 960, "priority-v1"],
    ["consultation", "standard", 480, null, "standard-v1"],
    ["consultation", "priority", 240, null, "priority-v1"],
  ] as const)(
    "%s / %s 使用完整且版本化的目标",
    (severity, serviceLevel, response, restoration, calendar) => {
      expect(getSlaTargets(severity, serviceLevel)).toEqual({
        responseMinutes: response,
        restorationMinutes: restoration,
        calendarVersion: calendar,
      });
    },
  );
});
