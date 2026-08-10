"use client";

import {
  ArrowLeft,
  ArrowRight,
  CalendarBlank,
  CheckCircle,
  Clock,
  FileText,
  Funnel,
  Plus,
  ShieldCheck,
  UserCircle,
  Warning,
  X,
} from "@phosphor-icons/react";
import {
  type FormEvent,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  CustomerDetailScreen,
  CustomerListScreen,
  LeadConversionScreen,
} from "@/components/sales/customer-workspace";
import type { LeadConversionResult } from "@/lib/customer-api";
import {
  normalizeApiError,
  type ApiError,
  type SandboxResponse,
} from "@/lib/demo-api";
import {
  createLead,
  executeLeadCommand,
  readLead,
  readLeads,
  type LeadCommandKey,
  type LeadCommandResult,
  type LeadDetail,
  type LeadFilters,
  type LeadList,
  type LeadOwner,
  type LeadStage,
  type LeadSummary,
} from "@/lib/lead-api";
import { cn } from "@/lib/utils";

type LoadState<T> =
  | { status: "loading" }
  | { status: "ready"; data: T }
  | { status: "error"; error: ApiError };

const stageLabels: Record<LeadStage, string> = {
  new: "新建",
  contacted: "已联系",
  qualified: "已合格",
  converted: "已转化",
  lost: "已丢失",
};

const commandLabels: Record<LeadCommandKey, string> = {
  "record-follow-up": "记录跟进",
  "change-owner": "变更负责人",
  "advance-stage": "推进阶段",
  "mark-lost": "标记已丢失",
};

type NextLeadStage = "contacted" | "qualified";

const commandDefinitions: Record<
  LeadCommandKey,
  {
    consequence(lead: LeadDetail["lead"], nextStage: NextLeadStage): string;
    payload(
      fields: FormData,
      nextStage: NextLeadStage,
    ): Record<string, unknown>;
  }
> = {
  "record-follow-up": {
    consequence: () => "追加沟通事实，并把当前下一步更新为本次记录中的下一步。",
    payload: (fields) => ({
      occurredAt: new Date(String(fields.get("occurredAt"))).toISOString(),
      communicationFact: String(fields.get("communicationFact")),
      outcome: String(fields.get("outcome")),
      nextStep: String(fields.get("nextStep")),
      nextStepAt: new Date(String(fields.get("nextStepAt"))).toISOString(),
    }),
  },
  "change-owner": {
    consequence: () => "结束当前负责人责任，保留历史，并建立新的唯一负责人。",
    payload: (fields) => ({
      targetOwnerKey: String(fields.get("targetOwnerKey")),
      reason: String(fields.get("reason")),
    }),
  },
  "advance-stage": {
    consequence: (lead, nextStage) =>
      `只允许从${stageLabels[lead.stage]}推进为${stageLabels[nextStage]}，不能跳级或后退。`,
    payload: (_fields, nextStage) => ({ targetStage: nextStage }),
  },
  "mark-lost": {
    consequence: () => "以明确原因结束当前推进；既有跟进和负责人历史继续保留。",
    payload: (fields) => ({ reason: String(fields.get("reason")) }),
  },
};

const shanghaiDateTime = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "Asia/Shanghai",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

function formatDateTime(value: string | null) {
  return value ? shanghaiDateTime.format(new Date(value)) : "—";
}

function localDateTimeInput(date: Date) {
  const shifted = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return shifted.toISOString().slice(0, 16);
}

function dueLabel(lead: LeadSummary, asOf: string) {
  if (!lead.nextStepAt) return "无下一步";
  const due = new Date(lead.nextStepAt).getTime();
  const now = new Date(asOf).getTime();
  const day = 86_400_000;
  if (due < now) return "已到期";
  if (due - now < day) return "今日到期";
  return formatDateTime(lead.nextStepAt);
}

function isActiveLead(lead: LeadSummary) {
  return ["new", "contacted", "qualified"].includes(lead.stage);
}

function dialogKeyboardSupport(
  ref: RefObject<HTMLElement | null>,
  onClose: () => void,
) {
  const focusable = Array.from(
    ref.current?.querySelectorAll<HTMLElement>(
      'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
    ) ?? [],
  );
  return (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key !== "Tab") return;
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
}

function useDialog(ref: RefObject<HTMLElement | null>, onClose: () => void) {
  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = dialogKeyboardSupport(ref, onClose);
    window.addEventListener("keydown", onKeyDown);
    const frame = window.requestAnimationFrame(() => {
      ref.current?.querySelector<HTMLElement>("[data-initial-focus]")?.focus();
    });
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKeyDown);
      window.cancelAnimationFrame(frame);
    };
  }, [onClose, ref]);
}

function LoadingBlock({ label }: { label: string }) {
  return (
    <div className="lead-state-block" role="status">
      <Clock className="spin" size={24} weight="duotone" aria-hidden="true" />
      <strong>{label}</strong>
      <small>正在读取当前沙箱的最新业务事实。</small>
    </div>
  );
}

function ErrorBlock({ error, onRetry }: { error: ApiError; onRetry(): void }) {
  return (
    <div className="lead-state-block is-error" role="alert">
      <Warning size={24} weight="duotone" aria-hidden="true" />
      <strong>{error.message}</strong>
      {error.correlationId ? (
        <small>关联编号：{error.correlationId}</small>
      ) : null}
      <Button variant="secondary" size="sm" onClick={onRetry}>
        安全重试
      </Button>
    </div>
  );
}

