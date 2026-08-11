import { describe, expect, it } from "vitest";

import {
  defaultRemoteOnsiteFallbackReason,
  remoteOnsiteFallbackReason,
} from "@/lib/remote-service-api";

describe("远程转现场表单默认事实", () => {
  it("无远程记录且补充症状要求现场测试时不声称客户未确认", () => {
    const reason = remoteOnsiteFallbackReason({
      request: { symptoms: ["intermittent_charging"] },
      supplements: [{ symptoms: ["connector_problem"] }],
    });

    expect(reason).toBe(
      "补充症状要求现场检查或测试，必须终止远程路径并安排现场服务。",
    );
    expect(reason).not.toContain("客户尚未确认");
  });

  it("已有普通远程记录等待客户确认时保留对应默认事实", () => {
    expect(
      remoteOnsiteFallbackReason({
        request: { symptoms: ["intermittent_charging"] },
        supplements: [],
      }),
    ).toBe(defaultRemoteOnsiteFallbackReason);
  });
});
