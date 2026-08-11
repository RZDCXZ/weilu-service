import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { SlaCommandConfirmation } from "@/components/sla/sla-command-confirmation";

describe("SLA 写命令确认边界", () => {
  it("再次展示当前对象、版本、证据、业务后果和安全重试语义", () => {
    const markup = renderToStaticMarkup(
      createElement(SlaCommandConfirmation, {
        title: "批准恢复时钟暂停",
        objectLabel: "SR-20260811-001",
        expectedVersion: 2,
        evidence: "客户书面确认停车区封闭，当前无法进入设备现场。",
        consequence: "只扣除恢复 SLA；响应 SLA 始终继续消耗。",
        confirmLabel: "确认批准暂停",
        pending: false,
        onClose: () => undefined,
        onConfirm: () => undefined,
      }),
    );

    expect(markup).toContain("SR-20260811-001");
    expect(markup).toContain("预期版本 V2");
    expect(markup).toContain("客户书面确认停车区封闭");
    expect(markup).toContain("响应 SLA 始终继续消耗");
    expect(markup).toContain("重复提交会安全返回同一命令结果");
    expect(markup).toContain("确认批准暂停");
  });
});
