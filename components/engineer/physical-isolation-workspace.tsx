"use client";

import {
  ArrowClockwise,
  Check,
  CheckCircle,
  FloppyDisk,
  ImageSquare,
  LockKey,
  ShieldWarning,
  SpinnerGap,
  Warning,
  WifiHigh,
  WifiSlash,
} from "@phosphor-icons/react";
import Image from "next/image";
import { useEffect, useRef, useState } from "react";

import { SlaCommandConfirmation } from "@/components/sla/sla-command-confirmation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  proposeTemporaryRestoration,
  readEngineerCurrentServiceVisitWorkspace,
  submitServiceVisitPhysicalIsolation,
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
  EngineerCurrentServiceVisitWorkspace,
  PhysicalIsolationRecord,
  ServiceVisit,
  TemporaryRestorationProposal,
} from "@/src/server/sandbox/types";

const isolationSteps = [
  {
    key: "siteSafetyConfirmed",
    label: "确认设备与周边环境安全",
    hint: "核对设备、作业区与人员处于可执行隔离的现场条件。",
  },
  {
    key: "inputPowerDisconnected",
    label: "断开上游交流输入电源",
    hint: "记录现场断开动作，不把它表述为系统远程断电。",
  },
  {
    key: "lockedAndTagged",
    label: "上锁挂牌（LOTO）",
    hint: "锁具与挂牌留在现场，并随本次隔离事实一起记录。",
  },
  {
    key: "isolationVerified",
    label: "验证隔离",
    hint: "确认隔离状态后，下一步再选择现场证据。",
  },
] as const;

const evidenceAssets = [
  {
    key: "upstream-breaker-off",
    name: "upstream-breaker-off.jpg",
    mediaType: "image/jpeg" as const,
    src: "/assets/evidence/upstream-breaker-off.jpg",
    alt: "合成现场证据：已断开的上游断路器",
    label: "上游断路器已断开",
  },
  {
    key: "loto-lock-tag",
    name: "loto-lock-tag.jpg",
    mediaType: "image/jpeg" as const,
    src: "/assets/evidence/loto-lock-tag.jpg",
    alt: "合成现场证据：上锁挂牌的隔离装置",
    label: "上锁挂牌（LOTO）",
  },
] as const;

type StepState = Record<(typeof isolationSteps)[number]["key"], boolean>;

type IsolationDraft = {
  steps: StepState;
  method: PhysicalIsolationRecord["method"];
  methodDetail: string;
  evidenceKeys: string[];
  correctionOfRecordId: string | null;
  correctionReason: string;
  updatedAt: string;
};

const initialSteps: StepState = {
  siteSafetyConfirmed: false,
  inputPowerDisconnected: false,
  lockedAndTagged: false,
  isolationVerified: false,
};

function draftStorageKey(sandboxId: string, visitId: string) {
  return `weilu:physical-isolation:${sandboxId}:${visitId}`;
}

function recordLabel(record: PhysicalIsolationRecord) {
  return record.version === 1 ? "首次隔离记录" : `更正版本 V${record.version}`;
}

async function assetToAttachment(
  asset: (typeof evidenceAssets)[number],
): Promise<{
  name: string;
  mediaType: "image/jpeg";
  sizeBytes: number;
  contentBase64: string;
}> {
  const response = await fetch(asset.src, { cache: "no-store" });
  if (!response.ok) throw new Error("合成隔离证据暂时无法读取，请刷新后重试");
  const bytes = new Uint8Array(await response.arrayBuffer());
  let binary = "";
  const chunkSize = 0x8000;
  for (let index = 0; index < bytes.length; index += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunkSize));
  }
  return {
    name: asset.name,
    mediaType: asset.mediaType,
    sizeBytes: bytes.byteLength,
    contentBase64: window.btoa(binary),
  };
}

