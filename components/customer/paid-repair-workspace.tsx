"use client";

import {
  ArrowLeft,
  CheckCircle,
  Clock,
  CurrencyCny,
  Info,
  LockKey,
  ShieldCheck,
  SpinnerGap,
  Warning,
  XCircle,
} from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";

import { SlaClockPair } from "@/components/sla/sla-clock-pair";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  raiseWarrantyClassificationDispute,
  warrantyClassificationLabels,
} from "@/lib/diagnosis-warranty-api";
import {
  normalizeApiError,
  type ApiError,
  type SandboxResponse,
} from "@/lib/demo-api";
import { formatShanghaiDateTime } from "@/lib/format-date";
import { decidePaidRepairPlan } from "@/lib/paid-repair-api";
import {
  readServiceRequest,
  readServiceRequestWorkspace,
  serviceRequestCommandIdempotencyKey,
} from "@/lib/service-request-api";
import type {
  PaidRepairPlan,
  ServiceRequestDetail,
} from "@/src/server/sandbox/types";

function formatCny(amountFen: number) {
  return new Intl.NumberFormat("zh-CN", {
    style: "currency",
    currency: "CNY",
    minimumFractionDigits: 2,
  }).format(amountFen / 100);
}

function findPaidRepairDetail(requests: ServiceRequestDetail[]) {
  return (
    requests.find((request) => request.paidRepair?.currentPlan) ??
    requests.find(
      (request) =>
        request.warrantyClassification?.decision?.classification ===
        "customer_paid",
    ) ??
    null
  );
}

function statusLabel(status: PaidRepairPlan["status"]) {
  if (status === "authorized") return "已授权继续维修";
  if (status === "declined") return "客户未授权维修";
  if (status === "expired") return "72 小时已过期";
  if (status === "warranty_review_pending") return "等待独立质保复核";
  if (status === "warranty_review_changed_responsibility")
    return "费用责任已由复核改变";
  return "72 小时内等待决定";
}

function statusTone(status: PaidRepairPlan["status"]) {
  if (status === "authorized") return "success" as const;
  if (status === "declined" || status === "expired") return "danger" as const;
  return "accent" as const;
}