function MetricButton({
  label,
  value,
  note,
  tone,
  onClick,
}: {
  label: string;
  value: number;
  note: string;
  tone?: "danger" | "accent";
  onClick(): void;
}) {
  return (
    <button
      className={cn("lead-metric", tone && `is-${tone}`)}
      type="button"
      onClick={onClick}
    >
      <span>{label}</span>
      <strong>{value}</strong>
      <small>{note}</small>
      <ArrowRight size={16} aria-hidden="true" />
    </button>
  );
}

function LeadDashboard({
  list,
  onCreate,
  onDrillDown,
  onOpen,
}: {
  list: LeadList;
  onCreate(): void;
  onDrillDown(filters: LeadFilters): void;
  onOpen(leadId: string): void;
}) {
  const priorityLeads = list.leads.filter(isActiveLead).slice(0, 6);
  return (
    <div className="screen-content sales-screen">
      <header className="page-header">
        <div className="page-header__main">
          <div className="page-header__meta">
            <span>WL-SAL01</span>
            <Badge tone="accent">P0</Badge>
            <Badge tone="success">真实查询</Badge>
          </div>
          <span className="eyebrow">林夏 / 销售 · 任务优先工作台</span>
          <h1>先处理到期跟进，再推进合格线索</h1>
          <p>
            计数、排序和下钻均来自真实查询；范围为当前沙箱当前代次（创建至今），
            截止并更新于 {formatDateTime(list.asOf)}。
          </p>
        </div>
        <Button onClick={onCreate}>
          <Plus size={18} aria-hidden="true" />
          创建线索
        </Button>
      </header>

      <section className="lead-metric-strip" aria-label="线索工作台计数">
        <MetricButton
          label="全部线索"
          value={list.summary.all}
          note="本代次创建的全部线索"
          onClick={() => onDrillDown({})}
        />
        <MetricButton
          label="已到期跟进"
          value={list.summary.overdue}
          note="未终结且下一步早于截止时间"
          tone="danger"
          onClick={() => onDrillDown({ next: "overdue" })}
        />
        <MetricButton
          label="今日到期"
          value={list.summary.dueToday}
          note="未终结且今日到期 · Asia/Shanghai"
          tone="accent"
          onClick={() => onDrillDown({ next: "today" })}
        />
        <MetricButton
          label="已合格"
          value={list.summary.qualified}
          note="当前阶段为已合格的在途样本"
          onClick={() => onDrillDown({ stage: "qualified" })}
        />
      </section>

      <div className="sales-dashboard-grid">
        <section className="surface lead-queue-panel">
          <div className="lead-section-heading">
            <div>
              <span className="eyebrow">按下一步时间排序</span>
              <h2>当前最高优先待办</h2>
            </div>
            <Button variant="ghost" size="sm" onClick={() => onDrillDown({})}>
              查看全部 <ArrowRight size={15} aria-hidden="true" />
            </Button>
          </div>
          <div className="lead-queue-list">
            {priorityLeads.map((lead) => (
              <button
                key={lead.id}
                type="button"
                onClick={() => onOpen(lead.id)}
              >
                <span className="lead-queue-list__status">
                  <Badge
                    tone={lead.stage === "qualified" ? "success" : "neutral"}
                  >
                    {stageLabels[lead.stage]}
                  </Badge>
                  <b
                    className={
                      lead.nextStepAt &&
                      new Date(lead.nextStepAt) < new Date(list.asOf)
                        ? "is-overdue"
                        : undefined
                    }
                  >
                    {dueLabel(lead, list.asOf)}
                  </b>
                </span>
                <span>
                  <strong>{lead.organizationName}</strong>
                  <small>
                    {lead.reference} · {lead.region}
                  </small>
                </span>
                <span>
                  <small>下一步</small>
                  <strong>{lead.nextStep ?? "已结束当前推进"}</strong>
                </span>
                <ArrowRight size={17} aria-hidden="true" />
              </button>
            ))}
          </div>
        </section>

        <aside className="surface lead-responsibility-panel">
          <ShieldCheck size={26} weight="duotone" aria-hidden="true" />
          <span className="eyebrow">责任与事实边界</span>
          <h2>每条线索只有一名当前负责人</h2>
          <p>
            当前资料可以继续推进，但既有跟进、负责人历史和阶段事实只追加、不覆盖。
          </p>
          <dl>
            <div>
              <dt>当前身份</dt>
              <dd>{list.identity.displayName} / 销售</dd>
            </div>
            <div>
              <dt>可执行变化</dt>
              <dd>显式业务命令</dd>
            </div>
            <div>
              <dt>并发保护</dt>
              <dd>expected version</dd>
            </div>
          </dl>
        </aside>
      </div>
    </div>
  );
}

