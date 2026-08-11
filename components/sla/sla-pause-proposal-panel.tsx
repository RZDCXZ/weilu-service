"use client";

import { PauseCircle, SpinnerGap, Warning } from "@phosphor-icons/react";
import { useRef, useState } from "react";

import { SlaCommandConfirmation } from "@/components/sla/sla-command-confirmation";
import { Button } from "@/components/ui/button";
import {
  normalizeApiError,
  type ApiError,
  type SandboxResponse,
} from "@/lib/demo-api";
import { serviceRequestCommandIdempotencyKey } from "@/lib/service-request-api";
import {
  endServiceSlaPause,
  proposeServiceSlaPause,
  slaPauseReasonOptions,
} from "@/lib/sla-api";
import type { ServiceSlaPause } from "@/src/server/sandbox/types";

export function SlaPauseProposalPanel({
  sandbox,
  requestId,
  requestReference,
  cycleNumber,
  pauses,
  onSaved,
}: {
  sandbox: SandboxResponse;
  requestId: string;
  requestReference: string;
  cycleNumber: number;
  pauses: ServiceSlaPause[];
  onSaved: () => Promise<void>;
}) {
  const [reasonCode, setReasonCode] = useState<ServiceSlaPause["reasonCode"]>(
    "customer_access_unavailable",
  );
  const [evidence, setEvidence] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<ApiError>();
  const [success, setSuccess] = useState<string>();
  const [confirmation, setConfirmation] = useState<"propose" | "end">();
  const keyRef = useRef<string | undefined>(undefined);
  const fingerprintRef = useRef<string | undefined>(undefined);
  const currentPause = pauses.find((pause) =>
    ["pending", "approved"].includes(pause.status),
  );

  const endCurrentPause = async (pause: ServiceSlaPause) => {
    const payload = {
      command: "end",
      pauseId: pause.id,
      expectedVersion: pause.stateVersion,
    };
    const idempotencyKey = serviceRequestCommandIdempotencyKey(
      keyRef,
      fingerprintRef,
      payload,
    );
    setSubmitting(true);
    setError(undefined);
    try {
      const result = await endServiceSlaPause(sandbox, pause.id, {
        idempotencyKey,
        expectedVersion: pause.stateVersion,
      });
      setSuccess(
        result.replayed
          ? "已返回原恢复计时结果。"
          : "暂停区间已结束，恢复时钟从当前时刻继续计时。",
      );
      keyRef.current = undefined;
      fingerprintRef.current = undefined;
      await onSaved();
      setConfirmation(undefined);
    } catch (caught: unknown) {
      setError(
        normalizeApiError(
          caught,
          "sla_pause_end_failed",
          "暂时无法恢复计时，请安全重试",
        ),
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (currentPause) {
    return (
      <>
        <aside className="sla-pause-proposal sla-pause-proposal--current">
          <PauseCircle size={20} weight="duotone" aria-hidden />
          <div>
            <strong>
              {currentPause.status === "pending"
                ? "暂停申请正在等待主管审批"
                : "恢复时钟当前已暂停"}
            </strong>
            <p>当前周期不能并行申请第二段暂停；完整证据与审批链显示在上方。</p>
            {error ? (
              <p className="sla-command-message is-error" role="alert">
                {error.message}
              </p>
            ) : null}
            {success ? (
              <p className="sla-command-message is-success" role="status">
                {success}
              </p>
            ) : null}
          </div>
          {currentPause.status === "approved" ? (
            <Button
              variant="secondary"
              disabled={submitting}
              onClick={() => setConfirmation("end")}
              aria-haspopup="dialog"
            >
              现场条件已恢复 · 继续计时
            </Button>
          ) : null}
        </aside>
        {confirmation === "end" ? (
          <SlaCommandConfirmation
            title="结束恢复时钟暂停"
            objectLabel={requestReference}
            expectedVersion={currentPause.stateVersion}
            evidence={`${slaPauseReasonOptions.find(([value]) => value === currentPause.reasonCode)?.[1]}：${currentPause.evidence}`}
            consequence="当前暂停区间将在此刻结束，恢复 SLA 继续消耗；响应 SLA 始终未停止。"
            confirmLabel="确认结束暂停"
            pending={submitting}
            errorMessage={error?.message}
            onClose={() => setConfirmation(undefined)}
            onConfirm={() => void endCurrentPause(currentPause)}
          />
        ) : null}
      </>
    );
  }

  const requestProposalConfirmation = () => {
    const normalizedEvidence = evidence.trim();
    if (normalizedEvidence.length < 10 || normalizedEvidence.length > 1_000) {
      setError({
        error: "invalid_sla_pause_evidence",
        message: "请填写 10–1000 个字、可供主管核验的暂停证据。",
      });
      return;
    }
    setError(undefined);
    setConfirmation("propose");
  };

  const submit = async () => {
    const normalizedEvidence = evidence.trim();
    const payload = {
      expectedCycleNumber: cycleNumber,
      reasonCode,
      evidence: normalizedEvidence,
      startsAt: new Date().toISOString(),
    };
    const idempotencyKey = serviceRequestCommandIdempotencyKey(
      keyRef,
      fingerprintRef,
      payload,
    );
    setSubmitting(true);
    setError(undefined);
    setSuccess(undefined);
    try {
      const result = await proposeServiceSlaPause(sandbox, requestId, {
        idempotencyKey,
        ...payload,
      });
      setSuccess(
        result.replayed
          ? "已返回原暂停申请。"
          : "暂停申请已保存，主管批准前恢复时钟继续计时。",
      );
      keyRef.current = undefined;
      fingerprintRef.current = undefined;
      await onSaved();
      setConfirmation(undefined);
    } catch (caught: unknown) {
      setError(
        normalizeApiError(
          caught,
          "sla_pause_proposal_failed",
          "暂停申请暂时无法提交，请安全重试",
        ),
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="sla-pause-proposal" aria-label="申请暂停恢复时钟">
      <header>
        <div>
          <span className="eyebrow">需主管审批 · 只影响恢复时钟</span>
          <h3>申请暂停恢复计时</h3>
        </div>
        <PauseCircle size={22} weight="duotone" aria-hidden />
      </header>
      <label>
        可接受原因
        <select
          value={reasonCode}
          onChange={(event) =>
            setReasonCode(event.target.value as ServiceSlaPause["reasonCode"])
          }
        >
          {slaPauseReasonOptions.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <label>
        可核验证据
        <textarea
          value={evidence}
          onChange={(event) => setEvidence(event.target.value)}
          rows={3}
          placeholder="记录客户确认、付费决策请求或外部供电方通知；不得以工程师忙碌、缺件等服务商原因暂停。"
        />
      </label>
      {error ? (
        <p className="sla-command-message is-error" role="alert">
          <Warning size={16} weight="fill" aria-hidden /> {error.message}
        </p>
      ) : null}
      {success ? (
        <p className="sla-command-message is-success" role="status">
          {success}
        </p>
      ) : null}
      <Button
        onClick={requestProposalConfirmation}
        disabled={submitting}
        aria-haspopup="dialog"
      >
        {submitting ? <SpinnerGap className="service-request-spinner" /> : null}
        提交主管审批
      </Button>
      {confirmation === "propose" ? (
        <SlaCommandConfirmation
          title="提交恢复时钟暂停申请"
          objectLabel={requestReference}
          expectedVersion={cycleNumber}
          evidence={`${slaPauseReasonOptions.find(([value]) => value === reasonCode)?.[1]}：${evidence.trim()}`}
          consequence="主管批准前恢复时钟继续消耗；批准后只扣除恢复 SLA，响应 SLA 始终继续。"
          confirmLabel="确认提交审批"
          pending={submitting}
          errorMessage={error?.message}
          onClose={() => setConfirmation(undefined)}
          onConfirm={() => void submit()}
        />
      ) : null}
    </section>
  );
}
