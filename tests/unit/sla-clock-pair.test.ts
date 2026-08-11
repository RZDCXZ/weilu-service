import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { SlaClockPair } from "@/components/sla/sla-clock-pair";
import type { ServiceRequestDetail } from "@/src/server/sandbox/types";

describe("共享双 SLA 账本", () => {
  it("同时展示日历、已用剩余、暂停证据和不可撤销阈值事实", () => {
    const sla = {
      cycleNumber: 1,
      responseTargetMinutes: 60,
      restorationTargetMinutes: 480,
      appliedCalendarVersion: "priority-v1",
      startedAt: "2026-08-11T02:30:00.000Z",
      responseStartedAt: "2026-08-11T02:30:00.000Z",
      restorationStartedAt: "2026-08-11T02:30:00.000Z",
      responseDueAt: "2026-08-11T03:30:00.000Z",
      restorationDueAt: "2026-08-11T11:30:00.000Z",
      responseStoppedAt: "2026-08-11T03:40:00.000Z",
      restorationStoppedAt: null,
      responseResult: "breached",
      restorationResult: null,
      response: {
        kind: "response",
        targetMinutes: 60,
        startedAt: "2026-08-11T02:30:00.000Z",
        calendarVersion: "priority-v1",
        elapsedMinutes: 70,
        remainingMinutes: 0,
        pausedMinutes: 0,
        dueAt: "2026-08-11T03:30:00.000Z",
        status: "breached",
        warning: {
          id: "warning-id",
          kind: "warning",
          thresholdPercent: 75,
          occurredAt: "2026-08-11T03:15:00.000Z",
          detectedAt: "2026-08-11T03:16:00.000Z",
          immutable: true,
        },
        breach: {
          id: "breach-id",
          kind: "breach",
          thresholdPercent: 100,
          occurredAt: "2026-08-11T03:30:00.000Z",
          detectedAt: "2026-08-11T03:31:00.000Z",
          immutable: true,
        },
        result: "breached",
        stoppedAt: "2026-08-11T03:40:00.000Z",
        activePause: null,
      },
      restoration: {
        kind: "restoration",
        targetMinutes: 480,
        startedAt: "2026-08-11T02:30:00.000Z",
        calendarVersion: "priority-v1",
        elapsedMinutes: 30,
        remainingMinutes: 450,
        pausedMinutes: 40,
        dueAt: "2026-08-11T11:30:00.000Z",
        status: "paused",
        warning: null,
        breach: null,
        result: null,
        stoppedAt: null,
        activePause: null,
      },
      pauses: [
        {
          id: "pause-id",
          requestId: "request-id",
          cycleNumber: 1,
          stateVersion: 2,
          status: "approved",
          reasonCode: "customer_access_unavailable",
          evidence: "客户书面确认今日停车区封闭，无法安排人员进入。",
          requestedBy: {
            identityKey: "dispatch",
            displayName: "罗宁",
            role: "调度",
          },
          requestedAt: "2026-08-11T03:00:00.000Z",
          startsAt: "2026-08-11T03:00:00.000Z",
          reviewedBy: {
            identityKey: "supervisor",
            displayName: "许峥",
            role: "主管",
          },
          reviewedAt: "2026-08-11T03:05:00.000Z",
          rejectionReason: null,
          endedBy: null,
          endedAt: null,
        },
      ],
    } satisfies ServiceRequestDetail["sla"];

    const markup = renderToStaticMarkup(createElement(SlaClockPair, { sla }));

    expect(markup).toContain("优先日历 · 每日 08:00–22:00");
    expect(markup).toContain("已计");
    expect(markup).toContain("剩余");
    expect(markup).toContain("75% 预警");
    expect(markup).toContain("100% 超时 · 不可撤销");
    expect(markup).toContain("客户无法进入现场");
    expect(markup).toContain("响应时钟从不暂停");
    expect(markup).not.toContain("库存不足");
  });

  it("把动态越线与已经固化的不可撤销超时事实分开表达", () => {
    const sla = {
      cycleNumber: 1,
      responseTargetMinutes: 15,
      restorationTargetMinutes: 480,
      appliedCalendarVersion: "safety-24x7-v1",
      startedAt: "2026-08-11T02:30:00.000Z",
      responseStartedAt: "2026-08-11T02:30:00.000Z",
      restorationStartedAt: "2026-08-11T02:30:00.000Z",
      responseDueAt: "2026-08-11T02:45:00.000Z",
      restorationDueAt: "2026-08-11T10:30:00.000Z",
      responseStoppedAt: null,
      restorationStoppedAt: null,
      responseResult: null,
      restorationResult: null,
      response: {
        kind: "response",
        targetMinutes: 15,
        startedAt: "2026-08-11T02:30:00.000Z",
        calendarVersion: "safety-24x7-v1",
        elapsedMinutes: 16,
        remainingMinutes: 0,
        pausedMinutes: 0,
        dueAt: "2026-08-11T02:45:00.000Z",
        status: "breached",
        warning: null,
        breach: null,
        result: null,
        stoppedAt: null,
        activePause: null,
      },
      restoration: null,
      pauses: [],
    } satisfies ServiceRequestDetail["sla"];

    const markup = renderToStaticMarkup(createElement(SlaClockPair, { sla }));

    expect(markup).toContain("已达 100% · 待固化");
    expect(markup).toContain("后台任务将固化不可撤销超时事实");
    expect(markup).not.toContain("已形成超时事实");
  });
});
