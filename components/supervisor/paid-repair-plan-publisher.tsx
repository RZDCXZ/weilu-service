"use client";

import {
  CheckCircle,
  CurrencyCny,
  LockKey,
  SpinnerGap,
  Warning,
} from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  normalizeApiError,
  type ApiError,
  type SandboxResponse,
} from "@/lib/demo-api";
import { formatShanghaiDateTime } from "@/lib/format-date";
import { publishPaidRepairPlan } from "@/lib/paid-repair-api";
import {
  readServiceRequest,
  serviceRequestCommandIdempotencyKey,
} from "@/lib/service-request-api";
import type {
  PaidRepairPlan,
  WarrantyClassificationDecision,
} from "@/src/server/sandbox/types";

function formatCny(amountFen: number) {
  return new Intl.NumberFormat("zh-CN", {
    style: "currency",
    currency: "CNY",
  }).format(amountFen / 100);
}

export function PaidRepairPlanPublisher({
  sandbox,
  requestId,
  decision,
}: {
  sandbox: SandboxResponse;
  requestId: string;
  decision: WarrantyClassificationDecision;
}) {
  const [currentPlan, setCurrentPlan] = useState<PaidRepairPlan | null>();
  const [repairScope, setRepairScope] = useState(
    "更换交流接触器并完成绝缘、保护接地和充电功能复测。",
  );
  const [sku, setSku] = useState("CT-AC-40A");
  const [partName, setPartName] = useState("交流接触器");
  const [unitPriceYuan, setUnitPriceYuan] = useState("860");
  const [laborMinutes, setLaborMinutes] = useState("120");
  const [quoteYuan, setQuoteYuan] = useState("1280");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<ApiError>();
  const [notice, setNotice] = useState<string>();
  const commandKeyRef = useRef<string | undefined>(undefined);
  const commandFingerprintRef = useRef<string | undefined>(undefined);

  useEffect(() => {
    let active = true;
    void readServiceRequest(requestId)
      .then((detail) => {
        if (active) setCurrentPlan(detail.paidRepair?.currentPlan ?? null);
      })
      .catch(() => active && setCurrentPlan(null));
    return () => {
      active = false;
    };
  }, [requestId, sandbox.identityRevision]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const unitPriceCnyFen = Math.round(Number(unitPriceYuan) * 100);
    const quotedPriceCnyFen = Math.round(Number(quoteYuan) * 100);
    const serviceLaborMinutes = Number(laborMinutes);
    if (
      repairScope.trim().length < 8 ||
      !sku.trim() ||
      !partName.trim() ||
      !Number.isSafeInteger(unitPriceCnyFen) ||
      unitPriceCnyFen < 1 ||
      !Number.isSafeInteger(quotedPriceCnyFen) ||
      quotedPriceCnyFen < 1 ||
      !Number.isSafeInteger(serviceLaborMinutes) ||
      serviceLaborMinutes < 1
    ) {
      setError({
        error: "paid_repair_plan_incomplete",
        message: "诊断、范围、备件、服务工时和人民币报价必须全部完整。",
      });
      return;
    }
    const payload = {
      originalDecisionId: decision.id,
      expectedOriginalDecisionVersion: decision.stateVersion,
      repairScope: repairScope.trim(),
      parts: [
        {
          sku: sku.trim(),
          name: partName.trim(),
          quantity: 1,
          unitPriceCnyFen,
        },
      ],
      serviceLaborMinutes,
      quotedPriceCnyFen,
    };
    setSubmitting(true);
    setError(undefined);
    setNotice(undefined);
    try {
      const result = await publishPaidRepairPlan(sandbox, requestId, {
        ...payload,
        idempotencyKey: serviceRequestCommandIdempotencyKey(
          commandKeyRef,
          commandFingerprintRef,
          payload,
        ),
      });
      setCurrentPlan(result.paidRepairPlan);
      setNotice(
        result.replayed
          ? "已返回原方案，没有重复创建版本。"
          : `方案 V${result.paidRepairPlan.version} 已冻结并发送周岚，72 小时内有效。`,
      );
      commandKeyRef.current = undefined;
      commandFingerprintRef.current = undefined;
    } catch (caught: unknown) {
      setError(
        normalizeApiError(
          caught,
          "paid_repair_plan_publish_failed",
          "付费维修方案暂时无法发布，请安全重试",
        ),
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="paid-repair-publisher">
      <header>
        <div>
          <span className="eyebrow">客户自费 · 完整后生成</span>
          <h3>付费维修方案</h3>
        </div>
        <CurrencyCny size={24} weight="duotone" aria-hidden />
      </header>
      <p>
        只发布完整方案；后续任何范围或金额变化都创建新版本，不覆盖已发给客户的内容。
      </p>
      {notice ? (
        <p className="paid-repair-publisher__notice" role="status">
          <CheckCircle weight="fill" aria-hidden /> {notice}
        </p>
      ) : null}
      {error ? (
        <p className="paid-repair-publisher__error" role="alert">
          <Warning weight="fill" aria-hidden /> {error.message}
        </p>
      ) : null}
      {currentPlan ? (
        <article className="paid-repair-publisher__current">
          <Badge
            tone={currentPlan.status === "authorized" ? "success" : "accent"}
          >
            当前 V{currentPlan.version}
          </Badge>
          <strong>{formatCny(currentPlan.quotedPrice.amountFen)}</strong>
          <small>
            截止 {formatShanghaiDateTime(currentPlan.expiresAt)} · 内容不可变
          </small>
        </article>
      ) : null}
      <form onSubmit={(event) => void submit(event)}>
        <label>
          维修范围
          <textarea
            value={repairScope}
            rows={3}
            onChange={(event) => setRepairScope(event.target.value)}
          />
        </label>
        <div className="paid-repair-publisher__grid">
          <label>
            备件 SKU
            <input
              value={sku}
              onChange={(event) => setSku(event.target.value)}
            />
          </label>
          <label>
            备件名称
            <input
              value={partName}
              onChange={(event) => setPartName(event.target.value)}
            />
          </label>
          <label>
            备件单价（元）
            <input
              inputMode="decimal"
              value={unitPriceYuan}
              onChange={(event) => setUnitPriceYuan(event.target.value)}
            />
          </label>
          <label>
            服务工时（分钟）
            <input
              inputMode="numeric"
              value={laborMinutes}
              onChange={(event) => setLaborMinutes(event.target.value)}
            />
          </label>
          <label>
            人民币总报价（元）
            <input
              inputMode="decimal"
              value={quoteYuan}
              onChange={(event) => setQuoteYuan(event.target.value)}
            />
          </label>
        </div>
        <p className="paid-repair-publisher__lock">
          <LockKey aria-hidden /> 发布后冻结 72 小时；这不是支付、发票或收款。
        </p>
        <Button type="submit" disabled={submitting}>
          {submitting ? (
            <SpinnerGap className="animate-spin" aria-hidden />
          ) : (
            <CurrencyCny aria-hidden />
          )}
          {currentPlan ? "发布新的不可变版本" : "发布 72 小时维修方案"}
        </Button>
      </form>
    </section>
  );
}
