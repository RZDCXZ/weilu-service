"use client";

import {
  CheckCircle,
  FileText,
  LockKey,
  ShieldWarning,
  SpinnerGap,
  Warning,
} from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";

import { SlaCommandConfirmation } from "@/components/sla/sla-command-confirmation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  faultCauseLabels,
  submitServiceVisitDiagnosis,
} from "@/lib/diagnosis-warranty-api";
import {
  dispatchSymptomLabels,
  readEngineerCurrentServiceVisitWorkspace,
} from "@/lib/dispatch-api";
import {
  normalizeApiError,
  type ApiError,
  type SandboxResponse,
} from "@/lib/demo-api";
import { formatShanghaiDateTime } from "@/lib/format-date";
import { onlineOnlyFormalActionState } from "@/lib/formal-action-connectivity";
import { serviceRequestCommandIdempotencyKey } from "@/lib/service-request-api";
import type {
  FaultCause,
  ServiceVisitDiagnosis,
  ServiceVisitInspectionSteps,
} from "@/src/server/sandbox/types";

const inspectionItems: Array<{
  key: keyof ServiceVisitInspectionSteps;
  label: string;
  hint: string;
}> = [
  {
    key: "safetyIsolation",
    label: "已核对安全隔离边界",
    hint: "保留安全历史；诊断本身不解除停用状态。",
  },
  {
    key: "protectiveEarth",
    label: "保护接地检查完成",
    hint: "记录现场检查结论，而非客户的原始描述。",
  },
  {
    key: "insulationResistance",
    label: "绝缘电阻测试完成",
    hint: "测试是永久恢复的独立前置条件，不会在此页触发恢复。",
  },
  {
    key: "chargingFunction",
    label: "充电功能测试完成",
    hint: "即使未复现，也必须完成必要的功能检查。",
  },
];

const completedInspectionSteps: ServiceVisitInspectionSteps = {
  safetyIsolation: true,
  protectiveEarth: true,
  insulationResistance: true,
  chargingFunction: true,
};

function conclusionLabel(conclusion: ServiceVisitDiagnosis["conclusion"]) {
  return conclusion === "confirmed_fault" ? "确认故障" : "未复现";
}

