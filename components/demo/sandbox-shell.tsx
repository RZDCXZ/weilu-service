"use client";

import {
  ArrowRight,
  Bell,
  CaretDown,
  CheckCircle,
  ClipboardText,
  FileText,
  Gauge,
  House,
  MagnifyingGlass,
  ShieldCheck,
  Siren,
  Users,
  Wrench,
} from "@phosphor-icons/react";
import Image, { type StaticImageData } from "next/image";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { ApiError, SandboxResponse } from "@/lib/demo-api";
import { cn } from "@/lib/utils";
import chenChuan from "@/product-ui/prototype/public/assets/avatars/chen-chuan.jpg";
import hePing from "@/product-ui/prototype/public/assets/avatars/he-ping.jpg";
import linXia from "@/product-ui/prototype/public/assets/avatars/lin-xia.jpg";
import luoNing from "@/product-ui/prototype/public/assets/avatars/luo-ning.jpg";
import xuZheng from "@/product-ui/prototype/public/assets/avatars/xu-zheng.jpg";
import zhouLan from "@/product-ui/prototype/public/assets/avatars/zhou-lan.jpg";

type ShellState =
  | { status: "loading" }
  | { status: "ready"; sandbox: SandboxResponse }
  | { status: "error"; error: ApiError };

const identityAssets: Record<string, StaticImageData> = {
  sales: linXia,
  dispatch: luoNing,
  engineer: chenChuan,
  warehouse: hePing,
  supervisor: xuZheng,
  customer_admin: zhouLan,
};

const salesNavigation = [
  ["销售工作台", Gauge],
  ["线索", ClipboardText],
  ["客户", Users],
  ["安装合同", FileText],
  ["服务合同", ShieldCheck],
  ["安装跟踪", Wrench],
] as const;

const customerNavigation = [
  ["概览", House],
  ["设备", Gauge],
  ["服务", Wrench],
  ["合同与验收", FileText],
  ["成员", Users],
] as const;

const factChain = [
  "线索",
  "勘察",
  "安装合同",
  "安装项目",
  "设备",
  "服务权益",
  "服务请求",
  "工单/访问",
  "备件",
  "客户验收",
];

function useRemaining(expiresAt?: string) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  return useMemo(() => {
    if (!expiresAt) return "--:--";
    const remaining = Math.max(0, new Date(expiresAt).getTime() - now);
    const hours = Math.floor(remaining / 3_600_000);
    const minutes = Math.floor((remaining % 3_600_000) / 60_000);
    return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
  }, [expiresAt, now]);
}

function FullHistoryEntry() {
  return (
    <div className="screen-content">
      <header className="page-header">
        <div className="page-header__main">
          <div className="page-header__meta">
            <span>WL-SAL03</span>
            <Badge tone="accent">P0</Badge>
            <Badge tone="success">已转化</Badge>
          </div>
          <span className="eyebrow">LEAD-20260210-007 · 林夏 / 销售</span>
          <h1>线索详情</h1>
          <p>跟进、阶段历史、负责人、重复提示与关联结果</p>
        </div>
        <Button>记录本次跟进</Button>
      </header>

      <div className="detail-grid">
        <section className="surface ledger-panel">
          <span className="eyebrow">不可删除的来源记录</span>
          <h2>青城云栖里民宿</h2>
          <dl className="detail-list">
            <div>
              <dt>来源</dt>
              <dd>合作伙伴转介</dd>
            </div>
            <div>
              <dt>首次联系</dt>
              <dd>约 210 天前</dd>
            </div>
            <div>
              <dt>负责人</dt>
              <dd>林夏</dd>
            </div>
            <div>
              <dt>下一步</dt>
              <dd>已完成转化</dd>
            </div>
            <div>
              <dt>关联客户</dt>
              <dd>青城云栖里民宿</dd>
            </div>
            <div>
              <dt>首个站点</dt>
              <dd>都江堰市青城山镇 · 合成地址</dd>
            </div>
          </dl>
          <div className="permission-note">
            <ShieldCheck size={18} weight="duotone" aria-hidden="true" />
            <span>
              <strong>相似项已核对</strong>
              <small>“青城云栖民宿”名称相似，但站点与联系人不一致。</small>
            </span>
          </div>
        </section>

        <section className="surface ledger-panel">
          <span className="eyebrow">阶段历史</span>
          <h2>跟进与转化</h2>
          <ol className="timeline">
            <li>
              <time>约 210 天前</time>
              <span>
                <strong>创建线索</strong>
                <small>合作伙伴转介，计划安装 4 台设备。</small>
                <em>林夏</em>
              </span>
            </li>
            <li>
              <time>约 204 天前</time>
              <span>
                <strong>完成现场需求沟通</strong>
                <small>确认经营客户、首个站点与必要联系人。</small>
                <em>林夏</em>
              </span>
            </li>
            <li className="is-current">
              <time>约 198 天前</time>
              <span>
                <strong>线索转化</strong>
                <small>创建客户、联系人和站点；原线索保留。</small>
                <em>林夏</em>
              </span>
            </li>
          </ol>
        </section>
      </div>

      <div className="fact-chain fact-chain--shell" aria-label="业务事实链">
        {factChain.map((fact, index) => (
          <div
            className={cn("fact-chain__step", index === 0 && "is-active")}
            key={fact}
          >
            <CheckCircle size={17} weight="duotone" aria-hidden="true" />
            <span>{fact}</span>
            {index < factChain.length - 1 ? (
              <ArrowRight
                className="fact-chain__arrow"
                size={12}
                aria-hidden="true"
              />
            ) : null}
          </div>
        ))}
      </div>
    </div>
  );
}

