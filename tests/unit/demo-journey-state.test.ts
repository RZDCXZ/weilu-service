import { describe, expect, it } from "vitest";

import {
  journeyFailureKeepsPanelOpen,
  journeyStepAccessibleState,
} from "@/lib/demo-journey-state";

describe("主演示客户端状态", () => {
  it("关闭状态持久化失败时仍保持导览关闭", () => {
    expect(journeyFailureKeepsPanelOpen("dismiss")).toBe(false);
  });

  it("为每个导览步骤提供不依赖颜色或图标的文本状态", () => {
    expect(journeyStepAccessibleState(true, false)).toBe("已完成");
    expect(journeyStepAccessibleState(false, true)).toBe("当前步骤");
    expect(journeyStepAccessibleState(false, false)).toBe("未完成");
  });
});
