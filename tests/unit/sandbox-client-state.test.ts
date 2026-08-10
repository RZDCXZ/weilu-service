import { describe, expect, it } from "vitest";

import { getSandboxLifecycle } from "@/lib/sandbox-lifecycle";
import {
  calculateServerClockOffset,
  classifyResetReconciliation,
  decideResetRecovery,
  decideResetReplayFailure,
  isSandboxUnavailableError,
  needsServerExpiryVerification,
  sandboxIdentityChanged,
  selectSandboxContextObject,
} from "@/lib/sandbox-client-state";

describe("沙箱客户端快照", () => {
  it("本地倒计时到零时要求读取服务端 current 重新确认事实", () => {
    expect(needsServerExpiryVerification("expired")).toBe(true);
    expect(needsServerExpiryVerification("ten")).toBe(false);
  });

  it("按动态种子编号与对象类型选择当前服务请求", () => {
    const objects = [
      {
        id: "lead-id",
        objectKey: "LEAD-20410101-007",
        objectType: "lead",
        title: "线索",
        customerName: "青城云栖里民宿",
        version: 1,
      },
      {
        id: "request-id",
        objectKey: "SR-20410701-003",
        objectType: "service_request",
        title: "安全服务请求",
        customerName: "青城云栖里民宿",
        version: 1,
      },
    ];

    expect(
      selectSandboxContextObject(
        {
          lead: "LEAD-20410101-007",
          installationContract: "ICV-20410109-003",
          serviceRequest: "SR-20410701-003",
          workOrder: "WO-20410701-003",
        },
        objects,
      ),
    ).toEqual(objects[1]);
  });

  it.each([
    ["sales", "lead"],
    ["reviewer", "warranty_review"],
  ])("%s 看不到服务请求时回退到首个授权 %s 对象", (_, objectType) => {
    const authorized = {
      id: `${objectType}-id`,
      objectKey: `${objectType}-key`,
      objectType,
      title: "当前授权对象",
      customerName: "青城云栖里民宿",
      version: 1,
    };

    expect(
      selectSandboxContextObject(
        {
          lead: "LEAD-20410101-007",
          installationContract: "ICV-20410109-003",
          serviceRequest: "SR-20410701-003",
          workOrder: "WO-20410701-003",
        },
        [authorized],
      ),
    ).toEqual(authorized);
  });

  it("身份 key 或 revision 变化时要求丢弃旧授权对象", () => {
    expect(
      sandboxIdentityChanged(
        { identityKey: "sales", identityRevision: 3 },
        { identityKey: "engineer", identityRevision: 4 },
      ),
    ).toBe(true);
    expect(
      sandboxIdentityChanged(
        { identityKey: "sales", identityRevision: 3 },
        { identityKey: "sales", identityRevision: 4 },
      ),
    ).toBe(true);
    expect(
      sandboxIdentityChanged(
        { identityKey: "sales", identityRevision: 3 },
        { identityKey: "sales", identityRevision: 3 },
      ),
    ).toBe(false);
  });

  it("以请求往返中点校准客户端与服务端时钟差", () => {
    const requestStartedAt = Date.parse("2041-07-02T02:00:00.000Z");
    const responseReceivedAt = requestStartedAt + 200;

    const clockOffset = calculateServerClockOffset(
      "Tue, 02 Jul 2041 00:00:00 GMT",
      requestStartedAt,
      responseReceivedAt,
    );

    expect(clockOffset).toBe(-7_200_100);
    expect(
      getSandboxLifecycle(
        "2041-07-02T00:30:00.000Z",
        responseReceivedAt + (clockOffset ?? 0),
      ).phase,
    ).toBe("hour");
  });

  it("重置响应不确定时识别已经签发的新代次", () => {
    expect(
      classifyResetReconciliation("sandbox-generation-1", {
        sandboxId: "sandbox-generation-2",
        sandboxPath: "/sandbox/sandbox-generation-2",
      }),
    ).toEqual({
      kind: "replaced",
      sandboxPath: "/sandbox/sandbox-generation-2",
    });
  });

  it("重置响应不确定且 current 仍为原代次时才确认旧代保留", () => {
    expect(
      decideResetRecovery("sandbox-generation-1", {
        kind: "current",
        sandbox: {
          sandboxId: "sandbox-generation-1",
          sandboxPath: "/sandbox/sandbox-generation-1",
        },
      }),
    ).toEqual({ kind: "retained" });
  });

  it("重置响应不确定且 current 统一返回不存在时重放同一请求", () => {
    expect(
      decideResetRecovery("sandbox-generation-1", {
        kind: "error",
        error: { error: "sandbox_not_found" },
      }),
    ).toEqual({ kind: "replay" });
  });

  it("current 404 后同请求重放也明确 404 时进入失效终态", () => {
    expect(decideResetReplayFailure({ error: "sandbox_not_found" })).toBe(
      "expired",
    );
    expect(
      decideResetReplayFailure({ error: "sandbox_reset_replay_failed" }),
    ).toBe("unknown");
    expect(decideResetReplayFailure({ error: "csrf_validation_failed" })).toBe(
      "failed",
    );
  });

  it("重置响应不确定且 current 暂时失败时保留请求等待核对", () => {
    expect(
      decideResetRecovery("sandbox-generation-1", {
        kind: "error",
        error: { error: "sandbox_read_failed" },
      }),
    ).toEqual({ kind: "unknown" });
  });

  it("只把统一不存在错误判定为服务端确认失效", () => {
    expect(isSandboxUnavailableError({ error: "sandbox_not_found" })).toBe(
      true,
    );
    expect(
      isSandboxUnavailableError({ error: "sandbox_session_missing" }),
    ).toBe(true);
    expect(
      isSandboxUnavailableError({ error: "sandbox_session_invalid" }),
    ).toBe(true);
    expect(isSandboxUnavailableError({ error: "sandbox_read_failed" })).toBe(
      false,
    );
  });
});