function QuickServiceEntry() {
  return (
    <div className="screen-content mobile-focus">
      <header className="page-header">
        <div className="page-header__main">
          <div className="page-header__meta">
            <span>WL-CUS04</span>
            <Badge tone="accent">P0</Badge>
            <Badge>草稿</Badge>
          </div>
          <span className="eyebrow">周岚 / 客户管理员 · 青城云栖里民宿</span>
          <h1>提交服务请求</h1>
          <p>从本人客户拥有的设备选择并报告观察到的故障症状</p>
        </div>
      </header>

      <div className="safety-banner">
        <Siren size={26} weight="fill" aria-hidden="true" />
        <div>
          <strong>发现焦味时请立即停止使用设备，并等待专业人员检查。</strong>
          <span>停用待检，不代表设备已远程断电。</span>
        </div>
      </div>

      <div className="detail-grid quick-entry-grid">
        <section className="surface ledger-panel">
          <span className="eyebrow">当前设备</span>
          <h2>青城云栖里民宿 · 第 3 台设备</h2>
          <dl className="detail-list">
            <div>
              <dt>设备序列号</dt>
              <dd>AC-CHG-3-101</dd>
            </div>
            <div>
              <dt>产品型号</dt>
              <dd>MC-AC7 交流充电设备</dd>
            </div>
            <div>
              <dt>安装位置</dt>
              <dd>民宿后院停车区</dd>
            </div>
            <div>
              <dt>服务权益</dt>
              <dd>优先服务 · 设备质保有效</dd>
            </div>
          </dl>
        </section>
        <section className="surface ledger-panel next-step-panel">
          <span className="eyebrow">导览入口</span>
          <h2>报告观察到的症状</h2>
          <p>
            客户只报告可观察现象；故障严重度和处理优先级由服务端规则与授权人员判断。
          </p>
          <Button>
            继续填写服务请求 <ArrowRight size={18} aria-hidden="true" />
          </Button>
        </section>
      </div>
    </div>
  );
}

function ShellError({ error }: { error: ApiError }) {
  return (
    <main className="expired-page">
      <div className="portfolio-banner portfolio-banner--compact">
        <strong>公开作品集 RC · 合成数据 · 非生产用途</strong>
      </div>
      <section>
        <ShieldCheck size={46} weight="duotone" aria-hidden="true" />
        <span className="eyebrow">演示沙箱不可用</span>
        <h1>当前代次不存在或已失效。</h1>
        <p>{error.message}。这里不会泄露旧对象是否曾经存在。</p>
        <Link className="button-link" href="/demo">
          创建新沙箱
        </Link>
      </section>
    </main>
  );
}

