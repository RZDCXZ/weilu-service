"use client";

import {
  ArrowsClockwise,
  CheckCircle,
  Clock,
  Eye,
  EyeSlash,
  Headset,
  Plus,
  ShieldWarning,
  SpinnerGap,
  Trash,
  Wrench,
} from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  normalizeApiError,
  type ApiError,
  type SandboxResponse,
} from "@/lib/demo-api";
import {
  readEngineerRemoteServiceWorkspace,
  submitEngineerRemoteServiceRecord,
} from "@/lib/remote-service-api";
import {
  formatServiceRequestDate,
  serviceRequestCommandIdempotencyKey,
} from "@/lib/service-request-api";
import type {
  EngineerRemoteServiceRequestDetail,
  EngineerRemoteServiceWorkspace,
  RemoteServiceGuidanceStep,
} from "@/src/server/sandbox/types";

type Draft = {
  customerSymptoms: string;
  guidanceSteps: RemoteServiceGuidanceStep[];
  customerFeedback: string;
  durationMinutes: number;
  correctionOfRecordId: string | null;
  correctionReason: string;
};

const initialDraft: Draft = {
  customerSymptoms: "客户反馈设备可以启动，但连接车辆后充电会在一分钟内停止。",
  guidanceSteps: [
    {
      instruction: "请在确保环境干燥且无焦味、烟雾或异常发热后，断开车辆连接。",
      visibility: "customer_visible",
    },
    {
      instruction: "在设备屏幕进入设置，依次选择“连接”与“重新建立会话”。",
      visibility: "customer_visible",
    },
    {
      instruction: "核对后台设备心跳恢复，内部事件码由 E21 变为正常。",
      visibility: "internal",
    },
  ],
  customerFeedback:
    "客户重新连接后连续观察五分钟，确认充电已恢复且未再次中断。",
  durationMinutes: 18,
  correctionOfRecordId: null,
  correctionReason: "",
};

function latestRecord(detail: EngineerRemoteServiceRequestDetail) {
  return detail.remoteServiceRecords.at(-1);
}

function stateLabel(detail: EngineerRemoteServiceRequestDetail) {
  if (detail.remoteOnsiteFallback) return "已转现场服务";
  if (detail.customerConfirmation?.result === "accepted")
    return "客户已确认恢复";
  if (detail.remoteServiceRecords.length > 0) return "等待客户恢复确认";
  return "等待工程师提交记录";
}

function visibilityLabel(visibility: RemoteServiceGuidanceStep["visibility"]) {
  return visibility === "customer_visible" ? "客户可见" : "仅内部可见";
}

