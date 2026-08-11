"use client";

import { ShieldCheck, X } from "@phosphor-icons/react";
import { useEffect, useId, useRef, useState } from "react";

import { Button } from "@/components/ui/button";

export function SlaCommandConfirmation({
  title,
  objectLabel,
  expectedVersion,
  evidence,
  consequence,
  confirmLabel,
  eyebrow = "SLA 写命令 · 提交前再次核对",
  confirmVariant = "default",
  pending,
  errorMessage,
  onClose,
  onConfirm,
}: {
  title: string;
  objectLabel: string;
  expectedVersion: number;
  evidence: string;
  consequence: string;
  confirmLabel: string;
  eyebrow?: string;
  confirmVariant?: "default" | "danger";
  pending: boolean;
  errorMessage?: string;
  onClose(): void;
  onConfirm(): void;
}) {
  const titleId = useId();
  const consequenceId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const [acknowledged, setAcknowledged] = useState(false);

  useEffect(() => {
    const previousFocus = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const frame = window.requestAnimationFrame(() => {
      dialogRef.current?.querySelector<HTMLInputElement>("input")?.focus();
    });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !pending) onClose();
      if (event.key !== "Tab") return;
      const focusable = Array.from(
        dialogRef.current?.querySelectorAll<HTMLElement>(
          'button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ) ?? [],
      );
      const first = focusable[0];
      const last = focusable.at(-1);
      if (!first || !last) return;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.cancelAnimationFrame(frame);
      window.removeEventListener("keydown", onKeyDown);
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) {
        previousFocus.focus();
      }
    };
  }, [onClose, pending]);

  return (
    <div className="contract-dialog-overlay" role="presentation">
      <div
        ref={dialogRef}
        className="contract-dialog sla-command-confirmation"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={consequenceId}
      >
        <div className="contract-dialog__header">
          <div>
            <span className="eyebrow">{eyebrow}</span>
            <h2 id={titleId}>{title}</h2>
          </div>
          <button
            type="button"
            aria-label="关闭命令确认"
            disabled={pending}
            onClick={onClose}
          >
            <X size={20} aria-hidden />
          </button>
        </div>
        <dl className="sla-command-confirmation__object">
          <div>
            <dt>当前对象</dt>
            <dd>{objectLabel}</dd>
          </div>
          <div>
            <dt>并发边界</dt>
            <dd>预期版本 V{expectedVersion}</dd>
          </div>
        </dl>
        <div className="sla-command-confirmation__evidence">
          <span>本次原因 / 证据</span>
          <blockquote>{evidence}</blockquote>
        </div>
        <div className="contract-business-boundary" id={consequenceId}>
          <ShieldCheck size={22} weight="duotone" aria-hidden />
          <span>
            <strong>业务后果</strong>
            <small>{consequence}</small>
          </span>
        </div>
        <p className="sla-command-confirmation__retry">
          命令带有幂等键；网络重试或重复提交会安全返回同一命令结果。
        </p>
        <label className="contract-dialog__acknowledgement">
          <input
            type="checkbox"
            checked={acknowledged}
            onChange={(event) => setAcknowledged(event.target.checked)}
          />
          <span>我已核对当前对象、预期版本、证据和业务后果</span>
        </label>
        {errorMessage ? (
          <p className="sla-command-message is-error" role="alert">
            {errorMessage}
          </p>
        ) : null}
        <div className="contract-dialog__actions">
          <Button variant="secondary" disabled={pending} onClick={onClose}>
            返回核对
          </Button>
          <Button
            disabled={!acknowledged || pending}
            onClick={onConfirm}
            variant={confirmVariant}
          >
            {pending ? "正在提交…" : confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}