export function CustomerPaidRepairWorkspace({
  sandbox,
  onNavigate,
  onOpenRoleSwitcher,
}: {
  sandbox: SandboxResponse;
  onNavigate?(screen: string): void;
  onOpenRoleSwitcher(): void;
}) {
  const [detail, setDetail] = useState<ServiceRequestDetail | null>();
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<ApiError>();
  const [notice, setNotice] = useState<string>();
  const [showDecline, setShowDecline] = useState(false);
  const [showDispute, setShowDispute] = useState(false);
  const [now] = useState(() => Date.now());
  const [disputeReason, setDisputeReason] = useState(
    "请独立复核当前故障原因与设备侧保护责任。",
  );
  const [disputeEvidence, setDisputeEvidence] = useState(
    "补充配电柜巡检记录与同回路设备运行照片。",
  );
  const commandKeyRef = useRef<string | undefined>(undefined);
  const commandFingerprintRef = useRef<string | undefined>(undefined);
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => active && setLoading(true));
    void readServiceRequestWorkspace()
      .then((workspace) => {
        const ids = Array.from(
          new Set(
            workspace.devices.flatMap((device) =>
              [device.activeRequest?.id, device.latestRequest?.id].filter(
                (id): id is string => Boolean(id),
              ),
            ),
          ),
        );
        return Promise.all(ids.map(readServiceRequest));
      })
      .then((details) => {
        if (!active) return;
        setDetail(findPaidRepairDetail(details));
        setError(undefined);
      })
      .catch((caught: unknown) => {
        if (!active) return;
        setError(
          normalizeApiError(
            caught,
            "paid_repair_plan_read_failed",
            "暂时无法读取付费维修方案",
          ),
        );
      })
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [sandbox.identityRevision, sandbox.sandboxId]);

  const plan = detail?.paidRepair?.currentPlan ?? null;
  const isOperator =
    sandbox.currentIdentity.identityKey === "customer_operator";
  const canDecide = Boolean(
    plan &&
    detail?.paidRepair?.authorizationAllowed &&
    !isOperator &&
    plan.status === "awaiting_customer_decision",
  );
  const originalDecision = detail?.warrantyClassification?.decision ?? null;
  const dispute = detail?.warrantyClassification?.dispute ?? null;
  const latestReview = detail?.warrantyClassification?.reviews.at(-1) ?? null;
  const disputeDeadline = originalDecision
    ? new Date(new Date(originalDecision.decidedAt).getTime() + 7 * 86_400_000)
    : null;
  const disputeAllowed = Boolean(
    !isOperator &&
    originalDecision?.classification === "customer_paid" &&
    !dispute &&
    disputeDeadline &&
    now <= disputeDeadline.getTime(),
  );

  async function decide(decision: "authorize" | "decline") {
    if (!detail || !plan || !canDecide) return;
    const payload = {
      requestId: detail.request.id,
      planId: plan.id,
      expectedPlanVersion: plan.version,
      decision,
    };
    setSubmitting(true);
    setError(undefined);
    setNotice(undefined);
    try {
      const result = await decidePaidRepairPlan(
        sandbox,
        detail.request.id,
        plan.id,
        {
          idempotencyKey: serviceRequestCommandIdempotencyKey(
            commandKeyRef,
            commandFingerprintRef,
            payload,
          ),
          expectedPlanVersion: plan.version,
          decision,
        },
      );
      setDetail(result);
      setShowDecline(false);
      setNotice(
        result.replayed
          ? "已返回原决定，没有重复写入。"
          : decision === "authorize"
            ? "已授权当前方案；恢复 SLA 已继续，服务团队可以进入维修。"
            : "已拒绝当前方案；已形成客户未授权维修结果，设备没有恢复。",
      );
      commandKeyRef.current = undefined;
      commandFingerprintRef.current = undefined;
      requestAnimationFrame(() => headingRef.current?.focus());
    } catch (caught: unknown) {
      setError(
        normalizeApiError(
          caught,
          "paid_repair_plan_decision_failed",
          "维修授权暂时无法记录，请安全重试",
        ),
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function submitDispute() {
    if (!detail || !originalDecision || !disputeAllowed) return;
    if (disputeReason.trim().length < 8 || disputeEvidence.trim().length < 8) {
      setError({
        error: "warranty_dispute_incomplete",
        message: "请分别填写至少 8 个字的争议理由和补充证据。",
      });
      return;
    }
    const payload = {
      originalDecisionId: originalDecision.id,
      expectedOriginalDecisionVersion: originalDecision.stateVersion,
      reason: disputeReason.trim(),
      evidence: disputeEvidence.trim(),
    };
    setSubmitting(true);
    setError(undefined);
    try {
      const result = await raiseWarrantyClassificationDispute(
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
      setDetail(result);
      setShowDispute(false);
      setNotice(
        result.replayed
          ? "已返回原质保争议记录。"
          : "质保争议已提交顾言独立复核；原判定保持不变，复核等待不暂停 SLA。",
      );
      commandKeyRef.current = undefined;
      commandFingerprintRef.current = undefined;
    } catch (caught: unknown) {
      setError(
        normalizeApiError(
          caught,
          "warranty_classification_dispute_failed",
          "质保争议暂时无法提交，请安全重试",
        ),
      );
    } finally {
      setSubmitting(false);
    }
  }

  if (loading && !detail) {
    return (
      <section className="paid-repair-workspace" role="status">
        <SpinnerGap className="animate-spin" aria-hidden />
        正在读取付费维修方案…
      </section>
    );
  }

  if (!detail) {
    return (
      <section className="paid-repair-workspace">
        <header className="paid-repair-header">
          <div>
            <span className="eyebrow">WL-CUS09 · 维修授权</span>
            <h1>付费维修方案</h1>
            <p>诊断、范围、备件、服务工时和人民币报价完整后才会发布。</p>
          </div>
          <Badge tone="neutral">暂无已发布方案</Badge>
        </header>
        {error ? <p role="alert">{error.message}</p> : null}
        <section className="paid-repair-empty">
          <Clock size={34} weight="duotone" aria-hidden />
          <strong>暂无需要决定的维修方案</strong>
          <p>半成品方案不会发送给客户；请等待服务团队完成资料。</p>
        </section>
      </section>
    );
  }

  if (!plan) {
    return (
      <section className="paid-repair-workspace">
        <header className="paid-repair-header">
          <div>
            <span className="eyebrow">
              WL-CUS09 · {detail.request.reference} · 质保争议
            </span>
            <h1>付费维修资料尚未发布</h1>
            <p>
              方案资料不完整时不会向客户发送半成品；七日质保争议窗口仍按原自费判定计算。
            </p>
          </div>
          <Badge tone="accent">等待完整方案</Badge>
        </header>
        {error ? (
          <p className="paid-repair-message is-error" role="alert">
            <Warning size={19} weight="fill" aria-hidden /> {error.message}
          </p>
        ) : null}
        <section className="paid-repair-dispute">
          <span className="eyebrow">质保争议 · 独立复核</span>
          <h2>原客户自费判定保留，不必等待维修方案发布</h2>
          <p>
            原判定：{originalDecision?.decidedBy.displayName ?? "—"} ·{" "}
            {originalDecision
              ? formatShanghaiDateTime(originalDecision.decidedAt)
              : "—"}
            ；争议截止{" "}
            {disputeDeadline
              ? formatShanghaiDateTime(disputeDeadline.toISOString())
              : "—"}
            。
          </p>
          {dispute ? (
            <div className="paid-repair-dispute-history">
              <Badge tone="accent">
                {latestReview ? "独立复核已完成" : "已提交顾言复核"}
              </Badge>
              <p>{dispute.reason}</p>
              <small>补充证据：{dispute.evidence}</small>
              {latestReview ? (
                <p>
                  当前费用责任：
                  {warrantyClassificationLabels[latestReview.classification]}
                  ；顾言的新记录不覆盖原判定。
                </p>
              ) : null}
            </div>
          ) : disputeAllowed && !showDispute ? (
            <Button variant="secondary" onClick={() => setShowDispute(true)}>
              提出质保争议
            </Button>
          ) : showDispute ? (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void submitDispute();
              }}
            >
              <label>
                争议理由
                <textarea
                  rows={3}
                  value={disputeReason}
                  onChange={(event) => setDisputeReason(event.target.value)}
                />
              </label>
              <label>
                补充证据
                <textarea
                  rows={3}
                  value={disputeEvidence}
                  onChange={(event) => setDisputeEvidence(event.target.value)}
                />
              </label>
              <div className="paid-repair-actions">
                <Button type="submit" disabled={submitting}>
                  提交顾言独立复核
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={submitting}
                  onClick={() => setShowDispute(false)}
                >
                  取消
                </Button>
              </div>
            </form>
          ) : (
            <small>当前身份无权提出争议，或七日争议窗口已结束。</small>
          )}
        </section>
      </section>
    );
  }

  const totalParts = plan.parts.reduce(
    (sum, part) => sum + part.quantity * part.unitPriceCnyFen,
    0,
  );

  return (
    <section className="paid-repair-workspace">
      <header className="paid-repair-header">
        <div>
          <span className="eyebrow">
            WL-CUS09 · {detail.request.reference} · 演示业务确认
          </span>
          <h1 ref={headingRef} tabIndex={-1}>
            付费维修方案 V{plan.version}
          </h1>
          <p>这是维修授权与人民币报价，不是支付、收款或发票页面。</p>
        </div>
        <Badge tone={statusTone(plan.status)}>{statusLabel(plan.status)}</Badge>
      </header>

      {notice ? (
        <p className="paid-repair-message is-success" role="status">
          <CheckCircle size={19} weight="fill" aria-hidden /> {notice}
        </p>
      ) : null}
      {error ? (
        <p className="paid-repair-message is-error" role="alert">
          <Warning size={19} weight="fill" aria-hidden /> {error.message}
        </p>
      ) : null}

      <aside className="paid-repair-boundary">
        <CurrencyCny size={26} weight="duotone" aria-hidden />
        <div>
          <strong>人民币报价 {formatCny(plan.quotedPrice.amountFen)}</strong>
          <p>
            截止 {formatShanghaiDateTime(plan.expiresAt)}
            ；页面不提供支付、发票或收款入口。
          </p>
        </div>
      </aside>

      {isOperator ? (
        <section className="paid-repair-permission" role="note">
          <ShieldCheck size={24} weight="duotone" aria-hidden />
          <div>
            <strong>客户操作员仅可查看</strong>
            <p>
              唐唯可以核对范围和报价，但只有客户管理员周岚可以授权或拒绝维修。
            </p>
          </div>
          <Button variant="secondary" onClick={onOpenRoleSwitcher}>
            切换到周岚
          </Button>
        </section>
      ) : null}

      <div className="paid-repair-layout">
        <main>
          <section className="paid-repair-card">
            <span className="eyebrow">1 · 确认对象</span>
            <h2>当前不可变方案</h2>
            <dl className="paid-repair-facts">
              <div>
                <dt>设备</dt>
                <dd>
                  {detail.device.productModel} · {detail.device.serialNumber}
                </dd>
              </div>
              <div>
                <dt>版本</dt>
                <dd>V{plan.version} · 发布后内容冻结</dd>
              </div>
              <div>
                <dt>发布</dt>
                <dd>{formatShanghaiDateTime(plan.publishedAt)}</dd>
              </div>
              <div>
                <dt>72 小时截止</dt>
                <dd>{formatShanghaiDateTime(plan.expiresAt)}</dd>
              </div>
            </dl>
          </section>

          <section className="paid-repair-card">
            <span className="eyebrow">2 · 当前事实</span>
            <h2>诊断与维修范围</h2>
            <p>
              <strong>诊断：</strong>
              {detail.diagnosis?.diagnosisSummary}
            </p>
            <p>
              <strong>维修范围：</strong>
              {plan.repairScope}
            </p>
            <p className="paid-repair-lock">
              <LockKey size={16} aria-hidden />{" "}
              诊断、原质保判定和本方案均以不可变记录引用。
            </p>
          </section>

          <section className="paid-repair-card">
            <span className="eyebrow">3 · 人民币报价</span>
            <h2>{formatCny(plan.quotedPrice.amountFen)}</h2>
            <div
              className="paid-repair-parts"
              role="table"
              aria-label="备件报价"
            >
              {plan.parts.map((part) => (
                <div role="row" key={`${part.sku}-${part.name}`}>
                  <span role="cell">
                    <strong>{part.name}</strong>
                    <small>{part.sku}</small>
                  </span>
                  <span role="cell">× {part.quantity}</span>
                  <span role="cell">
                    {formatCny(part.unitPriceCnyFen * part.quantity)}
                  </span>
                </div>
              ))}
            </div>
            <dl className="paid-repair-facts">
              <div>
                <dt>备件小计</dt>
                <dd>{formatCny(totalParts)}</dd>
              </div>
              <div>
                <dt>服务工时</dt>
                <dd>{plan.serviceLaborMinutes} 分钟</dd>
              </div>
              <div>
                <dt>方案总额</dt>
                <dd>{formatCny(plan.quotedPrice.amountFen)} · CNY</dd>
              </div>
            </dl>
          </section>

          <section className="paid-repair-card">
            <span className="eyebrow">4 · 业务后果</span>
            <ul className="paid-repair-consequences">
              <li>
                <CheckCircle aria-hidden />
                <span>
                  <strong>授权</strong>恢复 SLA
                  继续计时，并允许服务团队进入维修。
                </span>
              </li>
              <li>
                <XCircle aria-hidden />
                <span>
                  <strong>拒绝或过期</strong>
                  形成客户未授权维修，不表示设备已经恢复。
                </span>
              </li>
              <li>
                <Info aria-hidden />
                <span>
                  <strong>不发生</strong>支付、收款、开票或电子签名。
                </span>
              </li>
            </ul>
          </section>

          {canDecide ? (
            <section className="paid-repair-decision">
              <span className="eyebrow">5 · 记录决定</span>
              <h2>请由客户管理员明确决定</h2>
              {!showDecline ? (
                <div className="paid-repair-actions">
                  <Button
                    size="lg"
                    disabled={submitting}
                    onClick={() => void decide("authorize")}
                  >
                    {submitting ? (
                      <SpinnerGap className="animate-spin" aria-hidden />
                    ) : (
                      <CheckCircle aria-hidden />
                    )}
                    授权当前维修方案
                  </Button>
                  <Button
                    size="lg"
                    variant="secondary"
                    disabled={submitting}
                    onClick={() => setShowDecline(true)}
                  >
                    拒绝当前维修方案
                  </Button>
                </div>
              ) : (
                <div className="paid-repair-decline-confirmation" role="alert">
                  <Warning size={23} weight="fill" aria-hidden />
                  <p>
                    拒绝会结束方案等待并形成“客户未授权维修”；设备不会显示为已恢复。
                  </p>
                  <div className="paid-repair-actions">
                    <Button
                      variant="danger"
                      disabled={submitting}
                      onClick={() => void decide("decline")}
                    >
                      确认拒绝方案
                    </Button>
                    <Button
                      variant="secondary"
                      disabled={submitting}
                      onClick={() => setShowDecline(false)}
                    >
                      返回
                    </Button>
                  </div>
                </div>
              )}
            </section>
          ) : (
            <section className="paid-repair-decision is-closed" role="status">
              <span className="eyebrow">5 · 当前效力</span>
              <h2>{statusLabel(plan.status)}</h2>
              <p>
                {plan.status === "authorized"
                  ? "当前确切版本已获授权，可以继续维修；这仍不表示设备已恢复。"
                  : plan.status === "awaiting_customer_decision"
                    ? "等待客户管理员周岚决定；客户操作员只读，不会产生授权或拒绝结果。"
                    : plan.status === "warranty_review_pending"
                      ? "顾言将独立复核；原判定保留，复核等待时间不暂停 SLA。"
                      : plan.status === "warranty_review_changed_responsibility"
                        ? `当前费用责任为${warrantyClassificationLabels[detail.paidRepair!.currentFeeResponsibility!]}；原客户自费判定和方案历史均保留。`
                        : "当前履约结果为客户未授权维修，设备没有恢复。"}
              </p>
            </section>
          )}

          {originalDecision?.classification === "customer_paid" ? (
            <section className="paid-repair-dispute">
              <span className="eyebrow">质保争议 · 独立复核</span>
              <h2>原客户自费判定保留，不由许峥自行复核</h2>
              <p>
                原判定：{originalDecision.decidedBy.displayName} ·{" "}
                {formatShanghaiDateTime(originalDecision.decidedAt)}；争议截止{" "}
                {disputeDeadline
                  ? formatShanghaiDateTime(disputeDeadline.toISOString())
                  : "—"}
                。
              </p>
              {dispute ? (
                <div className="paid-repair-dispute-history">
                  <Badge tone="accent">
                    {latestReview ? "独立复核已完成" : "已提交顾言复核"}
                  </Badge>
                  <p>{dispute.reason}</p>
                  <small>补充证据：{dispute.evidence}</small>
                  {latestReview ? (
                    <p>
                      当前费用责任：
                      {
                        warrantyClassificationLabels[
                          latestReview.classification
                        ]
                      }
                      ；顾言的新记录不覆盖原判定。
                    </p>
                  ) : null}
                </div>
              ) : disputeAllowed && !showDispute ? (
                <Button
                  variant="secondary"
                  onClick={() => setShowDispute(true)}
                >
                  提出质保争议
                </Button>
              ) : showDispute ? (
                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    void submitDispute();
                  }}
                >
                  <label>
                    争议理由
                    <textarea
                      rows={3}
                      value={disputeReason}
                      onChange={(event) => setDisputeReason(event.target.value)}
                    />
                  </label>
                  <label>
                    补充证据
                    <textarea
                      rows={3}
                      value={disputeEvidence}
                      onChange={(event) =>
                        setDisputeEvidence(event.target.value)
                      }
                    />
                  </label>
                  <div className="paid-repair-actions">
                    <Button type="submit" disabled={submitting}>
                      提交顾言独立复核
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={submitting}
                      onClick={() => setShowDispute(false)}
                    >
                      取消
                    </Button>
                  </div>
                </form>
              ) : (
                <small>当前身份无权提出争议，或七日争议窗口已结束。</small>
              )}
            </section>
          ) : null}
        </main>

        <aside className="paid-repair-side">
          <SlaClockPair
            sla={detail.sla}
            eyebrow={`双 SLA 时钟 · 第 ${detail.sla.cycleNumber} 周期`}
          />
          <section>
            <span className="eyebrow">方案与 SLA 区间</span>
            <strong>
              {plan.slaPause?.status === "approved"
                ? "等待客户决定，恢复 SLA 已暂停"
                : "方案等待已结束，恢复 SLA 继续"}
            </strong>
            <p>内部复核、库存、服务商审批或质保复核等待都不会暂停恢复 SLA。</p>
          </section>
          {onNavigate ? (
            <Button variant="secondary" onClick={() => onNavigate("WL-CUS05")}>
              <ArrowLeft aria-hidden /> 返回服务请求
            </Button>
          ) : null}
        </aside>
      </div>
    </section>
  );
}
