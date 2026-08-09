"use client";

import {
  ArrowLeft,
  ArrowRight,
  Check,
  CircleNotch,
  ShieldCheck,
  Warning,
} from "@phosphor-icons/react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import type { ApiError, DemoMode, SandboxResponse } from "@/lib/demo-api";
import { cn } from "@/lib/utils";

const stages = [
  "签发独立沙箱",
  "生成确定性业务历史",
  "建立角色身份与对象权限",
  "校验演示事实链",
];

type CreatorState =
  | { status: "creating"; activeStage: number }
  | { status: "ready"; sandbox: SandboxResponse }
  | { status: "error"; error: ApiError };

export function SandboxCreator({
  mode,
  requestId,
}: {
  mode: DemoMode;
  requestId: string;
}) {
  const router = useRouter();
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<CreatorState>({
    status: "creating",
    activeStage: 0,
  });

  const provision = useCallback(
    async (signal: AbortSignal) => {
      const startedAt = Date.now();
      const stageTimer = window.setInterval(() => {
        setState((current) =>
          current.status === "creating"
            ? {
                status: "creating",
                activeStage: Math.min(
                  current.activeStage + 1,
                  stages.length - 1,
                ),
              }
            : current,
        );
      }, 350);

      try {
        const response = await fetch("/api/sandboxes", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ mode, requestId }),
          signal,
        });
        const payload = (await response.json()) as SandboxResponse | ApiError;

        if (!response.ok) {
          setState({ status: "error", error: payload as ApiError });
          return;
        }

        const remaining = Math.max(0, 850 - (Date.now() - startedAt));
        await new Promise((resolve) => window.setTimeout(resolve, remaining));
        if (!signal.aborted)
          setState({ status: "ready", sandbox: payload as SandboxResponse });
      } catch (error) {
        if (signal.aborted) return;
        setState({
          status: "error",
          error: {
            error: "network_error",
            message:
              error instanceof Error
                ? error.message
                : "网络请求失败，请使用相同请求重试",
          },
        });
      } finally {
        window.clearInterval(stageTimer);
      }
    },
    [mode, requestId],
  );

  useEffect(() => {
    const controller = new AbortController();
    const startTimer = window.setTimeout(() => {
      void provision(controller.signal);
    }, 0);
    return () => {
      window.clearTimeout(startTimer);
      controller.abort();
    };
  }, [attempt, provision]);

  const title =
    state.status === "ready"
      ? "演示沙箱已就绪"
      : state.status === "error"
        ? "沙箱创建没有完成"
        : "正在准备演示事实链";

  return (
    <section
      className="init-card"
      aria-live="polite"
      aria-busy={state.status === "creating"}
    >
      <span className="eyebrow">
        {mode === "full" ? "完整演示" : "快速售后"} · 独立沙箱
      </span>
      <h1>{title}</h1>
      <p>
        沙箱从创建起固定存活 24 小时，不因访问续期。所有数据均为确定性合成资料。
      </p>

      {state.status === "error" ? (
        <div className="init-error" role="alert">
          <Warning size={24} weight="duotone" aria-hidden="true" />
          <div>
            <strong>{state.error.message}</strong>
            {state.error.correlationId ? (
              <small>关联编号：{state.error.correlationId}</small>
            ) : (
              <small>原请求标识会保留，重试不会创建重复沙箱。</small>
            )}
          </div>
        </div>
      ) : (
        <ol className="init-stages">
          {stages.map((stage, index) => {
            const done = state.status === "ready" || index < state.activeStage;
            const current =
              state.status === "creating" && index === state.activeStage;
            return (
              <li
                className={cn(done && "is-done", current && "is-current")}
                key={stage}
              >
                <span>
                  {done ? (
                    <Check size={15} weight="bold" aria-hidden="true" />
                  ) : current ? (
                    <CircleNotch
                      className="spin"
                      size={15}
                      weight="bold"
                      aria-hidden="true"
                    />
                  ) : (
                    index + 1
                  )}
                </span>
                <strong>{stage}</strong>
                <small>{done ? "完成" : current ? "处理中" : "等待"}</small>
              </li>
            );
          })}
        </ol>
      )}

      <div className="init-card__note">
        <ShieldCheck size={19} weight="duotone" aria-hidden="true" />
        创建成功只以同源接口和 PostgreSQL
        事务结果为准；失败不会用空壳页面伪装成功。
      </div>

      <div className="init-card__actions">
        <Button
          variant="ghost"
          onClick={() => router.push(`/demo?mode=${mode}`)}
        >
          <ArrowLeft size={18} aria-hidden="true" /> 返回选择
        </Button>
        {state.status === "error" ? (
          <Button
            onClick={() => {
              setState({ status: "creating", activeStage: 0 });
              setAttempt((value) => value + 1);
            }}
          >
            使用原请求重试
          </Button>
        ) : state.status === "ready" ? (
          <Button onClick={() => router.push(state.sandbox.sandboxPath)}>
            进入演示 <ArrowRight size={18} aria-hidden="true" />
          </Button>
        ) : (
          <Button disabled>
            <CircleNotch className="spin" size={18} aria-hidden="true" />{" "}
            正在创建
          </Button>
        )}
      </div>
    </section>
  );
}