export function EngineerPhysicalIsolationWorkspace({
  sandbox,
  onNavigate,
}: {
  sandbox: SandboxResponse;
  onNavigate?(screen: string): void;
}) {
  const [workspace, setWorkspace] =
    useState<EngineerCurrentServiceVisitWorkspace>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApiError>();
  const [notice, setNotice] = useState<string>();
  const [reloadKey, setReloadKey] = useState(0);
  const [steps, setSteps] = useState<StepState>(initialSteps);
  const [method, setMethod] = useState<PhysicalIsolationRecord["method"]>(
    "upstream_breaker_loto",
  );
  const [methodDetail, setMethodDetail] = useState(
    "配电柜上游交流断路器已断开、上锁并挂牌。",
  );
  // 现场证据是第五步：首次进入时不能预先选中，必须在验证隔离后
  // 由工程师明确选择，避免把演示源图误当作已提交的现场事实。
  const [evidenceKeys, setEvidenceKeys] = useState<string[]>([]);
  const [online, setOnline] = useState(true);
  const [confirmationOpen, setConfirmationOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submittedRecord, setSubmittedRecord] =
    useState<PhysicalIsolationRecord>();
  const [correctingRecord, setCorrectingRecord] =
    useState<PhysicalIsolationRecord>();
  const [submittedProposal, setSubmittedProposal] =
    useState<TemporaryRestorationProposal>();
  const [correctionReason, setCorrectionReason] = useState("");
  const idempotencyKeyRef = useRef<string | undefined>(undefined);
  const idempotencyFingerprintRef = useRef<string | undefined>(undefined);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    queueMicrotask(() => {
      if (active) setLoading(true);
    });
    void readEngineerCurrentServiceVisitWorkspace(controller.signal)
      .then((nextWorkspace) => {
        if (!active) return;
        setWorkspace(nextWorkspace);
        setError(undefined);
      })
      .catch((cause: unknown) => {
        if (!active || controller.signal.aborted) return;
        setError(
          normalizeApiError(
            cause,
            "physical_isolation_workspace_failed",
            "暂时无法读取物理隔离所需的当前服务访问",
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
    const syncOnlineStatus = () => setOnline(window.navigator.onLine);
    syncOnlineStatus();
    window.addEventListener("online", syncOnlineStatus);
    window.addEventListener("offline", syncOnlineStatus);
    return () => {
      window.removeEventListener("online", syncOnlineStatus);
      window.removeEventListener("offline", syncOnlineStatus);
    };
  }, []);

  const visit = workspace?.currentVisit;
  const visitId = visit?.id;
  const previousVisitIsolation = visit
    ? workspace?.existingVisits.find(
        (existingVisit) =>
          existingVisit.workOrder.id === visit.workOrder.id &&
          existingVisit.physicalIsolation,
      )?.physicalIsolation
    : null;
  const isolation =
    submittedRecord ??
    visit?.physicalIsolation ??
    previousVisitIsolation ??
    undefined;
  const temporaryProposal =
    submittedProposal ?? visit?.temporaryRestoration?.proposal ?? null;
  const isCorrecting = Boolean(correctingRecord);

  useEffect(() => {
    if (!visitId) return;
    const stored = window.sessionStorage.getItem(
      draftStorageKey(sandbox.sandboxId, visitId),
    );
    if (!stored) return;
    try {
      const draft = JSON.parse(stored) as IsolationDraft;
      const correctionOfRecordId =
        typeof draft.correctionOfRecordId === "string"
          ? draft.correctionOfRecordId
          : null;
      const restoredCorrectionReason =
        typeof draft.correctionReason === "string"
          ? draft.correctionReason
          : "";
      const correctionRecord =
        isolation && correctionOfRecordId === isolation.id
          ? isolation
          : undefined;
      if (isolation && !isCorrecting && !correctionRecord) return;
      if (
        draft.steps &&
        typeof draft.methodDetail === "string" &&
        Array.isArray(draft.evidenceKeys)
      ) {
        const restoredSteps = { ...initialSteps, ...draft.steps };
        queueMicrotask(() => {
          setSteps(restoredSteps);
          if (
            draft.method === "upstream_breaker_loto" ||
            draft.method === "local_isolator_loto"
          ) {
            setMethod(draft.method);
          }
          setMethodDetail(draft.methodDetail);
          setEvidenceKeys(
            restoredSteps.isolationVerified
              ? draft.evidenceKeys.filter((key) =>
                  evidenceAssets.some((asset) => asset.key === key),
                )
              : [],
          );
          if (correctionRecord) {
            setCorrectingRecord(correctionRecord);
            setCorrectionReason(restoredCorrectionReason);
          }
          setNotice(
            correctionRecord
              ? "已恢复这台访问的更正草稿；原隔离事实仍保持锁定。"
              : "已恢复这台访问的本机草稿；尚未形成正式隔离记录。",
          );
        });
      }
    } catch {
      window.sessionStorage.removeItem(
        draftStorageKey(sandbox.sandboxId, visitId),
      );
    }
  }, [isCorrecting, isolation, sandbox.sandboxId, visitId]);

  useEffect(() => {
    if (!visitId || (isolation && !isCorrecting)) return;
    const draft: IsolationDraft = {
      steps,
      method,
      methodDetail,
      evidenceKeys,
      correctionOfRecordId: correctingRecord?.id ?? null,
      correctionReason,
      updatedAt: new Date().toISOString(),
    };
    window.sessionStorage.setItem(
      draftStorageKey(sandbox.sandboxId, visitId),
      JSON.stringify(draft),
    );
  }, [
    evidenceKeys,
    correctingRecord,
    correctionReason,
    isCorrecting,
    isolation,
    method,
    methodDetail,
    sandbox.sandboxId,
    steps,
    visitId,
  ]);

  function toggleStep(
    key: (typeof isolationSteps)[number]["key"],
    index: number,
  ) {
    if (index > 0 && !steps[isolationSteps[index - 1].key]) return;
    if (steps.isolationVerified && steps[key]) {
      setEvidenceKeys([]);
    }
    setSteps((current) => {
      const next = { ...current, [key]: !current[key] };
      if (current[key]) {
        for (const followingStep of isolationSteps.slice(index + 1)) {
          next[followingStep.key] = false;
        }
      }

      return next;
    });
    setNotice(undefined);
  }

  function toggleEvidence(key: string) {
    if (!steps.isolationVerified) return;
    setEvidenceKeys((current) =>
      current.includes(key)
        ? current.filter((candidate) => candidate !== key)
        : [...current, key],
    );
    setNotice(undefined);
  }

  function saveDraft() {
    if (!visit) return;
    const draft: IsolationDraft = {
      steps,
      method,
      methodDetail,
      evidenceKeys,
      correctionOfRecordId: correctingRecord?.id ?? null,
      correctionReason,
      updatedAt: new Date().toISOString(),
    };
    window.sessionStorage.setItem(
      draftStorageKey(sandbox.sandboxId, visit.id),
      JSON.stringify(draft),
    );
    setNotice(
      online
        ? "草稿已保存在此浏览器会话；只有正式在线提交才会形成隔离事实。"
        : "当前离线：草稿只保存在此浏览器会话，尚未正式提交。",
    );
  }

  function startCorrection() {
    if (!isolation || !visit) return;
    setCorrectingRecord(isolation);
    setSteps(isolation.checklist);
    setMethod(isolation.method);
    setMethodDetail(isolation.methodDetail);
    setEvidenceKeys(
      evidenceAssets
        .filter((asset) =>
          isolation.attachments.some(
            (attachment) => attachment.fileName === asset.name,
          ),
        )
        .map((asset) => asset.key),
    );
    setCorrectionReason("");
    setError(undefined);
    setNotice("原隔离事实已锁定；请填写原因后提交新的更正版本。");
  }

  function cancelCorrection() {
    if (visit) {
      window.sessionStorage.removeItem(
        draftStorageKey(sandbox.sandboxId, visit.id),
      );
    }
    setCorrectingRecord(undefined);
    setCorrectionReason("");
    setConfirmationOpen(false);
    setNotice("已保留原隔离事实，未创建更正版本。");
  }

  async function submitIsolation() {
    if (
      !visit ||
      !onlineOnlyFormalActionState("physical_isolation", online).canSubmit ||
      (isolation && !isCorrecting)
    ) {
      return;
    }
    const selectedAssets = evidenceAssets.filter((asset) =>
      evidenceKeys.includes(asset.key),
    );
    const checklist = {
      siteSafetyConfirmed: steps.siteSafetyConfirmed,
      inputPowerDisconnected: steps.inputPowerDisconnected,
      lockedAndTagged: steps.lockedAndTagged,
      isolationVerified: steps.isolationVerified,
    };
    const fingerprint = {
      expectedVersion: visit.stateVersion,
      checklist,
      method,
      methodDetail: methodDetail.trim(),
      evidenceKeys: selectedAssets.map((asset) => asset.key),
      correctionOfRecordId: correctingRecord?.id ?? null,
      correctionReason: isCorrecting ? correctionReason.trim() : null,
    };
    setSubmitting(true);
    setError(undefined);
    try {
      const attachments = await Promise.all(
        selectedAssets.map(assetToAttachment),
      );
      const result = await submitServiceVisitPhysicalIsolation(
        sandbox,
        visit.id,
        {
          idempotencyKey: serviceRequestCommandIdempotencyKey(
            idempotencyKeyRef,
            idempotencyFingerprintRef,
            fingerprint,
          ),
          expectedVersion: visit.stateVersion,
          checklist,
          method,
          methodDetail: methodDetail.trim(),
          attachments,
          correctionOfRecordId: correctingRecord?.id ?? null,
          correctionReason: isCorrecting ? correctionReason.trim() : null,
        },
      );
      setSubmittedRecord(result.isolation);
      setCorrectingRecord(undefined);
      setCorrectionReason("");
      window.sessionStorage.removeItem(
        draftStorageKey(sandbox.sandboxId, visit.id),
      );
      setConfirmationOpen(false);
      setNotice(
        result.replayed
          ? `已返回 ${formatShanghaiDateTime(result.completedAt)} 的原隔离记录，不会重复写入。`
          : "物理隔离已记录为现场安全事实；设备仍停用待检，不代表远程断电或永久恢复。",
      );
      setWorkspace((current) =>
        current?.currentVisit
          ? {
              ...current,
              currentVisit: result.visit,
            }
          : current,
      );
    } catch (cause) {
      setError(
        normalizeApiError(
          cause,
          "physical_isolation_submit_failed",
          "物理隔离暂时无法正式记录，请使用相同幂等键安全重试",
        ),
      );
    } finally {
      setSubmitting(false);
    }
  }

  if (loading && !workspace) {
    return (
      <section
        className="physical-isolation-workspace physical-isolation-empty"
        aria-live="polite"
      >
        <SpinnerGap className="animate-spin" size={26} aria-hidden="true" />
        正在读取当前服务访问…
      </section>
    );
  }

  const formAvailable = Boolean(
    visit &&
    visit.workOrder.risk.safetyHazard &&
    visit.canCurrentEngineerOperate &&
    visit.status === "in_service" &&
    visit.arrivedAt,
  );
  const allStepsComplete = isolationSteps.every((step) => steps[step.key]);
  const evidenceSelectionAvailable = steps.isolationVerified;
  const isolationAction = onlineOnlyFormalActionState(
    "physical_isolation",
    online,
  );
  const readyToSubmit =
    formAvailable &&
    (!isolation || isCorrecting) &&
    allStepsComplete &&
    methodDetail.trim().length >= 5 &&
    evidenceKeys.length > 0 &&
    (!isCorrecting || correctionReason.trim().length >= 5) &&
    isolationAction.canSubmit;
  const canCorrect = Boolean(formAvailable && isolation);

  return (
    <section className="physical-isolation-workspace">
      <header className="physical-isolation-header">
        <div>
          <div className="physical-isolation-meta">
            <span>WL-ENG08</span>
            <Badge tone="danger">现场安全优先</Badge>
          </div>
          <span className="eyebrow">
            {workspace?.identity.displayName ?? "工程师"} · 当前服务访问
          </span>
          <h1>{isCorrecting ? "更正物理隔离记录" : "完成物理隔离"}</h1>
          <p>
            {isCorrecting
              ? "原隔离事实保持不变；本次会新增带原因的更正版本。"
              : "先记录现场风险与隔离，再进入任何诊断或后续服务动作。"}
          </p>
        </div>
        <Button
          variant="secondary"
          onClick={() => setReloadKey((key) => key + 1)}
        >
          <ArrowClockwise size={17} aria-hidden="true" />
          刷新
        </Button>
      </header>

      {error ? (
        <div className="physical-isolation-message is-error" role="alert">
          <Warning size={18} weight="duotone" aria-hidden="true" />
          <span>
            <strong>{error.message}</strong>
            {error.correlationId ? (
              <small>关联编号：{error.correlationId}</small>
            ) : null}
          </span>
        </div>
      ) : null}
      {notice ? (
        <div className="physical-isolation-message is-success" role="status">
          <CheckCircle size={18} weight="fill" aria-hidden="true" />
          <span>{notice}</span>
        </div>
      ) : null}

      {visit ? (
        <>
          <aside className="physical-isolation-safety" role="alert">
            <ShieldWarning size={23} weight="duotone" aria-hidden="true" />
            <span>
              <strong>停用待检，不代表远程断电</strong>
              <small>
                本页只记录到场后的物理隔离。它不表示设备已恢复、工单已停止或恢复
                SLA 已结束。
              </small>
            </span>
          </aside>

          <section
            className="physical-isolation-facts"
            aria-label="当前隔离对象"
          >
            <div>
              <small>工单与访问</small>
              <strong>
                {visit.workOrder.reference} ·
                {isolation && isolation.visitId !== visit.id
                  ? " 首次隔离已记录，可在本次复访更正"
                  : " 第一次访问"}
              </strong>
            </div>
            <div>
              <small>设备</small>
              <strong>{visit.workOrder.device.productModel}</strong>
            </div>
            <div>
              <small>到场时间</small>
              <strong>
                {visit.arrivedAt
                  ? formatShanghaiDateTime(visit.arrivedAt)
                  : "尚未记录"}
              </strong>
            </div>
          </section>

          {!formAvailable && !isolation ? (
            <section className="physical-isolation-blocked" role="alert">
              <LockKey size={24} weight="duotone" aria-hidden="true" />
              <div>
                <h2>当前不能正式记录隔离</h2>
                <p>
                  仅当前负责工程师可在安全工单的已到场服务访问中提交。请先回到当前服务访问核对到场和责任。
                </p>
              </div>
              {onNavigate ? (
                <Button
                  variant="secondary"
                  onClick={() => onNavigate("WL-ENG07")}
                >
                  返回当前服务访问
                </Button>
              ) : null}
            </section>
          ) : isolation && !isCorrecting ? (
            <>
              <section
                className="physical-isolation-record"
                aria-labelledby="physical-isolation-record-title"
              >
                <header>
                  <div>
                    <span className="eyebrow">不可变现场事实</span>
                    <h2 id="physical-isolation-record-title">
                      {recordLabel(isolation)}
                    </h2>
                  </div>
                  <Badge tone="success">已提交</Badge>
                </header>
                <dl>
                  <div>
                    <dt>隔离人</dt>
                    <dd>{isolation.confirmedBy.displayName}</dd>
                  </div>
                  <div>
                    <dt>确认时间</dt>
                    <dd>{formatShanghaiDateTime(isolation.confirmedAt)}</dd>
                  </div>
                  <div>
                    <dt>隔离方式</dt>
                    <dd>
                      {isolation.method === "upstream_breaker_loto"
                        ? "上游断路器断开并上锁挂牌"
                        : "现场隔离开关断开并上锁挂牌"}
                    </dd>
                  </div>
                  <div>
                    <dt>附件</dt>
                    <dd>{isolation.attachments.length} 份已锁定</dd>
                  </div>
                </dl>
                <p>{isolation.methodDetail}</p>
                {isolation.correctionReason ? (
                  <p className="physical-isolation-record__correction">
                    更正原因：{isolation.correctionReason}
                  </p>
                ) : null}
                <div className="physical-isolation-record__evidence">
                  {isolation.attachments.map((attachment) => (
                    <article key={attachment.id}>
                      <LockKey size={18} aria-hidden="true" />
                      <span>
                        <strong>{attachment.fileName}</strong>
                        <small>
                          {attachment.metadataRemoved
                            ? "已重新编码并移除元数据"
                            : "已随记录锁定"}
                        </small>
                      </span>
                    </article>
                  ))}
                </div>
                <div className="physical-isolation-record__actions">
                  {canCorrect ? (
                    <Button variant="secondary" onClick={startCorrection}>
                      <ArrowClockwise size={17} aria-hidden="true" />
                      创建更正版本
                    </Button>
                  ) : null}
                  {onNavigate ? (
                    <Button
                      variant="secondary"
                      onClick={() => onNavigate("WL-ENG07")}
                    >
                      返回当前服务访问
                    </Button>
                  ) : null}
                </div>
              </section>
              <TemporaryRestorationProposalPanel
                sandbox={sandbox}
                visit={visit}
                proposal={temporaryProposal}
                canOperate={formAvailable}
                onSubmitted={(nextProposal) => {
                  setSubmittedProposal(nextProposal);
                  setNotice(
                    "临时恢复方案已提出；客户决定前，恢复 SLA 继续计时，设备仍停用待检。",
                  );
                }}
              />
            </>
          ) : (
            <>
              {isCorrecting ? (
                <section className="physical-isolation-correction" role="note">
                  <div>
                    <span className="eyebrow">只追加，不覆盖</span>
                    <h2>基于 {recordLabel(correctingRecord!)} 创建更正</h2>
                    <p>
                      原隔离人、时间、方式与附件继续保留。本次当前访问只会追加带原因的版本，不会覆盖第一次现场事实。
                    </p>
                  </div>
                  <label>
                    更正原因
                    <textarea
                      value={correctionReason}
                      rows={3}
                      onChange={(event) =>
                        setCorrectionReason(event.target.value)
                      }
                      placeholder="例如：补充现场隔离开关的位置说明。"
                    />
                  </label>
                </section>
              ) : null}
              <section
                className="physical-isolation-checklist"
                aria-labelledby="physical-isolation-checklist-title"
              >
                <header>
                  <div>
                    <span className="eyebrow">
                      {isCorrecting ? "重新核对后说明" : "按顺序完成"}
                    </span>
                    <h2 id="physical-isolation-checklist-title">
                      隔离检查清单
                    </h2>
                  </div>
                  <small>
                    {Object.values(steps).filter(Boolean).length} / 4
                  </small>
                </header>
                {isolationSteps.map((step, index) => {
                  const blockedByPrevious =
                    index > 0 && !steps[isolationSteps[index - 1].key];
                  return (
                    <button
                      key={step.key}
                      type="button"
                      className={steps[step.key] ? "is-complete" : ""}
                      disabled={blockedByPrevious}
                      aria-pressed={steps[step.key]}
                      onClick={() => toggleStep(step.key, index)}
                    >
                      <span>
                        {steps[step.key] ? (
                          <Check size={17} weight="bold" />
                        ) : (
                          index + 1
                        )}
                      </span>
                      <div>
                        <strong>{step.label}</strong>
                        <small>
                          {steps[step.key]
                            ? "已在本机草稿中完成"
                            : blockedByPrevious
                              ? "请先完成上一步"
                              : step.hint}
                        </small>
                      </div>
                    </button>
                  );
                })}
              </section>

              <section
                className="physical-isolation-method"
                aria-labelledby="physical-isolation-method-title"
              >
                <header>
                  <span className="eyebrow">方式与位置</span>
                  <h2 id="physical-isolation-method-title">现场方法说明</h2>
                </header>
                <label>
                  隔离方式
                  <select
                    value={method}
                    onChange={(event) =>
                      setMethod(
                        event.target.value as PhysicalIsolationRecord["method"],
                      )
                    }
                  >
                    <option value="upstream_breaker_loto">
                      上游断路器断开并上锁挂牌
                    </option>
                    <option value="local_isolator_loto">
                      现场隔离开关断开并上锁挂牌
                    </option>
                  </select>
                </label>
                <label>
                  现场说明
                  <textarea
                    value={methodDetail}
                    rows={3}
                    onChange={(event) => setMethodDetail(event.target.value)}
                  />
                </label>
              </section>

              <section
                className="physical-isolation-evidence"
                aria-labelledby="physical-isolation-evidence-title"
              >
                <header>
                  <div>
                    <span className="eyebrow">第 5 步 · 合成现场证据</span>
                    <h2 id="physical-isolation-evidence-title">
                      随隔离记录锁定
                    </h2>
                  </div>
                  <small>
                    {evidenceKeys.length} / {evidenceAssets.length} 已选择
                  </small>
                </header>
                <p>
                  先验证隔离，再选择证据。JPEG、PNG、WebP、PDF 单文件不超过 10
                  MB；当前沙箱私有证据合计最多 20 份 / 25
                  MB；以下为公开合成演示源，提交后才会建立私有副本；图片会重新编码并移除元数据。
                </p>
                <div className="physical-isolation-evidence__grid">
                  {evidenceAssets.map((asset) => {
                    const selected = evidenceKeys.includes(asset.key);
                    return (
                      <button
                        key={asset.key}
                        type="button"
                        className={selected ? "is-selected" : ""}
                        disabled={!evidenceSelectionAvailable}
                        aria-pressed={selected}
                        onClick={() => toggleEvidence(asset.key)}
                      >
                        <div className="physical-isolation-evidence__image">
                          <Image
                            src={asset.src}
                            alt={asset.alt}
                            fill
                            sizes="(max-width: 680px) 100vw, 320px"
                            unoptimized
                          />
                        </div>
                        <span className="physical-isolation-evidence__copy">
                          <strong>{asset.label}</strong>
                          <small>
                            {selected
                              ? "将随正式记录提交"
                              : evidenceSelectionAvailable
                                ? "未选择"
                                : "请先完成验证隔离"}
                          </small>
                        </span>
                        <b>
                          {selected ? (
                            <Check size={16} weight="bold" />
                          ) : (
                            <ImageSquare size={16} />
                          )}
                        </b>
                      </button>
                    );
                  })}
                </div>
              </section>

              <aside
                className={`physical-isolation-connectivity ${online ? "is-online" : "is-offline"}`}
              >
                {online ? (
                  <WifiHigh size={20} aria-hidden="true" />
                ) : (
                  <WifiSlash size={20} aria-hidden="true" />
                )}
                <span>
                  <strong>
                    {online ? "已联网，可正式提交" : "离线：仅保留草稿"}
                  </strong>
                  <small>
                    {online
                      ? "提交会记录隔离人、时间、方式和证据；重复提交只返回原结果。"
                      : "当前不能形成正式隔离记录，也不会把草稿显示为已完成。"}
                  </small>
                </span>
              </aside>

              <div className="physical-isolation-actions">
                <Button
                  variant="secondary"
                  onClick={isCorrecting ? cancelCorrection : saveDraft}
                >
                  <FloppyDisk size={18} aria-hidden="true" />
                  {isCorrecting ? "取消更正" : "保存草稿"}
                </Button>
                <Button
                  disabled={!readyToSubmit}
                  onClick={() => setConfirmationOpen(true)}
                >
                  <ShieldWarning size={18} aria-hidden="true" />
                  {isolationAction.canSubmit
                    ? isCorrecting
                      ? "提交更正版本"
                      : isolationAction.buttonLabel
                    : isolationAction.buttonLabel}
                </Button>
              </div>
            </>
          )}
        </>
      ) : (
        <section className="physical-isolation-empty">
          <ShieldWarning size={30} weight="duotone" aria-hidden="true" />
          <h2>当前没有可隔离的服务访问</h2>
          <p>只有当前负责工程师已到场的安全服务访问会出现在这里。</p>
        </section>
      )}

      {confirmationOpen && visit ? (
        <SlaCommandConfirmation
          title={isCorrecting ? "确认提交隔离更正版本" : "确认记录物理隔离"}
          objectLabel={`${visit.workOrder.reference} · ${visit.workOrder.device.productModel}`}
          expectedVersion={visit.stateVersion}
          evidence={`${isCorrecting ? `更正原因：${correctionReason.trim()}；` : ""}${evidenceKeys.length} 份合成现场证据；${methodDetail.trim()}`}
          consequence={
            isCorrecting
              ? "原隔离事实保持不变；本次会新增不可变更正版本，设备仍停用待检，不代表远程断电或永久恢复。"
              : "设备继续停用待检；隔离人、时间、方式和证据形成不可变事实，不代表远程断电或永久恢复。"
          }
          confirmLabel={isCorrecting ? "确认提交更正版本" : "确认记录物理隔离"}
          confirmVariant="danger"
          pending={submitting}
          errorMessage={error?.message}
          onClose={() => setConfirmationOpen(false)}
          onConfirm={() => void submitIsolation()}
        />
      ) : null}
    </section>
  );
}

function TemporaryRestorationProposalPanel({
  sandbox,
  visit,
  proposal,
  canOperate,
  onSubmitted,
}: {
  sandbox: SandboxResponse;
  visit: ServiceVisit;
  proposal: TemporaryRestorationProposal | null;
  canOperate: boolean;
  onSubmitted(nextProposal: TemporaryRestorationProposal): void;
}) {
  const availableDeviceIds = visit.temporaryRestorationAvailableDeviceIds;
  const [safetyBoundary, setSafetyBoundary] = useState(
    "仅允许第 1、2、4 台已完成现场边界确认的设备继续服务；第 3 台设备保持停用待检。",
  );
  const [effectiveScope, setEffectiveScope] = useState(
    "仅适用于当前站点其他三台设备的临时运行安排，不改变故障设备和永久恢复状态。",
  );
  const [evidence, setEvidence] = useState(
    "物理隔离记录 V1、两份锁定现场照片、隔离人陈川及确认时间。",
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | undefined>(undefined);
  const idempotencyKeyRef = useRef<string | undefined>(undefined);
  const idempotencyFingerprintRef = useRef<string | undefined>(undefined);

  if (!canOperate && proposal?.status !== "accepted") {
    return (
      <section
        className="temporary-restoration-proposal-panel is-blocked"
        role="status"
      >
        <header>
          <div>
            <span className="eyebrow">临时恢复方案</span>
            <h2>当前工程师不能提出方案</h2>
          </div>
          <Badge tone="neutral">责任已变化</Badge>
        </header>
        <p>
          只有当前负责且已到场的合格工程师可以基于物理隔离事实提出方案；客户决定不会由其他服务商人员代办。
        </p>
      </section>
    );
  }

  const canPropose =
    availableDeviceIds.length === 3 &&
    safetyBoundary.trim().length >= 8 &&
    effectiveScope.trim().length >= 8 &&
    evidence.trim().length >= 8;

  async function submitProposal() {
    if (!canPropose || submitting || proposal?.status === "accepted") return;
    const payload = {
      visitId: visit.id,
      expectedVersion: visit.stateVersion,
      availableDeviceIds,
      excludedDeviceId: visit.workOrder.device.id,
      safetyBoundary: safetyBoundary.trim(),
      effectiveScope: effectiveScope.trim(),
      evidence: evidence.trim(),
    };
    const fingerprint = JSON.stringify(payload);
    if (idempotencyFingerprintRef.current !== fingerprint) {
      idempotencyFingerprintRef.current = fingerprint;
      idempotencyKeyRef.current = crypto.randomUUID();
    }
    setSubmitting(true);
    setError(undefined);
    try {
      const result = await proposeTemporaryRestoration(sandbox, visit.id, {
        idempotencyKey: idempotencyKeyRef.current!,
        expectedVersion: visit.stateVersion,
        availableDeviceIds,
        excludedDeviceId: visit.workOrder.device.id,
        safetyBoundary: safetyBoundary.trim(),
        effectiveScope: effectiveScope.trim(),
        evidence: evidence.trim(),
      });
      onSubmitted(result.proposal);
      idempotencyKeyRef.current = undefined;
      idempotencyFingerprintRef.current = undefined;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "临时方案暂时无法提出");
    } finally {
      setSubmitting(false);
    }
  }

  if (proposal?.status === "accepted") {
    return (
      <section
        className="temporary-restoration-proposal-panel is-closed"
        role="status"
      >
        <header>
          <div>
            <span className="eyebrow">临时恢复方案 · V{proposal.version}</span>
            <h2>客户已接受临时方案</h2>
          </div>
          <Badge tone="success">已记录</Badge>
        </header>
        <p>
          恢复 SLA 已停止，工单保持开放；第 3
          台设备继续停用待检，后续仍需诊断与永久恢复测试。
        </p>
      </section>
    );
  }

  return (
    <section
      className="temporary-restoration-proposal-panel"
      aria-labelledby="temporary-proposal-title"
    >
      <header>
        <div>
          <span className="eyebrow">
            {proposal
              ? `临时恢复方案 · V${proposal.version} 已拒绝`
              : "临时恢复方案"}
          </span>
          <h2 id="temporary-proposal-title">
            {proposal ? "提出新的边界版本" : "基于物理隔离提出临时方案"}
          </h2>
        </div>
        <Badge tone={proposal ? "danger" : "accent"}>
          {proposal ? "恢复 SLA 继续" : "客户待决定"}
        </Badge>
      </header>
      {proposal?.decision?.rejectionReason ? (
        <p className="temporary-restoration-proposal-panel__previous">
          上一版本拒绝原因：{proposal.decision.rejectionReason}
        </p>
      ) : null}
      <div className="temporary-restoration-proposal-panel__facts">
        <div>
          <small>排除设备</small>
          <strong>第 3 台 · {visit.workOrder.device.serialNumber}</strong>
        </div>
        <div>
          <small>可继续服务</small>
          <strong>{availableDeviceIds.length} 台同站点设备</strong>
        </div>
        <div>
          <small>提交边界</small>
          <strong>不代表远程断电或永久恢复</strong>
        </div>
      </div>
      {availableDeviceIds.length !== 3 ? (
        <div
          className="temporary-restoration-proposal-panel__blocked"
          role="alert"
        >
          当前项目事实还没有三台可继续服务的同站点在用设备，不能提出临时方案。
        </div>
      ) : (
        <>
          <label>
            安全边界
            <textarea
              value={safetyBoundary}
              rows={3}
              onChange={(event) => setSafetyBoundary(event.target.value)}
            />
          </label>
          <label>
            有效范围
            <textarea
              value={effectiveScope}
              rows={3}
              onChange={(event) => setEffectiveScope(event.target.value)}
            />
          </label>
          <label>
            客户可见证据
            <textarea
              value={evidence}
              rows={3}
              onChange={(event) => setEvidence(event.target.value)}
            />
          </label>
          {error ? (
            <p
              className="temporary-restoration-proposal-panel__error"
              role="alert"
            >
              {error}
            </p>
          ) : null}
          <Button
            disabled={!canPropose || submitting}
            onClick={() => void submitProposal()}
          >
            {submitting ? (
              <SpinnerGap className="animate-spin" aria-hidden="true" />
            ) : (
              <ShieldWarning aria-hidden="true" />
            )}
            {submitting
              ? "正在提交方案"
              : proposal
                ? "提交新的方案版本"
                : "提交临时方案"}
          </Button>
        </>
      )}
    </section>
  );
}
