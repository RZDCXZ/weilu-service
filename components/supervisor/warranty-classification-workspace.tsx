"use client";

import {
  CheckCircle,
  LockKey,
  ShieldCheck,
  SpinnerGap,
  Warning,
} from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";

import { SlaCommandConfirmation } from "@/components/sla/sla-command-confirmation";
import { PaidRepairPlanPublisher } from "@/components/supervisor/paid-repair-plan-publisher";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  decideWarrantyClassification,
  faultCauseLabels,
  readWarrantyClassificationWorkspace,
  reviewWarrantyClassification,
  warrantyClassificationLabels,
} from "@/lib/diagnosis-warranty-api";
import { dispatchSymptomLabels } from "@/lib/dispatch-api";
import {
  normalizeApiError,
  type ApiError,
  type SandboxResponse,
} from "@/lib/demo-api";
import { formatShanghaiDateTime } from "@/lib/format-date";
import { serviceRequestCommandIdempotencyKey } from "@/lib/service-request-api";
import type {
  WarrantyClassification,
  WarrantyClassificationWorkspace,
} from "@/src/server/sandbox/types";

type WorkspaceItem = WarrantyClassificationWorkspace["items"][number];

function warrantyDates(
  warranty: WorkspaceItem["entitlementSnapshot"]["deviceWarranty"],
) {
  return warranty
    ? `${formatShanghaiDateTime(warranty.startsAt)} — ${formatShanghaiDateTime(warranty.endsAt)}`
    : "受理快照中没有该质保期";
}

function classificationTone(classification: WarrantyClassification) {
  return classification === "customer_paid"
    ? ("neutral" as const)
    : ("success" as const);
}

const reviewerClassificationOptions: WarrantyClassification[] = [
  "device_warranty",
  "installation_warranty",
  "customer_paid",
];

