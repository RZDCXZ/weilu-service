import { describe, expect, it } from "vitest";

import {
  isManageableServiceRequestStatus,
  selectServiceRequestDetailId,
} from "@/lib/service-request-api";

describe("客户服务请求工作台", () => {
  it("只对仍可变更的请求开放补充或取消入口", () => {
    expect(isManageableServiceRequestStatus("submitted")).toBe(true);
    expect(isManageableServiceRequestStatus("triage")).toBe(true);
    expect(isManageableServiceRequestStatus("in_progress")).toBe(true);
    expect(isManageableServiceRequestStatus("waiting_acceptance")).toBe(true);

    for (const terminalStatus of [
      "cancellation_pending",
      "cancelled",
      "rejected",
      "resolved",
    ]) {
      expect(isManageableServiceRequestStatus(terminalStatus)).toBe(false);
    }
  });

  it("优先打开所选设备的最近请求而不是其他设备的活动请求", () => {
    expect(
      selectServiceRequestDetailId({
        manageOnly: false,
        selectedLatestRequestId: "device-a-rejected",
        fallbackActiveRequestId: "device-b-active",
      }),
    ).toBe("device-a-rejected");
    expect(
      selectServiceRequestDetailId({
        manageOnly: true,
        selectedLatestRequestId: "device-a-rejected",
        fallbackActiveRequestId: "device-b-active",
      }),
    ).toBeUndefined();
  });
});
