"use client";

import {
  ArrowRight,
  CheckCircle,
  Circle,
  Clock,
  ShieldCheck,
  Warning,
  X,
} from "@phosphor-icons/react";
import { useEffect, useMemo, useRef } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { journeyStepAccessibleState } from "@/lib/demo-journey-state";
import type {
  ApiError,
  DemoIdentityResponse,
  DemoJourneyDefinition,
  DemoJourneyState,
} from "@/lib/demo-api";
import { dialogTabDestination } from "@/lib/dialog-focus";
import { cn } from "@/lib/utils";

const focusableSelector =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function DemoJourneyPanel({
  definition,
  progress,
  currentIdentity,
  error,
  pendingAction,
  onClose,
  onResume,
  onSelect,
  onComplete,
}: {
  definition: DemoJourneyDefinition;
  progress: DemoJourneyState;
  currentIdentity: DemoIdentityResponse;
  error?: ApiError;
  pendingAction?: "dismiss" | "resume" | "select" | "complete";
  onClose(): void;
  onResume(): void;
  onSelect(stepIndex: number): void;
  onComplete(stepIndex: number): void;
}) {
  const panelRef = useRef<HTMLElement>(null);
  const closeHandlerRef = useRef(onClose);
  const busyRef = useRef(false);
  const completedSteps = useMemo(
    () => new Set(progress.completedSteps),
    [progress.completedSteps],
  );
  const currentStep = Math.min(
    Math.max(progress.currentStep, 0),
    definition.steps.length - 1,
  );
  const activeStep = definition.steps[currentStep];
  const isBusy = Boolean(pendingAction);
  const currentStepNeedsIdentitySwitch =
    activeStep?.identity !== currentIdentity.identityKey;

  useEffect(() => {
    closeHandlerRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    busyRef.current = isBusy;
  }, [isBusy]);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busyRef.current) {
        event.preventDefault();
        closeHandlerRef.current();
        return;
      }
      if (event.key !== "Tab") return;

      const focusable = Array.from(
        panelRef.current?.querySelectorAll<HTMLElement>(focusableSelector) ??
          [],
      );
      const first = focusable[0];
      const last = focusable.at(-1);
      const destination = dialogTabDestination(
        focusable.length,
        focusable.indexOf(document.activeElement as HTMLElement),
        event.shiftKey,
      );
      if (!destination) return;
      event.preventDefault();
      (destination === "dialog"
        ? panelRef.current
        : destination === "first"
          ? first
          : last
      )?.focus();
    };
    window.addEventListener("keydown", onKeyDown);
    const focusFrame = window.requestAnimationFrame(() => {
      const initialFocus = panelRef.current?.querySelector<HTMLElement>(
        "[data-initial-focus]:not([disabled])",
      );
      (initialFocus ?? panelRef.current)?.focus();
    });
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKeyDown);
      window.cancelAnimationFrame(focusFrame);
    };
  }, []);

  return (
    <div
      className="journey-overlay"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !isBusy) onClose();
      }}
    >
      <aside
        ref={panelRef}
        className="journey-panel"
        role="dialog"
        aria-modal="true"
        aria-busy={isBusy || undefined}
        aria-labelledby="journey-panel-title"
        aria-describedby="journey-panel-description"
        tabIndex={-1}
      >
        <header className="journey-panel__header">
          <div>
            <span className="eyebrow">WL-G04 · 跨角色主演示</span>
            <h2 id="journey-panel-title">{definition.label}</h2>
            <p id="journey-panel-description">
              {definition.duration} · 完成证据来自真实沙箱事实
            </p>
          </div>
          <button
            className="icon-button"
            type="button"
            data-initial-focus
            aria-label="关闭主演示清单"
            disabled={isBusy}
            onClick={onClose}
          >
            <X size={20} aria-hidden="true" />
          </button>
        </header>

        <div className="journey-panel__progress" aria-label="导览完成进度">
          <span>
            <strong>{completedSteps.size}</strong> / {definition.steps.length}{" "}
            步
          </span>
          <div aria-hidden="true">
            <i
              style={{
                width: `${Math.min(100, (completedSteps.size / definition.steps.length) * 100)}%`,
              }}
            />
          </div>
          <Badge tone={progress.status === "completed" ? "success" : "accent"}>
            {progress.status === "completed" ? "已完成" : "进行中"}
          </Badge>
        </div>

        {progress.status === "completed" ? (
          <div className="journey-panel__complete" role="status">
            <CheckCircle size={23} weight="fill" aria-hidden="true" />
            <span>
              <strong>主演示已完成</strong>
              <small>所有步骤仍可重新打开；完成状态不会限制普通导航。</small>
            </span>
          </div>
        ) : null}

        {error ? (
          <div className="journey-panel__blocked" role="alert">
            <Warning size={22} weight="duotone" aria-hidden="true" />
            <span>
              <strong>当前步骤暂时受阻</strong>
              <small>{error.message}</small>
              {activeStep ? <em>{activeStep.blockedRecovery}</em> : null}
              {error.correlationId ? (
                <small>关联编号：{error.correlationId}</small>
              ) : null}
            </span>
            <Button variant="secondary" disabled={isBusy} onClick={onResume}>
              读取最新进度
            </Button>
          </div>
        ) : null}

        <ol className="journey-panel__steps">
          {definition.steps.map((step, index) => {
            const isCompleted = completedSteps.has(index);
            const isCurrent =
              progress.status !== "completed" && index === currentStep;
            const isCurrentIdentity =
              step.identity === currentIdentity.identityKey;
            return (
              <li
                className={cn(
                  isCompleted && "is-completed",
                  isCurrent && "is-current",
                )}
                key={`${step.screen}-${index}`}
              >
                <span className="journey-panel__step-marker" aria-hidden="true">
                  {isCompleted ? (
                    <CheckCircle size={21} weight="fill" />
                  ) : isCurrent ? (
                    <Clock size={21} weight="duotone" />
                  ) : (
                    <Circle size={18} />
                  )}
                </span>
                <div className="journey-panel__step-copy">
                  <span>
                    <b>步骤 {index + 1}</b>
                    <span className="sr-only">
                      {journeyStepAccessibleState(isCompleted, isCurrent)}
                    </span>
                    <code>{step.screen}</code>
                    {step.relatedScreens.length > 0 ? (
                      <small>+ {step.relatedScreens.join(" / ")}</small>
                    ) : null}
                  </span>
                  <strong>{step.action}</strong>
                  <p>{step.evidence}</p>
                  <small>
                    {step.person} · {step.role}
                    {isCurrentIdentity ? " · 当前身份" : " · 需切换身份"}
                  </small>
                </div>
                <button
                  className="journey-panel__step-action"
                  type="button"
                  aria-label={`打开步骤 ${index + 1}：${step.action}`}
                  aria-current={isCurrent ? "step" : undefined}
                  disabled={isBusy}
                  onClick={() => onSelect(index)}
                >
                  {isCurrentIdentity ? "打开" : "切换并打开"}
                  <ArrowRight size={15} aria-hidden="true" />
                </button>
              </li>
            );
          })}
        </ol>

        <footer className="journey-panel__footer">
          <div>
            <ShieldCheck size={18} weight="duotone" aria-hidden="true" />
            <span>导览只记录进度；关闭后普通导航和业务操作仍然可用。</span>
          </div>
          {progress.status === "completed" ? (
            <Button variant="secondary" disabled={isBusy} onClick={onClose}>
              返回当前页面
            </Button>
          ) : (
            <Button
              disabled={isBusy}
              onClick={() =>
                currentStepNeedsIdentitySwitch
                  ? onSelect(currentStep)
                  : onComplete(currentStep)
              }
            >
              {pendingAction === "complete"
                ? "正在记录…"
                : currentStepNeedsIdentitySwitch
                  ? `切换到${activeStep?.person ?? "所需身份"}`
                  : "标记本步完成"}
            </Button>
          )}
        </footer>
      </aside>
    </div>
  );
}
