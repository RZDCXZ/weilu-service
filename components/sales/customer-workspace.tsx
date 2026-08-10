"use client";

import {
  ArrowLeft,
  ArrowRight,
  Buildings,
  CheckCircle,
  FilePlus,
  LinkSimple,
  MagnifyingGlass,
  MapPin,
  ShieldCheck,
  UserCircle,
  UsersThree,
  Warning,
} from "@phosphor-icons/react";
import { type FormEvent, useEffect, useRef, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  convertLead,
  readCustomer,
  readCustomers,
  readLeadConversionOptions,
  type CustomerDetail,
  type CustomerList,
  type CustomerType,
  type LeadConversionOptions,
  type LeadConversionResult,
} from "@/lib/customer-api";
import {
  normalizeApiError,
  type ApiError,
  type SandboxResponse,
} from "@/lib/demo-api";
import type { LeadDetail } from "@/lib/lead-api";

type LoadState<T> =
  | { status: "loading" }
  | { status: "ready"; data: T }
  | { status: "error"; error: ApiError };

const shanghaiDateTime = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "Asia/Shanghai",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

function formatDateTime(value: string) {
  return shanghaiDateTime.format(new Date(value));
}

function StatusBlock({
  label,
  error,
  onRetry,
}: {
  label: string;
  error?: ApiError;
  onRetry?(): void;
}) {
  return (
    <div
      className={`lead-state-block${error ? " is-error" : ""}`}
      role={error ? "alert" : "status"}
    >
      {error ? (
        <Warning size={26} weight="duotone" aria-hidden="true" />
      ) : (
        <Buildings size={26} weight="duotone" aria-hidden="true" />
      )}
      <strong>{error?.message ?? label}</strong>
      {error?.correlationId ? (
        <small>关联编号 {error.correlationId}</small>
      ) : null}
      {onRetry ? (
        <Button variant="secondary" onClick={onRetry}>
          重新读取
        </Button>
      ) : null}
    </div>
  );
}

