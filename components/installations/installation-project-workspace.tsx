"use client";

import {
  ArrowRight,
  CalendarDots,
  CheckCircle,
  ClipboardText,
  Clock,
  FloppyDisk,
  HardHat,
  LockKey,
  MapPin,
  ShieldCheck,
  UserCircle,
  Warning,
  Wrench,
} from "@phosphor-icons/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { ApiError, SandboxResponse } from "@/lib/demo-api";
import { normalizeApiError } from "@/lib/demo-api";
import {
  readInstallationProjects,
  readInstallationSchedulingOptions,
  registerInstallationDevice,
  scheduleInstallationProject,
  startInstallationProject,
  submitInstallationDeviceTest,
  submitInstallationForAcceptance,
  submitInstallationProjectChecks,
} from "@/lib/installation-project-api";
import type {
  InstallationDevice,
  InstallationDeviceChecks,
  InstallationProject,
  InstallationProjectSchedulingOptions,
  InstallationProjectTestVersion,
} from "@/src/server/sandbox/types";

const deviceCheckFields = [
  ["nameplate", "铭牌", "型号和制造信息与合同范围一致"],
  ["wiring", "线路", "线径、端接与路径完成复核"],
  ["protection", "保护", "上游保护与漏电保护通过"],
  ["grounding", "接地", "保护接地连续性通过"],
  ["powerOnSelfTest", "上电自检", "设备上电与自检无异常"],
  ["chargingStart", "充电开始", "授权后可正常启动充电"],
  ["chargingStop", "充电停止", "正常停止动作有效"],
  ["abnormalStop", "异常停止", "异常停止与恢复路径有效"],
  ["accessControl", "访问控制", "未授权访问被拒绝"],
] as const satisfies ReadonlyArray<
  readonly [keyof InstallationDeviceChecks, string, string]
>;

type DeviceCheckDraft = Partial<InstallationDeviceChecks>;
type ProjectCheckDraft = Partial<InstallationProjectTestVersion["checks"]>;

const deviceCheckKeys = deviceCheckFields.map(([key]) => key);
const projectCheckKeys = [
  "siteRestoration",
  "labels",
  "userInstructions",
] as const satisfies ReadonlyArray<
  keyof InstallationProjectTestVersion["checks"]
>;

function deviceChecksComplete(
  checks: DeviceCheckDraft,
): checks is InstallationDeviceChecks {
  return deviceCheckKeys.every(
    (key) => checks[key] === "passed" || checks[key] === "failed",
  );
}

function projectChecksComplete(
  checks: ProjectCheckDraft,
): checks is InstallationProjectTestVersion["checks"] {
  return projectCheckKeys.every(
    (key) => checks[key] === "passed" || checks[key] === "failed",
  );
}

function useRetryableIdempotencyKey() {
  const attemptRef = useRef<{ signature: string; key: string } | undefined>(
    undefined,
  );
  const keyFor = useCallback((payload: unknown) => {
    const signature = JSON.stringify(payload);
    if (attemptRef.current?.signature === signature) {
      return attemptRef.current.key;
    }
    const key = crypto.randomUUID();
    attemptRef.current = { signature, key };
    return key;
  }, []);
  const clear = useCallback(() => {
    attemptRef.current = undefined;
  }, []);
  return { clear, keyFor };
}

const statusLabels: Record<InstallationProject["status"], string> = {
  pending_schedule: "待排期",
  scheduled: "已排期",
  installing: "安装中",
  pending_customer_acceptance: "待客户验收",
  completed: "已完成",
  remediation: "整改中",
  suspended: "已暂停",
  cancelled: "已取消",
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

function installationError(error: unknown, fallback: string) {
  return normalizeApiError(error, "installation_action_failed", fallback);
}

function ProjectFacts({ project }: { project: InstallationProject }) {
  return (
    <div className="installation-facts" aria-label="安装项目事实">
      <span>
        <ClipboardText size={18} weight="duotone" aria-hidden="true" />
        <strong>{project.reference}</strong>
        <small>安装项目 · {statusLabels[project.status]}</small>
      </span>
      <span>
        <MapPin size={18} weight="duotone" aria-hidden="true" />
        <strong>{project.site.name}</strong>
        <small>{project.site.address}</small>
      </span>
      <span>
        <Clock size={18} weight="duotone" aria-hidden="true" />
        <strong>可入场时段</strong>
        <small>
          {formatDateTime(project.accessWindow.startsAt)} —{" "}
          {formatDateTime(project.accessWindow.endsAt)}
        </small>
      </span>
    </div>
  );
}

function ErrorNotice({ error }: { error?: ApiError }) {
  const noticeRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (error) noticeRef.current?.focus();
  }, [error]);
  if (!error) return null;
  return (
    <div
      className="installation-error"
      ref={noticeRef}
      role="alert"
      tabIndex={-1}
    >
      <Warning size={18} weight="duotone" aria-hidden="true" />
      <span>
        <strong>{error.message}</strong>
        {error.correlationId ? (
          <small>关联编号：{error.correlationId}</small>
        ) : null}
      </span>
    </div>
  );
}