export function EngineerRemoteServiceWorkspace({
  sandbox,
}: {
  sandbox: SandboxResponse;
}) {
  const [workspace, setWorkspace] = useState<EngineerRemoteServiceWorkspace>();
  const [selectedRequestId, setSelectedRequestId] = useState<string>();
  const [draft, setDraft] = useState<Draft>(initialDraft);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<ApiError>();
  const [success, setSuccess] = useState<string>();
  const commandKeyRef = useRef<string | undefined>(undefined);
  const commandFingerprintRef = useRef<string | undefined>(undefined);

  useEffect(() => {
    let active = true;
    readEngineerRemoteServiceWorkspace()
      .then((result) => {
        if (!active) return;
        setWorkspace(result);
        setSelectedRequestId(
          (current) => current ?? result.items[0]?.request.id,
        );
      })
      .catch(
        (cause) =>
          active &&
          setError(
            normalizeApiError(
              cause,
              "engineer_remote_service_list_failed",
              "暂时无法读取远程服务任务",
            ),
          ),
      )
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, []);

  const detail = workspace?.items.find(
    (item) => item.request.id === selectedRequestId,
  );
  const submittedRecord = detail ? latestRecord(detail) : undefined;
  const finalState = Boolean(
    detail?.customerConfirmation || detail?.remoteOnsiteFallback,
  );
  const recordLocked = Boolean(submittedRecord && !draft.correctionOfRecordId);

  function patchStep(index: number, patch: Partial<RemoteServiceGuidanceStep>) {
    setDraft((current) => ({
      ...current,
      guidanceSteps: current.guidanceSteps.map((step, stepIndex) =>
        stepIndex === index ? { ...step, ...patch } : step,
      ),
    }));
  }

  function beginCorrection() {
    if (!submittedRecord) return;
    setDraft({
      customerSymptoms: submittedRecord.customerSymptoms,
      guidanceSteps: submittedRecord.guidanceSteps,
      customerFeedback: submittedRecord.customerFeedback,
      durationMinutes: submittedRecord.durationMinutes,
      correctionOfRecordId: submittedRecord.id,
      correctionReason: "",
    });
    setError(undefined);
    setSuccess(undefined);
    document.getElementById("remote-service-record-form")?.scrollIntoView({
      behavior: "smooth",
      block: "start",
    });
  }

  async function submitRecord() {
    if (!detail) return;
    const hasVisibleStep = draft.guidanceSteps.some(
      (step) => step.visibility === "customer_visible",
    );
    if (
      draft.customerSymptoms.trim().length < 5 ||
      draft.customerFeedback.trim().length < 5 ||
      draft.guidanceSteps.some((step) => step.instruction.trim().length < 5) ||
      !hasVisibleStep ||
      (draft.correctionOfRecordId && draft.correctionReason.trim().length < 5)
    ) {
      setError({
        error: "invalid_request",
        message:
          "请完整填写症状、指导步骤与反馈；至少保留一条客户可见步骤，更正原因不少于 5 个字。",
      });
      return;
    }
    const payload = {
      expectedVersion: detail.request.stateVersion,
      customerSymptoms: draft.customerSymptoms.trim(),
      guidanceSteps: draft.guidanceSteps.map((step) => ({
        instruction: step.instruction.trim(),
        visibility: step.visibility,
      })),
      customerFeedback: draft.customerFeedback.trim(),
      durationMinutes: draft.durationMinutes,
      correctionOfRecordId: draft.correctionOfRecordId,
      correctionReason: draft.correctionOfRecordId
        ? draft.correctionReason.trim()
        : null,
    };
    setSubmitting(true);
    setError(undefined);
    setSuccess(undefined);
    try {
      const result = await submitEngineerRemoteServiceRecord(
        sandbox,
        detail.request.id,
        {
          ...payload,
          idempotencyKey: serviceRequestCommandIdempotencyKey(
            commandKeyRef,
            commandFingerprintRef,
            payload,
          ),
        },
      );
      setWorkspace((current) =>
        current
          ? {
              ...current,
              items: current.items.map((item) =>
                item.request.id === result.request.id ? result : item,
              ),
            }
          : current,
      );
      setDraft(initialDraft);
      setSuccess(
        result.replayed
          ? "已返回同一次提交结果，没有重复创建记录。"
          : `远程服务记录 v${result.remoteServiceRecords.at(-1)?.version} 已在线提交并锁定。`,
      );
    } catch (cause) {
      setError(
        normalizeApiError(
          cause,
          "engineer_remote_service_record_failed",
          "远程服务记录暂时无法提交，请安全重试",
        ),
      );
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return (
      <section className="remote-workspace remote-loading" aria-live="polite">
        <SpinnerGap size={24} className="animate-spin" aria-hidden="true" />
        正在读取远程服务任务…
      </section>
    );
  }

  if (!detail) {
    return (
      <section className="remote-workspace">
        <header className="remote-page-header">
          <div>
            <span className="eyebrow">WL-ENG13 · 工程师</span>
            <h1>远程服务记录</h1>
            <p>这里只展示已正式分配、且技能匹配的远程服务请求。</p>
          </div>
          <Badge tone="neutral">当前无待办</Badge>
        </header>
        {error ? (
          <div className="remote-alert is-error" role="alert">
            {error.message}
          </div>
        ) : (
          <div className="remote-empty-state">
            <Headset size={32} weight="duotone" aria-hidden="true" />
            <strong>当前没有分配给你的远程任务</strong>
            <p>安全危险、需要现场测试或技能不匹配的请求不会进入这里。</p>
          </div>
        )}
      </section>
    );
  }

  return (
    <section className="remote-workspace">
      <header className="remote-page-header">
        <div>
          <span className="eyebrow">WL-ENG13 · 工程师远程服务</span>
          <h1>远程服务记录</h1>
          <p>
            {detail.request.reference} · {detail.device.productModel} ·{" "}
            {detail.device.location}
          </p>
        </div>
        <Badge tone={finalState ? "success" : "accent"}>
          {stateLabel(detail)}
        </Badge>
      </header>

      {workspace && workspace.items.length > 1 ? (
        <label className="remote-task-selector">
          <span>已分配请求</span>
          <select
            value={detail.request.id}
            onChange={(event) => setSelectedRequestId(event.target.value)}
          >
            {workspace.items.map((item) => (
              <option key={item.request.id} value={item.request.id}>
                {item.request.reference} · {item.device.productModel}
              </option>
            ))}
          </select>
        </label>
      ) : null}

      <div className="remote-state-strip" aria-label="远程服务状态">
        <article>
          <small>请求状态</small>
          <strong>
            {detail.request.status === "resolved" ? "已解决" : "处理中"}
          </strong>
        </article>
        <article>
          <small>远程记录</small>
          <strong>
            {submittedRecord
              ? `已提交 v${submittedRecord.version}`
              : "尚未提交"}
          </strong>
        </article>
        <article>
          <small>客户恢复确认</small>
          <strong>
            {detail.customerConfirmation?.result === "accepted"
              ? "已确认"
              : detail.remoteOnsiteFallback
                ? "已关闭"
                : "未确认"}
          </strong>
        </article>
        <article>
          <small>履约结果</small>
          <strong>
            {detail.fulfillmentResult?.type === "remote_resolution"
              ? "远程解决"
              : detail.remoteOnsiteFallback
                ? "现场履约"
                : "尚未形成"}
          </strong>
        </article>
      </div>

      {success ? (
        <div className="remote-alert is-success" role="status">
          <CheckCircle size={20} weight="fill" aria-hidden="true" />
          {success}
        </div>
      ) : null}
      {error ? (
        <div className="remote-alert is-error" role="alert">
          {error.message}
        </div>
      ) : null}
      {detail.remoteOnsiteFallback ? (
        <div className="remote-alert is-success" role="status">
          <Wrench size={20} weight="duotone" aria-hidden="true" />
          已沿同一服务请求转入现场履约：
          {detail.remoteOnsiteFallback.reason ??
            detail.remoteOnsiteFallback.customerSummary}
        </div>
      ) : null}

      <div className="remote-engineer-layout">
        {recordLocked ? (
          <section
            className="remote-record-locked"
            aria-labelledby="remote-record-locked-title"
          >
            <CheckCircle size={28} weight="duotone" aria-hidden="true" />
            <div>
              <span className="eyebrow">正式版本已锁定</span>
              <h2 id="remote-record-locked-title">
                v{submittedRecord?.version} 已在线提交
              </h2>
              <p>
                原记录不可直接修改；客户恢复确认仍是独立事实。
                {finalState
                  ? detail.remoteOnsiteFallback
                    ? "当前请求已转入现场履约，远程记录只读保留。"
                    : "当前请求已形成最终远程解决结果。"
                  : "如需修正，请从当前版本创建追加更正。"}
              </p>
              {!finalState ? (
                <Button variant="secondary" onClick={beginCorrection}>
                  <ArrowsClockwise size={18} aria-hidden="true" />
                  创建更正版本
                </Button>
              ) : null}
            </div>
          </section>
        ) : (
          <form
            id="remote-service-record-form"
            className="remote-record-form"
            onSubmit={(event) => {
              event.preventDefault();
              void submitRecord();
            }}
          >
            <div className="remote-section-heading">
              <div>
                <span className="eyebrow">
                  {draft.correctionOfRecordId ? "更正版本" : "本次服务"}
                </span>
                <h2>
                  {draft.correctionOfRecordId
                    ? `创建 v${detail.remoteServiceRecords.length + 1}`
                    : "记录远程处理事实"}
                </h2>
              </div>
              {draft.correctionOfRecordId ? (
                <Badge tone="accent">原记录保留</Badge>
              ) : null}
            </div>

            {draft.correctionOfRecordId ? (
              <label className="remote-field">
                <span>更正原因（必填）</span>
                <textarea
                  value={draft.correctionReason}
                  onChange={(event) =>
                    setDraft((current) => ({
                      ...current,
                      correctionReason: event.target.value,
                    }))
                  }
                  placeholder="说明为什么需要追加更正版本"
                  rows={2}
                  required
                />
              </label>
            ) : null}

            <label className="remote-field">
              <span>客户描述的症状</span>
              <textarea
                value={draft.customerSymptoms}
                onChange={(event) =>
                  setDraft((current) => ({
                    ...current,
                    customerSymptoms: event.target.value,
                  }))
                }
                rows={3}
                required
              />
            </label>

            <fieldset className="remote-steps-fieldset">
              <legend>指导与处理步骤</legend>
              <p>逐条标明可见范围；至少一条必须对客户可见。</p>
              {draft.guidanceSteps.map((step, index) => (
                <div className="remote-step-editor" key={index}>
                  <span className="remote-step-index">{index + 1}</span>
                  <label>
                    <span className="sr-only">第 {index + 1} 条指导</span>
                    <textarea
                      value={step.instruction}
                      onChange={(event) =>
                        patchStep(index, { instruction: event.target.value })
                      }
                      rows={2}
                      required
                    />
                  </label>
                  <label className="remote-visibility-select">
                    {step.visibility === "customer_visible" ? (
                      <Eye size={18} aria-hidden="true" />
                    ) : (
                      <EyeSlash size={18} aria-hidden="true" />
                    )}
                    <select
                      aria-label={`第 ${index + 1} 条指导的可见范围`}
                      value={step.visibility}
                      onChange={(event) =>
                        patchStep(index, {
                          visibility: event.target
                            .value as RemoteServiceGuidanceStep["visibility"],
                        })
                      }
                    >
                      <option value="customer_visible">客户可见</option>
                      <option value="internal">仅内部可见</option>
                    </select>
                  </label>
                  {draft.guidanceSteps.length > 1 ? (
                    <button
                      className="remote-icon-button"
                      type="button"
                      aria-label={`删除第 ${index + 1} 条指导`}
                      onClick={() =>
                        setDraft((current) => ({
                          ...current,
                          guidanceSteps: current.guidanceSteps.filter(
                            (_, stepIndex) => stepIndex !== index,
                          ),
                        }))
                      }
                    >
                      <Trash size={18} aria-hidden="true" />
                    </button>
                  ) : null}
                </div>
              ))}
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={draft.guidanceSteps.length >= 12}
                onClick={() =>
                  setDraft((current) => ({
                    ...current,
                    guidanceSteps: [
                      ...current.guidanceSteps,
                      { instruction: "", visibility: "customer_visible" },
                    ],
                  }))
                }
              >
                <Plus size={16} aria-hidden="true" />
                添加步骤
              </Button>
            </fieldset>

            <div className="remote-form-pair">
              <label className="remote-field">
                <span>客户即时反馈</span>
                <textarea
                  value={draft.customerFeedback}
                  onChange={(event) =>
                    setDraft((current) => ({
                      ...current,
                      customerFeedback: event.target.value,
                    }))
                  }
                  rows={3}
                  required
                />
              </label>
              <label className="remote-field remote-duration-field">
                <span>本次耗时（分钟）</span>
                <span className="remote-number-input">
                  <Clock size={18} aria-hidden="true" />
                  <input
                    type="number"
                    min={1}
                    max={480}
                    value={draft.durationMinutes}
                    onChange={(event) =>
                      setDraft((current) => ({
                        ...current,
                        durationMinutes: Number(event.target.value),
                      }))
                    }
                    required
                  />
                </span>
              </label>
            </div>

            <div className="remote-submit-band">
              <div>
                <strong>在线提交后不可直接修改</strong>
                <small>
                  提交服务记录不等于客户确认恢复，也不会单独解决请求。
                </small>
              </div>
              <Button type="submit" disabled={submitting || finalState}>
                {submitting ? (
                  <SpinnerGap className="animate-spin" aria-hidden="true" />
                ) : draft.correctionOfRecordId ? (
                  <ArrowsClockwise aria-hidden="true" />
                ) : (
                  <Headset aria-hidden="true" />
                )}
                {draft.correctionOfRecordId
                  ? "提交更正版本"
                  : "提交远程服务记录"}
              </Button>
            </div>
          </form>
        )}

        <aside className="remote-engineer-aside">
          <section className="remote-rule-card">
            <ShieldWarning size={22} weight="duotone" aria-hidden="true" />
            <div>
              <span className="eyebrow">提交后果</span>
              <h2>记录事实，不代替客户确认</h2>
            </div>
            <ul>
              <li>正式提交会生成不可变版本与审计事件。</li>
              <li>客户只会看到标记为“客户可见”的步骤。</li>
              <li>客户确认恢复后才形成“远程解决”履约结果。</li>
              <li>安全危险或需要现场测试的请求必须走现场路径。</li>
            </ul>
          </section>

          <section className="remote-ledger-card">
            <div className="remote-section-heading">
              <div>
                <span className="eyebrow">版本台账</span>
                <h2>已提交记录</h2>
              </div>
              <Badge tone="neutral">
                {detail.remoteServiceRecords.length} 版
              </Badge>
            </div>
            {detail.remoteServiceRecords.length === 0 ? (
              <p className="remote-muted">尚未提交正式记录。</p>
            ) : (
              <ol className="remote-version-list">
                {detail.remoteServiceRecords.map((record) => (
                  <li key={record.id}>
                    <div>
                      <strong>v{record.version}</strong>
                      <Badge
                        tone={
                          record.version === submittedRecord?.version
                            ? "success"
                            : "neutral"
                        }
                      >
                        {record.correctionOfRecordId ? "更正" : "首次提交"}
                      </Badge>
                    </div>
                    <small>
                      {formatServiceRequestDate(record.submittedAt)}
                    </small>
                    <p>{record.customerFeedback}</p>
                    <div className="remote-record-visibility">
                      {record.guidanceSteps.map((step, index) => (
                        <span key={index}>
                          {visibilityLabel(step.visibility)} {index + 1}
                        </span>
                      ))}
                    </div>
                    {record.correctionReason ? (
                      <p className="remote-correction-reason">
                        更正原因：{record.correctionReason}
                      </p>
                    ) : null}
                  </li>
                ))}
              </ol>
            )}
            {submittedRecord && !finalState ? (
              <Button variant="secondary" onClick={beginCorrection}>
                <ArrowsClockwise size={18} aria-hidden="true" />
                创建更正版本
              </Button>
            ) : null}
          </section>
        </aside>
      </div>
    </section>
  );
}
