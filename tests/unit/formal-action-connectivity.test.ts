import { describe, expect, it } from "vitest";

import { onlineOnlyFormalActionState } from "@/lib/formal-action-connectivity";

describe("正式现场动作联网边界", () => {
  it("离线时禁用到场并明确没有形成正式履约事实", () => {
    expect(onlineOnlyFormalActionState("arrival", false)).toEqual({
      canSubmit: false,
      buttonLabel: "离线：无法记录到场",
      incompleteMessage: "当前离线：到场只能联网记录，未形成正式履约事实。",
    });
  });

  it("离线时禁用物理隔离，同时保留草稿未完成语义", () => {
    expect(onlineOnlyFormalActionState("physical_isolation", false)).toEqual({
      canSubmit: false,
      buttonLabel: "离线：仅保留草稿",
      incompleteMessage:
        "当前离线：物理隔离只能联网记录，草稿尚未形成正式隔离事实。",
    });
  });

  it("联网后才开放两个正式动作", () => {
    expect(onlineOnlyFormalActionState("arrival", true).canSubmit).toBe(true);
    expect(
      onlineOnlyFormalActionState("physical_isolation", true).canSubmit,
    ).toBe(true);
  });
});