export function WarrantyClassificationWorkspace({
  sandbox,
}: {
  sandbox: SandboxResponse;
}) {
  const [workspace, setWorkspace] = useState<WarrantyClassificationWorkspace>();
  const [selectedRequestId, setSelectedRequestId] = useState<string>();
  const [loading, setLoading] = useState(true);
  const [reloadKey, setReloadKey] = useState(0);
  const [error, setError] = useState<ApiError>();
  const [notice, setNotice] = useState<string>();
  const [rationale, setRationale] = useState(
    "依据不可变的工程诊断和受理时冻结的质保期限完成费用归类。",
  );
  const [selectedClassification, setSelectedClassification] =
    useState<WarrantyClassification>();
  const [confirmationOpen, setConfirmationOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [rationaleError, setRationaleError] = useState<string>();
  const commandKeyRef = useRef<string | undefined>(undefined);
  const commandFingerprintRef = useRef<string | undefined>(undefined);
  const rationaleRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    queueMicrotask(() => {
      if (!controller.signal.aborted) setLoading(true);
    });
    void readWarrantyClassificationWorkspace(controller.signal)
      .then((next) => {
        if (controller.signal.aborted) return;
        setWorkspace(next);
        setSelectedRequestId((current) =>
          next.items.some((item) => item.request.id === current)
            ? current
            : next.items[0]?.request.id,
        );
        setError(undefined);
      })
      .catch((caught: unknown) => {
        if (controller.signal.aborted) return;
        setError(
          normalizeApiError(
            caught,
            "warranty_classification_workspace_failed",
            "暂时无法读取质保判定工作台",
          ),
        );
      })
      .finally(() => !controller.signal.aborted && setLoading(false));
    return () => controller.abort();
  }, [reloadKey, sandbox.identityRevision, sandbox.sandboxId]);

  const selected = workspace?.items.find(
    (item) => item.request.id === selectedRequestId,
  );
  const isReviewer = workspace?.identity.identityKey === "reviewer";
  const decision = selected?.classification.decision ?? null;
  const dispute = selected?.classification.dispute ?? null;
  const canReview = Boolean(
    isReviewer &&
    decision?.classification === "customer_paid" &&
    dispute &&
    !selected?.classification.reviews.length,
  );
  const allowedClassifications = isReviewer
    ? canReview
      ? reviewerClassificationOptions
      : []
    : (selected?.allowedClassifications ?? []);
  const classification =
    selectedClassification &&
    allowedClassifications.includes(selectedClassification)
      ? selectedClassification
      : allowedClassifications[0];

  function selectItem(item: WorkspaceItem) {
    setSelectedRequestId(item.request.id);
    setSelectedClassification(
      isReviewer && item.classification.dispute
        ? item.classification.decision?.classification
        : item.allowedClassifications[0],
    );
    setError(undefined);
    setNotice(undefined);
    setRationaleError(undefined);
  }

  function requestConfirmation() {
    if (!selected || !classification) return;
    if (rationale.trim().length < 8) {
      const message = "请填写至少 8 个字的可核验归类理由。";
      setRationaleError(message);
      setError({
        error: "invalid_warranty_rationale",
        message,
      });
      queueMicrotask(() => rationaleRef.current?.focus());
      return;
    }
    if (isReviewer ? !canReview : Boolean(decision)) return;
    setError(undefined);
    setRationaleError(undefined);
    setConfirmationOpen(true);
  }

  async function submitClassification() {
    if (!selected || !classification) return;
    const isReview = Boolean(isReviewer);
    setSubmitting(true);
    setError(undefined);
    try {
      const result = isReview
        ? await (() => {
            const payload = {
              originalDecisionId: decision!.id,
              expectedOriginalDecisionVersion: decision!.stateVersion,
              disputeId: dispute!.id,
              expectedDisputeVersion: dispute!.stateVersion,
              classification,
              rationale: rationale.trim(),
            };
            return reviewWarrantyClassification(sandbox, selected.request.id, {
              ...payload,
              idempotencyKey: serviceRequestCommandIdempotencyKey(
                commandKeyRef,
                commandFingerprintRef,
                payload,
              ),
            });
          })()
        : await (() => {
            const payload = {
              diagnosisId: selected.diagnosis.id,
              expectedDiagnosisVersion: selected.diagnosis.stateVersion,
              classification,
              rationale: rationale.trim(),
            };
            return decideWarrantyClassification(sandbox, selected.request.id, {
              ...payload,
              idempotencyKey: serviceRequestCommandIdempotencyKey(
                commandKeyRef,
                commandFingerprintRef,
                payload,
              ),
            });
          })();
      setConfirmationOpen(false);
      setNotice(
        result.replayed
          ? "已返回原质保记录，不会重复写入。"
          : isReview
            ? "独立复核已作为新记录保存，并以最新结论更新当前费用效力。"
            : "质保费用归类已记录；工程诊断、SLA 与永久恢复状态均未改变。",
      );
      commandKeyRef.current = undefined;
      commandFingerprintRef.current = undefined;
      setReloadKey((current) => current + 1);
    } catch (caught: unknown) {
      const normalized = normalizeApiError(
        caught,
        isReview
          ? "warranty_classification_review_failed"
          : "warranty_classification_decision_failed",
        "质保记录暂时无法提交，请安全重试",
      );
      setError(normalized);
      if (
        normalized.error === "service_request_changed" ||
        normalized.error === "identity_changed"
      ) {
        setConfirmationOpen(false);
        setReloadKey((current) => current + 1);
      }
    } finally {
      setSubmitting(false);
    }
  }

  if (loading && !workspace) {
    return (
      <div
        className="warranty-classification warranty-classification--loading"
        role="status"
      >
        <SpinnerGap className="service-request-spinner" aria-hidden />
        正在读取诊断与冻结权益快照…
      </div>
    );
  }

  if (!workspace) {
    return (
      <div className="warranty-classification warranty-classification--empty">
        <Warning size={36} weight="duotone" aria-hidden />
        <h1>质保判定暂时不可用</h1>
        <p role="alert">{error?.message}</p>
        <Button onClick={() => setReloadKey((current) => current + 1)}>
          重试读取
        </Button>
      </div>
    );
  }

  return (
    <div className="warranty-classification">
      <header className="warranty-classification__header">
        <div>
          <span className="eyebrow">
            {isReviewer ? "WL-SUP05 · 独立复核" : "WL-SUP04 · 主管质保判定"}
          </span>
          <h1>{isReviewer ? "质保争议独立复核" : "质保费用归类"}</h1>
          <p>
            {isReviewer
              ? "只在客户管理员已提出争议后复核；新记录会引用原判定并更新当前费用效力，绝不修改工程诊断或原判定。复核等待不暂停 SLA。"
              : "仅依据不可变诊断、故障原因与受理时冻结的设备 / 安装质保期归类；服务等级只影响 SLA。"}
          </p>
        </div>
        <Badge tone="accent">
          {workspace.identity.displayName} / {workspace.identity.role}
        </Badge>
      </header>

      {error ? (
        <p className="warranty-classification__message is-error" role="alert">
          <Warning size={17} weight="fill" aria-hidden /> {error.message}
        </p>
      ) : null}
      {notice ? (
        <p
          className="warranty-classification__message is-success"
          role="status"
        >
          <CheckCircle size={17} weight="fill" aria-hidden /> {notice}
        </p>
      ) : null}

      {!workspace.items.length ? (
        <section className="warranty-classification__empty">
          <ShieldCheck size={34} weight="duotone" aria-hidden />
          <h2>暂无等待判定的现场诊断</h2>
          <p>
            工程师正式记录现场诊断后，才会在此展示冻结权益与可判定的费用归类。
          </p>
        </section>
      ) : (
        <div className="warranty-classification__layout">
          <section
            className="warranty-classification__queue"
            aria-label="待判定服务请求"
          >
            <header>
              <span>诊断队列</span>
              <small>{workspace.items.length} 条</small>
            </header>
            <div>
              {workspace.items.map((item) => {
                const existing = item.classification.effectiveClassification;
                return (
                  <button
                    key={item.request.id}
                    type="button"
                    className={
                      item.request.id === selected?.request.id
                        ? "is-selected"
                        : ""
                    }
                    aria-pressed={item.request.id === selected?.request.id}
                    onClick={() => selectItem(item)}
                  >
                    <strong>{item.request.reference}</strong>
                    <span>
                      {item.device.productModel} · {item.device.serialNumber}
                    </span>
                    <small>
                      {item.diagnosis.conclusion === "confirmed_fault"
                        ? faultCauseLabels[item.diagnosis.faultCause!]
                        : "未复现"}
                    </small>
                    {existing ? (
                      <Badge tone={classificationTone(existing)}>
                        {warrantyClassificationLabels[existing]}
                      </Badge>
                    ) : (
                      <Badge tone="accent">待归类</Badge>
                    )}
                  </button>
                );
              })}
            </div>
          </section>

          {selected ? (
            <>
              <section
                className="warranty-classification__evidence"
                aria-labelledby="warranty-evidence-title"
              >
                <header>
                  <div>
                    <span className="eyebrow">不可变工程事实</span>
                    <h2 id="warranty-evidence-title">
                      {selected.request.reference}
                    </h2>
                  </div>
                  <Badge
                    tone={
                      selected.request.severity === "safety_hazard"
                        ? "danger"
                        : "neutral"
                    }
                  >
                    {selected.request.severity === "safety_hazard"
                      ? "安全历史仍保留"
                      : "现场服务"}
                  </Badge>
                </header>
                <dl>
                  <div>
                    <dt>原始客户症状</dt>
                    <dd>
                      {selected.diagnosis.customerSymptoms
                        .map(
                          (symptom) =>
                            dispatchSymptomLabels[symptom] ?? symptom,
                        )
                        .join("、")}
                    </dd>
                  </div>
                  <div>
                    <dt>诊断结论</dt>
                    <dd>
                      {selected.diagnosis.conclusion === "confirmed_fault"
                        ? "确认故障"
                        : "未复现"}
                    </dd>
                  </div>
                  <div>
                    <dt>故障原因</dt>
                    <dd>
                      {selected.diagnosis.faultCause
                        ? faultCauseLabels[selected.diagnosis.faultCause]
                        : "未复现，不归因"}
                    </dd>
                  </div>
                  <div>
                    <dt>现场记录</dt>
                    <dd>
                      {selected.diagnosis.recordedBy.displayName} ·{" "}
                      {formatShanghaiDateTime(selected.diagnosis.recordedAt)}
                    </dd>
                  </div>
                </dl>
                <blockquote>{selected.diagnosis.diagnosisSummary}</blockquote>
                <p>
                  <strong>证据：</strong>
                  {selected.diagnosis.evidence}
                </p>
                <p className="warranty-classification__lock">
                  <LockKey size={16} aria-hidden />{" "}
                  主管和复核人都只能引用，不能修改上述工程事实。
                </p>
              </section>

              <section
                className="warranty-classification__decision"
                aria-labelledby="warranty-decision-title"
              >
                <header>
                  <span className="eyebrow">冻结权益与费用归类</span>
                  <h2 id="warranty-decision-title">质保边界</h2>
                </header>
                <dl className="warranty-classification__warranties">
                  <div>
                    <dt>设备质保 · 4 年</dt>
                    <dd>
                      {warrantyDates(
                        selected.entitlementSnapshot.deviceWarranty,
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt>安装质保 · 2 年</dt>
                    <dd>
                      {warrantyDates(
                        selected.entitlementSnapshot.installationWarranty,
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt>服务等级</dt>
                    <dd>
                      {selected.entitlementSnapshot.serviceLevel === "priority"
                        ? "优先服务"
                        : "标准服务"}{" "}
                      <small>只用于 SLA，不参与本次归类</small>
                    </dd>
                  </div>
                  <div>
                    <dt>服务合同 / 版本</dt>
                    <dd>
                      {selected.entitlementSnapshot.contractId
                        ? `${selected.entitlementSnapshot.contractId} · V${selected.entitlementSnapshot.contractVersionNumber}`
                        : "无有效服务合同（标准 SLA）"}
                    </dd>
                  </div>
                  <div>
                    <dt>权益冻结时点</dt>
                    <dd>
                      {formatShanghaiDateTime(
                        selected.entitlementSnapshot.acceptedAt,
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt>服务日历 / SLA 策略</dt>
                    <dd>
                      {selected.entitlementSnapshot.serviceCalendarVersion} /{" "}
                      {selected.entitlementSnapshot.slaPolicyVersion}
                      <small>只决定 SLA 计时，不参与费用责任</small>
                    </dd>
                  </div>
                </dl>
                {decision ? (
                  <article className="warranty-classification__existing-decision">
                    <Badge tone={classificationTone(decision.classification)}>
                      {warrantyClassificationLabels[decision.classification]}
                    </Badge>
                    <strong>
                      {isReviewer ? "原主管判定" : "已完成主管判定"}
                    </strong>
                    <p>{decision.rationale}</p>
                    <small>
                      {decision.decidedBy.displayName} ·{" "}
                      {formatShanghaiDateTime(decision.decidedAt)} · V
                      {decision.stateVersion}
                    </small>
                  </article>
                ) : null}
                {dispute ? (
                  <article className="warranty-classification__existing-decision warranty-classification__dispute">
                    <Badge tone="accent">客户异议</Badge>
                    <strong>客户已请求独立复核</strong>
                    <p>{dispute.reason}</p>
                    <p>
                      <strong>补充证据：</strong>
                      {dispute.evidence}
                    </p>
                    <small>
                      {dispute.raisedBy.displayName} ·{" "}
                      {formatShanghaiDateTime(dispute.raisedAt)} · V
                      {dispute.stateVersion}
                    </small>
                  </article>
                ) : null}
                {selected.classification.reviews.length ? (
                  <article className="warranty-classification__existing-decision">
                    <Badge tone="success">已复核</Badge>
                    <p>{selected.classification.reviews.at(-1)?.rationale}</p>
                    <small>
                      当前费用效力：
                      {
                        warrantyClassificationLabels[
                          selected.classification.effectiveClassification!
                        ]
                      }
                      ；原判定仍完整保留。
                    </small>
                  </article>
                ) : null}
                <fieldset
                  disabled={Boolean(isReviewer ? !canReview : decision)}
                >
                  <legend>
                    {isReviewer ? "独立复核结论" : "主管费用归类"}
                  </legend>
                  {allowedClassifications.map((option) => (
                    <label
                      key={option}
                      className="warranty-classification__option"
                    >
                      <input
                        type="radio"
                        name="classification"
                        checked={classification === option}
                        onChange={() => setSelectedClassification(option)}
                      />
                      <span>{warrantyClassificationLabels[option]}</span>
                    </label>
                  ))}
                  <label className="warranty-classification__rationale">
                    可核验理由
                    <textarea
                      ref={rationaleRef}
                      rows={4}
                      value={rationale}
                      aria-invalid={Boolean(rationaleError)}
                      aria-describedby={
                        rationaleError
                          ? "warranty-classification-rationale-error"
                          : undefined
                      }
                      onChange={(event) => {
                        setRationale(event.target.value);
                        setRationaleError(undefined);
                      }}
                    />
                    {rationaleError ? (
                      <small
                        id="warranty-classification-rationale-error"
                        className="warranty-classification__field-error"
                        role="alert"
                      >
                        {rationaleError}
                      </small>
                    ) : null}
                  </label>
                </fieldset>
                {isReviewer && !canReview ? (
                  <p className="warranty-classification__blocked">
                    {decision?.classification !== "customer_paid"
                      ? "只有原主管结论为“客户付费”的记录可以进入质保争议复核。"
                      : selected.classification.reviews.length
                        ? "这条客户争议已形成独立复核记录，原判定与复核记录都继续保留。"
                        : "请先等待客户管理员在原主管判定后的 7 天内提交争议；复核人不能自行发起。"}
                  </p>
                ) : null}
                <div className="warranty-classification__actions">
                  <span>不会更改诊断、SLA、设备状态或永久恢复。</span>
                  <Button
                    disabled={
                      !classification ||
                      Boolean(isReviewer ? !canReview : decision)
                    }
                    onClick={requestConfirmation}
                  >
                    {isReviewer ? "提交独立复核" : "记录质保归类"}
                  </Button>
                </div>
                {!isReviewer && decision?.classification === "customer_paid" ? (
                  <PaidRepairPlanPublisher
                    sandbox={sandbox}
                    requestId={selected.request.id}
                    decision={decision}
                  />
                ) : null}
              </section>
            </>
          ) : null}
        </div>
      )}

      {confirmationOpen && selected && classification ? (
        <SlaCommandConfirmation
          eyebrow={
            isReviewer
              ? "独立复核 · 提交前再次核对"
              : "质保判定 · 提交前再次核对"
          }
          title={isReviewer ? "确认记录独立复核？" : "确认记录质保归类？"}
          objectLabel={`${selected.request.reference} · ${selected.device.serialNumber}`}
          expectedVersion={
            isReviewer
              ? decision!.stateVersion
              : selected.diagnosis.stateVersion
          }
          evidence={rationale.trim()}
          consequence={
            isReviewer
              ? "将创建引用客户异议和原判定的新复核记录，并以本次结论作为当前费用效力；不会覆盖工程事实或原判定。"
              : "将创建新的主管质保决定；不会改变诊断、SLA、永久恢复或设备状态。"
          }
          confirmLabel={isReviewer ? "确认提交复核" : "确认记录归类"}
          pending={submitting}
          errorMessage={error?.message}
          onClose={() => !submitting && setConfirmationOpen(false)}
          onConfirm={submitClassification}
        />
      ) : null}
    </div>
  );
}
