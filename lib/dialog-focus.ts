export type DialogTabDestination = "dialog" | "first" | "last" | undefined;

export function dialogTabDestination(
  focusableCount: number,
  activeIndex: number,
  shiftKey: boolean,
): DialogTabDestination {
  if (focusableCount === 0) return "dialog";
  if (activeIndex < 0) return shiftKey ? "last" : "first";
  if (shiftKey && activeIndex === 0) return "last";
  if (!shiftKey && activeIndex === focusableCount - 1) return "first";
  return undefined;
}
