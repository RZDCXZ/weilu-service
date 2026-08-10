export type JourneyAction = "dismiss" | "resume" | "select" | "complete";

export function journeyFailureKeepsPanelOpen(action: JourneyAction) {
  return action !== "dismiss";
}

export function journeyStepAccessibleState(
  isCompleted: boolean,
  isCurrent: boolean,
) {
  return isCompleted ? "已完成" : isCurrent ? "当前步骤" : "未完成";
}
