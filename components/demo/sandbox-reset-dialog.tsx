"use client";

import {
  ArrowsClockwise,
  CheckCircle,
  ShieldCheck,
  Warning,
  X,
} from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  normalizeApiError,
  readApiResponse,
  type ApiError,
  type SandboxResponse,
} from "@/lib/demo-api";

const focusableSelector =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function SandboxResetDialog({
  sandbox,
  onClose,
}: {
  sandbox: SandboxResponse;
  onClose(): void;
}) {
  const dialogRef = useRef<HTMLElement>(null);
  const closeHandlerRef = useRef(onClose);
  const pendingRef = useRef(false);
  const [stage, setStage] = useState<"impact" | "confirm">("impact");
  const [confirmation, setConfirmation] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ApiError>();
  const [requestId] = useState(() => window.crypto.randomUUID());

  useEffect(() => {
    closeHandlerRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    pendingRef.current = pending;
  }, [pending]);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !pendingRef.current) {
        event.preventDefault();
        closeHandlerRef.current();
        return;
      }
      if (event.key !== "Tab") return;

      const focusable = Array.from(
        dialogRef.current?.querySelectorAll<HTMLElement>(focusableSelector) ??
          [],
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
    const focusFrame = window.requestAnimationFrame(() => {
      dialogRef.current
        ?.querySelector<HTMLElement>("[data-initial-focus]")
        ?.focus();
    });
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKeyDown);
      window.cancelAnimationFrame(focusFrame);
    };
  }, []);

  useEffect(() => {
    if (stage !== "confirm") return;
    const focusFrame = window.requestAnimationFrame(() => {
      dialogRef.current
        ?.querySelector<HTMLInputElement>("#reset-confirmation")
        ?.focus();
    });
    return () => window.cancelAnimationFrame(focusFrame);
  }, [stage]);

  const resetSandbox = async () => {
    if (confirmation !== "RESET" || pending) return;
    setPending(true);
    setError(undefined);
    try {
      const response = await fetch("/api/sandboxes/reset", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-weilu-csrf-token": sandbox.csrfToken,
        },
        body: JSON.stringify({ requestId, confirmation: "RESET" }),
      });
      const reset = await readApiResponse<SandboxResponse>(
        response,
        "sandbox_reset_failed",
        "暂时无法创建新的沙箱代次，当前代次仍然可用",
      );
      if (
        typeof reset.sandboxPath !== "string" ||
        reset.sandboxPath.length === 0 ||
        reset.sandboxId === sandbox.sandboxId
      ) {
        throw {
          error: "sandbox_reset_invalid_response",
          message: "服务没有返回有效的新代次，当前代次保持不变",
        } satisfies ApiError;
      }
      window.location.replace(reset.sandboxPath);
    } catch (caught) {
      setError(
        normalizeApiError(
          caught,
          "sandbox_reset_failed",
          "暂时无法创建新的沙箱代次，当前代次仍然可用",
        ),
      );
      setPending(false);
    }
  };

  return (
    <div
      className="reset-overlay"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !pending) onClose();
      }}
    >
      <section
        ref={dialogRef}
        className="reset-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="reset-dialog-title"
        aria-describedby="reset-dialog-description"
      >
        <header className="reset-dialog__header">
          <div>
            <span className="eyebrow">WL-G08 · 沙箱状态</span>
            <h2 id="reset-dialog-title">
              {stage === "impact" ? "创建新的沙箱代次" : "确认重置"}
            </h2>
          </div>
          <button
            className="icon-button"
            type="button"
            data-initial-focus
            aria-label="关闭沙箱重置"
            disabled={pending}
            onClick={onClose}
          >
            <X size={20} aria-hidden="true" />
          </button>
        </header>

        {stage === "impact" ? (
          <>
            <p id="reset-dialog-description" className="reset-dialog__intro">
              重置会原子创建一份相同模式的新代次；只有成功后才替换当前页面。
            </p>
            <dl className="reset-dialog__facts">
              <div>
                <dt>当前代次</dt>
                <dd>第 {sandbox.generation} 代</dd>
              </div>
              <div>
                <dt>演示模式</dt>
                <dd>{sandbox.mode === "full" ? "完整演示" : "快速售后"}</dd>
              </div>
              <div>
                <dt>时间锚点</dt>
                <dd>
                  {new Date(
                    sandbox.seed?.anchorAt ?? sandbox.createdAt,
                  ).toLocaleString("zh-CN")}
                </dd>
              </div>
            </dl>
            <div className="reset-dialog__impact">
              <Warning size={22} weight="duotone" aria-hidden="true" />
              <span>
                <strong>成功后旧链接立即统一失效</strong>
                <small>
                  当前页面、导览进度和业务写入不会迁移；重置失败时它们全部保留。
                </small>
              </span>
            </div>
            <div className="reset-dialog__safety">
              <ShieldCheck size={19} weight="duotone" aria-hidden="true" />
              清理任务按沙箱代次幂等执行，不会影响其他访客。
            </div>
            <footer className="reset-dialog__actions">
              <Button variant="secondary" onClick={onClose}>
                保留当前代次
              </Button>
              <Button onClick={() => setStage("confirm")}>继续确认</Button>
            </footer>
          </>
        ) : (
          <>
            <p id="reset-dialog-description" className="reset-dialog__intro">
              这是第二次确认。输入 <strong>RESET</strong> 后才会提交重置请求。
            </p>
            <label
              className="reset-dialog__confirmation"
              htmlFor="reset-confirmation"
            >
              <span>确认关键词</span>
              <input
                id="reset-confirmation"
                value={confirmation}
                autoComplete="off"
                disabled={pending}
                spellCheck={false}
                onChange={(event) => setConfirmation(event.target.value)}
              />
              <small>重试会复用同一请求标识，不会创建多个新代次。</small>
            </label>
            {error ? (
              <div className="reset-dialog__error" role="alert">
                <Warning size={21} weight="duotone" aria-hidden="true" />
                <span>
                  <strong>{error.message}</strong>
                  <small>当前第 {sandbox.generation} 代仍保持可用。</small>
                  {error.correlationId ? (
                    <small>关联编号：{error.correlationId}</small>
                  ) : null}
                </span>
              </div>
            ) : null}
            {pending ? (
              <div className="reset-dialog__pending" role="status">
                <ArrowsClockwise
                  className="spin"
                  size={21}
                  aria-hidden="true"
                />
                <span>
                  <strong>正在原子创建新代次</strong>
                  <small>完成前不会替换或清空当前页面。</small>
                </span>
              </div>
            ) : null}
            <footer className="reset-dialog__actions">
              <Button
                variant="secondary"
                disabled={pending}
                onClick={() => {
                  setStage("impact");
                  setConfirmation("");
                  setError(undefined);
                }}
              >
                返回上一步
              </Button>
              <Button
                disabled={confirmation !== "RESET" || pending}
                onClick={() => void resetSandbox()}
              >
                {pending ? (
                  "正在创建…"
                ) : error ? (
                  "使用同一请求重试"
                ) : (
                  <>
                    <CheckCircle
                      size={18}
                      weight="duotone"
                      aria-hidden="true"
                    />
                    确认并重置
                  </>
                )}
              </Button>
            </footer>
          </>
        )}
      </section>
    </div>
  );
}
