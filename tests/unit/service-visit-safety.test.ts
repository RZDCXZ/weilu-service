import { describe, expect, it } from "vitest";

import { safetyTransferGuardState } from "@/lib/service-visit-safety";

describe("安全工单转派界面边界", () => {
  it("历史普通访问与后续首次隔离完成后不再锁住转派", () => {
    expect(
      safetyTransferGuardState({
        safetyHazard: true,
        isSupervisor: true,
        safetyQualificationExpiresAt: "2027-01-01T00:00:00.000Z",
        asOf: "2026-08-11T06:00:00.000Z",
        visits: [
          {
            physicalIsolation: null,
            physicalIsolationRequired: false,
          },
          {
            physicalIsolation: { version: 1 },
            physicalIsolationRequired: false,
          },
        ],
      }),
    ).toEqual({
      awaitingFirstIsolation: false,
      qualificationHandoffAlreadyRecorded: false,
      qualificationHandoffAvailable: false,
      transferBlocked: false,
    });
  });

  it("仅主管可在当前工程师资格已过期时启用受控交接", () => {
    const input = {
      safetyHazard: true,
      safetyQualificationExpiresAt: "2026-08-11T02:29:59.000Z",
      asOf: "2026-08-11T02:30:00.000Z",
      visits: [
        {
          physicalIsolation: null,
          physicalIsolationRequired: true,
        },
      ],
    };

    expect(safetyTransferGuardState({ ...input, isSupervisor: false })).toEqual(
      {
        awaitingFirstIsolation: true,
        qualificationHandoffAlreadyRecorded: false,
        qualificationHandoffAvailable: false,
        transferBlocked: true,
      },
    );
    expect(safetyTransferGuardState({ ...input, isSupervisor: true })).toEqual({
      awaitingFirstIsolation: true,
      qualificationHandoffAlreadyRecorded: false,
      qualificationHandoffAvailable: true,
      transferBlocked: false,
    });
  });

  it("已有资格到期交接事实时，主管也不能连续交接推迟首次隔离", () => {
    expect(
      safetyTransferGuardState({
        safetyHazard: true,
        isSupervisor: true,
        safetyQualificationExpiresAt: "2026-08-11T02:29:59.000Z",
        asOf: "2026-08-11T05:30:00.000Z",
        visits: [
          {
            physicalIsolation: null,
            physicalIsolationRequired: false,
            physicalIsolationQualificationHandoff: { immutable: true },
          },
          {
            physicalIsolation: null,
            physicalIsolationRequired: true,
          },
        ],
      }),
    ).toEqual({
      awaitingFirstIsolation: true,
      qualificationHandoffAlreadyRecorded: true,
      qualificationHandoffAvailable: false,
      transferBlocked: true,
    });
  });
});
