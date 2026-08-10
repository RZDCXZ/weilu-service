"use client";

import {
  ArrowLeft,
  ArrowRight,
  CheckCircle,
  Clock,
  FileText,
  LockKey,
  Plus,
  ShieldCheck,
  Warning,
  X,
} from "@phosphor-icons/react";
import { useEffect, useMemo, useRef, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { ApiError, SandboxResponse } from "@/lib/demo-api";
import { normalizeApiError } from "@/lib/demo-api";
import {
  executeInstallationContractCommand,
  formatContractDeadline,
  formatRenminbi,
  readInstallationContract,
  readInstallationContracts,
  saveInstallationContractDraft,
} from "@/lib/installation-contract-api";
import type {
  InstallationContractDetail,
  InstallationContractDraftItemInput,
  InstallationContractSummary,
  InstallationContractVersionStatus,
} from "@/src/server/sandbox/types";

type ContractScreenId = "WL-SAL07" | "WL-SAL08" | "WL-SAL09" | "WL-CUS11";
type ContractCommandKey =
  "withdraw" | "create-version" | "send" | "reject" | "confirm";
type FailedContractOperation = ContractCommandKey | "save-draft";

const statusCopy: Record<
  InstallationContractVersionStatus,
  { label: string; tone: "neutral" | "accent" | "danger" | "success" }
> = {
  draft: { label: "草稿", tone: "neutral" },
  sent: { label: "已发送 · 冻结中", tone: "accent" },
  withdrawn: { label: "已撤回", tone: "neutral" },
  rejected: { label: "客户已拒绝", tone: "neutral" },
  expired: { label: "已过期", tone: "danger" },
  confirmed: { label: "客户已确认", tone: "success" },
};

function ContractStatusBadge({
  status,
}: {
  status: InstallationContractVersionStatus;
}) {
  const copy = statusCopy[status];
  return <Badge tone={copy.tone}>{copy.label}</Badge>;
}

function ContractErrorNotice({
  error,
  onRetry,
  retryLabel = "安全重试",
}: {
  error: ApiError;
  onRetry(): void;
  retryLabel?: string;
}) {
  return (
    <div className="contract-error" role="alert">
      <Warning size={18} aria-hidden="true" />
      <span>
        <strong>{error.message}</strong>
        <small>
          关联编号：{error.correlationId ?? "请求未到达服务端，尚未生成"}
        </small>
        <Button variant="secondary" onClick={onRetry}>
          {retryLabel}
        </Button>
      </span>
    </div>
  );
}

function customerDecisionCopy(status: InstallationContractVersionStatus) {
  if (status === "confirmed") return "客户管理员已确认";
  if (status === "rejected") return "客户管理员已拒绝";
  if (status === "withdrawn") return "销售已撤回";
  if (status === "expired") return "七日有效期已结束";
  if (status === "sent") return "等待客户管理员决定";
  return "尚未发送";
}

function versionItems(
  detail: InstallationContractDetail,
): InstallationContractDraftItemInput[] {
  return detail.currentVersion.items.map((item) => ({
    itemType: item.itemType,
    productModel: item.productModel,
    description: item.description,
    quantity: item.quantity,
    unitPriceMinor: item.unitPriceMinor,
  }));
}

function DecisionDialog({
  mode,
  detail,
  pending,
  error,
  onClose,
  onSubmit,
}: {
  mode: "confirm" | "reject";
  detail: InstallationContractDetail;
  pending: boolean;
  error?: ApiError;
  onClose(): void;
  onSubmit(): void;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const [acknowledged, setAcknowledged] = useState(false);

  useEffect(() => {
    const previousFocus = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const frame = window.requestAnimationFrame(() => {
      dialogRef.current?.querySelector<HTMLInputElement>("input")?.focus();
    });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !pending) onClose();
      if (event.key !== "Tab") return;
      const focusable = Array.from(
        dialogRef.current?.querySelectorAll<HTMLElement>(
          'button:not([disabled]), input:not([disabled]), [href], [tabindex]:not([tabindex="-1"])',
        ) ?? [],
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
    return () => {
      document.body.style.overflow = previousOverflow;
      window.cancelAnimationFrame(frame);
      window.removeEventListener("keydown", onKeyDown);
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) {
        previousFocus.focus();
      }
    };
  }, [onClose, pending]);

  return (
    <div className="contract-dialog-overlay" role="presentation">
      <div
        className="contract-dialog"
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="contract-decision-title"
        aria-describedby="contract-decision-consequence"
      >
        <div className="contract-dialog__header">
          <div>
            <span className="eyebrow">WL-CUS11 · 当前有效版本</span>
            <h2 id="contract-decision-title">
              {mode === "confirm" ? "确认安装合同" : "拒绝安装合同"} V
              {detail.currentVersion.versionNumber}
            </h2>
          </div>
          <button
            type="button"
            aria-label="关闭合同决定对话框"
            disabled={pending}
            onClick={onClose}
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>
        <div className="contract-dialog__amount">
          <span>人民币总额</span>
          <strong>
            {formatRenminbi(detail.currentVersion.totalAmountMinor)}
          </strong>
          <small>
            冻结内容 · 截止{" "}
            {formatContractDeadline(detail.currentVersion.expiresAt)}
          </small>
        </div>
        <div
          className="contract-business-boundary"
          id="contract-decision-consequence"
        >
          <ShieldCheck size={22} weight="duotone" aria-hidden="true" />
          <span>
            <strong>这是演示业务确认，不是电子签名。</strong>
            <small>
              {mode === "confirm"
                ? "确认后合同立即生效并创建一个安装项目，已确认版本保持冻结。"
                : "拒绝后当前版本立即失效，销售只能保留历史并创建新版本。"}
              本演示不会产生付款、发票、税务或第三方签署回执。
            </small>
          </span>
        </div>
        <label className="contract-dialog__acknowledgement">
          <input
            type="checkbox"
            checked={acknowledged}
            onChange={(event) => setAcknowledged(event.target.checked)}
          />
          <span>我已核对当前冻结版本、人民币总额和上述业务后果</span>
        </label>
        {error ? (
          <ContractErrorNotice
            error={error}
            onRetry={onSubmit}
            retryLabel={mode === "confirm" ? "再次确认" : "再次拒绝"}
          />
        ) : null}
        <div className="contract-dialog__actions">
          <Button variant="secondary" disabled={pending} onClick={onClose}>
            返回核对
          </Button>
          <Button
            disabled={!acknowledged || pending}
            onClick={onSubmit}
            variant={mode === "reject" ? "secondary" : "default"}
          >
            {pending
              ? "正在提交…"
              : mode === "confirm"
                ? "确认并创建安装项目"
                : "拒绝当前版本"}
          </Button>
        </div>
      </div>
    </div>
  );
}

export function InstallationContractWorkspace({
  sandbox,
  screenId,
  onNavigate,
}: {
  sandbox: SandboxResponse;
  screenId: ContractScreenId;
  onNavigate(screen: string): void;
}) {
  const [contracts, setContracts] = useState<InstallationContractSummary[]>([]);
  const [detail, setDetail] = useState<InstallationContractDetail>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApiError>();
  const [commandError, setCommandError] = useState<ApiError>();
  const [failedOperation, setFailedOperation] =
    useState<FailedContractOperation>();
  const [pendingCommand, setPendingCommand] = useState<string>();
  const [commandResult, setCommandResult] = useState<string>();
  const [decisionMode, setDecisionMode] = useState<"confirm" | "reject">();
  const [items, setItems] = useState<InstallationContractDraftItemInput[]>([]);
  const editorVersionRef = useRef<string | undefined>(undefined);
  const idempotencyKeysRef = useRef(new Map<string, string>());

  const loadDetail = async (contractId: string) => {
    const next = await readInstallationContract(contractId);
    setDetail(next);
    if (
      next.currentVersion.status === "draft" &&
      editorVersionRef.current !== next.currentVersion.id
    ) {
      editorVersionRef.current = next.currentVersion.id;
      setItems(versionItems(next));
    }
    return next;
  };

  const refresh = async (contractId?: string) => {
    const list = await readInstallationContracts();
    setContracts(list.contracts);
    const targetId = contractId ?? detail?.id ?? list.contracts[0]?.id;
    if (targetId) await loadDetail(targetId);
  };

  useEffect(() => {
    let cancelled = false;
    void readInstallationContracts()
      .then(async (list) => {
        if (cancelled) return;
        setContracts(list.contracts);
        if (list.contracts[0]) {
          const next = await readInstallationContract(list.contracts[0].id);
          if (cancelled) return;
          setDetail(next);
          if (next.currentVersion.status === "draft") {
            editorVersionRef.current = next.currentVersion.id;
            setItems(versionItems(next));
          }
        }
      })
      .catch((reason: unknown) => {
        if (cancelled) return;
        setError(
          normalizeApiError(
            reason,
            "installation_contract_read_failed",
            "暂时无法读取安装合同",
          ),
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const totalAmountMinor = useMemo(
    () =>
      items.reduce(
        (total, item) => total + item.quantity * item.unitPriceMinor,
        0,
      ),
    [items],
  );

  const runCommand = async (commandKey: ContractCommandKey) => {
    if (!detail) return;
    const keyScope = `${detail.id}:${detail.currentVersion.id}:${commandKey}`;
    const idempotencyKey =
      idempotencyKeysRef.current.get(keyScope) ?? crypto.randomUUID();
    idempotencyKeysRef.current.set(keyScope, idempotencyKey);
    setPendingCommand(commandKey);
    setCommandError(undefined);
    setFailedOperation(undefined);
    setCommandResult(undefined);
    try {
      const result = await executeInstallationContractCommand(sandbox, {
        contractId: detail.id,
        commandKey,
        expectedVersion: detail.currentVersion.stateVersion,
        idempotencyKey,
      });
      idempotencyKeysRef.current.delete(keyScope);
      await refresh(detail.id);
      if (commandKey === "create-version") {
        setCommandResult(
          `V${result.version.versionNumber} 草稿已创建，旧版本保持不变。`,
        );
        onNavigate("WL-SAL08");
      } else if (commandKey === "confirm") {
        setCommandResult(
          `合同已生效；安装项目 ${result.project?.reference ?? "已创建"}。`,
        );
      } else if (commandKey === "reject") {
        setCommandResult("当前版本已拒绝，销售可以基于历史创建新版本。");
      } else if (commandKey === "withdraw") {
        setCommandResult("当前冻结版本已撤回，客户已不能确认。");
      } else {
        setCommandResult(
          `V${result.version.versionNumber} 已冻结发送七个自然日。`,
        );
        onNavigate("WL-SAL09");
      }
      setDecisionMode(undefined);
    } catch (reason: unknown) {
      const normalized = normalizeApiError(
        reason,
        "installation_contract_command_failed",
        "安装合同命令暂时无法提交",
      );
      setCommandError(normalized);
      setFailedOperation(commandKey);
      if (normalized.correlationId) {
        idempotencyKeysRef.current.delete(keyScope);
      }
      if (normalized.error === "version_conflict") {
        await refresh(detail.id).catch(() => undefined);
      }
    } finally {
      setPendingCommand(undefined);
    }
  };

  const saveDraft = async () => {
    if (!detail || detail.currentVersion.status !== "draft") return;
    setPendingCommand("save-draft");
    setCommandError(undefined);
    setFailedOperation(undefined);
    setCommandResult(undefined);
    try {
      const result = await saveInstallationContractDraft(sandbox, {
        contractId: detail.id,
        expectedVersion: detail.currentVersion.stateVersion,
        surveyVersionId: detail.currentVersion.surveyVersion.id,
        items,
      });
      await refresh(detail.id);
      setCommandResult(
        `V${result.version.versionNumber} 草稿已保存，人民币总额 ${formatRenminbi(result.version.totalAmountMinor)}。`,
      );
      setFailedOperation(undefined);
    } catch (reason: unknown) {
      setCommandError(
        normalizeApiError(
          reason,
          "installation_contract_draft_save_failed",
          "安装合同草稿暂时无法保存，当前输入仍保留在本页",
        ),
      );
      setFailedOperation("save-draft");
    } finally {
      setPendingCommand(undefined);
    }
  };

  const retryFailedOperation = () => {
    if (failedOperation === "save-draft") {
      void saveDraft();
    } else if (failedOperation) {
      void runCommand(failedOperation);
    }
  };

  if (loading) {
    return (
      <div className="screen-content contract-loading" aria-live="polite">
        <Clock size={28} weight="duotone" aria-hidden="true" />
        <strong>正在读取安装合同真实版本</strong>
      </div>
    );
  }
  if (error || !detail) {
    return (
      <div className="screen-content contract-empty">
        <Warning size={30} weight="duotone" aria-hidden="true" />
        <h1>暂时无法打开安装合同</h1>
        <p>{error?.message ?? "当前身份范围内没有安装合同。"}</p>
        {error?.correlationId ? (
          <small>关联编号：{error.correlationId}</small>
        ) : null}
        <Button onClick={() => window.location.reload()}>安全重试</Button>
      </div>
    );
  }

  if (screenId === "WL-SAL07") {
    return (
      <div className="screen-content contract-workspace">
        <header className="page-header">
          <div className="page-header__main">
            <div className="page-header__meta">
              <span>WL-SAL07</span>
              <Badge tone="accent">安装合同列表</Badge>
            </div>
            <span className="eyebrow">林夏 / 销售 · 方案、报价与版本期限</span>
            <h1>安装合同</h1>
            <p>每个客户决定都对应一份确切冻结版本；旧版本不会被静默覆盖。</p>
          </div>
          {detail.currentVersion.status === "sent" ? (
            <Button onClick={() => onNavigate("WL-SAL09")}>
              打开当前冻结版本
            </Button>
          ) : (
            <Button onClick={() => void runCommand("create-version")}>
              <Plus size={18} aria-hidden="true" /> 创建新版本
            </Button>
          )}
        </header>
        <div className="contract-metric-strip">
          <div>
            <span>全部合同</span>
            <strong>{contracts.length}</strong>
            <small>当前身份范围</small>
          </div>
          <div>
            <span>待客户决定</span>
            <strong>
              {
                contracts.filter(
                  (item) => item.currentVersion.status === "sent",
                ).length
              }
            </strong>
            <small>按期限优先</small>
          </div>
          <div>
            <span>人民币金额</span>
            <strong>
              {formatRenminbi(detail.currentVersion.totalAmountMinor)}
            </strong>
            <small>当前冻结版本</small>
          </div>
          <div>
            <span>最近截止</span>
            <strong>
              {formatContractDeadline(detail.currentVersion.expiresAt)}
            </strong>
            <small>七个自然日</small>
          </div>
        </div>
        <section className="surface contract-table-panel">
          <div className="contract-section-heading">
            <div>
              <span className="eyebrow">当前责任</span>
              <h2>先处理最接近截止的冻结版本</h2>
            </div>
            <label>
              状态筛选
              <select defaultValue="all">
                <option value="all">全部状态</option>
                <option value="sent">待客户决定</option>
                <option value="terminal">已失效/完成</option>
              </select>
            </label>
          </div>
          <div className="contract-table-wrap">
            <table className="contract-table">
              <thead>
                <tr>
                  <th>客户 / 站点</th>
                  <th>版本</th>
                  <th>人民币总额</th>
                  <th>截止 / 决定</th>
                  <th>
                    <span className="sr-only">操作</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {contracts.map((contract) => (
                  <tr key={contract.id}>
                    <td>
                      <strong>{contract.customer.displayName}</strong>
                      <small>
                        {contract.site.name} · {contract.reference}
                      </small>
                    </td>
                    <td>
                      <strong>V{contract.currentVersion.versionNumber}</strong>
                      <ContractStatusBadge
                        status={contract.currentVersion.status}
                      />
                    </td>
                    <td>
                      <strong className="money">
                        {formatRenminbi(
                          contract.currentVersion.totalAmountMinor,
                        )}
                      </strong>
                      <small>
                        {contract.currentVersion.items.length} 个合同条目
                      </small>
                    </td>
                    <td>
                      <strong>
                        {formatContractDeadline(
                          contract.currentVersion.expiresAt,
                        )}
                      </strong>
                      <small>
                        {customerDecisionCopy(contract.currentVersion.status)}
                      </small>
                    </td>
                    <td>
                      <button
                        type="button"
                        onClick={() => onNavigate("WL-SAL09")}
                      >
                        打开 <ArrowRight size={16} aria-hidden="true" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    );
  }

  if (screenId === "WL-SAL08") {
    const draft = detail.currentVersion.status === "draft";
    return (
      <div className="screen-content contract-workspace">
        <button
          className="contract-back"
          type="button"
          onClick={() => onNavigate("WL-SAL09")}
        >
          <ArrowLeft size={16} aria-hidden="true" /> 返回合同版本详情
        </button>
        <header className="page-header">
          <div className="page-header__main">
            <div className="page-header__meta">
              <span>WL-SAL08</span>
              <ContractStatusBadge status={detail.currentVersion.status} />
            </div>
            <span className="eyebrow">
              {detail.customer.displayName} · {detail.site.name}
            </span>
            <h1>编辑安装合同 V{detail.currentVersion.versionNumber}</h1>
            <p>草稿同时承载设备方案、安装服务、额外施工和人民币报价。</p>
          </div>
        </header>
        {!draft ? (
          <div className="contract-business-boundary">
            <LockKey size={22} weight="duotone" aria-hidden="true" />
            <span>
              <strong>该版本已经冻结，不能继续编辑。</strong>
              <small>范围或金额变化必须保留当前版本并创建新版本。</small>
            </span>
          </div>
        ) : (
          <div className="contract-editor-layout">
            <main className="surface contract-editor-main">
              <section className="contract-survey-reference">
                <div>
                  <span className="eyebrow">确切勘察引用</span>
                  <h2>
                    勘察 V{detail.currentVersion.surveyVersion.versionNumber} ·
                    可安装
                  </h2>
                </div>
                <Badge tone="success">不可修改证据</Badge>
                <dl>
                  <div>
                    <dt>勘察编号</dt>
                    <dd>
                      {detail.currentVersion.surveyVersion.id
                        .slice(0, 8)
                        .toUpperCase()}
                    </dd>
                  </div>
                  <div>
                    <dt>结论</dt>
                    <dd>{detail.currentVersion.surveyVersion.conclusion}</dd>
                  </div>
                </dl>
              </section>
              <div className="contract-section-heading">
                <div>
                  <span className="eyebrow">人民币合同条目</span>
                  <h2>设备、安装与额外施工</h2>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setItems((current) => [
                      ...current,
                      {
                        itemType: "extra_construction",
                        productModel: null,
                        description: "新增额外施工项",
                        quantity: 1,
                        unitPriceMinor: 0,
                      },
                    ])
                  }
                >
                  <Plus size={16} aria-hidden="true" /> 增加施工项
                </button>
              </div>
              <div className="contract-item-editor">
                {items.map((item, index) => (
                  <fieldset key={`${item.itemType}-${index}`}>
                    <legend>
                      {item.itemType === "product"
                        ? "设备型号"
                        : item.itemType === "installation_service"
                          ? "安装服务"
                          : "额外施工"}
                    </legend>
                    {item.itemType === "product" ? (
                      <label>
                        <span>产品型号</span>
                        <input
                          value={item.productModel ?? ""}
                          onChange={(event) =>
                            setItems((current) =>
                              current.map((entry, itemIndex) =>
                                itemIndex === index
                                  ? {
                                      ...entry,
                                      productModel: event.target.value,
                                    }
                                  : entry,
                              ),
                            )
                          }
                        />
                      </label>
                    ) : null}
                    <label className="is-wide">
                      <span>条目说明</span>
                      <input
                        value={item.description}
                        onChange={(event) =>
                          setItems((current) =>
                            current.map((entry, itemIndex) =>
                              itemIndex === index
                                ? { ...entry, description: event.target.value }
                                : entry,
                            ),
                          )
                        }
                      />
                    </label>
                    <label>
                      <span>数量</span>
                      <input
                        type="number"
                        min="1"
                        value={item.quantity}
                        onChange={(event) =>
                          setItems((current) =>
                            current.map((entry, itemIndex) =>
                              itemIndex === index
                                ? {
                                    ...entry,
                                    quantity: Math.max(
                                      1,
                                      Number(event.target.value),
                                    ),
                                  }
                                : entry,
                            ),
                          )
                        }
                      />
                    </label>
                    <label>
                      <span>人民币单价（元）</span>
                      <input
                        type="number"
                        min="0"
                        value={item.unitPriceMinor / 100}
                        onChange={(event) =>
                          setItems((current) =>
                            current.map((entry, itemIndex) =>
                              itemIndex === index
                                ? {
                                    ...entry,
                                    unitPriceMinor: Math.max(
                                      0,
                                      Math.round(
                                        Number(event.target.value) * 100,
                                      ),
                                    ),
                                  }
                                : entry,
                            ),
                          )
                        }
                      />
                    </label>
                    <output>
                      {formatRenminbi(item.quantity * item.unitPriceMinor)}
                    </output>
                  </fieldset>
                ))}
              </div>
            </main>
            <aside className="surface contract-editor-summary">
              <span className="eyebrow">当前草稿总额</span>
              <strong>{formatRenminbi(totalAmountMinor)}</strong>
              <small>人民币 · 含 {items.length} 个条目</small>
              <div className="contract-command-consequence">
                <Warning size={18} aria-hidden="true" />
                <span>
                  发送后冻结七个自然日；金额、型号、数量或范围不能原地覆盖。
                </span>
              </div>
              {commandError ? (
                <ContractErrorNotice
                  error={commandError}
                  onRetry={retryFailedOperation}
                  retryLabel="再次提交"
                />
              ) : null}
              {commandResult ? (
                <div className="contract-result" role="status">
                  <CheckCircle size={18} weight="fill" aria-hidden="true" />
                  <span>{commandResult}</span>
                </div>
              ) : null}
              <Button
                variant="secondary"
                disabled={Boolean(pendingCommand)}
                onClick={() => void saveDraft()}
              >
                {pendingCommand === "save-draft" ? "正在保存…" : "保存草稿"}
              </Button>
              <Button
                disabled={Boolean(pendingCommand)}
                onClick={() => void runCommand("send")}
              >
                <LockKey size={18} aria-hidden="true" /> 发送冻结版本
              </Button>
            </aside>
          </div>
        )}
      </div>
    );
  }

  const isCustomer = screenId === "WL-CUS11";
  const customerCanDecide =
    sandbox.currentIdentity.identityKey === "customer_admin" &&
    detail.currentVersion.status === "sent";
  return (
    <div
      className={`screen-content contract-workspace ${isCustomer ? "contract-customer-mobile" : ""}`}
    >
      {!isCustomer ? (
        <button
          className="contract-back"
          type="button"
          onClick={() => onNavigate("WL-SAL07")}
        >
          <ArrowLeft size={16} aria-hidden="true" /> 返回安装合同列表
        </button>
      ) : null}
      <header className="page-header">
        <div className="page-header__main">
          <div className="page-header__meta">
            <span>{screenId}</span>
            <ContractStatusBadge status={detail.currentVersion.status} />
            <Badge>V{detail.currentVersion.versionNumber}</Badge>
          </div>
          <span className="eyebrow">
            {detail.customer.displayName} · {detail.site.name}
          </span>
          <h1>
            {isCustomer ? "确认安装合同" : `安装合同 ${detail.reference}`}
          </h1>
          <p>
            {isCustomer
              ? "核对当前冻结版本、七日截止与确认后的业务后果。"
              : "冻结内容、客户决定、勘察依据和历史版本保持在同一事实链。"}
          </p>
        </div>
        {!isCustomer && detail.currentVersion.status === "sent" ? (
          <Button
            variant="secondary"
            disabled={Boolean(pendingCommand)}
            onClick={() => void runCommand("withdraw")}
          >
            撤回当前版本
          </Button>
        ) : null}
        {!isCustomer &&
        ["withdrawn", "rejected", "expired"].includes(
          detail.currentVersion.status,
        ) ? (
          <Button
            disabled={Boolean(pendingCommand)}
            onClick={() => void runCommand("create-version")}
          >
            <Plus size={18} aria-hidden="true" /> 创建新版本
          </Button>
        ) : null}
      </header>

      {isCustomer ? (
        <div className="contract-business-boundary">
          <ShieldCheck size={22} weight="duotone" aria-hidden="true" />
          <span>
            <strong>演示业务确认 · 非电子签名</strong>
            <small>本页没有付款、发票、税务、数字证书或第三方签署回执。</small>
          </span>
        </div>
      ) : null}
      {commandError && !decisionMode ? (
        <ContractErrorNotice
          error={commandError}
          onRetry={retryFailedOperation}
          retryLabel="再次提交"
        />
      ) : null}
      {commandResult ? (
        <div className="contract-result" role="status">
          <CheckCircle size={18} weight="fill" aria-hidden="true" />
          <span>{commandResult}</span>
        </div>
      ) : null}

      <div className="contract-detail-layout">
        <main className="contract-detail-main">
          <section className="surface contract-frozen-summary">
            <div className="contract-frozen-summary__header">
              <div>
                <span className="eyebrow">当前冻结内容</span>
                <h2>安装合同 V{detail.currentVersion.versionNumber}</h2>
              </div>
              <LockKey size={24} weight="duotone" aria-hidden="true" />
            </div>
            <div className="contract-deadline-strip">
              <span>
                <Clock size={18} aria-hidden="true" />
                <small>客户决定截止</small>
                <strong>
                  {formatContractDeadline(detail.currentVersion.expiresAt)}
                </strong>
              </span>
              <span>
                <FileText size={18} aria-hidden="true" />
                <small>当前决定</small>
                <strong>
                  {customerDecisionCopy(detail.currentVersion.status)}
                </strong>
              </span>
            </div>
            <div className="contract-line-items">
              {detail.currentVersion.items.map((item) => (
                <div key={item.id}>
                  <span>
                    <strong>{item.description}</strong>
                    <small>
                      {item.productModel ? `${item.productModel} · ` : ""}
                      {item.quantity} × {formatRenminbi(item.unitPriceMinor)}
                    </small>
                  </span>
                  <strong>{formatRenminbi(item.lineTotalMinor)}</strong>
                </div>
              ))}
            </div>
            <div className="contract-total">
              <span>
                人民币合同总额<small>设备、安装服务与额外施工合计</small>
              </span>
              <strong>
                {formatRenminbi(detail.currentVersion.totalAmountMinor)}
              </strong>
            </div>
          </section>
          <section className="surface contract-survey-card">
            <div>
              <span className="eyebrow">勘察引用</span>
              <h2>
                确切可安装勘察 V
                {detail.currentVersion.surveyVersion.versionNumber}
              </h2>
            </div>
            <Badge tone="success">已提交 · 不可修改</Badge>
            <p>{detail.currentVersion.surveyVersion.conclusion}</p>
            <small>
              版本标识 {detail.currentVersion.surveyVersion.id} ·
              不是“当前勘察”浮动引用
            </small>
          </section>
          {!isCustomer ? (
            <section className="surface contract-history">
              <div className="contract-section-heading">
                <div>
                  <span className="eyebrow">历史版本</span>
                  <h2>旧版本并列保留</h2>
                </div>
              </div>
              {detail.history.map((version) => (
                <button
                  type="button"
                  key={version.id}
                  className={
                    version.id === detail.currentVersion.id
                      ? "is-current"
                      : undefined
                  }
                >
                  <span>
                    <strong>V{version.versionNumber}</strong>
                    <ContractStatusBadge status={version.status} />
                  </span>
                  <span>
                    <strong>{formatRenminbi(version.totalAmountMinor)}</strong>
                    <small>{formatContractDeadline(version.expiresAt)}</small>
                  </span>
                </button>
              ))}
            </section>
          ) : null}
        </main>
        <aside className="contract-detail-side">
          <section className="surface contract-next-action">
            <span className="eyebrow">业务后果</span>
            <h2>
              {detail.currentVersion.status === "sent"
                ? "等待客户管理员决定"
                : customerDecisionCopy(detail.currentVersion.status)}
            </h2>
            <p>
              {detail.currentVersion.status === "sent"
                ? "确认会原子激活合同并创建一个客户/站点安装项目；拒绝、撤回或过期都不会创建项目。"
                : "该版本已不能被静默改写；后续变化必须从历史创建新版本。"}
            </p>
            {!isCustomer && detail.currentVersion.status === "draft" ? (
              <Button onClick={() => onNavigate("WL-SAL08")}>
                继续编辑草稿
              </Button>
            ) : null}
          </section>
          <section className="surface contract-timeline-panel">
            <span className="eyebrow">版本时间线</span>
            <ol>
              {detail.timeline.map((event) => (
                <li key={event.id}>
                  <time>{formatContractDeadline(event.occurredAt)}</time>
                  <strong>{event.summary}</strong>
                </li>
              ))}
            </ol>
          </section>
        </aside>
      </div>

      {isCustomer ? (
        <div className="contract-mobile-action-bar">
          <div>
            <small>当前冻结总额</small>
            <strong>
              {formatRenminbi(detail.currentVersion.totalAmountMinor)}
            </strong>
          </div>
          {customerCanDecide ? (
            <>
              <Button
                variant="secondary"
                onClick={() => {
                  setCommandError(undefined);
                  setDecisionMode("reject");
                }}
              >
                拒绝
              </Button>
              <Button
                onClick={() => {
                  setCommandError(undefined);
                  setDecisionMode("confirm");
                }}
              >
                确认合同
              </Button>
            </>
          ) : (
            <span className="contract-readonly-decision">
              {sandbox.currentIdentity.identityKey === "customer_operator"
                ? "客户操作员只读；请由客户管理员决定"
                : customerDecisionCopy(detail.currentVersion.status)}
            </span>
          )}
        </div>
      ) : null}
      {decisionMode ? (
        <DecisionDialog
          mode={decisionMode}
          detail={detail}
          pending={Boolean(pendingCommand)}
          error={commandError}
          onClose={() => {
            if (!pendingCommand) setDecisionMode(undefined);
          }}
          onSubmit={() => void runCommand(decisionMode)}
        />
      ) : null}
    </div>
  );
}