function BoundaryCard({ engineer = false }: { engineer?: boolean }) {
  return (
    <aside
      className={`surface installation-boundary ${engineer ? "installation-boundary--engineer" : ""}`}
    >
      {engineer ? (
        <HardHat size={28} weight="duotone" aria-hidden="true" />
      ) : (
        <ShieldCheck size={28} weight="duotone" aria-hidden="true" />
      )}
      <span className="eyebrow">{engineer ? "证据边界" : "派遣原则"}</span>
      <h2>{engineer ? "提交后不可修改" : "四项约束全部通过"}</h2>
      <ul>
        {engineer ? (
          <>
            <li>设备只在现场登记后创建</li>
            <li>厂商序列号在沙箱内唯一</li>
            <li>测试更正保留全部旧版本</li>
            <li>不提供手工补录或批量导入</li>
          </>
        ) : (
          <>
            <li>
              <CheckCircle aria-hidden="true" />
              安装与产品技能匹配
            </li>
            <li>
              <CheckCircle aria-hidden="true" />
              安全资格覆盖作业时段
            </li>
            <li>
              <CheckCircle aria-hidden="true" />
              在工作和入场时段内
            </li>
            <li>
              <CheckCircle aria-hidden="true" />
              无勘察或安装排期冲突
            </li>
          </>
        )}
      </ul>
      <p>
        {engineer
          ? "项目取消仍保留设备来源，并由主管补记实物处置。"
          : "主管也不能绕过安全硬约束；提交命令时会再次核验。"}
      </p>
    </aside>
  );
}

function DispatchWorkspace({
  sandbox,
  project,
  onRefresh,
}: {
  sandbox: SandboxResponse;
  project: InstallationProject;
  onRefresh(project?: InstallationProject): Promise<void>;
}) {
  const [options, setOptions] =
    useState<InstallationProjectSchedulingOptions>();
  const [selectedEngineer, setSelectedEngineer] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ApiError>();
  const commandAttempt = useRetryableIdempotencyKey();

  useEffect(() => {
    let cancelled = false;
    void readInstallationSchedulingOptions(project.id)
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
          setError(installationError(caught, "暂时无法读取候选工程师"));
      });
    return () => {
      cancelled = true;
    };
  }, [project.id, project.stateVersion]);

  const selected = options?.candidates.find(
    (candidate) =>
      candidate.engineerKey === selectedEngineer && candidate.eligible,
  );
  const schedule = async () => {
    if (!options || !selected || pending) return;
    setPending(true);
    setError(undefined);
    try {
      const payload = {
        projectId: project.id,
        expectedVersion: project.stateVersion,
        engineerKey: selected.engineerKey,
        ...options.recommendedSlot,
      };
      const result = await scheduleInstallationProject(sandbox, {
        ...payload,
        idempotencyKey: commandAttempt.keyFor(payload),
      });
      commandAttempt.clear();
      await onRefresh(result.project);
    } catch (caught) {
      setError(installationError(caught, "安装排期暂时无法提交"));
    } finally {
      setPending(false);
    }
  };

  return (
    <div className="installation-layout">
      <main className="installation-main">
        <ProjectFacts project={project} />
        <section className="surface installation-card">
          <header className="installation-heading">
            <div>
              <span className="eyebrow">WL-DSP02 · 硬约束核验</span>
              <h2>为合同计划设备安排合格工程师</h2>
            </div>
            <Badge tone={project.status === "scheduled" ? "success" : "accent"}>
              {statusLabels[project.status]}
            </Badge>
          </header>
          <div className="installation-requirements">
            <span>
              <Wrench size={18} aria-hidden="true" />
              {project.requiredSkills.join(" · ")}
            </span>
            <span>
              <ShieldCheck size={18} aria-hidden="true" />
              {project.requiredQualification}
            </span>
          </div>
          {project.assignedEngineer ? (
            <div className="installation-assignment">
              <UserCircle size={36} weight="duotone" aria-hidden="true" />
              <span>
                <strong>{project.assignedEngineer.displayName}</strong>
                <small>
                  {formatDateTime(project.assignedEngineer.startsAt)} —{" "}
                  {formatDateTime(project.assignedEngineer.endsAt)}
                </small>
              </span>
              <Badge tone="success">排期已锁定</Badge>
            </div>
          ) : (
            <div
              className="installation-candidates"
              role="radiogroup"
              aria-label="工程师候选列表"
            >
              {options?.candidates.map((candidate) => (
                <label
                  className={candidate.eligible ? undefined : "is-blocked"}
                  key={candidate.engineerKey}
                >
                  <input
                    type="radio"
                    checked={selectedEngineer === candidate.engineerKey}
                    disabled={!candidate.eligible}
                    onChange={() => setSelectedEngineer(candidate.engineerKey)}
                  />
                  <UserCircle size={30} weight="duotone" aria-hidden="true" />
                  <span>
                    <strong>{candidate.displayName}</strong>
                    <small>
                      {candidate.blockingReasons.length
                        ? candidate.blockingReasons.join("；")
                        : "技能、资格、时段和冲突检查全部通过"}
                    </small>
                  </span>
                  <Badge tone={candidate.eligible ? "success" : "danger"}>
                    {candidate.eligible ? "可派遣" : "已阻断"}
                  </Badge>
                </label>
              ))}
            </div>
          )}
          {!project.assignedEngineer ? (
            <footer className="installation-actions">
              <span>提交时再次核验技能、资格、时段和冲突。</span>
              <Button
                disabled={!selected || pending}
                onClick={() => void schedule()}
              >
                {pending ? "正在提交…" : "确认安装排期"}
              </Button>
            </footer>
          ) : null}
          <ErrorNotice error={error} />
        </section>
      </main>
      <BoundaryCard />
    </div>
  );
}

