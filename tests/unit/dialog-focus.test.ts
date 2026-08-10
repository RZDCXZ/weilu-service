import { describe, expect, it } from "vitest";

import { dialogTabDestination } from "@/lib/dialog-focus";

describe("模态框焦点循环", () => {
  it("pending 导致没有可用控件时把焦点留在 dialog", () => {
    expect(dialogTabDestination(0, -1, false)).toBe("dialog");
  });
});
