"use client";

import {
  ArrowClockwise,
  CalendarDots,
  CheckCircle,
  ClipboardText,
  Clock,
  FilePdf,
  FloppyDisk,
  ImageSquare,
  LockKey,
  MapPin,
  Paperclip,
  ShieldCheck,
  Trash,
  UploadSimple,
  UserCircle,
  Warning,
} from "@phosphor-icons/react";
import { useCallback, useEffect, useRef, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { ApiError, SandboxResponse } from "@/lib/demo-api";
import { normalizeApiError } from "@/lib/demo-api";
import {
  readSurveySchedulingOptions,
  readSurveyTask,
  readSurveyTasks,
  removeSurveyAttachment,
  saveSurveyDraft,
  scheduleSurvey,
  submitSurveyVersion,
  uploadSurveyAttachment,
} from "@/lib/survey-api";
import type {
  SurveyAttachment,
  SurveyChecklist,
  SurveyResult,
  SurveySchedulingOptions,
  SurveyTaskDetail,
  SurveyTaskSummary,
} from "@/src/server/sandbox/types";

const checklistFields = [
  ["siteAuthorization", "现场授权", "核验业主、联系人与入场授权"],
  ["propertyStatus", "物业条件", "记录物业许可与施工时段"],
  ["powerSupplyStatus", "供电现状", "记录电源制式与现场状态"],
  ["capacityAssessment", "容量评估", "记录现场测得条件与容量判断"],
  ["protectionAssessment", "保护条件", "记录上游保护与独立回路条件"],
  ["routeAssessment", "线路路径", "记录走线路径及施工障碍"],
  ["locationAssessment", "安装位置", "记录维护、通行与安装空间"],
  ["environmentAssessment", "环境条件", "记录遮雨、通风与防撞条件"],
  ["fireRiskAssessment", "消防风险", "记录现场可观察风险与待处理项"],
] as const satisfies ReadonlyArray<
  readonly [keyof SurveyChecklist, string, string]
>;

const resultLabels: Record<SurveyResult, string> = {
  installable: "可安装",
  remediation_required: "整改后复勘",
  not_installable: "不可安装",
};

const statusLabels: Record<SurveyTaskSummary["status"], string> = {
  pending_schedule: "待排期",
  scheduled: "待勘察",
  submitted: "已提交",
};

type UploadQueueItem = {
  file: File;
  progress: number;
  state: "uploading" | "failed";
  uploadId: string;
  visibility: "internal" | "customer";
  error?: string;
};

function formatDateTime(value: string) {
  return new Intl.DateTimeFormat("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(value));
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(value));
}

function formatBytes(value: number) {
  if (value >= 1024 * 1024) return `${(value / 1024 / 1024).toFixed(1)} MB`;
  return `${Math.ceil(value / 1024)} KB`;
}

function errorMessage(error: unknown, fallback: string) {
  return normalizeApiError(error, "survey_action_failed", fallback);
}

function TaskFactStrip({ task }: { task: SurveyTaskSummary }) {
  return (
    <div className="survey-fact-strip" aria-label="勘察任务事实">
      <span>
        <ClipboardText size={17} weight="duotone" aria-hidden="true" />
        <strong>{task.reference}</strong>
        <small>{statusLabels[task.status]}</small>
      </span>
      <span>
        <MapPin size={17} weight="duotone" aria-hidden="true" />
        <strong>{task.site.name}</strong>
        <small>{task.site.address}</small>
      </span>
      <span>
        <Clock size={17} weight="duotone" aria-hidden="true" />
        <strong>可入场时段</strong>
        <small>
          {formatDateTime(task.accessWindow.startsAt)} —{" "}
          {formatDateTime(task.accessWindow.endsAt)}
        </small>
      </span>
    </div>
  );
}

function DispatchWorkspace({
  sandbox,
  tasks,
  onRefresh,
}: {
  sandbox: SandboxResponse;
  tasks: SurveyTaskSummary[];
  onRefresh(): Promise<unknown>;
}) {
  const task = tasks[0];
  const [options, setOptions] = useState<SurveySchedulingOptions>();
  const [selectedEngineer, setSelectedEngineer] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ApiError>();

  useEffect(() => {
    if (!task) return;
    let cancelled = false;
    void readSurveySchedulingOptions(task.id)
      .then((value) => {
        if (cancelled) return;
        setOptions(value);
        setSelectedEngineer(
          value.candidates.find(
            (candidate) =>
              candidate.eligible && candidate.engineerKey === "chen-chuan",
          )?.engineerKey ??
            value.candidates.find((candidate) => candidate.eligible)
              ?.engineerKey ??
            "",
        );
      })
      .catch((caught) => {
        if (!cancelled)
          setError(errorMessage(caught, "暂时无法读取候选工程师"));
      });
    return () => {
      cancelled = true;
    };
  }, [task]);

  if (!task) return <SurveyEmpty message="当前身份没有可见的勘察任务" />;
  const eligible = options?.candidates.find(
    (candidate) =>
      candidate.engineerKey === selectedEngineer && candidate.eligible,
  );

  const submitSchedule = async () => {
    if (!options || !eligible || pending) return;
    setPending(true);
    setError(undefined);
    try {
      await scheduleSurvey(sandbox, {
        taskId: task.id,
        expectedVersion: task.version,
        idempotencyKey: crypto.randomUUID(),
        engineerKey: eligible.engineerKey,
        ...options.recommendedSlot,
      });
      await onRefresh();
    } catch (caught) {
      setError(errorMessage(caught, "排期暂时无法提交"));
    } finally {
      setPending(false);
    }
  };

  return (
    <div className="survey-layout">
      <div className="survey-ledger-column">
        <TaskFactStrip task={task} />
        <section className="surface survey-card">
          <div className="survey-section-heading">
            <div>
              <span className="eyebrow">硬约束核验</span>
              <h2>选择可安全派遣的工程师</h2>
            </div>
            <Badge tone={task.status === "scheduled" ? "success" : "accent"}>
              {statusLabels[task.status]}
            </Badge>
          </div>
          <div className="survey-requirements">
            <span>
              <ShieldCheck size={18} weight="duotone" aria-hidden="true" />
              {task.requiredSkills.join(" · ")}
            </span>
            <span>
              <CalendarDots size={18} weight="duotone" aria-hidden="true" />
              {task.requiredQualification}
            </span>
          </div>
          <div
            className="candidate-list"
            role="radiogroup"
            aria-label="工程师候选列表"
          >
            {options?.candidates.map((candidate) => (
              <label
                className={`candidate-row ${candidate.eligible ? "is-eligible" : "is-blocked"}`}
                key={candidate.engineerKey}
              >
                <input
                  type="radio"
                  name="survey-engineer"
                  checked={selectedEngineer === candidate.engineerKey}
                  disabled={!candidate.eligible || task.status === "scheduled"}
                  onChange={() => setSelectedEngineer(candidate.engineerKey)}
                />
                <UserCircle size={30} weight="duotone" aria-hidden="true" />
                <span>
                  <strong>{candidate.displayName}</strong>
                  <small>
                    {candidate.eligible
                      ? `能力与安全资质有效至 ${formatDate(candidate.qualificationValidUntil!)}`
                      : candidate.blockingReasons.join("；")}
                  </small>
                </span>
                {candidate.eligible ? (
                  <Badge tone="success">可派遣</Badge>
                ) : (
                  <Badge tone="danger">不可派遣</Badge>
                )}
              </label>
            )) ?? <SurveyLoading label="正在核验候选资格与冲突" />}
          </div>
          {error ? <SurveyError error={error} /> : null}
          <div className="survey-actions">
            <span>
              推荐时段：
              {options
                ? formatDateTime(options.recommendedSlot.startsAt)
                : "核验中"}
            </span>
            <Button
              disabled={!eligible || pending || task.status === "scheduled"}
              onClick={submitSchedule}
            >
              {pending
                ? "正在提交排期"
                : task.status === "scheduled"
                  ? "排期已锁定"
                  : task.status === "submitted"
                    ? "安排复勘"
                    : "确认排期"}
            </Button>
          </div>
        </section>
      </div>
      <aside className="surface survey-sidecard">
        <span className="eyebrow">派遣原则</span>
        <h2>四项约束全部通过才可提交</h2>
        <ol className="constraint-list">
          <li>
            <CheckCircle size={18} weight="fill" />
            产品与现场能力匹配
          </li>
          <li>
            <CheckCircle size={18} weight="fill" />
            安全资质在作业时段有效
          </li>
          <li>
            <CheckCircle size={18} weight="fill" />
            符合客户可入场窗口
          </li>
          <li>
            <CheckCircle size={18} weight="fill" />
            与已确认任务无冲突
          </li>
        </ol>
        <p>服务端在提交时重新核验，不依赖浏览器传入的资格结论。</p>
      </aside>
    </div>
  );
}

function AttachmentLedger({
  sandbox,
  taskId,
  draftSessionId,
  attachments,
  disabled,
  onRefresh,
}: {
  sandbox: SandboxResponse;
  taskId: string;
  draftSessionId: string;
  attachments: SurveyAttachment[];
  disabled: boolean;
  onRefresh(): Promise<unknown>;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [visibility, setVisibility] = useState<"internal" | "customer">(
    "internal",
  );
  const [queue, setQueue] = useState<UploadQueueItem[]>([]);
  const [error, setError] = useState<ApiError>();

  const runUpload = useCallback(
    async (item: UploadQueueItem) => {
      setQueue((current) =>
        current.map((candidate) =>
          candidate.uploadId === item.uploadId
            ? { ...candidate, state: "uploading", error: undefined }
            : candidate,
        ),
      );
      try {
        await uploadSurveyAttachment(
          sandbox,
          {
            taskId,
            draftSessionId,
            uploadId: item.uploadId,
            file: item.file,
            visibility: item.visibility,
          },
          (progress) =>
            setQueue((current) =>
              current.map((candidate) =>
                candidate.uploadId === item.uploadId
                  ? { ...candidate, progress }
                  : candidate,
              ),
            ),
        );
        setQueue((current) =>
          current.filter((candidate) => candidate.uploadId !== item.uploadId),
        );
        await onRefresh();
      } catch (caught) {
        const normalized = errorMessage(caught, "附件暂时无法上传");
        setQueue((current) =>
          current.map((candidate) =>
            candidate.uploadId === item.uploadId
              ? { ...candidate, state: "failed", error: normalized.message }
              : candidate,
          ),
        );
      }
    },
    [draftSessionId, onRefresh, sandbox, taskId],
  );

  const chooseFiles = (files: FileList | null) => {
    if (!files) return;
    const items = Array.from(files).map((file) => ({
      file,
      progress: 0,
      state: "uploading" as const,
      uploadId: crypto.randomUUID(),
      visibility,
    }));
    setQueue((current) => [...current, ...items]);
    items.forEach((item) => void runUpload(item));
    if (inputRef.current) inputRef.current.value = "";
  };

  const remove = async (attachment: SurveyAttachment) => {
    setError(undefined);
    try {
      await removeSurveyAttachment(sandbox, attachment.id, draftSessionId);
      await onRefresh();
    } catch (caught) {
      setError(errorMessage(caught, "草稿附件暂时无法移除"));
    }
  };

  return (
    <section
      className="surface survey-card survey-attachments"
      id="survey-evidence"
    >
      <div className="survey-section-heading">
        <div>
          <span className="eyebrow">私有证据 · WL-G10</span>
          <h2>现场附件</h2>
        </div>
        <Badge>{attachments.length} / 20</Badge>
      </div>
      <p className="survey-help">
        仅支持 JPEG、PNG、WebP、PDF；单文件 10MB，当前沙箱合计
        25MB。图片会重新编码并移除元数据，PDF 始终下载查看。
      </p>
      {!disabled ? (
        <div className="upload-controls">
          <select
            value={visibility}
            aria-label="附件可见范围"
            onChange={(event) =>
              setVisibility(event.target.value as "internal" | "customer")
            }
          >
            <option value="internal">仅内部可见</option>
            <option value="customer">客户提交后可见</option>
          </select>
          <input
            className="sr-only"
            ref={inputRef}
            type="file"
            multiple
            accept="image/jpeg,image/png,image/webp,application/pdf"
            onChange={(event) => chooseFiles(event.target.files)}
          />
          <Button variant="secondary" onClick={() => inputRef.current?.click()}>
            <UploadSimple size={18} aria-hidden="true" />
            选择附件
          </Button>
        </div>
      ) : null}
      {queue.map((item) => (
        <div className="upload-row" key={item.uploadId}>
          <Paperclip size={19} weight="duotone" aria-hidden="true" />
          <span>
            <strong>{item.file.name}</strong>
            <small>
              {item.state === "failed"
                ? item.error
                : `上传 ${Math.round(item.progress * 100)}%`}
            </small>
          </span>
          <progress
            max={1}
            value={item.progress}
            aria-label={`${item.file.name} 上传进度`}
          />
          {item.state === "failed" ? (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => void runUpload(item)}
            >
              <ArrowClockwise size={16} />
              重试
            </Button>
          ) : null}
        </div>
      ))}
      <div className="attachment-list">
        {attachments.map((attachment) => (
          <div className="attachment-row" key={attachment.id}>
            {attachment.contentType === "application/pdf" ? (
              <FilePdf size={22} weight="duotone" />
            ) : (
              <ImageSquare size={22} weight="duotone" />
            )}
            <span>
              <a
                href={`/api/survey-attachments/${attachment.id}`}
                target={
                  attachment.contentType === "application/pdf"
                    ? undefined
                    : "_blank"
                }
                rel="noreferrer"
              >
                {attachment.fileName}
              </a>
              <small>
                {formatBytes(attachment.byteLength)} ·{" "}
                {attachment.visibility === "customer" ? "客户可见" : "仅内部"} ·{" "}
                {attachment.state === "submitted" ? "已锁定" : "草稿"}
              </small>
            </span>
            {attachment.state === "draft" && !disabled ? (
              <button
                className="icon-button"
                type="button"
                aria-label={`移除 ${attachment.fileName}`}
                onClick={() => void remove(attachment)}
              >
                <Trash size={18} />
              </button>
            ) : (
              <LockKey size={18} aria-label="已随版本锁定" />
            )}
          </div>
        ))}
        {!attachments.length && !queue.length ? (
          <span className="empty-inline">尚未添加现场证据</span>
        ) : null}
      </div>
      {error ? <SurveyError error={error} /> : null}
    </section>
  );
}

function VersionLedger({
  detail,
  onCorrect,
  canCreateVersion,
}: {
  detail: SurveyTaskDetail;
  onCorrect(versionId: string): void;
  canCreateVersion: boolean;
}) {
  return (
    <section
      className="surface survey-card version-ledger"
      id="survey-versions"
    >
      <div className="survey-section-heading">
        <div>
          <span className="eyebrow">不可变事实链</span>
          <h2>勘察版本</h2>
        </div>
        <Badge tone="success">{detail.versions.length} 个版本</Badge>
      </div>
      {detail.versions.map((version) => (
        <article className="version-entry" key={version.id}>
          <div className="version-marker">V{version.versionNumber}</div>
          <div>
            <div className="version-entry__title">
              <strong>{resultLabels[version.result]}</strong>
              <Badge>
                {version.revisionKind === "initial"
                  ? "初次勘察"
                  : version.revisionKind === "reinspection"
                    ? "复勘"
                    : "更正"}
              </Badge>
              <span>{formatDateTime(version.submittedAt)}</span>
            </div>
            <p>{version.conclusion}</p>
            {version.correctionReason ? (
              <small>
                {version.revisionKind === "reinspection"
                  ? "复勘原因"
                  : "更正原因"}
                ：{version.correctionReason}
              </small>
            ) : null}
            <div className="version-entry__footer">
              <span>
                <LockKey size={15} />由 {version.submittedBy.displayName}{" "}
                提交，记录不可修改
              </span>
              <Button
                size="sm"
                variant="ghost"
                disabled={!canCreateVersion}
                onClick={() => onCorrect(version.id)}
              >
                {canCreateVersion ? "基于此版本更正" : "等待复勘排期"}
              </Button>
            </div>
          </div>
        </article>
      ))}
      {!detail.versions.length ? (
        <span className="empty-inline">正式提交后，初次勘察将成为 V1</span>
      ) : null}
    </section>
  );
}

function EngineerWorkspace({
  sandbox,
  tasks,
}: {
  sandbox: SandboxResponse;
  tasks: SurveyTaskSummary[];
}) {
  const task = tasks[0];
  const [draftSessionId, setDraftSessionId] = useState("");
  const [detail, setDetail] = useState<SurveyTaskDetail>();
  const [checklist, setChecklist] = useState<SurveyChecklist>({});
  const [result, setResult] = useState<SurveyResult | null>(null);
  const [conclusion, setConclusion] = useState("");
  const [correctionTarget, setCorrectionTarget] = useState<string | null>(null);
  const [correctionMode, setCorrectionMode] = useState(false);
  const [correctionReason, setCorrectionReason] = useState("");
  const [pending, setPending] = useState<"save" | "submit">();
  const [notice, setNotice] = useState("");
  const [error, setError] = useState<ApiError>();

  useEffect(() => {
    if (!task) return;
    let cancelled = false;
    window.queueMicrotask(() => {
      if (cancelled) return;
      const key = `weilu:survey-draft-session:${sandbox.sandboxId}:${task.id}`;
      const existing = window.sessionStorage.getItem(key);
      const next = existing ?? crypto.randomUUID();
      window.sessionStorage.setItem(key, next);
      setDraftSessionId(next);
    });
    return () => {
      cancelled = true;
    };
  }, [sandbox.sandboxId, task]);

  const refresh = useCallback(async () => {
    if (!task || !draftSessionId) return;
    const next = await readSurveyTask(task.id, draftSessionId);
    setDetail(next);
    return next;
  }, [draftSessionId, task]);

  useEffect(() => {
    if (!task || !draftSessionId) return;
    let cancelled = false;
    void readSurveyTask(task.id, draftSessionId)
      .then((next) => {
        if (cancelled) return;
        setDetail(next);
        if (next.draft) {
          setChecklist(next.draft.checklist);
          setResult(next.draft.result);
          setConclusion(next.draft.conclusion);
          setNotice(
            `已恢复此浏览器在 ${formatDateTime(next.draft.updatedAt)} 保存的草稿`,
          );
        }
      })
      .catch((caught) => {
        if (!cancelled) setError(errorMessage(caught, "暂时无法读取勘察记录"));
      });
    return () => {
      cancelled = true;
    };
  }, [draftSessionId, task]);

  useEffect(() => {
    if (!task || !draftSessionId) return;
    window.sessionStorage.setItem(
      `weilu:survey-local:${sandbox.sandboxId}:${task.id}`,
      JSON.stringify({ checklist, result, conclusion }),
    );
  }, [checklist, conclusion, draftSessionId, result, sandbox.sandboxId, task]);

  const persistDraft = async () => {
    if (!task || !draftSessionId) return;
    const saved = await saveSurveyDraft(sandbox, {
      taskId: task.id,
      draftSessionId,
      checklist,
      result,
      conclusion,
    });
    setNotice(`草稿已保存 · ${formatDateTime(saved.draft.updatedAt)}`);
    await refresh();
  };

  const save = async () => {
    if (pending) return;
    setPending("save");
    setError(undefined);
    try {
      await persistDraft();
    } catch (caught) {
      setError(errorMessage(caught, "草稿暂时无法保存"));
    } finally {
      setPending(undefined);
    }
  };

  const submit = async () => {
    if (!task || !detail || !draftSessionId || pending) return;
    setPending("submit");
    setError(undefined);
    try {
      await persistDraft();
      const revisionKind = correctionMode
        ? "correction"
        : detail.versions.length
          ? "reinspection"
          : "initial";
      const correctedVersionId = detail.versions.length
        ? (correctionTarget ?? detail.versions.at(-1)?.id ?? null)
        : null;
      await submitSurveyVersion(sandbox, {
        taskId: task.id,
        expectedVersion: detail.task.version,
        idempotencyKey: crypto.randomUUID(),
        draftSessionId,
        revisionKind,
        correctsVersionId: correctedVersionId,
        correctionReason: detail.versions.length ? correctionReason : null,
      });
      setCorrectionTarget(null);
      setCorrectionMode(false);
      setCorrectionReason("");
      setNotice(
        `${revisionKind === "initial" ? "初次勘察" : revisionKind === "reinspection" ? "复勘" : "更正"}已作为新版本提交`,
      );
      await refresh();
    } catch (caught) {
      setError(errorMessage(caught, "勘察版本暂时无法提交"));
    } finally {
      setPending(undefined);
    }
  };

  if (!task) return <SurveyEmpty message="当前工程师没有已分配的勘察任务" />;
  if (!draftSessionId || !detail)
    return <SurveyLoading label="正在恢复勘察草稿与版本" />;
  const formLocked = detail.task.status !== "scheduled";

  return (
    <div className="survey-layout survey-layout--engineer">
      <div className="survey-ledger-column">
        <TaskFactStrip task={detail.task} />
        {notice ? (
          <div className="draft-recovery" role="status">
            <FloppyDisk size={18} weight="duotone" />
            <span>{notice}</span>
          </div>
        ) : null}
        {formLocked ? (
          <div className="survey-waiting" role="status">
            <CalendarDots size={19} weight="duotone" />
            <span>
              <strong>当前版本已锁定，等待调度安排复勘</strong>
              <small>
                排期确认后会开启新的草稿和附件空间；原版本保持不变。
              </small>
            </span>
          </div>
        ) : null}
        <form
          className="surface survey-card survey-form"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <fieldset className="survey-form-lock" disabled={formLocked}>
            <div className="survey-section-heading">
              <div>
                <span className="eyebrow">WL-ENG03 · 现场记录</span>
                <h2>逐项完成勘察清单</h2>
              </div>
              <Badge tone="accent">当前草稿</Badge>
            </div>
            <div className="checklist-grid">
              {checklistFields.map(([key, label, hint], index) => (
                <label className="checklist-field" key={key}>
                  <span>
                    <b>{String(index + 1).padStart(2, "0")}</b>
                    <strong>{label}</strong>
                    <small>{hint}</small>
                  </span>
                  <textarea
                    rows={2}
                    maxLength={800}
                    value={checklist[key] ?? ""}
                    onChange={(event) =>
                      setChecklist((current) => ({
                        ...current,
                        [key]: event.target.value,
                      }))
                    }
                  />
                </label>
              ))}
            </div>
            <fieldset className="result-fieldset">
              <legend>现场结论</legend>
              {(
                Object.entries(resultLabels) as Array<[SurveyResult, string]>
              ).map(([value, label]) => (
                <label key={value}>
                  <input
                    type="radio"
                    name="survey-result"
                    checked={result === value}
                    onChange={() => setResult(value)}
                  />
                  <span>{label}</span>
                </label>
              ))}
            </fieldset>
            <label className="conclusion-field">
              <span>结论说明</span>
              <textarea
                rows={4}
                maxLength={1200}
                value={conclusion}
                onChange={(event) => setConclusion(event.target.value)}
                placeholder="记录工程师在现场观察到的条件、限制与后续建议"
              />
            </label>
            {detail.versions.length ? (
              <label className="correction-field">
                <span>
                  {correctionMode ? "更正原因" : "复勘原因"}
                  （将创建新版本，不改写原记录）
                </span>
                <textarea
                  rows={2}
                  maxLength={400}
                  value={correctionReason}
                  onChange={(event) => setCorrectionReason(event.target.value)}
                />
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setCorrectionTarget(null);
                    setCorrectionMode(false);
                    setCorrectionReason("");
                  }}
                >
                  {correctionMode ? "取消更正，改为复勘" : "清空原因"}
                </Button>
              </label>
            ) : null}
          </fieldset>
          {error ? <SurveyError error={error} /> : null}
          <div className="survey-form-actions">
            <Button
              variant="secondary"
              disabled={Boolean(pending) || formLocked}
              onClick={() => void save()}
            >
              <FloppyDisk size={18} />
              {pending === "save" ? "保存中" : "保存草稿"}
            </Button>
            <Button
              type="submit"
              disabled={
                Boolean(pending) ||
                formLocked ||
                (detail.versions.length > 0 &&
                  correctionReason.trim().length < 4)
              }
            >
              {pending === "submit"
                ? "正在提交"
                : correctionMode
                  ? "提交更正版本"
                  : detail.versions.length
                    ? "提交复勘版本"
                    : "正式提交 V1"}
            </Button>
          </div>
        </form>
        <AttachmentLedger
          sandbox={sandbox}
          taskId={task.id}
          draftSessionId={draftSessionId}
          attachments={detail.attachments}
          disabled={formLocked}
          onRefresh={refresh}
        />
        <VersionLedger
          detail={detail}
          canCreateVersion={!formLocked}
          onCorrect={(versionId) => {
            setCorrectionTarget(versionId);
            setCorrectionMode(true);
            setCorrectionReason("");
            document
              .querySelector(".survey-form")
              ?.scrollIntoView({ behavior: "smooth" });
          }}
        />
      </div>
      <aside className="surface survey-sidecard survey-boundary-card">
        <span className="eyebrow">责任边界</span>
        <ShieldCheck size={28} weight="duotone" aria-hidden="true" />
        <h2>工程师记录现场事实</h2>
        <p>{detail.capabilityBoundary}</p>
        <div className="permission-note">
          <Warning size={18} weight="duotone" />
          <span>
            <strong>仅当前被派遣工程师可提交</strong>
            <small>
              正式提交后清单、结论与附件均不可改写；复勘或更正会创建新版本。
            </small>
          </span>
        </div>
      </aside>
    </div>
  );
}