function DeviceSlots({
  project,
  onSelect,
}: {
  project: InstallationProject;
  onSelect(device?: InstallationDevice): void;
}) {
  const planned = project.plannedDevices.reduce(
    (total, item) => total + item.quantity,
    0,
  );
  return (
    <div className="installation-slots">
      {Array.from({ length: planned }, (_, index) => {
        const device = project.devices[index];
        const latest = device?.testVersions[0];
        return (
          <button
            type="button"
            key={device?.id ?? index}
            onClick={() => onSelect(device)}
          >
            <span>{String(index + 1).padStart(2, "0")}</span>
            <strong>{device?.serialNumber ?? "待登记序列号"}</strong>
            <small>
              {device
                ? latest
                  ? `测试 V${latest.versionNumber} · ${latest.passed ? "通过" : "失败"}`
                  : `${device.productModel} · 待测试`
                : `${project.plannedDevices[0]?.productModel ?? "合同型号"} · 位置与铭牌待记录`}
            </small>
            <ArrowRight size={17} aria-hidden="true" />
          </button>
        );
      })}
    </div>
  );
}

function ProjectChecks({
  sandbox,
  project,
  onRefresh,
}: {
  sandbox: SandboxResponse;
  project: InstallationProject;
  onRefresh(project?: InstallationProject): Promise<void>;
}) {
  const current = project.projectChecks?.current;
  const [checks, setChecks] = useState<ProjectCheckDraft>({});
  const [correcting, setCorrecting] = useState(false);
  const [reason, setReason] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ApiError>();
  const commandAttempt = useRetryableIdempotencyKey();
  const fields = [
    ["siteRestoration", "场地恢复"],
    ["labels", "设备与安全标识"],
    ["userInstructions", "使用说明"],
  ] as const;
  const canEdit = !current || correcting;
  const complete = projectChecksComplete(checks);

  const submit = async () => {
    if (
      !projectChecksComplete(checks) ||
      pending ||
      (current && reason.trim().length < 4)
    )
      return;
    setPending(true);
    setError(undefined);
    try {
      const payload = {
        projectId: project.id,
        expectedVersion: project.stateVersion,
        checks,
        notes: "现场安装项目级检查已完成",
        correctsVersionId: current?.id ?? null,
        correctionReason: current ? reason.trim() : null,
      };
      const result = await submitInstallationProjectChecks(sandbox, {
        ...payload,
        idempotencyKey: commandAttempt.keyFor(payload),
      });
      commandAttempt.clear();
      setCorrecting(false);
      setReason("");
      setChecks({});
      await onRefresh(result.project);
    } catch (caught) {
      setError(installationError(caught, "项目级检查暂时无法提交"));
    } finally {
      setPending(false);
    }
  };

  return (
    <section className="surface installation-card">
      <header className="installation-heading">
        <div>
          <span className="eyebrow">项目级检查</span>
          <h2>交付完成前统一核对</h2>
        </div>
        {current ? (
          <Badge tone={current.passed ? "success" : "danger"}>
            V{current.versionNumber} 已锁定
          </Badge>
        ) : (
          <Badge>待提交</Badge>
        )}
      </header>
      <div className="installation-project-checks">
        {fields.map(([key, label]) => (
          <fieldset key={key} disabled={!canEdit}>
            <legend>{label}</legend>
            {(["passed", "failed"] as const).map((value) => (
              <label key={value}>
                <input
                  type="radio"
                  checked={
                    (canEdit ? checks[key] : current?.checks[key]) === value
                  }
                  onChange={() =>
                    setChecks((previous) => ({ ...previous, [key]: value }))
                  }
                />
                {value === "passed" ? "通过" : "失败"}
              </label>
            ))}
          </fieldset>
        ))}
      </div>
      {current && correcting ? (
        <label className="installation-reason">
          <span>更正原因</span>
          <textarea
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            placeholder="说明为何创建保留旧版本的新记录"
          />
        </label>
      ) : null}
      <footer className="installation-actions">
        <span>项目检查同样以不可变版本留痕。</span>
        {current && !correcting ? (
          <Button
            variant="secondary"
            onClick={() => {
              setChecks(current.checks);
              setCorrecting(true);
            }}
          >
            创建更正版本
          </Button>
        ) : (
          <Button
            disabled={
              pending ||
              !complete ||
              Boolean(current && reason.trim().length < 4)
            }
            onClick={() => void submit()}
          >
            {pending
              ? "正在提交…"
              : current
                ? `提交 V${current.versionNumber + 1}`
                : complete
                  ? "提交项目检查"
                  : "请完成三项检查"}
          </Button>
        )}
      </footer>
      <ErrorNotice error={error} />
    </section>
  );
}

