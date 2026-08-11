"use client";

import {
  ArrowClockwise,
  CalendarBlank,
  CheckCircle,
  Clock,
  FileText,
  Info,
  LockKey,
  ShieldCheck,
  Warning,
  Wrench,
} from "@phosphor-icons/react";
import { useEffect, useMemo, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import type { ApiError, SandboxResponse } from "@/lib/demo-api";
import { normalizeApiError } from "@/lib/demo-api";
import {
  executeServiceContractCommand,
  formatServiceContractDate,
  proposeServiceContract,
  readServiceContracts,
} from "@/lib/service-contract-api";
import type {
  ServiceContract,
  ServiceContractStatus,
  ServiceContractWorkspace as WorkspaceData,
} from "@/src/server/sandbox/types";

type ServiceContractScreen = "WL-SAL10" | "WL-CUS13";

const statusCopy: Record<ServiceContractStatus, string> = {
  pending_confirmation: "待客户确认",
  active: "增强服务有效",
  expired: "已到期 · 标准服务",
  terminated: "已提前终止 · 标准服务",
};

function dateTimeInputValue(date: Date) {
  const offset = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
}

function toIso(value: string) {
  return new Date(value).toISOString();
}

function ContractError({ error }: { error: ApiError }) {
  return (
    <div className="service-contract-error" role="alert">
      <Warning size={19} weight="duotone" aria-hidden="true" />
      <span>
        <strong>{error.message}</strong>
        <small>
          关联编号：{error.correlationId ?? "请求未到达服务端，尚未生成"}
        </small>
      </span>
    </div>
  );
}

function ContractStatus({ status }: { status: ServiceContractStatus }) {
  return (
    <span className={`service-contract-status is-${status}`}>
      {statusCopy[status]}
    </span>
  );
}

function projectedContractStatus(
  contract: ServiceContract,
  asOf?: string,
): ServiceContractStatus {
  if (
    contract.status === "active" &&
    asOf &&
    Date.parse(contract.effectiveEndsAt) <= Date.parse(asOf)
  ) {
    return contract.termination?.status === "approved"
      ? "terminated"
      : "expired";
  }
  return contract.status;
}

function WarrantyPeriod({
  label,
  startsAt,
  endsAt,
}: {
  label: string;
  startsAt?: string;
  endsAt?: string;
}) {
  return (
    <div className="service-contract-warranty-period">
      <span>{label}</span>
      {startsAt && endsAt ? (
        <strong>
          {formatServiceContractDate(startsAt)} —{" "}
          {formatServiceContractDate(endsAt)}
        </strong>
      ) : (
        <strong>暂无有效质保记录</strong>
      )}
    </div>
  );
}

export function ServiceContractWorkspace({
  sandbox,
  screenId,
}: {
  sandbox: SandboxResponse;
  screenId: ServiceContractScreen;
}) {
  const [workspace, setWorkspace] = useState<WorkspaceData>();
  const [selectedContractId, setSelectedContractId] = useState<string>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApiError>();
  const [commandError, setCommandError] = useState<ApiError>();
  const [pending, setPending] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const [selectedGroup, setSelectedGroup] = useState<string>();
  const [selectedDevices, setSelectedDevices] = useState<string[]>([]);
  const [startsAt, setStartsAt] = useState(() =>
    dateTimeInputValue(new Date(Date.now() + 5 * 60_000)),
  );
  const [endsAt, setEndsAt] = useState(() =>
    dateTimeInputValue(new Date(Date.now() + 365 * 24 * 60 * 60_000)),
  );
  const [renewsContractId, setRenewsContractId] = useState<string | null>(null);
  const [terminationAt, setTerminationAt] = useState(() =>
    dateTimeInputValue(new Date(Date.now() + 24 * 60 * 60_000)),
  );
  const [terminationMode, setTerminationMode] = useState<
    "upon_approval" | "scheduled"
  >("upon_approval");
  const [terminationReason, setTerminationReason] = useState("");
  const [terminationReasonError, setTerminationReasonError] =
    useState<string>();
  const terminationReasonRef = useRef<HTMLInputElement>(null);
  const keysRef = useRef(new Map<string, string>());

  const initializeProposalSelection = (next: WorkspaceData) => {
    const first = next.proposalOptions[0];
    if (!first) return;
    const firstGroup = `${first.customer.key}:${first.site.id}`;
    setSelectedGroup((current) => current ?? firstGroup);
    setSelectedDevices((current) =>
      current.length > 0
        ? current
        : next.proposalOptions
            .filter(
              (option) =>
                `${option.customer.key}:${option.site.id}` === firstGroup,
            )
            .map((option) => option.deviceId),
    );
  };

  const refresh = async (preferredContractId?: string) => {
    const next = await readServiceContracts();
    setWorkspace(next);
    initializeProposalSelection(next);
    setSelectedContractId((current) => {
      const preferred = preferredContractId ?? current;
      return next.contracts.some((contract) => contract.id === preferred)
        ? preferred
        : next.contracts[0]?.id;
    });
    return next;
  };

  useEffect(() => {
    let cancelled = false;
    void readServiceContracts()
      .then((next) => {
        if (cancelled) return;
        setWorkspace(next);
        initializeProposalSelection(next);
        setSelectedContractId(next.contracts[0]?.id);
      })
      .catch((reason: unknown) => {
        if (cancelled) return;
        setError(
          normalizeApiError(
            reason,
            "service_contract_read_failed",
            "暂时无法读取服务合同与当前权益",
          ),
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [sandbox.sandboxId, sandbox.currentIdentity.identityKey]);

  const proposalGroups = useMemo(() => {
    const groups = new Map<
      string,
      {
        customerKey: string;
        customerName: string;
        siteId: string;
        siteName: string;
        devices: WorkspaceData["proposalOptions"];
      }
    >();
    for (const option of workspace?.proposalOptions ?? []) {
      const key = `${option.customer.key}:${option.site.id}`;
      const group = groups.get(key) ?? {
        customerKey: option.customer.key,
        customerName: option.customer.displayName,
        siteId: option.site.id,
        siteName: option.site.name,
        devices: [],
      };
      group.devices.push(option);
      groups.set(key, group);
    }
    return [...groups.entries()];
  }, [workspace?.proposalOptions]);

  const selectedContract = workspace?.contracts.find(
    (contract) => contract.id === selectedContractId,
  );
  const currentGroup = proposalGroups.find(
    ([key]) => key === selectedGroup,
  )?.[1];
  const entitlementByDevice = new Map(
    (workspace?.currentEntitlements ?? []).map((item) => [item.deviceId, item]),
  );

  const commandKey = (scope: string) => {
    const current = keysRef.current.get(scope) ?? crypto.randomUUID();
    keysRef.current.set(scope, current);
    return current;
  };

  const finishCommand = (scope: string) => {
    keysRef.current.delete(scope);
    setCommandError(undefined);
  };

  const submitProposal = async () => {
    if (!currentGroup || selectedDevices.length === 0) return;
    const scope = renewsContractId ? `renew:${renewsContractId}` : "proposal";
    setPending(scope);
    setCommandError(undefined);
    setNotice(undefined);
    try {
      const result = await proposeServiceContract(sandbox, {
        idempotencyKey: commandKey(scope),
        customerKey: currentGroup.customerKey,
        siteId: currentGroup.siteId,
        deviceIds: selectedDevices,
        serviceLevel: "priority",
        startsAt: toIso(startsAt),
        endsAt: toIso(endsAt),
        renewsContractId,
      });
      finishCommand(scope);
      await refresh(result.contract.id);
      setNotice(
        result.replayed
          ? `已显示原提议结果 ${result.contract.reference}。`
          : `${result.contract.reference} V${result.contract.versionNumber} 已提出，等待客户管理员确认。`,
      );
      setRenewsContractId(null);
    } catch (reason: unknown) {
      setCommandError(
        normalizeApiError(
          reason,
          "service_contract_proposal_failed",
          "服务合同提议暂时无法提交",
        ),
      );
    } finally {
      setPending(undefined);
    }
  };

  const runContractCommand = async (
    contract: ServiceContract,
    command: "confirm",
  ) => {
    const scope = `${contract.id}:${contract.stateVersion}:${command}`;
    setPending(scope);
    setCommandError(undefined);
    setNotice(undefined);
    try {
      const result = await executeServiceContractCommand(sandbox, {
        contractId: contract.id,
        commandKey: command,
        expectedVersion: contract.stateVersion,
        idempotencyKey: commandKey(scope),
      });
      finishCommand(scope);
      await refresh(contract.id);
      setNotice(
        `已确认 ${result.contract.reference} V${result.contract.versionNumber}，增强服务按期限生效。`,
      );
    } catch (reason: unknown) {
      setCommandError(
        normalizeApiError(
          reason,
          "service_contract_command_failed",
          "服务合同命令暂时无法提交",
        ),
      );
    } finally {
      setPending(undefined);
    }
  };

  const proposeTermination = async (contract: ServiceContract) => {
    const reason = terminationReason.trim();
    if (reason.length < 4) {
      setTerminationReasonError("请至少输入 4 个字，说明约定与业务原因。");
      terminationReasonRef.current?.focus();
      return;
    }
    const scope = `${contract.id}:${contract.stateVersion}:termination`;
    setPending(scope);
    setCommandError(undefined);
    setNotice(undefined);
    try {
      await executeServiceContractCommand(sandbox, {
        contractId: contract.id,
        commandKey: "propose-termination",
        expectedVersion: contract.stateVersion,
        idempotencyKey: commandKey(scope),
        effectiveMode: terminationMode,
        effectiveAt:
          terminationMode === "scheduled" ? toIso(terminationAt) : undefined,
        reason,
      });
      finishCommand(scope);
      await refresh(contract.id);
      setNotice("终止提议已记录，等待主管批准；当前增强服务保持有效。");
      setTerminationReason("");
      setTerminationReasonError(undefined);
    } catch (reason: unknown) {
      setCommandError(
        normalizeApiError(
          reason,
          "service_contract_termination_failed",
          "提前终止提议暂时无法提交",
        ),
      );
    } finally {
      setPending(undefined);
    }
  };

  const beginRenewal = (contract: ServiceContract) => {
    const groupKey = `${contract.customer.key}:${contract.site.id}`;
    setSelectedGroup(groupKey);
    setSelectedDevices(contract.devices.map((device) => device.id));
    setStartsAt(dateTimeInputValue(new Date(contract.effectiveEndsAt)));
    setEndsAt(
      dateTimeInputValue(
        new Date(
          new Date(contract.effectiveEndsAt).getTime() + 365 * 24 * 60 * 60_000,
        ),
      ),
    );
    setRenewsContractId(contract.id);
    document
      .querySelector(".service-contract-proposal")
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  if (loading) {
    return (
      <section className="service-contract-loading" aria-live="polite">
        <ShieldCheck size={34} weight="duotone" aria-hidden="true" />
        <strong>正在核对服务合同与当前权益</strong>
        <span>合同期限、覆盖设备和质保事实来自 PostgreSQL。</span>
      </section>
    );
  }
  if (error || !workspace) {
    return (
      <section className="service-contract-loading">
        <ContractError
          error={
            error ?? {
              error: "service_contract_read_failed",
              message: "暂时无法读取服务合同与当前权益",
            }
          }
        />
        <Button onClick={() => window.location.reload()}>重新读取</Button>
      </section>
    );
  }

  const isSales = workspace.identity.identityKey === "sales";
  const isCustomerAdmin = workspace.identity.identityKey === "customer_admin";

  return (
    <div className="service-contract-workspace">
      <header className="service-contract-header">
        <div>
          <span className="eyebrow">{screenId} · 服务合同与权益账本</span>
          <h1>{isSales ? "服务合同" : "设备与服务权益"}</h1>
          <p>
            以设备和明确期限为合同边界；当前服务等级随时间计算，历史合同与请求快照不被覆盖。
          </p>
        </div>
        <div className="service-contract-header__identity">
          <LockKey size={20} weight="duotone" aria-hidden="true" />
          <span>
            <strong>{workspace.identity.displayName}</strong>
            <small>{workspace.identity.role}</small>
          </span>
        </div>
      </header>

      <div className="service-contract-boundary">
        <Info size={22} weight="duotone" aria-hidden="true" />
        <span>
          <strong>
            服务合同决定优先级、服务日历与 SLA；质保决定维修费用责任。
          </strong>
          <small>
            两类事实独立展示。合同到期或提前终止后自动回到标准服务，不自动续约，也不改变既有质保期限。
          </small>
        </span>
      </div>

      {workspace.identity.readOnly ? (
        <div className="service-contract-readonly" role="status">
          <LockKey size={20} weight="duotone" aria-hidden="true" />
          <span>
            <strong>客户操作员为只读身份</strong>
            <small>
              可以核对合同、设备和当前权益；只有客户管理员可以确认合同。
            </small>
          </span>
        </div>
      ) : null}
      {notice ? (
        <div className="service-contract-notice" role="status">
          <CheckCircle size={20} weight="fill" aria-hidden="true" />
          {notice}
        </div>
      ) : null}
      {commandError ? <ContractError error={commandError} /> : null}

      {isSales ? (
        <section
          className="service-contract-proposal"
          aria-labelledby="proposal-title"
        >
          <div className="service-contract-section-heading">
            <span>
              <FileText size={21} weight="duotone" aria-hidden="true" />
              <strong id="proposal-title">
                {renewsContractId ? "创建续约合同" : "提出增强服务合同"}
              </strong>
            </span>
            <small>仅显示已完成安装验收、同客户同站点的在用设备</small>
          </div>
          {proposalGroups.length === 0 ? (
            <div className="service-contract-empty">
              <strong>当前没有可纳入合同的设备</strong>
              <span>完成安装验收后，在用设备会出现在这里。</span>
            </div>
          ) : (
            <div className="service-contract-proposal__grid">
              <div className="service-contract-form-fields">
                <label>
                  客户与站点
                  <select
                    value={selectedGroup ?? ""}
                    disabled={Boolean(renewsContractId)}
                    onChange={(event) => {
                      setSelectedGroup(event.target.value);
                      const group = proposalGroups.find(
                        ([key]) => key === event.target.value,
                      )?.[1];
                      setSelectedDevices(
                        group?.devices.map((device) => device.deviceId) ?? [],
                      );
                    }}
                  >
                    {proposalGroups.map(([key, group]) => (
                      <option key={key} value={key}>
                        {group.customerName} · {group.siteName}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  增强服务开始
                  <input
                    type="datetime-local"
                    value={startsAt}
                    onChange={(event) => setStartsAt(event.target.value)}
                  />
                </label>
                <label>
                  增强服务结束
                  <input
                    type="datetime-local"
                    value={endsAt}
                    onChange={(event) => setEndsAt(event.target.value)}
                  />
                </label>
                <div className="service-contract-level-fact">
                  <span>服务等级</span>
                  <strong>优先服务</strong>
                  <small>每日 08:00–22:00 · priority-sla-v1</small>
                </div>
              </div>
              <fieldset className="service-contract-device-picker">
                <legend>覆盖设备 · {selectedDevices.length} 台</legend>
                {currentGroup?.devices.map((device) => (
                  <label key={device.deviceId}>
                    <input
                      type="checkbox"
                      checked={selectedDevices.includes(device.deviceId)}
                      disabled={Boolean(renewsContractId)}
                      onChange={(event) =>
                        setSelectedDevices((current) =>
                          event.target.checked
                            ? [...current, device.deviceId]
                            : current.filter((id) => id !== device.deviceId),
                        )
                      }
                    />
                    <span>
                      <strong>
                        {device.productModel} · {device.location}
                      </strong>
                      <small>{device.serialNumber} · 已验收在用</small>
                    </span>
                  </label>
                ))}
              </fieldset>
              <div className="service-contract-proposal__action">
                <span>
                  {renewsContractId
                    ? "续约会创建新的版本与期限，原合同保持不变。"
                    : "提交后由客户管理员核对确切版本、设备与期限。"}
                </span>
                {renewsContractId ? (
                  <Button
                    variant="secondary"
                    onClick={() => setRenewsContractId(null)}
                  >
                    取消续约
                  </Button>
                ) : null}
                <Button
                  disabled={
                    selectedDevices.length === 0 ||
                    !startsAt ||
                    !endsAt ||
                    Boolean(pending)
                  }
                  onClick={submitProposal}
                >
                  {pending?.startsWith("proposal") ||
                  pending?.startsWith("renew")
                    ? "正在提交…"
                    : renewsContractId
                      ? "提出续约合同"
                      : "提出服务合同"}
                </Button>
              </div>
            </div>
          )}
        </section>
      ) : null}

      <div className="service-contract-ledger">
        <aside className="service-contract-list" aria-label="服务合同版本">
          <div className="service-contract-section-heading">
            <span>
              <FileText size={20} weight="duotone" aria-hidden="true" />
              <strong>合同版本</strong>
            </span>
            <small>{workspace.contracts.length} 份记录</small>
          </div>
          {workspace.contracts.length === 0 ? (
            <div className="service-contract-empty">
              <strong>尚无服务合同</strong>
              <span>当前设备继续使用标准服务。</span>
            </div>
          ) : (
            workspace.contracts.map((contract) => (
              <button
                type="button"
                key={contract.id}
                className={
                  contract.id === selectedContractId ? "is-current" : undefined
                }
                onClick={() => setSelectedContractId(contract.id)}
              >
                <span>
                  <strong>
                    {contract.reference} · V{contract.versionNumber}
                  </strong>
                  <small>
                    {contract.customer.displayName} · {contract.site.name}
                  </small>
                </span>
                <ContractStatus
                  status={projectedContractStatus(contract, workspace.asOf)}
                />
              </button>
            ))
          )}
        </aside>

        <section
          className="service-contract-detail"
          aria-labelledby="service-contract-detail-title"
        >
          {selectedContract ? (
            <>
              <div className="service-contract-detail__title">
                <div>
                  <span className="eyebrow">{selectedContract.reference}</span>
                  <h2 id="service-contract-detail-title">
                    服务合同 V{selectedContract.versionNumber}
                  </h2>
                  <p>
                    {selectedContract.customer.displayName} ·{" "}
                    {selectedContract.site.name}
                  </p>
                </div>
                <ContractStatus
                  status={projectedContractStatus(
                    selectedContract,
                    workspace.asOf,
                  )}
                />
              </div>

              <div className="service-contract-facts">
                <div>
                  <span>原约定服务期限</span>
                  <strong>
                    {formatServiceContractDate(selectedContract.startsAt)}
                  </strong>
                  <small>
                    至 {formatServiceContractDate(selectedContract.endsAt)}
                    {selectedContract.effectiveEndsAt !==
                    selectedContract.endsAt
                      ? `；实际增强权益至 ${formatServiceContractDate(selectedContract.effectiveEndsAt)}`
                      : ""}
                  </small>
                </div>
                <div>
                  <span>服务日历</span>
                  <strong>{selectedContract.serviceCalendar.schedule}</strong>
                  <small>
                    {selectedContract.serviceCalendar.version} · Asia/Shanghai
                  </small>
                </div>
                <div>
                  <span>SLA 规则版本</span>
                  <strong>{selectedContract.slaPolicyVersion}</strong>
                  <small>请求验收时冻结适用版本</small>
                </div>
                <div>
                  <span>覆盖设备</span>
                  <strong>{selectedContract.devices.length} 台</strong>
                  <small>同客户 · 同站点 · 确切清单</small>
                </div>
              </div>

              {selectedContract.termination ? (
                <div className="service-contract-termination-fact">
                  <Clock size={21} weight="duotone" aria-hidden="true" />
                  <span>
                    <strong>
                      提前终止
                      {selectedContract.termination.status === "approved"
                        ? "已批准"
                        : "待主管批准"}
                    </strong>
                    <small>
                      {selectedContract.termination.effectiveAt
                        ? `实际结束 ${formatServiceContractDate(selectedContract.termination.effectiveAt)}`
                        : "主管批准时立即结束"}
                      ；原约定结束{" "}
                      {formatServiceContractDate(selectedContract.endsAt)} ·{" "}
                      {selectedContract.termination.reason}
                    </small>
                  </span>
                </div>
              ) : null}

              {isCustomerAdmin &&
              selectedContract.status === "pending_confirmation" ? (
                <div className="service-contract-confirmation">
                  <ShieldCheck size={24} weight="duotone" aria-hidden="true" />
                  <span>
                    <strong>确认当前确切版本</strong>
                    <small>
                      确认后，清单内设备仅在上述期限内使用优先服务；维修费用仍按两类质保判断。
                    </small>
                  </span>
                  <Button
                    disabled={Boolean(pending)}
                    onClick={() =>
                      runContractCommand(selectedContract, "confirm")
                    }
                  >
                    {pending
                      ? "正在确认…"
                      : `确认 V${selectedContract.versionNumber}`}
                  </Button>
                </div>
              ) : null}

              {isSales && selectedContract.status !== "pending_confirmation" ? (
                <div className="service-contract-sales-actions">
                  <div>
                    <ArrowClockwise
                      size={20}
                      weight="duotone"
                      aria-hidden="true"
                    />
                    <span>
                      <strong>续约</strong>
                      <small>新建无重叠合同，不修改当前版本。</small>
                    </span>
                    <Button
                      variant="secondary"
                      onClick={() => beginRenewal(selectedContract)}
                    >
                      创建续约
                    </Button>
                  </div>
                  {projectedContractStatus(selectedContract, workspace.asOf) ===
                    "active" && !selectedContract.termination ? (
                    <div className="service-contract-termination-form">
                      <Clock size={20} weight="duotone" aria-hidden="true" />
                      <span>
                        <strong>提出提前终止</strong>
                        <small>可在主管批准时立即生效，或预约未来时点。</small>
                      </span>
                      <label>
                        生效方式
                        <select
                          value={terminationMode}
                          onChange={(event) =>
                            setTerminationMode(
                              event.target.value as
                                "upon_approval" | "scheduled",
                            )
                          }
                        >
                          <option value="upon_approval">
                            主管批准时立即生效
                          </option>
                          <option value="scheduled">预约未来时点</option>
                        </select>
                      </label>
                      {terminationMode === "scheduled" ? (
                        <label>
                          生效时点
                          <input
                            type="datetime-local"
                            value={terminationAt}
                            onChange={(event) =>
                              setTerminationAt(event.target.value)
                            }
                          />
                        </label>
                      ) : null}
                      <label>
                        原因
                        <input
                          ref={terminationReasonRef}
                          value={terminationReason}
                          minLength={4}
                          required
                          aria-invalid={Boolean(terminationReasonError)}
                          aria-describedby={
                            terminationReasonError
                              ? "service-contract-termination-reason-error"
                              : undefined
                          }
                          placeholder="说明约定与业务原因"
                          onChange={(event) => {
                            setTerminationReason(event.target.value);
                            if (event.target.value.trim().length >= 4) {
                              setTerminationReasonError(undefined);
                            }
                          }}
                        />
                        {terminationReasonError ? (
                          <small
                            id="service-contract-termination-reason-error"
                            className="service-contract-field-error"
                          >
                            {terminationReasonError}
                          </small>
                        ) : null}
                      </label>
                      <Button
                        variant="secondary"
                        disabled={Boolean(pending)}
                        onClick={() => proposeTermination(selectedContract)}
                      >
                        提交主管审批
                      </Button>
                    </div>
                  ) : null}
                </div>
              ) : null}

              <div className="service-contract-device-records">
                {selectedContract.devices.map((device) => {
                  const entitlement = entitlementByDevice.get(device.id);
                  return (
                    <article key={device.id}>
                      <div className="service-contract-device-records__title">
                        <Wrench size={20} weight="duotone" aria-hidden="true" />
                        <span>
                          <strong>
                            {device.productModel} · {device.location}
                          </strong>
                          <small>{device.serialNumber}</small>
                        </span>
                        <span className="service-contract-device-level">
                          {entitlement?.serviceLevel === "priority"
                            ? "当前优先服务"
                            : "当前标准服务"}
                        </span>
                      </div>
                      <div className="service-contract-three-facts">
                        <div>
                          <ShieldCheck
                            size={19}
                            weight="duotone"
                            aria-hidden="true"
                          />
                          <span>
                            <small>服务合同权益</small>
                            <strong>
                              {entitlement?.serviceCalendar.schedule ??
                                "标准服务"}
                            </strong>
                          </span>
                        </div>
                        <div>
                          <CalendarBlank
                            size={19}
                            weight="duotone"
                            aria-hidden="true"
                          />
                          <WarrantyPeriod
                            label="设备质保 · 决定设备维修费用"
                            startsAt={device.deviceWarranty?.startsAt}
                            endsAt={device.deviceWarranty?.endsAt}
                          />
                        </div>
                        <div>
                          <CalendarBlank
                            size={19}
                            weight="duotone"
                            aria-hidden="true"
                          />
                          <WarrantyPeriod
                            label="安装质保 · 决定安装服务费用"
                            startsAt={device.installationWarranty?.startsAt}
                            endsAt={device.installationWarranty?.endsAt}
                          />
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            </>
          ) : (
            <div className="service-contract-standard-state">
              <ShieldCheck size={34} weight="duotone" aria-hidden="true" />
              <strong>当前按标准服务执行</strong>
              <span>周一至周六 09:00–18:00 · standard-sla-v1</span>
              <small>
                合同到期不会自动续约；已验收设备的质保记录仍独立有效。
              </small>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