export function EngineerDiagnosisWorkspace({
  sandbox,
  onNavigate,
}: {
  sandbox: SandboxResponse;
  onNavigate?(screen: string): void;
}) {
  const [workspace, setWorkspace] = useState<Awaited<
    ReturnType<typeof readEngineerCurrentServiceVisitWorkspace>
  > | null>(null);
  const [loading, setLoading] = useState(true);
  const [reloadKey, setReloadKey] = useState(0);
  const [error, setError] = useState<ApiError>();
  const [notice, setNotice] = useState<string>();
  const [conclusion, setConclusion] =
    useState<ServiceVisitDiagnosis["conclusion"]>("confirmed_fault");
  const [faultCause, setFaultCause] = useState<FaultCause>(
    "manufacturing_defect",
  );
  const [diagnosisSummary, setDiagnosisSummary] = useState(
    "拆检后确认接触器触点烧蚀，无法稳定闭合。",
  );
  const [evidence, setEvidence] = useState(
    "已关联现场照片、绝缘电阻测试和充电功能测试记录。",
  );
  const [customerVisibility, setCustomerVisibility] =
    useState<ServiceVisitDiagnosis["customerVisibility"]>("customer_visible");
  const [confirmationOpen, setConfirmationOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [online, setOnline] = useState(true);
  const [fieldErrors, setFieldErrors] = useState<{
    diagnosisSummary?: string;
    evidence?: string;
  }>({});
  const commandKeyRef = useRef<string | undefined>(undefined);
  const commandFingerprintRef = useRef<string | undefined>(undefined);
  const diagnosisSummaryRef = useRef<HTMLTextAreaElement>(null);
  const evidenceRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    queueMicrotask(() => setLoading(true));
    void readEngineerCurrentServiceVisitWorkspace(controller.signal)
      .then((next) => {
        if (!active) return;
        setWorkspace(next);
        setError(undefined);
      })
      .catch((caught: unknown) => {
        if (!active || controller.signal.aborted) return;
        setError(
          normalizeApiError(
            caught,
            "diagnosis_workspace_failed",
            "暂时无法读取当前服务访问与诊断事实",
          ),
        );
      })
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
      controller.abort();
    };
  }, [reloadKey, sandbox.identityRevision, sandbox.sandboxId]);

  useEffect(() => {
    const syncOnline = () => setOnline(window.navigator.onLine);
    syncOnline();
    window.addEventListener("online", syncOnline);
    window.addEventListener("offline", syncOnline);
    return () => {
      window.removeEventListener("online", syncOnline);
      window.removeEventListener("offline", syncOnline);
    };
  }, []);

  const visit = workspace?.currentVisit ?? null;
  const diagnosis = visit?.diagnosis ?? null;
  const isolationSatisfied =
    !visit?.physicalIsolationRequired || Boolean(visit?.physicalIsolation);
  const canRecord = Boolean(
    visit &&
    visit.status === "in_service" &&
    visit.canCurrentEngineerOperate &&
    isolationSatisfied &&
    !diagnosis,
  );
  const formalAction = onlineOnlyFormalActionState("diagnosis", online);

  const preparedFaultCause =
    conclusion === "confirmed_fault" ? faultCause : null;

  function requestConfirmation() {
    if (!canRecord) return;
    if (!formalAction.canSubmit) {
      setError({
        error: "diagnosis_offline",
        message: formalAction.incompleteMessage,
      });
      return;
    }
    const nextFieldErrors: typeof fieldErrors = {};
    if (diagnosisSummary.trim().length < 8) {
      nextFieldErrors.diagnosisSummary = "请填写至少 8 个字的诊断结论。";
    }
    if (evidence.trim().length < 8) {
      nextFieldErrors.evidence = "请填写至少 8 个字的可核验证据说明。";
    }
    if (Object.keys(nextFieldErrors).length) {
      setFieldErrors(nextFieldErrors);
      setError({
        error: "invalid_diagnosis",
        message: "请检查标记的诊断结论和证据说明。",
      });
      queueMicrotask(() => {
        (nextFieldErrors.diagnosisSummary
          ? diagnosisSummaryRef
          : evidenceRef
        ).current?.focus();
      });
      return;
    }
    setError(undefined);
    setFieldErrors({});
    setConfirmationOpen(true);
  }

  async function submitDiagnosis() {
    if (!visit) return;
    const payload = {
      expectedVersion: visit.stateVersion,
      conclusion,
      diagnosisSummary: diagnosisSummary.trim(),
      faultCause: preparedFaultCause,
      inspectionSteps: completedInspectionSteps,
      evidence: evidence.trim(),
      customerVisibility,
    };
    setSubmitting(true);
    setError(undefined);
    try {
      const result = await submitServiceVisitDiagnosis(sandbox, visit.id, {
        ...payload,
        idempotencyKey: serviceRequestCommandIdempotencyKey(
          commandKeyRef,
          commandFingerprintRef,
          payload,
        ),
      });
      setConfirmationOpen(false);
      setNotice(
        result.replayed
          ? "已返回原诊断记录，不会重复写入。"
          : result.diagnosis.conclusion === "not_reproduced"
            ? "已记录未复现结论；原始症状、严重度、安全历史与停用状态均未改变。"
            : "诊断已作为不可变工程事实记录；质保归类和永久恢复仍需各自的独立流程。",
      );
      commandKeyRef.current = undefined;
      commandFingerprintRef.current = undefined;
      setReloadKey((current) => current + 1);
    } catch (caught: unknown) {
      const normalized = normalizeApiError(
        caught,
        "service_visit_diagnosis_submit_failed",
        "诊断暂时无法正式记录，请安全重试",
      );
      setError(normalized);
      if (
        normalized.error === "service_visit_changed" ||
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
        className="diagnosis-workspace diagnosis-workspace--loading"
        role="status"
      >
        <SpinnerGap className="service-request-spinner" aria-hidden />
        正在读取现场诊断边界…
      </div>
    );
  }

  return (
    <div className="diagnosis-workspace">
      <header className="diagnosis-workspace__header">
        <div>
          <span className="eyebrow">WL-ENG09 · 现场工程事实</span>
          <h1>故障诊断记录</h1>
          <p>
            原始客户症状在左侧只读保留。诊断、故障原因、证据与可见性会作为新事实写入；此操作不代表永久恢复或工单结案。
          </p>
        </div>
        {visit ? (
          <Badge tone={visit.workOrder.risk.safetyHazard ? "danger" : "accent"}>
            {visit.workOrder.risk.safetyHazard ? "安全历史保留" : "现场诊断"}
          </Badge>
        ) : null}
      </header>

      {error ? (
        <p className="diagnosis-workspace__message is-error" role="alert">
          <Warning size={17} weight="fill" aria-hidden /> {error.message}
        </p>
      ) : null}
      {notice ? (
        <p className="diagnosis-workspace__message is-success" role="status">
          <CheckCircle size={17} weight="fill" aria-hidden /> {notice}
        </p>
      ) : null}

      {!visit ? (
        <section className="diagnosis-workspace__empty">
          <FileText size={34} weight="duotone" aria-hidden />
          <h2>没有可操作的当前服务访问</h2>
          <p>请先接受派工、到场并完成当前访问所需的安全隔离记录。</p>
          {onNavigate ? (
            <Button variant="secondary" onClick={() => onNavigate("WL-ENG07")}>
              返回服务访问
            </Button>
          ) : null}
        </section>
      ) : diagnosis ? (
        <section
          className="diagnosis-workspace__record"
          aria-labelledby="diagnosis-record-title"
        >
          <header>
            <div>
              <span className="eyebrow">不可变工程事实</span>
              <h2 id="diagnosis-record-title">
                {conclusionLabel(diagnosis.conclusion)}
              </h2>
            </div>
            <Badge tone="success">已记录</Badge>
          </header>
          <dl>
            <div>
              <dt>原始客户症状</dt>
              <dd>
                {diagnosis.customerSymptoms
                  .map((symptom) => dispatchSymptomLabels[symptom] ?? symptom)
                  .join("、")}
              </dd>
            </div>
            <div>
              <dt>故障原因</dt>
              <dd>
                {diagnosis.faultCause
                  ? faultCauseLabels[diagnosis.faultCause]
                  : "未复现，不归因"}
              </dd>
            </div>
            <div>
              <dt>记录人 / 时间</dt>
              <dd>
                {diagnosis.recordedBy.displayName} ·{" "}
                {formatShanghaiDateTime(diagnosis.recordedAt)}
              </dd>
            </div>
            <div>
              <dt>客户可见性</dt>
              <dd>
                {diagnosis.customerVisibility === "customer_visible"
                  ? "客户可见"
                  : "仅内部"}
              </dd>
            </div>
          </dl>
          <blockquote>{diagnosis.diagnosisSummary}</blockquote>
          <p className="diagnosis-workspace__evidence">
            <strong>证据：</strong>
            {diagnosis.evidence}
          </p>
          <p className="diagnosis-workspace__boundary">
            <LockKey size={16} aria-hidden />{" "}
            本记录不可编辑；质保判定、永久恢复和工单结案必须分别依据各自的前置事实。
          </p>
        </section>
      ) : (
        <div className="diagnosis-workspace__layout">
          <aside
            className="diagnosis-workspace__symptoms"
            aria-label="原始客户报修事实"
          >
            <span className="eyebrow">只读 · 客户报修原文</span>
            <h2>{visit.workOrder.reference}</h2>
            <p>
              {visit.workOrder.device.productModel} ·{" "}
              {visit.workOrder.device.serialNumber}
            </p>
            <ul>
              {visit.customerSymptoms.map((symptom) => (
                <li key={symptom}>
                  {dispatchSymptomLabels[symptom] ?? symptom}
                </li>
              ))}
            </ul>
            <div>
              <ShieldWarning size={20} weight="duotone" aria-hidden />
              <p>
                {visit.workOrder.risk.safetyHazard
                  ? "安全危险及设备停用待检状态会继续保留；“未复现”不会降低原严重度。"
                  : "诊断不会改写客户报修症状或自动关闭工单。"}
              </p>
            </div>
          </aside>

          <section
            className="diagnosis-workspace__form"
            aria-labelledby="diagnosis-form-title"
          >
            <header>
              <span className="eyebrow">新增诊断事实</span>
              <h2 id="diagnosis-form-title">结论、原因与检查证据</h2>
            </header>
            {!canRecord ? (
              <p className="diagnosis-workspace__blocked" role="alert">
                {!visit.canCurrentEngineerOperate
                  ? "只有当前获派工程师可提交诊断。"
                  : !isolationSatisfied
                    ? "安全工单需先完成物理隔离记录。"
                    : "请先在当前服务访问中记录到场后再提交诊断。"}
              </p>
            ) : null}
            <fieldset>
              <legend>诊断结论</legend>
              <div className="diagnosis-workspace__choice-row">
                <label>
                  <input
                    type="radio"
                    name="conclusion"
                    checked={conclusion === "confirmed_fault"}
                    onChange={() => setConclusion("confirmed_fault")}
                  />
                  <span>确认故障</span>
                </label>
                <label>
                  <input
                    type="radio"
                    name="conclusion"
                    checked={conclusion === "not_reproduced"}
                    onChange={() => setConclusion("not_reproduced")}
                  />
                  <span>未复现</span>
                </label>
              </div>
            </fieldset>
            {conclusion === "not_reproduced" ? (
              <p className="diagnosis-workspace__non-reproduced">
                未复现不是“无风险”或“已恢复”：必须完成下方四项检查，且不会重写原客户症状、安全历史或设备状态。
              </p>
            ) : (
              <fieldset>
                <legend>故障原因</legend>
                <div className="diagnosis-workspace__cause-grid">
                  {(Object.keys(faultCauseLabels) as FaultCause[]).map(
                    (cause) => (
                      <label key={cause}>
                        <input
                          type="radio"
                          name="faultCause"
                          checked={faultCause === cause}
                          onChange={() => setFaultCause(cause)}
                        />
                        <span>{faultCauseLabels[cause]}</span>
                      </label>
                    ),
                  )}
                </div>
              </fieldset>
            )}
            <label className="diagnosis-workspace__textarea">
              诊断结论
              <textarea
                ref={diagnosisSummaryRef}
                value={diagnosisSummary}
                rows={4}
                aria-invalid={Boolean(fieldErrors.diagnosisSummary)}
                aria-describedby={
                  fieldErrors.diagnosisSummary
                    ? "diagnosis-summary-error"
                    : undefined
                }
                onChange={(event) => {
                  setDiagnosisSummary(event.target.value);
                  setFieldErrors((current) => ({
                    ...current,
                    diagnosisSummary: undefined,
                  }));
                }}
              />
              {fieldErrors.diagnosisSummary ? (
                <small
                  id="diagnosis-summary-error"
                  className="diagnosis-workspace__field-error"
                  role="alert"
                >
                  {fieldErrors.diagnosisSummary}
                </small>
              ) : null}
            </label>
            <fieldset>
              <legend>必做检查</legend>
              <div className="diagnosis-workspace__checklist">
                {inspectionItems.map((item) => (
                  <label key={item.key}>
                    <input type="checkbox" checked readOnly />
                    <span>
                      <strong>{item.label}</strong>
                      <small>{item.hint}</small>
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
            <label className="diagnosis-workspace__textarea">
              可核验证据说明
              <textarea
                ref={evidenceRef}
                value={evidence}
                rows={3}
                aria-invalid={Boolean(fieldErrors.evidence)}
                aria-describedby={
                  fieldErrors.evidence ? "diagnosis-evidence-error" : undefined
                }
                onChange={(event) => {
                  setEvidence(event.target.value);
                  setFieldErrors((current) => ({
                    ...current,
                    evidence: undefined,
                  }));
                }}
              />
              {fieldErrors.evidence ? (
                <small
                  id="diagnosis-evidence-error"
                  className="diagnosis-workspace__field-error"
                  role="alert"
                >
                  {fieldErrors.evidence}
                </small>
              ) : null}
            </label>
            <fieldset>
              <legend>客户可见性</legend>
              <div className="diagnosis-workspace__choice-row">
                <label>
                  <input
                    type="radio"
                    name="visibility"
                    checked={customerVisibility === "customer_visible"}
                    onChange={() => setCustomerVisibility("customer_visible")}
                  />
                  <span>客户可见</span>
                </label>
                <label>
                  <input
                    type="radio"
                    name="visibility"
                    checked={customerVisibility === "internal"}
                    onChange={() => setCustomerVisibility("internal")}
                  />
                  <span>仅内部</span>
                </label>
              </div>
            </fieldset>
            <div className="diagnosis-workspace__actions">
              <span>
                {online ? "联网：可提交正式记录" : "离线：不能提交正式记录"}
              </span>
              <Button
                disabled={!canRecord || !formalAction.canSubmit}
                onClick={requestConfirmation}
              >
                提交不可变诊断
              </Button>
            </div>
          </section>
        </div>
      )}

      {confirmationOpen && visit ? (
        <SlaCommandConfirmation
          eyebrow="现场诊断 · 提交前再次核对"
          title="确认记录现场诊断？"
          objectLabel={`${visit.workOrder.reference} · ${visit.workOrder.device.serialNumber}`}
          expectedVersion={visit.stateVersion}
          evidence={evidence.trim()}
          consequence="将新增不可变诊断记录。它不会重写原始症状、改变安全严重度、永久恢复设备或关闭工单。"
          confirmLabel="确认提交诊断"
          pending={submitting}
          errorMessage={error?.message}
          onClose={() => !submitting && setConfirmationOpen(false)}
          onConfirm={submitDiagnosis}
        />
      ) : null}
    </div>
  );
}