function EngineerTask({
  sandbox,
  project,
  onRefresh,
  onNavigate,
}: {
  sandbox: SandboxResponse;
  project: InstallationProject;
  onRefresh(project?: InstallationProject): Promise<void>;
  onNavigate(screen: string): void;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ApiError>();
  const commandAttempt = useRetryableIdempotencyKey();
  const planned = project.plannedDevices.reduce(
    (total, item) => total + item.quantity,
    0,
  );
  const start = async () => {
    setPending(true);
    setError(undefined);
    try {
      const payload = {
        projectId: project.id,
        expectedVersion: project.stateVersion,
      };
      const result = await startInstallationProject(sandbox, {
        ...payload,
        idempotencyKey: commandAttempt.keyFor(payload),
      });
      commandAttempt.clear();
      await onRefresh(result.project);
    } catch (caught) {
      setError(installationError(caught, "现场安装暂时无法开始"));
    } finally {
      setPending(false);
    }
  };
  const submitForAcceptance = async () => {
    setPending(true);
    setError(undefined);
    try {
      const payload = {
        projectId: project.id,
        expectedVersion: project.stateVersion,
      };
      const result = await submitInstallationForAcceptance(sandbox, {
        ...payload,
        idempotencyKey: commandAttempt.keyFor(payload),
      });
      commandAttempt.clear();
      await onRefresh(result.project);
    } catch (caught) {
      setError(installationError(caught, "技术完成门禁尚未满足"));
    } finally {
      setPending(false);
    }
  };
  return (
    <>
      <div className="installation-layout">
        <main className="installation-main">
          <ProjectFacts project={project} />
          <section className="surface installation-card">
            <header className="installation-heading">
              <div>
                <span className="eyebrow">
                  已确认合同 V{project.contractScope.versionNumber}
                </span>
                <h2>现场安装范围</h2>
              </div>
              <LockKey size={22} aria-hidden="true" />
            </header>
            <div className="installation-scope">
              {project.contractScope.items.map((item) => (
                <span key={item.id}>
                  <strong>
                    {item.quantity} × {item.productModel ?? item.description}
                  </strong>
                  <small>{item.description}</small>
                </span>
              ))}
            </div>
          </section>
          <section className="surface installation-card">
            <header className="installation-heading">
              <div>
                <span className="eyebrow">计划设备</span>
                <h2>现场登记后才创建设备身份</h2>
              </div>
              <Badge
                tone={project.devices.length === planned ? "success" : "accent"}
              >
                {project.devices.length} / {planned}
              </Badge>
            </header>
            <DeviceSlots
              project={project}
              onSelect={() => onNavigate("WL-ENG06")}
            />
          </section>
          {project.status === "installing" &&
          project.devices.length === planned ? (
            <ProjectChecks
              sandbox={sandbox}
              project={project}
              onRefresh={onRefresh}
            />
          ) : null}
          <ErrorNotice error={error} />
        </main>
        <BoundaryCard engineer />
      </div>
      {project.status === "scheduled" ? (
        <div className="installation-fixed-action">
          <div>
            <small>当前动作</small>
            <strong>开始现场安装</strong>
          </div>
          <Button disabled={pending} onClick={() => void start()}>
            {pending ? "正在开始…" : "开始安装"}
          </Button>
        </div>
      ) : project.status === "installing" ? (
        <div className="installation-fixed-action">
          <div>
            <small>技术完成门禁</small>
            <strong>
              {project.technicalComplete
                ? "设备与项目检查全部通过"
                : "继续完成现场登记与测试"}
            </strong>
          </div>
          {project.technicalComplete ? (
            <Button
              disabled={pending}
              onClick={() => void submitForAcceptance()}
            >
              {pending ? "正在提交…" : "提交客户验收"}
            </Button>
          ) : (
            <Button onClick={() => onNavigate("WL-ENG06")}>进入设备登记</Button>
          )}
        </div>
      ) : null}
    </>
  );
}

function EngineerDeviceTest({
  sandbox,
  project,
  onRefresh,
}: {
  sandbox: SandboxResponse;
  project: InstallationProject;
  onRefresh(project?: InstallationProject): Promise<void>;
}) {
  const planned = project.plannedDevices.reduce(
    (total, item) => total + item.quantity,
    0,
  );
  const storageKeyBase = `weilu-installation-draft:${sandbox.sandboxId}:${project.id}`;
  const [serialNumber, setSerialNumber] = useState("");
  const [location, setLocation] = useState("");
  const [nameplateReference, setNameplateReference] = useState("");
  const [checks, setChecks] = useState<DeviceCheckDraft>({});
  const [selectedDeviceId, setSelectedDeviceId] = useState(
    project.devices.at(-1)?.id ?? "",
  );
  const [correcting, setCorrecting] = useState(false);
  const [correctionReason, setCorrectionReason] = useState("");
  const [notice, setNotice] = useState("草稿尚未保存");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ApiError>();
  const commandAttempt = useRetryableIdempotencyKey();
  const selectedDevice = project.devices.find(
    (device) => device.id === selectedDeviceId,
  );
  const currentTest = selectedDevice?.testVersions[0];
  const storageKey = selectedDevice
    ? `${storageKeyBase}:device:${selectedDevice.id}`
    : `${storageKeyBase}:registration`;
  const showingRegistration =
    !selectedDevice && project.devices.length < planned;
  const canEditTest = Boolean(selectedDevice && (!currentTest || correcting));
  const complete = deviceChecksComplete(checks);
  const completedChecks = deviceCheckKeys.filter(
    (key) => checks[key] === "passed" || checks[key] === "failed",
  ).length;
  const failed = useMemo(
    () => Object.values(checks).some((value) => value === "failed"),
    [checks],
  );

  useEffect(() => {
    const restore = window.setTimeout(() => {
      setNotice("草稿尚未保存");
      setCorrecting(false);
      setCorrectionReason("");
      if (selectedDevice) {
        setChecks({});
      } else {
        setSerialNumber("");
        setLocation("");
        setNameplateReference("");
      }
      try {
        const value = window.sessionStorage.getItem(storageKey);
        if (!value) return;
        const draft = JSON.parse(value) as {
          mode?: "registration" | "device-test";
          deviceId?: string;
          serialNumber?: string;
          location?: string;
          nameplateReference?: string;
          checks?: DeviceCheckDraft;
          correctionReason?: string;
          correcting?: boolean;
        };
        if (selectedDevice) {
          if (
            draft.mode !== "device-test" ||
            draft.deviceId !== selectedDevice.id
          ) {
            window.sessionStorage.removeItem(storageKey);
            return;
          }
          setChecks(draft.checks ?? {});
          setCorrectionReason(draft.correctionReason ?? "");
          setCorrecting(Boolean(currentTest && draft.correcting));
        } else {
          if (draft.mode !== "registration" || draft.deviceId) {
            window.sessionStorage.removeItem(storageKey);
            return;
          }
          setSerialNumber(draft.serialNumber ?? "");
          setLocation(draft.location ?? "");
          setNameplateReference(draft.nameplateReference ?? "");
        }
        setNotice("已恢复当前浏览器会话中的安装草稿");
      } catch {
        window.sessionStorage.removeItem(storageKey);
      }
    }, 0);
    return () => window.clearTimeout(restore);
  }, [currentTest, selectedDevice, storageKey]);

  const saveDraft = () => {
    window.sessionStorage.setItem(
      storageKey,
      JSON.stringify(
        selectedDevice
          ? {
              mode: "device-test",
              deviceId: selectedDevice.id,
              checks,
              correctionReason,
              correcting,
            }
          : {
              mode: "registration",
              serialNumber,
              location,
              nameplateReference,
            },
      ),
    );
    setNotice(
      selectedDevice
        ? "当前设备草稿已保存到本次浏览器会话"
        : "登记草稿已保存到当前沙箱与浏览器会话",
    );
  };
  const register = async () => {
    if (pending) return;
    setPending(true);
    setError(undefined);
    try {
      const payload = {
        projectId: project.id,
        expectedVersion: project.stateVersion,
        productModel: project.plannedDevices[0]?.productModel ?? "",
        serialNumber,
        location,
        nameplateReference,
      };
      const result = await registerInstallationDevice(sandbox, {
        ...payload,
        idempotencyKey: commandAttempt.keyFor(payload),
      });
      commandAttempt.clear();
      const created = result.project.devices.at(-1);
      if (created) setSelectedDeviceId(created.id);
      window.sessionStorage.removeItem(storageKey);
      setNotice("设备已登记；序列号已被当前沙箱占用");
      await onRefresh(result.project);
    } catch (caught) {
      setError(installationError(caught, "设备登记暂时无法提交"));
    } finally {
      setPending(false);
    }
  };
  const submitTest = async () => {
    if (
      !selectedDevice ||
      !deviceChecksComplete(checks) ||
      pending ||
      (currentTest && correctionReason.trim().length < 4)
    )
      return;
    setPending(true);
    setError(undefined);
    try {
      const payload = {
        projectId: project.id,
        expectedVersion: project.stateVersion,
        deviceId: selectedDevice.id,
        checks,
        notes: "现场九项安装与功能测试已完成",
        correctsVersionId: currentTest?.id ?? null,
        correctionReason: currentTest ? correctionReason.trim() : null,
      };
      const result = await submitInstallationDeviceTest(sandbox, {
        ...payload,
        idempotencyKey: commandAttempt.keyFor(payload),
      });
      commandAttempt.clear();
      setCorrecting(false);
      setCorrectionReason("");
      setChecks({});
      window.sessionStorage.removeItem(storageKey);
      setNotice(
        failed ? "测试版本已锁定；技术完成门禁未通过" : "测试版本已提交并锁定",
      );
      await onRefresh(result.project);
    } catch (caught) {
      setError(installationError(caught, "设备测试暂时无法提交"));
    } finally {
      setPending(false);
    }
  };

  return (
    <>
      <nav className="installation-subnav" aria-label="安装记录分段">
        <button
          className={showingRegistration ? "is-active" : undefined}
          type="button"
          onClick={() => setSelectedDeviceId("")}
        >
          01 设备登记
        </button>
        <button
          className={selectedDevice ? "is-active" : undefined}
          type="button"
          disabled={!project.devices.length}
        >
          02 逐项测试
        </button>
        <button
          className={currentTest ? "is-active" : undefined}
          type="button"
          disabled={!currentTest}
        >
          03 提交结果
        </button>
      </nav>
      <div className="installation-draft">
        <FloppyDisk size={18} aria-hidden="true" />
        <span>{notice}</span>
      </div>
      <div className="installation-layout">
        <main className="installation-main">
          <ProjectFacts project={project} />
          <section className="surface installation-card">
            <header className="installation-heading">
              <div>
                <span className="eyebrow">
                  设备{" "}
                  {String(
                    (selectedDevice
                      ? project.devices.indexOf(selectedDevice)
                      : project.devices.length) + 1,
                  ).padStart(2, "0")}{" "}
                  / {String(planned).padStart(2, "0")}
                </span>
                <h2>
                  {showingRegistration
                    ? "登记现场实物"
                    : selectedDevice
                      ? `${selectedDevice.productModel} · ${selectedDevice.serialNumber}`
                      : "全部设备已登记"}
                </h2>
              </div>
              {selectedDevice ? (
                <Badge tone="success">序列号已占用</Badge>
              ) : null}
            </header>
            {showingRegistration ? (
              <>
                <div className="installation-fields">
                  <label>
                    <span>产品型号</span>
                    <input
                      value={project.plannedDevices[0]?.productModel ?? ""}
                      disabled
                    />
                  </label>
                  <label>
                    <span>厂商序列号</span>
                    <input
                      value={serialNumber}
                      onChange={(event) => setSerialNumber(event.target.value)}
                      placeholder="例如 MCA7-2026-0001"
                    />
                  </label>
                  <label>
                    <span>安装位置</span>
                    <input
                      value={location}
                      onChange={(event) => setLocation(event.target.value)}
                      placeholder="车位、立柱或墙面位置"
                    />
                  </label>
                  <label>
                    <span>铭牌证据引用</span>
                    <input
                      value={nameplateReference}
                      onChange={(event) =>
                        setNameplateReference(event.target.value)
                      }
                      placeholder="例如铭牌照片 01"
                    />
                  </label>
                </div>
                <footer className="installation-actions">
                  <span>登记成功后，设备身份和序列号占用同时生效。</span>
                  <div>
                    <Button variant="secondary" onClick={saveDraft}>
                      保存草稿
                    </Button>
                    <Button
                      disabled={
                        pending ||
                        serialNumber.trim().length < 4 ||
                        location.trim().length < 2 ||
                        nameplateReference.trim().length < 2
                      }
                      onClick={() => void register()}
                    >
                      {pending ? "正在登记…" : "登记并占用序列号"}
                    </Button>
                  </div>
                </footer>
              </>
            ) : selectedDevice ? (
              <DeviceTestEditor
                device={selectedDevice}
                checks={checks}
                onChecks={setChecks}
                canEdit={canEditTest}
                currentTest={currentTest}
                correcting={correcting}
                correctionReason={correctionReason}
                onCorrectionReason={setCorrectionReason}
                onCorrect={() => {
                  setChecks(currentTest?.checks ?? {});
                  setCorrecting(true);
                }}
              />
            ) : (
              <p className="installation-empty-inline">
                四台现场设备均已登记，请选择设备查看测试版本。
              </p>
            )}
            <ErrorNotice error={error} />
          </section>
          {project.devices.length ? (
            <section className="surface installation-card">
              <header className="installation-heading">
                <div>
                  <span className="eyebrow">设备账本</span>
                  <h2>已登记设备与最新测试</h2>
                </div>
                <Badge>
                  {project.devices.length} / {planned}
                </Badge>
              </header>
              <DeviceSlots
                project={project}
                onSelect={(device) => setSelectedDeviceId(device?.id ?? "")}
              />
            </section>
          ) : null}
        </main>
        <BoundaryCard engineer />
      </div>
      {selectedDevice && canEditTest ? (
        <div className="installation-fixed-action">
          <div>
            <small>
              {currentTest
                ? `更正 V${currentTest.versionNumber}`
                : "设备测试草稿"}
            </small>
            <strong>
              {!complete
                ? `还需确认 ${deviceCheckFields.length - completedChecks} 项`
                : failed
                  ? "存在强制测试失败"
                  : "九项测试已填写"}
            </strong>
          </div>
          <Button variant="secondary" onClick={saveDraft}>
            保存
          </Button>
          <Button
            disabled={
              pending ||
              !complete ||
              Boolean(currentTest && correctionReason.trim().length < 4)
            }
            onClick={() => void submitTest()}
          >
            {pending
              ? "正在提交…"
              : currentTest
                ? `提交 V${currentTest.versionNumber + 1}`
                : complete
                  ? "提交测试 V1"
                  : "请逐项确认"}
          </Button>
        </div>
      ) : null}
    </>
  );
}

function DeviceTestEditor({
  device,
  checks,
  onChecks,
  canEdit,
  currentTest,
  correcting,
  correctionReason,
  onCorrectionReason,
  onCorrect,
}: {
  device: InstallationDevice;
  checks: DeviceCheckDraft;
  onChecks(value: DeviceCheckDraft): void;
  canEdit: boolean;
  currentTest: InstallationDevice["testVersions"][number] | undefined;
  correcting: boolean;
  correctionReason: string;
  onCorrectionReason(value: string): void;
  onCorrect(): void;
}) {
  const visibleChecks = canEdit ? checks : (currentTest?.checks ?? {});
  return (
    <>
      <div className="installation-device-meta">
        <span>
          <strong>{device.location}</strong>
          <small>安装位置</small>
        </span>
        <span>
          <strong>{device.nameplateReference}</strong>
          <small>铭牌证据</small>
        </span>
      </div>
      <div className="installation-checks">
        {deviceCheckFields.map(([key, label, hint], index) => (
          <fieldset key={key} disabled={!canEdit}>
            <legend>
              <b>{String(index + 1).padStart(2, "0")}</b>
              <span>
                <strong>{label}</strong>
                <small>{hint}</small>
              </span>
            </legend>
            {(["passed", "failed"] as const).map((value) => (
              <label key={value}>
                <input
                  type="radio"
                  checked={visibleChecks[key] === value}
                  onChange={() => onChecks({ ...checks, [key]: value })}
                />
                {value === "passed" ? "通过" : "失败"}
              </label>
            ))}
          </fieldset>
        ))}
      </div>
      {currentTest && !correcting ? (
        <div
          className={`installation-locked-result ${currentTest.passed ? "" : "is-failed"}`}
        >
          <LockKey size={20} aria-hidden="true" />
          <span>
            <strong>测试 V{currentTest.versionNumber} 已提交并锁定</strong>
            <small>修正只能创建保留当前版本的新记录。</small>
          </span>
          <Button variant="secondary" onClick={onCorrect}>
            创建更正版本
          </Button>
        </div>
      ) : null}
      {currentTest && correcting ? (
        <label className="installation-reason">
          <span>更正原因</span>
          <textarea
            value={correctionReason}
            onChange={(event) => onCorrectionReason(event.target.value)}
            placeholder="说明为何创建保留旧版本的新记录"
          />
        </label>
      ) : null}
    </>
  );
}

export function InstallationProjectWorkspace({
  sandbox,
  screenId,
  onNavigate,
}: {
  sandbox: SandboxResponse;
  screenId: "WL-DSP02" | "WL-ENG05" | "WL-ENG06";
  onNavigate(screen: string): void;
}) {
  const [project, setProject] = useState<InstallationProject>();
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<ApiError>();
  const refresh = useCallback(async (nextProject?: InstallationProject) => {
    if (nextProject) {
      setProject(nextProject);
      return;
    }
    const result = await readInstallationProjects();
    setProject(result.projects[0]);
  }, []);

  useEffect(() => {
    let cancelled = false;
    void readInstallationProjects()
      .then((result) => {
        if (!cancelled) setProject(result.projects[0]);
      })
      .catch((caught) => {
        if (!cancelled)
          setError(installationError(caught, "暂时无法读取安装项目"));
      })
      .finally(() => {
        if (!cancelled) setLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const isDispatch = sandbox.currentIdentity.identityKey === "dispatch";
  const heading = isDispatch
    ? "安装项目排期"
    : screenId === "WL-ENG06"
      ? "设备登记与安装测试"
      : "现场安装任务";

  return (
    <div className="screen-content installation-workspace">
      <header className="page-header">
        <div className="page-header__main">
          <div className="page-header__meta">
            <span>{screenId}</span>
            <Badge tone="accent">P0</Badge>
            <Badge>合成数据</Badge>
          </div>
          <span className="eyebrow">安装履约 / Installation delivery</span>
          <h1>{heading}</h1>
          <p>
            {isDispatch
              ? "先核验技能、资格、时段与任务冲突，再锁定安装排期。"
              : "只依据已确认合同施工；现场登记设备，提交不可变测试版本。"}
          </p>
        </div>
      </header>
      {!isDispatch ? (
        <nav className="installation-subnav" aria-label="安装工作区">
          <button
            className={screenId === "WL-ENG05" ? "is-active" : undefined}
            type="button"
            onClick={() => onNavigate("WL-ENG05")}
          >
            安装任务
          </button>
          <button
            className={screenId === "WL-ENG06" ? "is-active" : undefined}
            type="button"
            onClick={() => onNavigate("WL-ENG06")}
          >
            设备登记与测试
          </button>
        </nav>
      ) : null}
      {!loaded ? (
        <div className="surface installation-empty">
          <CalendarDots size={22} className="is-spinning" aria-hidden="true" />
          正在读取安装项目…
        </div>
      ) : error ? (
        <ErrorNotice error={error} />
      ) : !project ? (
        <div className="surface installation-empty">
          <ClipboardText size={28} weight="duotone" aria-hidden="true" />
          <h2>还没有安装项目</h2>
          <p>客户确认安装合同后，系统才会创建唯一的待排期项目。</p>
        </div>
      ) : isDispatch ? (
        <DispatchWorkspace
          sandbox={sandbox}
          project={project}
          onRefresh={refresh}
        />
      ) : screenId === "WL-ENG06" ? (
        <EngineerDeviceTest
          sandbox={sandbox}
          project={project}
          onRefresh={refresh}
        />
      ) : (
        <EngineerTask
          sandbox={sandbox}
          project={project}
          onRefresh={refresh}
          onNavigate={onNavigate}
        />
      )}
    </div>
  );
}