function LeadListScreen({
  list,
  filters,
  onFiltersChange,
  onCreate,
  onOpen,
}: {
  list: LeadList;
  filters: LeadFilters;
  onFiltersChange(filters: LeadFilters): void;
  onCreate(): void;
  onOpen(leadId: string): void;
}) {
  const hasFilters = Boolean(filters.owner || filters.stage || filters.next);
  return (
    <div className="screen-content sales-screen">
      <header className="page-header">
        <div className="page-header__main">
          <div className="page-header__meta">
            <span>WL-SAL02</span>
            <Badge tone="neutral">P1</Badge>
            <Badge tone="success">{list.summary.matching} 条结果</Badge>
          </div>
          <span className="eyebrow">线索责任列表</span>
          <h1>线索</h1>
          <p>按阶段、唯一负责人和下一步时间筛选；每个结果都能下钻到事实链。</p>
        </div>
        <Button onClick={onCreate}>
          <Plus size={18} aria-hidden="true" />
          创建线索
        </Button>
      </header>

      <section className="surface lead-filter-bar" aria-label="线索筛选">
        <Funnel size={19} weight="duotone" aria-hidden="true" />
        <label>
          <span>负责人</span>
          <select
            value={filters.owner ?? ""}
            onChange={(event) =>
              onFiltersChange({
                ...filters,
                owner: event.target.value || undefined,
              })
            }
          >
            <option value="">全部负责人</option>
            {list.owners.map((owner) => (
              <option value={owner.key} key={owner.key}>
                {owner.displayName}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>阶段</span>
          <select
            value={filters.stage ?? ""}
            onChange={(event) =>
              onFiltersChange({
                ...filters,
                stage: (event.target.value || undefined) as
                  LeadStage | undefined,
              })
            }
          >
            <option value="">全部阶段</option>
            {Object.entries(stageLabels).map(([key, label]) => (
              <option value={key} key={key}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>下一步</span>
          <select
            value={filters.next ?? ""}
            onChange={(event) =>
              onFiltersChange({
                ...filters,
                next: (event.target.value || undefined) as LeadFilters["next"],
              })
            }
          >
            <option value="">全部时间</option>
            <option value="overdue">已到期</option>
            <option value="today">今日到期</option>
            <option value="next7">未来 7 天</option>
            <option value="none">无下一步</option>
          </select>
        </label>
        {hasFilters ? (
          <Button variant="ghost" size="sm" onClick={() => onFiltersChange({})}>
            清除筛选
          </Button>
        ) : null}
      </section>

      {list.leads.length === 0 ? (
        <section className="surface lead-empty-state" role="status">
          <FileText size={30} weight="duotone" aria-hidden="true" />
          <h2>{hasFilters ? "没有符合当前筛选的线索" : "当前还没有线索"}</h2>
          <p>
            {hasFilters
              ? "清除或调整筛选条件；既有记录没有被隐藏删除。"
              : "创建第一条安装需求线索。"}
          </p>
          {hasFilters ? (
            <Button variant="secondary" onClick={() => onFiltersChange({})}>
              清除筛选
            </Button>
          ) : (
            <Button onClick={onCreate}>创建线索</Button>
          )}
        </section>
      ) : (
        <section className="surface lead-table-wrap">
          <table className="lead-table">
            <thead>
              <tr>
                <th>线索与来源</th>
                <th>阶段</th>
                <th>唯一负责人</th>
                <th>下一步事项</th>
                <th>下一步时间</th>
                <th>
                  <span className="sr-only">打开详情</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {list.leads.map((lead) => (
                <tr key={lead.id}>
                  <td data-label="线索与来源">
                    <strong>{lead.organizationName}</strong>
                    <small>
                      {lead.reference} · {lead.source} · {lead.region}
                    </small>
                  </td>
                  <td data-label="阶段">
                    <Badge
                      tone={
                        lead.stage === "lost"
                          ? "danger"
                          : lead.stage === "qualified" ||
                              lead.stage === "converted"
                            ? "success"
                            : "neutral"
                      }
                    >
                      {stageLabels[lead.stage]}
                    </Badge>
                  </td>
                  <td data-label="唯一负责人">
                    <strong>{lead.owner.displayName}</strong>
                  </td>
                  <td data-label="下一步事项">
                    <span>{lead.nextStep ?? "—"}</span>
                  </td>
                  <td data-label="下一步时间">
                    <span
                      className={
                        lead.nextStepAt &&
                        new Date(lead.nextStepAt) < new Date(list.asOf)
                          ? "lead-due is-overdue"
                          : "lead-due"
                      }
                    >
                      {dueLabel(lead, list.asOf)}
                    </span>
                  </td>
                  <td>
                    <button
                      className="lead-row-action"
                      type="button"
                      onClick={() => onOpen(lead.id)}
                      aria-label={`打开 ${lead.organizationName} 线索详情`}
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

function LeadFactChain({ detail }: { detail: LeadDetail }) {
  const steps = [
    ["线索来源", detail.lead.source, true],
    ["跟进事实", `${detail.followUps.length} 条`, detail.followUps.length > 0],
    ["当前阶段", stageLabels[detail.lead.stage], true],
    [
      "客户 / 站点",
      detail.lead.stage === "converted" ? "真实关系已建立" : "待转化",
      detail.lead.stage === "converted",
    ],
    ["勘察版本", "尚未开始", false],
  ] as const;
  return (
    <div className="lead-fact-chain" aria-label="线索业务事实链">
      {steps.map(([label, value, complete], index) => (
        <div className={complete ? "is-complete" : undefined} key={label}>
          <CheckCircle
            size={18}
            weight={complete ? "fill" : "regular"}
            aria-hidden="true"
          />
          <span>
            <small>{label}</small>
            <strong>{value}</strong>
          </span>
          {index < steps.length - 1 ? (
            <ArrowRight size={13} aria-hidden="true" />
          ) : null}
        </div>
      ))}
    </div>
  );
}

function LeadDetailScreen({
  detail,
  result,
  onBack,
  onCommand,
  onConvert,
}: {
  detail: LeadDetail;
  result?: LeadCommandResult;
  onBack(): void;
  onCommand(command: LeadCommandKey): void;
  onConvert(): void;
}) {
  const lead = detail.lead;
  const nextStage =
    lead.stage === "new"
      ? "contacted"
      : lead.stage === "contacted"
        ? "qualified"
        : null;
  return (
    <div className="screen-content sales-screen lead-detail-screen">
      <button className="lead-back-link" type="button" onClick={onBack}>
        <ArrowLeft size={16} aria-hidden="true" /> 返回线索列表
      </button>
      <header className="page-header lead-detail-header">
        <div className="page-header__main">
          <div className="page-header__meta">
            <span>WL-SAL03</span>
            <Badge tone="accent">P0</Badge>
            <Badge
              tone={
                lead.stage === "lost"
                  ? "danger"
                  : lead.stage === "converted"
                    ? "success"
                    : "neutral"
              }
            >
              {stageLabels[lead.stage]}
            </Badge>
          </div>
          <span className="eyebrow">
            {lead.reference} · 版本 {lead.version}
          </span>
          <h1>{lead.organizationName}</h1>
          <p>{lead.installationNeed}</p>
        </div>
        {isActiveLead(lead) ? (
          <Button onClick={() => onCommand("record-follow-up")}>
            <Plus size={18} aria-hidden="true" /> 记录本次跟进
          </Button>
        ) : null}
      </header>

      {result ? (
        <div className="lead-command-result" role="status">
          <CheckCircle size={20} weight="fill" aria-hidden="true" />
          <span>
            <strong>
              {result.replayed ? "已返回原命令结果" : "业务命令已提交"}
            </strong>
            <small>
              {formatDateTime(result.completedAt)} · 当前版本{" "}
              {result.lead.version}
            </small>
          </span>
        </div>
      ) : null}

      <LeadFactChain detail={detail} />

      <div className="lead-detail-grid">
        <div className="lead-detail-main">
          <section className="surface ledger-panel">
            <div className="lead-section-heading">
              <div>
                <span className="eyebrow">当前责任</span>
                <h2>资料与下一步</h2>
              </div>
              <Badge tone="neutral">
                唯一负责人 · {lead.owner.displayName}
              </Badge>
            </div>
            <dl className="detail-list lead-current-details">
              <div>
                <dt>联系人</dt>
                <dd>{lead.contactName}</dd>
              </div>
              <div>
                <dt>区域</dt>
                <dd>{lead.region}</dd>
              </div>
              <div>
                <dt>来源</dt>
                <dd>{lead.source}</dd>
              </div>
              <div>
                <dt>下一步事项</dt>
                <dd>{lead.nextStep ?? "当前推进已结束"}</dd>
              </div>
              <div>
                <dt>下一步时间</dt>
                <dd>{formatDateTime(lead.nextStepAt)}</dd>
              </div>
              {lead.lossReason ? (
                <div>
                  <dt>丢失原因</dt>
                  <dd>{lead.lossReason}</dd>
                </div>
              ) : null}
            </dl>
            {isActiveLead(lead) ? (
              <div className="lead-command-actions" aria-label="线索显式命令">
                {lead.stage === "qualified" ? (
                  <Button onClick={onConvert}>转化为客户关系</Button>
                ) : null}
                {nextStage ? (
                  <Button
                    variant="secondary"
                    onClick={() => onCommand("advance-stage")}
                  >
                    推进为{stageLabels[nextStage]}
                  </Button>
                ) : null}
                <Button
                  variant="secondary"
                  onClick={() => onCommand("change-owner")}
                >
                  变更负责人
                </Button>
                <Button variant="ghost" onClick={() => onCommand("mark-lost")}>
                  标记已丢失
                </Button>
              </div>
            ) : (
              <div className="lead-readonly-note">
                <ShieldCheck size={18} weight="duotone" aria-hidden="true" />
                <span>
                  <strong>来源记录保持只读</strong>
                  <small>已转化或已丢失线索不能通过通用状态编辑器改写。</small>
                </span>
              </div>
            )}
          </section>

          <section className="surface ledger-panel lead-followup-panel">
            <div className="lead-section-heading">
              <div>
                <span className="eyebrow">只追加记录</span>
                <h2>跟进事实</h2>
              </div>
              <Badge tone="neutral">{detail.followUps.length} 条</Badge>
            </div>
            {detail.followUps.length === 0 ? (
              <div className="lead-inline-empty">
                <FileText size={22} weight="duotone" aria-hidden="true" />
                <span>
                  <strong>尚无跟进记录</strong>
                  <small>
                    第一次沟通后，记录发生时间、事实、结果与下一步。
                  </small>
                </span>
              </div>
            ) : (
              <ol className="lead-followup-list">
                {detail.followUps.map((followUp) => (
                  <li key={followUp.id}>
                    <time>{formatDateTime(followUp.occurredAt)}</time>
                    <div>
                      <strong>{followUp.communicationFact}</strong>
                      <p>{followUp.outcome}</p>
                      <span>
                        <CalendarBlank size={15} aria-hidden="true" /> 下一步：
                        {followUp.nextStep} ·{" "}
                        {formatDateTime(followUp.nextStepAt)}
                      </span>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </section>

          <section className="surface ledger-panel">
            <div className="lead-section-heading">
              <div>
                <span className="eyebrow">不可静默覆盖</span>
                <h2>负责人和阶段历史</h2>
              </div>
            </div>
            <div className="lead-history-columns">
              <div>
                <h3>负责人历史</h3>
                {detail.ownerHistory.map((event) => (
                  <div className="lead-history-entry" key={event.id}>
                    <UserCircle size={18} weight="duotone" aria-hidden="true" />
                    <span>
                      <strong>
                        {event.fromOwner
                          ? `${event.fromOwner.displayName} → `
                          : ""}
                        {event.toOwner.displayName}
                      </strong>
                      <small>
                        {event.reason} · {formatDateTime(event.occurredAt)}
                      </small>
                    </span>
                  </div>
                ))}
              </div>
              <div>
                <h3>阶段历史</h3>
                {detail.stageHistory.map((event) => (
                  <div className="lead-history-entry" key={event.id}>
                    <CheckCircle
                      size={18}
                      weight="duotone"
                      aria-hidden="true"
                    />
                    <span>
                      <strong>
                        {event.fromStage
                          ? `${stageLabels[event.fromStage]} → `
                          : ""}
                        {stageLabels[event.toStage]}
                      </strong>
                      <small>
                        {event.reason ?? "阶段事实"} ·{" "}
                        {formatDateTime(event.occurredAt)}
                      </small>
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </section>
        </div>

        <aside className="surface ledger-panel lead-timeline-panel">
          <div className="lead-section-heading">
            <div>
              <span className="eyebrow">业务时间线</span>
              <h2>命令事实链</h2>
            </div>
          </div>
          <ol className="timeline lead-timeline">
            {detail.timeline.map((event, index) => (
              <li
                className={index === 0 ? "is-current" : undefined}
                key={event.id}
              >
                <time>{formatDateTime(event.occurredAt)}</time>
                <span>
                  <strong>{event.summary}</strong>
                  <small>
                    {event.identity} · {event.eventKey}
                  </small>
                  <em>关联编号 {event.correlationNumber}</em>
                </span>
              </li>
            ))}
          </ol>
        </aside>
      </div>
    </div>
  );
}

function CreateLeadDialog({
  sandbox,
  owners,
  onClose,
  onCreated,
}: {
  sandbox: SandboxResponse;
  owners: LeadOwner[];
  onClose(): void;
  onCreated(result: LeadCommandResult): void;
}) {
  const dialogRef = useRef<HTMLElement>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ApiError>();
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const [defaultNextStepAt] = useState(() =>
    localDateTimeInput(new Date(Date.now() + 86_400_000)),
  );
  useDialog(dialogRef, onClose);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    if (!form.reportValidity()) return;
    const fields = new FormData(form);
    setPending(true);
    setError(undefined);
    try {
      const result = await createLead(sandbox, {
        organizationName: String(fields.get("organizationName")),
        contactName: String(fields.get("contactName")),
        region: String(fields.get("region")),
        installationNeed: String(fields.get("installationNeed")),
        source: String(fields.get("source")),
        ownerKey: String(fields.get("ownerKey")),
        nextStep: String(fields.get("nextStep")),
        nextStepAt: new Date(String(fields.get("nextStepAt"))).toISOString(),
        idempotencyKey,
      });
      onCreated(result);
    } catch (value) {
      setError(
        normalizeApiError(value, "lead_create_failed", "线索暂时无法创建"),
      );
      window.requestAnimationFrame(() => errorRef.current?.focus());
    } finally {
      setPending(false);
    }
  };

  return (
    <div
      className="lead-dialog-overlay"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !pending) onClose();
      }}
    >
      <section
        ref={dialogRef}
        className="lead-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="create-lead-title"
      >
        <div className="lead-dialog__header">
          <div>
            <span className="eyebrow">WL-SAL02 · 创建命令</span>
            <h2 id="create-lead-title">创建安装需求线索</h2>
          </div>
          <button
            className="icon-button"
            type="button"
            aria-label="关闭创建线索"
            onClick={onClose}
            disabled={pending}
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>
        <p className="lead-dialog__intro">
          提交后同时形成新建阶段、唯一负责人、业务时间线和内部审计；全部资料仅使用合成内容。
        </p>
        {error ? (
          <div
            ref={errorRef}
            className="lead-form-error"
            role="alert"
            tabIndex={-1}
          >
            <Warning size={19} weight="duotone" aria-hidden="true" />
            <span>
              <strong>{error.message}</strong>
              {error.correlationId ? (
                <small>关联编号：{error.correlationId}</small>
              ) : null}
            </span>
          </div>
        ) : null}
        <form onSubmit={(event) => void submit(event)}>
          <div className="lead-form-grid">
            <label>
              <span>需求主体名称</span>
              <input
                data-initial-focus
                name="organizationName"
                required
                minLength={2}
                maxLength={80}
                placeholder="例如：合成资料 · 某社区中心"
              />
            </label>
            <label>
              <span>联系人称谓</span>
              <input
                name="contactName"
                required
                minLength={2}
                maxLength={40}
                placeholder="例如：宁女士"
              />
            </label>
            <label>
              <span>区域</span>
              <input
                name="region"
                required
                minLength={2}
                maxLength={80}
                defaultValue="成都 · "
              />
            </label>
            <label>
              <span>来源</span>
              <select name="source" required defaultValue="官网咨询">
                <option>官网咨询</option>
                <option>合作伙伴转介</option>
                <option>客户转介</option>
                <option>活动登记</option>
                <option>到店咨询</option>
              </select>
            </label>
            <label className="is-wide">
              <span>安装需求</span>
              <textarea
                name="installationNeed"
                required
                minLength={4}
                maxLength={240}
                rows={3}
                placeholder="安装数量、使用场景和已知现场条件"
              />
            </label>
            <label>
              <span>唯一负责人</span>
              <select name="ownerKey" required defaultValue="sales">
                {owners.map((owner) => (
                  <option value={owner.key} key={owner.key}>
                    {owner.displayName}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>下一步时间</span>
              <input
                name="nextStepAt"
                type="datetime-local"
                required
                defaultValue={defaultNextStepAt}
              />
            </label>
            <label className="is-wide">
              <span>下一步事项</span>
              <input
                name="nextStep"
                required
                minLength={2}
                maxLength={160}
                placeholder="例如：确认物业配电资料"
              />
            </label>
          </div>
          <div className="lead-command-contract">
            <ShieldCheck size={18} weight="duotone" aria-hidden="true" />
            <span>
              <strong>
                命令身份：{sandbox.currentIdentity.displayName} /{" "}
                {sandbox.currentIdentity.role}
              </strong>
              <small>
                幂等键 {idempotencyKey.slice(0, 8)}
                …；失败后可安全重试，不会重复创建。
              </small>
            </span>
          </div>
          <div className="lead-dialog__actions">
            <Button
              type="button"
              variant="secondary"
              onClick={onClose}
              disabled={pending}
            >
              取消
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? "正在原子提交…" : "创建线索"}
            </Button>
          </div>
        </form>
      </section>
    </div>
  );
}

function LeadCommandFields({
  command,
  detail,
  nextStage,
  defaultOccurredAt,
  defaultNextStepAt,
}: {
  command: LeadCommandKey;
  detail: LeadDetail;
  nextStage: NextLeadStage;
  defaultOccurredAt: string;
  defaultNextStepAt: string;
}) {
  const lead = detail.lead;

  switch (command) {
    case "record-follow-up":
      return (
        <>
          <label>
            <span>发生时间</span>
            <input
              data-initial-focus
              name="occurredAt"
              type="datetime-local"
              required
              defaultValue={defaultOccurredAt}
            />
          </label>
          <label>
            <span>下一步时间</span>
            <input
              name="nextStepAt"
              type="datetime-local"
              required
              defaultValue={defaultNextStepAt}
            />
          </label>
          <label className="is-wide">
            <span>沟通事实</span>
            <textarea
              name="communicationFact"
              required
              minLength={4}
              maxLength={800}
              rows={4}
              placeholder="只记录已经发生的沟通，不写推测。"
            />
          </label>
          <label className="is-wide">
            <span>结果</span>
            <textarea
              name="outcome"
              required
              minLength={2}
              maxLength={400}
              rows={2}
            />
          </label>
          <label className="is-wide">
            <span>下一步事项</span>
            <input name="nextStep" required minLength={2} maxLength={160} />
          </label>
        </>
      );
    case "change-owner":
      return (
        <>
          <label className="is-wide">
            <span>新负责人</span>
            <select
              data-initial-focus
              name="targetOwnerKey"
              required
              defaultValue=""
            >
              <option value="" disabled>
                选择新负责人
              </option>
              {detail.owners
                .filter((owner) => owner.key !== lead.owner.key)
                .map((owner) => (
                  <option value={owner.key} key={owner.key}>
                    {owner.displayName}
                  </option>
                ))}
            </select>
          </label>
          <label className="is-wide">
            <span>变更原因</span>
            <textarea
              name="reason"
              required
              minLength={4}
              maxLength={240}
              rows={3}
            />
          </label>
        </>
      );
    case "advance-stage":
      return (
        <div
          className="lead-stage-confirm is-wide"
          data-initial-focus
          tabIndex={-1}
        >
          <span>{stageLabels[lead.stage]}</span>
          <ArrowRight size={18} aria-hidden="true" />
          <strong>{stageLabels[nextStage]}</strong>
        </div>
      );
    case "mark-lost":
      return (
        <label className="is-wide">
          <span>丢失原因</span>
          <textarea
            data-initial-focus
            name="reason"
            required
            minLength={4}
            maxLength={240}
            rows={4}
            placeholder="说明为什么不再推进，不能留空。"
          />
        </label>
      );
  }
}

function LeadCommandDialog({
  sandbox,
  detail,
  command,
  onClose,
  onCompleted,
  onRefresh,
}: {
  sandbox: SandboxResponse;
  detail: LeadDetail;
  command: LeadCommandKey;
  onClose(): void;
  onCompleted(result: LeadCommandResult): void;
  onRefresh(): void;
}) {
  const dialogRef = useRef<HTMLElement>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ApiError>();
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const [defaultOccurredAt] = useState(() => localDateTimeInput(new Date()));
  const [defaultNextStepAt] = useState(() =>
    localDateTimeInput(new Date(Date.now() + 86_400_000)),
  );
  useDialog(dialogRef, onClose);
  const lead = detail.lead;
  const nextStage: NextLeadStage =
    lead.stage === "new" ? "contacted" : "qualified";
  const definition = commandDefinitions[command];

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    if (!form.reportValidity()) return;
    const fields = new FormData(form);
    const payload = definition.payload(fields, nextStage);
    setPending(true);
    setError(undefined);
    try {
      const result = await executeLeadCommand(
        sandbox,
        lead.id,
        command,
        lead.version,
        idempotencyKey,
        payload,
      );
      onCompleted(result);
    } catch (value) {
      setError(
        normalizeApiError(value, "lead_command_failed", "线索命令暂时无法提交"),
      );
      window.requestAnimationFrame(() => errorRef.current?.focus());
    } finally {
      setPending(false);
    }
  };

  const consequence = definition.consequence(lead, nextStage);

  return (
    <div
      className="lead-dialog-overlay"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !pending) onClose();
      }}
    >
      <section
        ref={dialogRef}
        className="lead-dialog lead-command-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="lead-command-title"
      >
        <div className="lead-dialog__header">
          <div>
            <span className="eyebrow">显式业务命令</span>
            <h2 id="lead-command-title">{commandLabels[command]}</h2>
          </div>
          <button
            className="icon-button"
            type="button"
            aria-label={`关闭${commandLabels[command]}`}
            onClick={onClose}
            disabled={pending}
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>
        <div className="lead-command-object">
          <span>
            <small>对象</small>
            <strong>{lead.organizationName}</strong>
          </span>
          <span>
            <small>预期版本</small>
            <strong>v{lead.version}</strong>
          </span>
          <span>
            <small>当前负责人</small>
            <strong>{lead.owner.displayName}</strong>
          </span>
        </div>
        <p className="lead-dialog__intro">{consequence}</p>
        {error ? (
          <div
            ref={errorRef}
            className="lead-form-error"
            role="alert"
            tabIndex={-1}
          >
            <Warning size={19} weight="duotone" aria-hidden="true" />
            <span>
              <strong>{error.message}</strong>
              {error.correlationId ? (
                <small>关联编号：{error.correlationId}</small>
              ) : null}
            </span>
            {error.error === "version_conflict" ? (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={onRefresh}
              >
                读取最新事实
              </Button>
            ) : null}
          </div>
        ) : null}
        <form onSubmit={(event) => void submit(event)}>
          <div className="lead-form-grid">
            <LeadCommandFields
              command={command}
              detail={detail}
              nextStage={nextStage}
              defaultOccurredAt={defaultOccurredAt}
              defaultNextStepAt={defaultNextStepAt}
            />
          </div>
          <div className="lead-command-contract">
            <ShieldCheck size={18} weight="duotone" aria-hidden="true" />
            <span>
              <strong>状态、业务时间线与内部审计同一事务提交</strong>
              <small>
                审计保留当时角色、允许差异、原因、关联编号与幂等键；不存在通用
                status PATCH。
              </small>
            </span>
          </div>
          <div className="lead-dialog__actions">
            <Button
              type="button"
              variant="secondary"
              onClick={onClose}
              disabled={pending}
            >
              取消
            </Button>
            <Button
              type="submit"
              variant={command === "mark-lost" ? "danger" : "default"}
              disabled={pending}
            >
              {pending ? "正在原子提交…" : commandLabels[command]}
            </Button>
          </div>
        </form>
      </section>
    </div>
  );
}

export function LeadWorkspace({
  sandbox,
  screenId,
  primaryLeadReference,
  initialCustomerKey,
  onNavigate,
}: {
  sandbox: SandboxResponse;
  screenId:
    "WL-SAL01" | "WL-SAL02" | "WL-SAL03" | "WL-SAL04" | "WL-SAL05" | "WL-SAL06";
  primaryLeadReference: string;
  initialCustomerKey?: string;
  onNavigate(screen: string, routeState?: { customerKey?: string }): void;
}) {
  const [filters, setFilters] = useState<LeadFilters>({});
  const [listRevision, setListRevision] = useState(0);
  const [detailRevision, setDetailRevision] = useState(0);
  const [listState, setListState] = useState<LoadState<LeadList>>({
    status: "loading",
  });
  const [detailState, setDetailState] = useState<LoadState<LeadDetail>>({
    status: "loading",
  });
  const [selectedLeadId, setSelectedLeadId] = useState<string>();
  const [createOpen, setCreateOpen] = useState(false);
  const [activeCommand, setActiveCommand] = useState<LeadCommandKey>();
  const [commandResult, setCommandResult] = useState<LeadCommandResult>();
  const [conversionResult, setConversionResult] =
    useState<LeadConversionResult>();
  const [selectedCustomerKey, setSelectedCustomerKey] = useState(
    initialCustomerKey ?? "qingcheng-yunqili",
  );

  useEffect(() => {
    const controller = new AbortController();
    const requestedFilters = screenId === "WL-SAL02" ? filters : {};
    void readLeads(requestedFilters, controller.signal)
      .then((data) => setListState({ status: "ready", data }))
      .catch((value: unknown) => {
        if (controller.signal.aborted) return;
        setListState({
          status: "error",
          error: normalizeApiError(
            value,
            "lead_list_failed",
            "暂时无法读取线索列表",
          ),
        });
      });
    return () => controller.abort();
  }, [filters, listRevision, screenId]);

  const detailLeadId =
    selectedLeadId ??
    (["WL-SAL03", "WL-SAL04"].includes(screenId) && listState.status === "ready"
      ? (listState.data.leads.find(
          (lead) => lead.reference === primaryLeadReference,
        )?.id ?? listState.data.leads[0]?.id)
      : undefined);

  useEffect(() => {
    if (!["WL-SAL03", "WL-SAL04"].includes(screenId) || !detailLeadId) return;
    const controller = new AbortController();
    void readLead(detailLeadId, controller.signal)
      .then((data) => setDetailState({ status: "ready", data }))
      .catch((value: unknown) => {
        if (controller.signal.aborted) return;
        setDetailState({
          status: "error",
          error: normalizeApiError(
            value,
            "lead_read_failed",
            "暂时无法读取线索详情",
          ),
        });
      });
    return () => controller.abort();
  }, [detailLeadId, detailRevision, screenId]);

  const openLead = (leadId: string) => {
    setSelectedLeadId(leadId);
    setDetailState({ status: "loading" });
    setCommandResult(undefined);
    onNavigate("WL-SAL03");
  };

  const drillDown = (nextFilters: LeadFilters) => {
    setListState({ status: "loading" });
    setFilters(nextFilters);
    onNavigate("WL-SAL02");
  };

  const refresh = () => {
    setListState({ status: "loading" });
    setDetailState({ status: "loading" });
    setListRevision((value) => value + 1);
    setDetailRevision((value) => value + 1);
  };

  const completeCreate = (result: LeadCommandResult) => {
    setCreateOpen(false);
    setCommandResult(result);
    setSelectedLeadId(result.lead.id);
    refresh();
    onNavigate("WL-SAL03");
  };

  const completeCommand = (result: LeadCommandResult) => {
    setActiveCommand(undefined);
    setCommandResult(result);
    refresh();
  };

  const completeConversion = (result: LeadConversionResult) => {
    setConversionResult(result);
    setSelectedCustomerKey(result.relationship.customer.key);
    setCommandResult(undefined);
    refresh();
    onNavigate("WL-SAL06", {
      customerKey: result.relationship.customer.key,
    });
  };

  let content;
  if (listState.status === "loading") {
    content = (
      <div className="screen-content sales-screen">
        <LoadingBlock label="正在读取线索工作台" />
      </div>
    );
  } else if (listState.status === "error") {
    content = (
      <div className="screen-content sales-screen">
        <ErrorBlock
          error={listState.error}
          onRetry={() => {
            setListState({ status: "loading" });
            setListRevision((value) => value + 1);
          }}
        />
      </div>
    );
  } else if (screenId === "WL-SAL01") {
    content = (
      <LeadDashboard
        list={listState.data}
        onCreate={() => setCreateOpen(true)}
        onDrillDown={drillDown}
        onOpen={openLead}
      />
    );
  } else if (screenId === "WL-SAL02") {
    content = (
      <LeadListScreen
        list={listState.data}
        filters={filters}
        onFiltersChange={(nextFilters) => {
          setListState({ status: "loading" });
          setFilters(nextFilters);
        }}
        onCreate={() => setCreateOpen(true)}
        onOpen={openLead}
      />
    );
  } else if (screenId === "WL-SAL05") {
    content = (
      <CustomerListScreen
        onOpen={(customerKey) => {
          setSelectedCustomerKey(customerKey);
          setConversionResult(undefined);
          onNavigate("WL-SAL06", { customerKey });
        }}
      />
    );
  } else if (screenId === "WL-SAL06") {
    content = (
      <CustomerDetailScreen
        customerKey={selectedCustomerKey}
        conversionResult={conversionResult}
        onBack={() => onNavigate("WL-SAL05")}
        onNavigateContract={() => onNavigate("WL-SAL07")}
        onInviteAdministrator={() =>
          onNavigate("WL-SAL11", { customerKey: selectedCustomerKey })
        }
      />
    );
  } else if (!detailLeadId || detailState.status === "loading") {
    content = (
      <div className="screen-content sales-screen">
        <LoadingBlock label="正在读取线索事实链" />
      </div>
    );
  } else if (detailState.status === "error") {
    content = (
      <div className="screen-content sales-screen">
        <ErrorBlock
          error={detailState.error}
          onRetry={() => {
            setDetailState({ status: "loading" });
            setDetailRevision((value) => value + 1);
          }}
        />
      </div>
    );
  } else if (screenId === "WL-SAL04") {
    content = (
      <LeadConversionScreen
        sandbox={sandbox}
        detail={detailState.data}
        onBack={() => onNavigate("WL-SAL03")}
        onCompleted={completeConversion}
      />
    );
  } else {
    content = (
      <LeadDetailScreen
        detail={detailState.data}
        result={commandResult}
        onBack={() => onNavigate("WL-SAL02")}
        onCommand={setActiveCommand}
        onConvert={() => onNavigate("WL-SAL04")}
      />
    );
  }

  const owners = listState.status === "ready" ? listState.data.owners : [];
  const activeDetail =
    detailState.status === "ready" ? detailState.data : undefined;
  return (
    <>
      {content}
      {createOpen ? (
        <CreateLeadDialog
          sandbox={sandbox}
          owners={owners}
          onClose={() => setCreateOpen(false)}
          onCreated={completeCreate}
        />
      ) : null}
      {activeCommand && activeDetail ? (
        <LeadCommandDialog
          sandbox={sandbox}
          detail={activeDetail}
          command={activeCommand}
          onClose={() => setActiveCommand(undefined)}
          onCompleted={completeCommand}
          onRefresh={() => {
            setActiveCommand(undefined);
            refresh();
          }}
        />
      ) : null}
    </>
  );
}