function SurveyLoading({ label }: { label: string }) {
  return (
    <div className="survey-loading" role="status">
      <ArrowClockwise size={20} className="is-spinning" />
      {label}
    </div>
  );
}

function SurveyEmpty({ message }: { message: string }) {
  return (
    <section className="surface survey-empty">
      <ClipboardText size={34} weight="duotone" />
      <h2>{message}</h2>
      <p>对象范围由当前服务端身份重新推导。</p>
    </section>
  );
}

function SurveyError({ error }: { error: ApiError }) {
  return (
    <div className="survey-error" role="alert">
      <Warning size={18} weight="duotone" />
      <span>
        <strong>{error.message}</strong>
        {error.correlationId ? (
          <small>关联编号：{error.correlationId}</small>
        ) : null}
      </span>
    </div>
  );
}

export function SurveyWorkspace({
  sandbox,
  screenId,
  onNavigate,
}: {
  sandbox: SandboxResponse;
  screenId: "WL-DSP02" | "WL-ENG03" | "WL-ENG04" | "WL-G10";
  onNavigate(screen: string): void;
}) {
  const [tasks, setTasks] = useState<SurveyTaskSummary[]>();
  const [error, setError] = useState<ApiError>();
  const refresh = useCallback(async () => {
    const result = await readSurveyTasks();
    setTasks(result.tasks);
  }, []);

  useEffect(() => {
    let cancelled = false;
    void readSurveyTasks()
      .then((result) => {
        if (!cancelled) setTasks(result.tasks);
      })
      .catch((caught) => {
        if (!cancelled) setError(errorMessage(caught, "暂时无法读取勘察任务"));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const isDispatch = sandbox.currentIdentity.identityKey === "dispatch";
  const heading = isDispatch
    ? "现场勘察排期"
    : screenId === "WL-ENG04"
      ? "勘察版本与复勘"
      : "现场勘察记录";

  return (
    <div className="screen-content survey-workspace">
      <header className="page-header">
        <div className="page-header__main">
          <div className="page-header__meta">
            <span>{screenId}</span>
            <Badge tone="accent">P0</Badge>
            <Badge>合成数据</Badge>
          </div>
          <span className="eyebrow">现场账本 / Survey ledger</span>
          <h1>{heading}</h1>
          <p>
            {isDispatch
              ? "先核验产品能力、安全资质、入场时段与任务冲突，再派遣工程师。"
              : "保存当前浏览器草稿，提交不可变版本，并以复勘或更正延续事实链。"}
          </p>
        </div>
      </header>
      {!isDispatch ? (
        <nav className="survey-subnav" aria-label="勘察工作区">
          <button
            className={screenId === "WL-ENG03" ? "is-active" : undefined}
            type="button"
            onClick={() => onNavigate("WL-ENG03")}
          >
            现场记录
          </button>
          <button
            className={screenId === "WL-ENG04" ? "is-active" : undefined}
            type="button"
            onClick={() => onNavigate("WL-ENG04")}
          >
            版本与复勘
          </button>
          <button
            className={screenId === "WL-G10" ? "is-active" : undefined}
            type="button"
            onClick={() => onNavigate("WL-G10")}
          >
            私有附件
          </button>
        </nav>
      ) : null}
      {error ? <SurveyError error={error} /> : null}
      {!tasks ? (
        <SurveyLoading label="正在读取勘察事实链" />
      ) : isDispatch ? (
        <DispatchWorkspace
          sandbox={sandbox}
          tasks={tasks}
          onRefresh={refresh}
        />
      ) : (
        <EngineerWorkspace sandbox={sandbox} tasks={tasks} />
      )}
    </div>
  );
}