export function LeadConversionScreen({
  sandbox,
  detail,
  onBack,
  onCompleted,
}: {
  sandbox: SandboxResponse;
  detail: LeadDetail;
  onBack(): void;
  onCompleted(result: LeadConversionResult): void;
}) {
  const lead = detail.lead;
  const [customerMode, setCustomerMode] = useState<"new" | "existing">("new");
  const [customerType, setCustomerType] = useState<CustomerType>("business");
  const [customerName, setCustomerName] = useState(lead.organizationName);
  const [registrationNumber, setRegistrationNumber] = useState("");
  const [contactName, setContactName] = useState(lead.contactName);
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [title, setTitle] = useState("");
  const [siteName, setSiteName] = useState(`${lead.organizationName}停车区`);
  const [region, setRegion] = useState(lead.region);
  const [address, setAddress] = useState("");
  const [customerKey, setCustomerKey] = useState("");
  const [contactId, setContactId] = useState("");
  const [siteId, setSiteId] = useState("");
  const [optionsRevision, setOptionsRevision] = useState(0);
  const [optionsState, setOptionsState] = useState<
    LoadState<LeadConversionOptions>
  >({ status: "loading" });
  const [pending, setPending] = useState(false);
  const [submitError, setSubmitError] = useState<ApiError>();
  const idempotencyRef = useRef({ key: crypto.randomUUID(), fingerprint: "" });
  const errorRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => {
      void readLeadConversionOptions(
        lead.id,
        { customerName, contactName, siteName },
        controller.signal,
      )
        .then((data) => setOptionsState({ status: "ready", data }))
        .catch((value: unknown) => {
          if (controller.signal.aborted) return;
          setOptionsState({
            status: "error",
            error: normalizeApiError(
              value,
              "lead_conversion_options_failed",
              "暂时无法读取转化关系与相似项",
            ),
          });
        });
    }, 180);
    return () => {
      controller.abort();
      window.clearTimeout(timeout);
    };
  }, [contactName, customerName, lead.id, optionsRevision, siteName]);

  const options =
    optionsState.status === "ready" ? optionsState.data : undefined;
  const choices = options?.customers ?? [];
  const selectedChoice = choices.find(
    (choice) => choice.customer.key === customerKey,
  );
  const selectedContact = selectedChoice?.contacts.find(
    (contact) => contact.id === contactId,
  );
  const selectedSite = selectedChoice?.sites.find((site) => site.id === siteId);

  const chooseCustomer = (key: string) => {
    const choice = choices.find((candidate) => candidate.customer.key === key);
    setCustomerMode("existing");
    setCustomerKey(key);
    setContactId(choice?.contacts[0]?.id ?? "");
    setSiteId(choice?.sites[0]?.id ?? "");
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setPending(true);
    setSubmitError(undefined);
    try {
      const commandInput = {
        expectedVersion: lead.version,
        customer:
          customerMode === "new"
            ? {
                mode: "new",
                customerType,
                displayName: customerName,
                registrationNumber:
                  customerType === "business" ? registrationNumber : null,
              }
            : { mode: "existing", customerKey },
        contact:
          customerMode === "new"
            ? {
                mode: "new",
                displayName: contactName,
                phone,
                email: email || null,
                title: title || null,
              }
            : { mode: "existing", contactId },
        site:
          customerMode === "new"
            ? { mode: "new", name: siteName, region, address }
            : { mode: "existing", siteId },
      };
      const fingerprint = JSON.stringify(commandInput);
      if (idempotencyRef.current.fingerprint !== fingerprint) {
        idempotencyRef.current = {
          key: crypto.randomUUID(),
          fingerprint,
        };
      }
      const result = await convertLead(sandbox, lead.id, {
        ...commandInput,
        idempotencyKey: idempotencyRef.current.key,
      });
      onCompleted(result);
    } catch (value) {
      setSubmitError(
        normalizeApiError(
          value,
          "lead_command_failed",
          "线索转化暂时无法提交，输入已保留",
        ),
      );
      window.requestAnimationFrame(() => errorRef.current?.focus());
    } finally {
      setPending(false);
    }
  };

  if (lead.stage !== "qualified") {
    return (
      <div className="screen-content sales-screen">
        <button className="lead-back-link" type="button" onClick={onBack}>
          <ArrowLeft size={16} aria-hidden="true" /> 返回线索详情
        </button>
        <StatusBlock
          label={`只有已合格线索可以转化；当前阶段为${lead.stage === "converted" ? "已转化" : "未达到已合格"}。`}
        />
      </div>
    );
  }

  const previewCustomer =
    customerMode === "new"
      ? customerName || "待填写客户"
      : selectedChoice?.customer.displayName || "待选择既有客户";
  const previewContact =
    customerMode === "new"
      ? contactName || "待填写联系人"
      : selectedContact?.displayName || "待选择联系人";
  const previewSite =
    customerMode === "new"
      ? siteName || "待填写首个站点"
      : selectedSite?.name || "待选择站点";

  return (
    <div className="screen-content sales-screen conversion-screen">
      <button className="lead-back-link" type="button" onClick={onBack}>
        <ArrowLeft size={16} aria-hidden="true" /> 返回线索详情
      </button>
      <header className="page-header">
        <div className="page-header__main">
          <div className="page-header__meta">
            <span>WL-SAL04</span>
            <Badge tone="accent">P0</Badge>
            <Badge tone="success">已合格</Badge>
          </div>
          <span className="eyebrow">
            {lead.reference} · 预期版本 {lead.version}
          </span>
          <h1>原子转化线索</h1>
          <p>
            一次命令建立或关联客户、必要联系人和首个站点；失败时不会留下半完成关系。
          </p>
        </div>
      </header>

      <div className="conversion-layout">
        <form className="conversion-form" onSubmit={submit}>
          {submitError ? (
            <div
              className="lead-form-error"
              ref={errorRef}
              role="alert"
              tabIndex={-1}
            >
              <Warning size={20} weight="fill" aria-hidden="true" />
              <span>
                <strong>{submitError.message}</strong>
                <small>
                  {submitError.error === "version_conflict"
                    ? "线索版本已变化，请返回详情读取最新事实后重试。"
                    : submitError.correlationId
                      ? `关联编号 ${submitError.correlationId}`
                      : "表单输入和当前选择均已保留。"}
                </small>
              </span>
            </div>
          ) : null}

          <section className="surface ledger-panel conversion-section">
            <div className="lead-section-heading">
              <div>
                <span className="eyebrow">01 · 客户归属</span>
                <h2>新建或关联客户</h2>
              </div>
              <Badge tone="neutral">
                {customerMode === "new" ? "新建关系" : "关联既有"}
              </Badge>
            </div>
            <div
              className="conversion-mode"
              role="radiogroup"
              aria-label="客户归属方式"
            >
              <label>
                <input
                  checked={customerMode === "new"}
                  name="customer-mode"
                  type="radio"
                  onChange={() => setCustomerMode("new")}
                />
                <span>
                  <strong>新建客户</strong>
                  <small>同时新建必要联系人和首个站点</small>
                </span>
              </label>
              <label>
                <input
                  checked={customerMode === "existing"}
                  name="customer-mode"
                  type="radio"
                  onChange={() => {
                    setCustomerMode("existing");
                    if (!customerKey && choices[0]) {
                      chooseCustomer(choices[0].customer.key);
                    }
                  }}
                />
                <span>
                  <strong>关联既有客户</strong>
                  <small>由销售确认，不自动合并相似项</small>
                </span>
              </label>
            </div>

            {customerMode === "new" ? (
              <div className="lead-form-grid conversion-fields">
                <label>
                  <span>客户类型</span>
                  <select
                    value={customerType}
                    onChange={(event) =>
                      setCustomerType(event.target.value as CustomerType)
                    }
                  >
                    <option value="business">经营客户</option>
                    <option value="personal">个人客户</option>
                  </select>
                </label>
                <label>
                  <span>客户称谓</span>
                  <input
                    required
                    value={customerName}
                    onChange={(event) => setCustomerName(event.target.value)}
                  />
                </label>
                {customerType === "business" ? (
                  <label className="is-wide">
                    <span>经营登记号（合成资料）</span>
                    <input
                      required
                      placeholder="例如 SYNTH-CD-2026-0001"
                      value={registrationNumber}
                      onChange={(event) =>
                        setRegistrationNumber(event.target.value)
                      }
                    />
                  </label>
                ) : (
                  <p className="conversion-field-note is-wide">
                    个人客户使用本人称谓建立客户；联系人身份仍不会自动获得门户权限。
                  </p>
                )}
              </div>
            ) : (
              <div className="lead-form-grid conversion-fields">
                <label className="is-wide">
                  <span>既有客户</span>
                  <select
                    required
                    value={customerKey}
                    onChange={(event) => chooseCustomer(event.target.value)}
                  >
                    <option value="">选择当前沙箱客户</option>
                    {choices.map((choice) => (
                      <option
                        key={choice.customer.key}
                        value={choice.customer.key}
                      >
                        {choice.customer.displayName} ·{" "}
                        {choice.customer.customerType === "business"
                          ? "经营客户"
                          : "个人客户"}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            )}
          </section>

          <section className="surface ledger-panel conversion-section">
            <div className="lead-section-heading">
              <div>
                <span className="eyebrow">02 · 必要联系人</span>
                <h2>
                  {customerMode === "new" ? "补齐沟通关系" : "选择既有联系人"}
                </h2>
              </div>
              <Badge tone="neutral">不自动授予门户权限</Badge>
            </div>
            {customerMode === "new" ? (
              <div className="lead-form-grid conversion-fields">
                <label>
                  <span>姓名</span>
                  <input
                    required
                    value={contactName}
                    onChange={(event) => setContactName(event.target.value)}
                  />
                </label>
                <label>
                  <span>电话</span>
                  <input
                    required
                    inputMode="tel"
                    value={phone}
                    onChange={(event) => setPhone(event.target.value)}
                  />
                </label>
                <label>
                  <span>邮箱（可选）</span>
                  <input
                    type="email"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                  />
                </label>
                <label>
                  <span>职责（可选）</span>
                  <input
                    value={title}
                    onChange={(event) => setTitle(event.target.value)}
                  />
                </label>
              </div>
            ) : (
              <div className="lead-form-grid conversion-fields">
                <label className="is-wide">
                  <span>既有联系人</span>
                  <select
                    required
                    value={contactId}
                    onChange={(event) => setContactId(event.target.value)}
                  >
                    <option value="">选择联系人</option>
                    {(selectedChoice?.contacts ?? []).map((contact) => (
                      <option key={contact.id} value={contact.id}>
                        {contact.displayName} · {contact.phone}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            )}
          </section>

          <section className="surface ledger-panel conversion-section">
            <div className="lead-section-heading">
              <div>
                <span className="eyebrow">03 · 首个站点</span>
                <h2>
                  {customerMode === "new" ? "建立服务地点" : "选择既有站点"}
                </h2>
              </div>
            </div>
            {customerMode === "new" ? (
              <div className="lead-form-grid conversion-fields">
                <label>
                  <span>站点称谓</span>
                  <input
                    required
                    value={siteName}
                    onChange={(event) => setSiteName(event.target.value)}
                  />
                </label>
                <label>
                  <span>区域</span>
                  <input
                    required
                    value={region}
                    onChange={(event) => setRegion(event.target.value)}
                  />
                </label>
                <label className="is-wide">
                  <span>合成地址</span>
                  <input
                    required
                    placeholder="仅使用合成演示地址"
                    value={address}
                    onChange={(event) => setAddress(event.target.value)}
                  />
                </label>
              </div>
            ) : (
              <div className="lead-form-grid conversion-fields">
                <label className="is-wide">
                  <span>既有站点</span>
                  <select
                    required
                    value={siteId}
                    onChange={(event) => setSiteId(event.target.value)}
                  >
                    <option value="">选择站点</option>
                    {(selectedChoice?.sites ?? []).map((site) => (
                      <option key={site.id} value={site.id}>
                        {site.name} · {site.region}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            )}
          </section>

          <div className="conversion-submit surface">
            <span>
              <ShieldCheck size={20} weight="duotone" aria-hidden="true" />
              <small>原线索保留并标记已转化；同一线索只能成功一次。</small>
            </span>
            <Button disabled={pending} type="submit">
              {pending ? "正在原子提交…" : "确认并原子转化"}
              <ArrowRight size={17} aria-hidden="true" />
            </Button>
          </div>
        </form>

        <aside className="conversion-aside">
          <section className="surface ledger-panel relationship-preview">
            <span className="eyebrow">提交前关系预览</span>
            <h2>将形成的事实关系</h2>
            <div className="relationship-chain">
              <span>
                <FilePlus size={19} weight="duotone" aria-hidden="true" />
                <small>保留来源线索</small>
                <strong>{lead.reference}</strong>
              </span>
              <ArrowRight size={15} aria-hidden="true" />
              <span>
                <Buildings size={19} weight="duotone" aria-hidden="true" />
                <small>客户</small>
                <strong>{previewCustomer}</strong>
              </span>
              <ArrowRight size={15} aria-hidden="true" />
              <span>
                <UserCircle size={19} weight="duotone" aria-hidden="true" />
                <small>必要联系人</small>
                <strong>{previewContact}</strong>
              </span>
              <ArrowRight size={15} aria-hidden="true" />
              <span>
                <MapPin size={19} weight="duotone" aria-hidden="true" />
                <small>首个站点</small>
                <strong>{previewSite}</strong>
              </span>
            </div>
          </section>

          <section className="surface ledger-panel similarity-panel">
            <div className="lead-section-heading">
              <div>
                <span className="eyebrow">相似项提示</span>
                <h2>先判断，再选择</h2>
              </div>
              <Badge tone="neutral">不自动合并</Badge>
            </div>
            {optionsState.status === "loading" ? (
              <p>正在核对当前沙箱的客户关系…</p>
            ) : optionsState.status === "error" ? (
              <div className="lead-form-error" role="alert">
                <Warning size={18} aria-hidden="true" />
                <span>
                  <strong>{optionsState.error.message}</strong>
                  <button
                    className="lead-back-link"
                    type="button"
                    onClick={() => setOptionsRevision((value) => value + 1)}
                  >
                    重新核对
                  </button>
                </span>
              </div>
            ) : optionsState.data.suggestions.customers.length === 0 &&
              optionsState.data.suggestions.contacts.length === 0 &&
              optionsState.data.suggestions.sites.length === 0 ? (
              <div className="lead-inline-empty">
                <CheckCircle size={20} weight="duotone" aria-hidden="true" />
                <span>
                  <strong>未发现相似关系</strong>
                  <small>仍由销售根据资料决定新建或关联。</small>
                </span>
              </div>
            ) : (
              <div className="similarity-list">
                {optionsState.data.suggestions.customers.map((customer) => (
                  <button
                    key={customer.key}
                    type="button"
                    onClick={() => chooseCustomer(customer.key)}
                  >
                    <Buildings size={18} weight="duotone" aria-hidden="true" />
                    <span>
                      <strong>{customer.displayName}</strong>
                      <small>{customer.reason} · 选择后仍需提交确认</small>
                    </span>
                  </button>
                ))}
                {optionsState.data.suggestions.contacts.map((contact) => (
                  <div key={contact.id}>
                    <UserCircle size={18} weight="duotone" aria-hidden="true" />
                    <span>
                      <strong>{contact.displayName}</strong>
                      <small>
                        {contact.reason} · {contact.phone}
                      </small>
                    </span>
                  </div>
                ))}
                {optionsState.data.suggestions.sites.map((site) => (
                  <div key={site.id}>
                    <MapPin size={18} weight="duotone" aria-hidden="true" />
                    <span>
                      <strong>{site.name}</strong>
                      <small>
                        {site.reason} · {site.region}
                      </small>
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}

export function CustomerListScreen({
  onOpen,
}: {
  onOpen(customerKey: string): void;
}) {
  const [query, setQuery] = useState("");
  const [customerType, setCustomerType] = useState<CustomerType | "">("");
  const [revision, setRevision] = useState(0);
  const [state, setState] = useState<LoadState<CustomerList>>({
    status: "loading",
  });

  useEffect(() => {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => {
      void readCustomers(
        {
          query: query || undefined,
          customerType: customerType || undefined,
        },
        controller.signal,
      )
        .then((data) => setState({ status: "ready", data }))
        .catch((value: unknown) => {
          if (controller.signal.aborted) return;
          setState({
            status: "error",
            error: normalizeApiError(
              value,
              "customer_list_failed",
              "暂时无法读取客户列表",
            ),
          });
        });
    }, 160);
    return () => {
      controller.abort();
      window.clearTimeout(timeout);
    };
  }, [customerType, query, revision]);

  return (
    <div className="screen-content sales-screen customer-list-screen">
      <header className="page-header">
        <div className="page-header__main">
          <div className="page-header__meta">
            <span>WL-SAL05</span>
            <Badge tone="accent">P1</Badge>
            {state.status === "ready" ? (
              <Badge tone="neutral">{state.data.summary.all} 个真实客户</Badge>
            ) : null}
          </div>
          <span className="eyebrow">客户、联系人与服务地点</span>
          <h1>客户关系账本</h1>
          <p>按真实转化关系查看客户类型、联系人、站点、来源和后续合同入口。</p>
        </div>
      </header>

      <section className="surface customer-filter-bar" aria-label="客户筛选">
        <MagnifyingGlass size={20} aria-hidden="true" />
        <label>
          <span>搜索客户、联系人或站点</span>
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        <label>
          <span>客户类型</span>
          <select
            value={customerType}
            onChange={(event) =>
              setCustomerType(event.target.value as CustomerType | "")
            }
          >
            <option value="">全部类型</option>
            <option value="business">经营客户</option>
            <option value="personal">个人客户</option>
          </select>
        </label>
      </section>

      {state.status === "loading" ? (
        <StatusBlock label="正在读取客户关系账本" />
      ) : state.status === "error" ? (
        <StatusBlock
          error={state.error}
          label=""
          onRetry={() => setRevision((value) => value + 1)}
        />
      ) : state.data.customers.length === 0 ? (
        <section className="surface lead-empty-state" role="status">
          <UsersThree size={28} weight="duotone" aria-hidden="true" />
          <h2>当前筛选没有客户</h2>
          <p>清除搜索或类型筛选，返回完整客户关系账本。</p>
          <Button
            variant="secondary"
            onClick={() => {
              setQuery("");
              setCustomerType("");
            }}
          >
            清除筛选
          </Button>
        </section>
      ) : (
        <section className="surface lead-table-wrap">
          <table className="lead-table customer-table">
            <thead>
              <tr>
                <th>客户</th>
                <th>联系人 / 站点</th>
                <th>线索来源</th>
                <th>合同 / 服务</th>
                <th>详情</th>
              </tr>
            </thead>
            <tbody>
              {state.data.customers.map((customer) => (
                <tr key={customer.key}>
                  <td data-label="客户">
                    <strong>{customer.displayName}</strong>
                    <small>
                      {customer.customerType === "business"
                        ? "经营客户"
                        : "个人客户"}
                    </small>
                  </td>
                  <td data-label="关系">
                    <strong>{customer.primaryContact ?? "尚无联系人"}</strong>
                    <small>
                      {customer.contactCount} 位联系人 · {customer.siteCount}{" "}
                      个站点
                    </small>
                  </td>
                  <td data-label="来源">
                    <span>{customer.leadSource ?? "既有种子客户"}</span>
                  </td>
                  <td data-label="摘要">
                    <strong>
                      {customer.installationContractCount} 份安装合同
                    </strong>
                    <small>{customer.activeServiceCount} 个服务请求</small>
                  </td>
                  <td data-label="详情">
                    <button
                      className="lead-row-action"
                      type="button"
                      aria-label={`打开 ${customer.displayName} 客户详情`}
                      onClick={() => onOpen(customer.key)}
                    >
                      <ArrowRight size={17} aria-hidden="true" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}

export function CustomerDetailScreen({
  customerKey,
  conversionResult,
  onBack,
  onNavigateContract,
  onInviteAdministrator,
}: {
  customerKey: string;
  conversionResult?: LeadConversionResult;
  onBack(): void;
  onNavigateContract(): void;
  onInviteAdministrator(): void;
}) {
  const [revision, setRevision] = useState(0);
  const [state, setState] = useState<LoadState<CustomerDetail>>({
    status: "loading",
  });

  useEffect(() => {
    const controller = new AbortController();
    void readCustomer(customerKey, controller.signal)
      .then((data) => setState({ status: "ready", data }))
      .catch((value: unknown) => {
        if (controller.signal.aborted) return;
        setState({
          status: "error",
          error: normalizeApiError(
            value,
            "customer_read_failed",
            "暂时无法读取客户事实详情",
          ),
        });
      });
    return () => controller.abort();
  }, [customerKey, revision]);

  if (state.status === "loading") {
    return (
      <div className="screen-content sales-screen">
        <StatusBlock label="正在读取客户事实详情" />
      </div>
    );
  }
  if (state.status === "error") {
    return (
      <div className="screen-content sales-screen">
        <StatusBlock
          error={state.error}
          label=""
          onRetry={() => setRevision((value) => value + 1)}
        />
      </div>
    );
  }

  const detail = state.data;
  const isFreshConversion =
    conversionResult?.relationship.customer.key === detail.customer.key;
  return (
    <div className="screen-content sales-screen customer-detail-screen">
      <button className="lead-back-link" type="button" onClick={onBack}>
        <ArrowLeft size={16} aria-hidden="true" /> 返回客户列表
      </button>
      <header className="page-header">
        <div className="page-header__main">
          <div className="page-header__meta">
            <span>WL-SAL06</span>
            <Badge tone="accent">P0</Badge>
            <Badge tone="neutral">
              {detail.customer.customerType === "business"
                ? "经营客户"
                : "个人客户"}
            </Badge>
          </div>
          <span className="eyebrow">
            {detail.originatingLead
              ? `${detail.originatingLead.reference} · ${detail.originatingLead.source}`
              : "既有客户关系"}
          </span>
          <h1>{detail.customer.displayName}</h1>
          <p>联系人、站点、来源、合同与服务事实来自当前沙箱真实关系。</p>
        </div>
        <div className="customer-header-actions">
          <Button variant="secondary" onClick={onInviteAdministrator}>
            <UserCircle size={18} aria-hidden="true" /> 邀请首位管理员
          </Button>
          <Button onClick={onNavigateContract}>
            <FilePlus size={18} aria-hidden="true" /> 新建安装合同
          </Button>
        </div>
      </header>

      {isFreshConversion ? (
        <div className="lead-command-result" role="status">
          <CheckCircle size={20} weight="fill" aria-hidden="true" />
          <span>
            <strong>
              {conversionResult.replayed
                ? "已返回同一转化关系"
                : "线索已原子转化"}
            </strong>
            <small>
              {formatDateTime(conversionResult.completedAt)} · 原线索版本{" "}
              {conversionResult.lead.version}
            </small>
          </span>
        </div>
      ) : null}

      <section className="customer-fact-strip" aria-label="客户关系摘要">
        <div>
          <UsersThree size={20} weight="duotone" aria-hidden="true" />
          <span>
            <small>联系人</small>
            <strong>{detail.contacts.length} 位</strong>
          </span>
        </div>
        <div>
          <MapPin size={20} weight="duotone" aria-hidden="true" />
          <span>
            <small>站点</small>
            <strong>{detail.sites.length} 个</strong>
          </span>
        </div>
        <div>
          <FilePlus size={20} weight="duotone" aria-hidden="true" />
          <span>
            <small>安装合同</small>
            <strong>{detail.contractSummary.installationContracts} 份</strong>
          </span>
        </div>
        <div>
          <LinkSimple size={20} weight="duotone" aria-hidden="true" />
          <span>
            <small>服务请求</small>
            <strong>{detail.serviceSummary.activeRequests} 个</strong>
          </span>
        </div>
      </section>

      <div className="customer-detail-grid">
        <div className="lead-detail-main">
          <section className="surface ledger-panel">
            <div className="lead-section-heading">
              <div>
                <span className="eyebrow">沟通关系</span>
                <h2>联系人</h2>
              </div>
              <Badge tone="neutral">门户权限独立授予</Badge>
            </div>
            <div className="customer-record-list">
              {detail.contacts.map((contact) => (
                <article key={contact.id}>
                  <UserCircle size={22} weight="duotone" aria-hidden="true" />
                  <span>
                    <strong>{contact.displayName}</strong>
                    <small>
                      {contact.title ?? "联系人"} · {contact.phone}
                    </small>
                    <small>{contact.email ?? "未提供邮箱"}</small>
                  </span>
                  <Badge tone="neutral">未自动获得门户权限</Badge>
                </article>
              ))}
            </div>
          </section>

          <section className="surface ledger-panel">
            <div className="lead-section-heading">
              <div>
                <span className="eyebrow">服务地点</span>
                <h2>站点</h2>
              </div>
            </div>
            <div className="customer-record-list">
              {detail.sites.map((site) => (
                <article key={site.id}>
                  <MapPin size={22} weight="duotone" aria-hidden="true" />
                  <span>
                    <strong>{site.name}</strong>
                    <small>{site.region}</small>
                    <small>{site.address}</small>
                  </span>
                </article>
              ))}
            </div>
          </section>

          <section className="surface ledger-panel contract-entry-panel">
            <FilePlus size={25} weight="duotone" aria-hidden="true" />
            <span>
              <strong>后续合同入口已就绪</strong>
              <small>新合同将引用当前客户与所选站点，不改写来源线索。</small>
            </span>
            <Button variant="secondary" onClick={onNavigateContract}>
              进入安装合同
            </Button>
          </section>
        </div>

        <aside className="surface ledger-panel lead-timeline-panel">
          <div className="lead-section-heading">
            <div>
              <span className="eyebrow">客户事实</span>
              <h2>关系时间线</h2>
            </div>
          </div>
          {detail.timeline.length === 0 ? (
            <div className="lead-inline-empty">
              <Buildings size={20} weight="duotone" aria-hidden="true" />
              <span>
                <strong>既有种子客户</strong>
                <small>尚无线索转化事件。</small>
              </span>
            </div>
          ) : (
            <ol className="timeline lead-timeline">
              {detail.timeline.map((event, index) => (
                <li
                  className={index === 0 ? "is-current" : undefined}
                  key={`${event.leadReference}-${event.occurredAt}`}
                >
                  <time>{formatDateTime(event.occurredAt)}</time>
                  <span>
                    <strong>{event.summary}</strong>
                    <small>{event.leadReference}</small>
                  </span>
                </li>
              ))}
            </ol>
          )}
        </aside>
      </div>
    </div>
  );
}