export function SandboxShell({
  expectedSandboxId,
}: {
  expectedSandboxId: string;
}) {
  const [state, setState] = useState<ShellState>({ status: "loading" });

  useEffect(() => {
    const controller = new AbortController();
    void fetch("/api/sandboxes/current", {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => {
        const payload = (await response.json()) as SandboxResponse | ApiError;
        if (!response.ok) throw payload;
        if ((payload as SandboxResponse).sandboxId !== expectedSandboxId) {
          throw {
            error: "sandbox_not_found",
            message: "演示沙箱不存在或已失效",
          } satisfies ApiError;
        }
        setState({ status: "ready", sandbox: payload as SandboxResponse });
      })
      .catch((error: ApiError | DOMException) => {
        if (error instanceof DOMException && error.name === "AbortError")
          return;
        setState({
          status: "error",
          error:
            "error" in error
              ? error
              : {
                  error: "sandbox_read_failed",
                  message: "暂时无法读取演示沙箱",
                },
        });
      });
    return () => controller.abort();
  }, [expectedSandboxId]);

  const remaining = useRemaining(
    state.status === "ready" ? state.sandbox.expiresAt : undefined,
  );

  if (state.status === "loading") {
    return (
      <main className="shell-loading" aria-live="polite">
        <ShieldCheck size={38} weight="duotone" aria-hidden="true" />
        <strong>正在读取真实演示沙箱</strong>
        <span>身份、导览入口与到期时间来自 PostgreSQL。</span>
      </main>
    );
  }
  if (state.status === "error") return <ShellError error={state.error} />;

  const { sandbox } = state;
  const identity = sandbox.currentIdentity;
  const avatar = identityAssets[identity.identityKey] ?? zhouLan;
  const navigation =
    sandbox.mode === "full" ? salesNavigation : customerNavigation;

  return (
    <main className="app-shell">
      <aside className="sidebar">
        <Link
          className="wordmark wordmark--app"
          href="/"
          aria-label="返回维履公开入口"
        >
          <span>维履</span>
          <small>Weilu Service</small>
        </Link>
        <nav className="sidebar__nav" aria-label={`${identity.role}一级导航`}>
          {navigation.map(([label, Icon], index) => (
            <button
              className={index === 1 ? "is-active" : undefined}
              type="button"
              key={label}
              aria-current={index === 1 ? "page" : undefined}
            >
              <Icon size={19} weight="duotone" aria-hidden="true" />
              {label}
            </button>
          ))}
        </nav>
        <div className="sidebar__footer">
          <button className="journey-shortcut" type="button">
            <ClipboardText size={20} weight="duotone" aria-hidden="true" />
            <span>
              <strong>主演示清单</strong>
              <small>
                {sandbox.mode === "full" ? "1 / 15 步" : "1 / 10 步"}
              </small>
            </span>
            <ArrowRight size={16} aria-hidden="true" />
          </button>
          <button className="identity-card" type="button">
            <Image
              className="avatar avatar--md"
              src={avatar}
              alt={`${identity.displayName}，${identity.role}`}
            />
            <span>
              <strong>{identity.displayName}</strong>
              <small>{identity.role}</small>
            </span>
            <CaretDown size={15} aria-hidden="true" />
          </button>
        </div>
      </aside>

      <div className="app-column">
        <header className="topbar">
          <button className="topbar__context" type="button">
            <span>青城云栖里民宿</span>
            <small>第 3 台设备 · SR-20260809-003</small>
          </button>
          <div className="topbar__mobile-brand">
            <strong>
              {identity.displayName} · {identity.role}
            </strong>
            <small>公开作品集 RC · 合成数据</small>
          </div>
          <div className="topbar__actions">
            <button className="topbar__portfolio" type="button">
              <ShieldCheck size={15} weight="duotone" aria-hidden="true" />
              公开作品集 RC · 合成数据 · {remaining}
            </button>
            <button
              className="search-trigger"
              type="button"
              aria-label="全局搜索"
            >
              <MagnifyingGlass size={18} aria-hidden="true" />
              <span>搜索客户、设备、请求或工单</span>
              <kbd>⌘ K</kbd>
            </button>
            <button className="icon-button" type="button" aria-label="通知中心">
              <Bell size={20} aria-hidden="true" />
              <span className="unread-dot" />
            </button>
            <button
              className="topbar__identity"
              type="button"
              aria-label={`切换当前身份：${identity.displayName}，${identity.role}`}
            >
              <Image className="avatar avatar--sm" src={avatar} alt="" />
              <span>
                <strong>{identity.displayName}</strong>
                <small>{identity.role}</small>
              </span>
              <CaretDown size={14} aria-hidden="true" />
            </button>
          </div>
        </header>

        <section className="app-main">
          {sandbox.mode === "full" ? (
            <FullHistoryEntry />
          ) : (
            <QuickServiceEntry />
          )}
        </section>

        <nav className="bottom-nav" aria-label="移动一级导航">
          {navigation.slice(0, 5).map(([label, Icon], index) => (
            <button
              className={index === 1 ? "is-active" : undefined}
              type="button"
              key={label}
            >
              <Icon size={20} weight="duotone" aria-hidden="true" />
              <span>{label}</span>
            </button>
          ))}
        </nav>
      </div>
    </main>
  );
}
