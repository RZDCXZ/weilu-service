import { useEffect, useMemo, useRef, useState } from "react";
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

import { Button, PageHeader, PriorityBadge } from "./components.jsx";

const contract = {
  reference: "ICV-20260218-003",
  customer: "青城云栖里民宿",
  site: "青城云栖里民宿停车区",
  deadline: "2026-08-16 20:00",
  survey: "SV-CONTRACT-003 · V1",
  items: [
    { type: "product", model: "MC-AC7", description: "7kW 壁挂式交流充电设备", quantity: 4, unitPrice: 6000 },
    { type: "installation", model: "", description: "标准安装服务", quantity: 4, unitPrice: 1500 },
    { type: "extra", model: "", description: "停车区防撞与线路额外施工", quantity: 1, unitPrice: 2800 },
  ],
  history: [
    { version: 3, status: "sent", amount: 32800, detail: "当前冻结版本 · 2026-08-09 20:00 发送" },
    { version: 2, status: "rejected", amount: 31600, detail: "客户管理员已拒绝 · 旧版本保留" },
    { version: 1, status: "withdrawn", amount: 30600, detail: "销售已撤回 · 旧版本保留" },
  ],
};

const statusCopy = {
  sent: ["已发送 · 冻结中", "accent"],
  rejected: ["客户已拒绝", "neutral"],
  withdrawn: ["已撤回", "neutral"],
  draft: ["草稿", "neutral"],
};

function formatMoney(value) {
  return new Intl.NumberFormat("zh-CN", {
    style: "currency",
    currency: "CNY",
    maximumFractionDigits: 0,
  }).format(value);
}

function StatusBadge({ status }) {
  const [label, tone] = statusCopy[status];
  return <PriorityBadge tone={tone}>{label}</PriorityBadge>;
}

function DecisionDialog({ mode, onClose, onSubmit }) {
  const dialogRef = useRef(null);
  const previousFocusRef = useRef(null);
  const [acknowledged, setAcknowledged] = useState(false);

  useEffect(() => {
    previousFocusRef.current = document.activeElement;
    const frame = window.requestAnimationFrame(() => dialogRef.current?.querySelector("input")?.focus());
    const onKeyDown = (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = [...(dialogRef.current?.querySelectorAll("button:not(:disabled), input:not(:disabled)") ?? [])];
      const first = focusable[0];
      const last = focusable.at(-1);
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("keydown", onKeyDown);
      previousFocusRef.current?.focus?.();
    };
  }, [onClose]);

  return <div className="contract-dialog-overlay" role="presentation">
    <section ref={dialogRef} className="contract-dialog" role="dialog" aria-modal="true" aria-labelledby="contract-dialog-title" aria-describedby="contract-dialog-effect">
      <header><div><span className="eyebrow">WL-CUS11 · 当前有效版本</span><h2 id="contract-dialog-title">{mode === "confirm" ? "确认" : "拒绝"}安装合同 V3</h2></div><button type="button" aria-label="关闭合同决定对话框" onClick={onClose}><X size={20} /></button></header>
      <div className="contract-dialog__amount"><span>人民币总额</span><strong>{formatMoney(32800)}</strong><small>冻结内容 · 截止 {contract.deadline}</small></div>
      <div id="contract-dialog-effect" className="contract-boundary"><ShieldCheck size={22} weight="duotone" /><span><strong>这是演示业务确认，不是电子签名。</strong><small>{mode === "confirm" ? "确认后合同立即生效并只创建一个安装项目。" : "拒绝后当前版本立即失效，销售只能创建新版本。"} 本演示不会产生付款、发票、税务或第三方签署回执。</small></span></div>
      <label className="contract-dialog__ack"><input type="checkbox" checked={acknowledged} onChange={(event) => setAcknowledged(event.target.checked)} /><span>我已核对当前冻结版本、人民币总额和上述业务后果</span></label>
      <div className="contract-dialog__actions"><Button variant="secondary" onClick={onClose}>返回核对</Button><Button disabled={!acknowledged} onClick={() => onSubmit(mode)}>{mode === "confirm" ? "确认并创建安装项目" : "拒绝当前版本"}</Button></div>
    </section>
  </div>;
}

function ContractFacts({ customer = false }) {
  return <div className="contract-proto-layout">
    <main className="contract-proto-main">
      <section className="surface contract-proto-summary">
        <header><div><span className="eyebrow">当前冻结内容</span><h2>安装合同 V3</h2></div><LockKey size={25} weight="duotone" /></header>
        <div className="contract-proto-deadline"><span><Clock size={18} /><small>客户决定截止</small><strong>{contract.deadline}</strong></span><span><FileText size={18} /><small>当前决定</small><strong>等待客户管理员决定</strong></span></div>
        <div className="contract-proto-lines">{contract.items.map((item) => <div key={item.description}><span><strong>{item.description}</strong><small>{item.model ? `${item.model} · ` : ""}{item.quantity} × {formatMoney(item.unitPrice)}</small></span><b>{formatMoney(item.quantity * item.unitPrice)}</b></div>)}</div>
        <div className="contract-proto-total"><span>人民币合同总额<small>设备、安装服务与额外施工合计</small></span><strong>{formatMoney(32800)}</strong></div>
      </section>
      <section className="surface contract-proto-survey"><div><span className="eyebrow">确切勘察引用</span><h2>{contract.survey} · 可安装</h2></div><PriorityBadge tone="success">已提交 · 不可修改</PriorityBadge><p>工程师结论为可安装，供安装合同引用。</p><small>固定引用确切版本，不随之后的勘察变化。</small></section>
      {!customer ? <section className="surface contract-proto-history"><span className="eyebrow">历史版本</span><h2>旧版本并列保留</h2>{contract.history.map((item) => <button className={item.version === 3 ? "is-current" : ""} type="button" key={item.version}><span><strong>V{item.version}</strong><StatusBadge status={item.status} /></span><span><b>{formatMoney(item.amount)}</b><small>{item.detail}</small></span></button>)}</section> : null}
    </main>
    <aside className="contract-proto-side"><section className="surface"><span className="eyebrow">业务后果</span><h2>等待客户管理员决定</h2><p>确认会原子激活合同并创建一个客户/站点安装项目；拒绝、撤回或过期都不会创建项目。</p></section><section className="surface"><span className="eyebrow">版本时间线</span><ol><li><time>2026-08-09 20:00</time><strong>安装合同 V3 已冻结发送，七个自然日内有效。</strong></li><li><time>2026-08-01 20:00</time><strong>客户管理员拒绝安装合同 V2。</strong></li><li><time>2026-02-17 20:00</time><strong>销售撤回安装合同 V1。</strong></li></ol></section></aside>
  </div>;
}

function ContractList({ screen, actions }) {
  return <div className="screen-content contract-prototype"><PageHeader screen={screen} eyebrow="林夏 / 销售 · 方案、报价与版本期限" status={{ label: "1 个待决定", tone: "accent" }} actions={<Button onClick={() => actions.navigate("WL-SAL09")}>打开当前冻结版本</Button>} />
    <div className="contract-proto-metrics"><div><span>全部合同</span><strong>1</strong><small>当前身份范围</small></div><div><span>待客户决定</span><strong>1</strong><small>按期限优先</small></div><div><span>人民币金额</span><strong>{formatMoney(32800)}</strong><small>当前冻结版本</small></div><div><span>最近截止</span><strong>{contract.deadline}</strong><small>七个自然日</small></div></div>
    <section className="surface contract-proto-table"><header><div><span className="eyebrow">当前责任</span><h2>先处理最接近截止的冻结版本</h2></div><label>状态筛选<select defaultValue="all"><option value="all">全部状态</option><option value="sent">待客户决定</option></select></label></header><div className="contract-proto-record"><span><strong>{contract.customer}</strong><small>{contract.site} · {contract.reference}</small></span><span><strong>V3</strong><StatusBadge status="sent" /></span><span><strong>{formatMoney(32800)}</strong><small>3 个合同条目</small></span><span><strong>{contract.deadline}</strong><small>等待客户管理员决定</small></span><button type="button" onClick={() => actions.navigate("WL-SAL09")}>打开 <ArrowRight size={16} /></button></div></section>
  </div>;
}

function ContractEditor({ screen, actions }) {
  const [items, setItems] = useState(contract.items);
  const [saved, setSaved] = useState("");
  const total = useMemo(() => items.reduce((sum, item) => sum + item.quantity * item.unitPrice, 0), [items]);
  const update = (index, patch) => setItems((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, ...patch } : item));
  return <div className="screen-content contract-prototype"><button className="contract-proto-back" type="button" onClick={() => actions.navigate("WL-SAL09")}><ArrowLeft size={16} /> 返回合同版本详情</button><PageHeader screen={screen} eyebrow={`${contract.customer} · ${contract.site}`} status={{ label: "V4 · 草稿", tone: "neutral" }} />
    <div className="contract-proto-editor"><main className="surface"><section className="contract-proto-survey"><div><span className="eyebrow">确切勘察引用</span><h2>{contract.survey} · 可安装</h2></div><PriorityBadge tone="success">不可修改证据</PriorityBadge></section><div className="contract-proto-editor-heading"><div><span className="eyebrow">人民币合同条目</span><h2>设备、安装与额外施工</h2></div><button type="button" onClick={() => setItems((current) => [...current, { type: "extra", model: "", description: "新增额外施工项", quantity: 1, unitPrice: 0 }])}><Plus size={16} /> 增加施工项</button></div><div className="contract-proto-fields">{items.map((item, index) => <fieldset key={`${item.type}-${index}`}><legend>{item.type === "product" ? "设备型号" : item.type === "installation" ? "安装服务" : "额外施工"}</legend>{item.type === "product" ? <label><span>产品型号</span><input value={item.model} onChange={(event) => update(index, { model: event.target.value })} /></label> : null}<label><span>条目说明</span><input value={item.description} onChange={(event) => update(index, { description: event.target.value })} /></label><label><span>数量</span><input type="number" min="1" value={item.quantity} onChange={(event) => update(index, { quantity: Math.max(1, Number(event.target.value)) })} /></label><label><span>人民币单价（元）</span><input type="number" min="0" value={item.unitPrice} onChange={(event) => update(index, { unitPrice: Math.max(0, Number(event.target.value)) })} /></label><output>{formatMoney(item.quantity * item.unitPrice)}</output></fieldset>)}</div></main><aside className="surface"><span className="eyebrow">当前草稿总额</span><strong>{formatMoney(total)}</strong><small>人民币 · 含 {items.length} 个条目</small><div className="contract-proto-warning"><Warning size={18} /><span>发送后冻结七个自然日；金额、型号、数量或范围不能原地覆盖。</span></div>{saved ? <div className="contract-proto-success"><CheckCircle size={18} />{saved}</div> : null}<Button variant="secondary" onClick={() => setSaved(`V4 草稿已保存，总额 ${formatMoney(total)}。`)}>保存草稿</Button><Button icon={LockKey} onClick={() => { actions.showToast("V4 已冻结发送七个自然日；相同命令重试返回原结果。"); actions.navigate("WL-SAL09"); }}>发送冻结版本</Button></aside></div>
  </div>;
}

function ContractDetail({ screen, role, actions, customer }) {
  const [decision, setDecision] = useState(null);
  const canDecide = role === "customerAdmin";
  return <div className={`screen-content contract-prototype ${customer ? "contract-prototype--customer" : ""}`}>{!customer ? <button className="contract-proto-back" type="button" onClick={() => actions.navigate("WL-SAL07")}><ArrowLeft size={16} /> 返回安装合同列表</button> : null}<PageHeader screen={screen} eyebrow={`${contract.customer} · ${contract.site}`} status={{ label: "V3 · 已发送冻结", tone: "accent" }} actions={!customer ? <Button variant="secondary" onClick={() => actions.openCommand({ title: "撤回安装合同 V3", object: `${contract.reference} V3`, effects: ["客户将不能再确认 V3", "V3 仍保留为历史", "之后需创建新版本"] })}>撤回当前版本</Button> : null} />
    {customer ? <div className="contract-boundary"><ShieldCheck size={22} weight="duotone" /><span><strong>演示业务确认 · 非电子签名</strong><small>本页没有付款、发票、税务、数字证书或第三方签署回执。</small></span></div> : null}<ContractFacts customer={customer} />
    {customer ? <div className="contract-proto-mobile-actions"><div><small>当前冻结总额</small><strong>{formatMoney(32800)}</strong></div>{canDecide ? <><Button variant="secondary" onClick={() => setDecision("reject")}>拒绝</Button><Button onClick={() => setDecision("confirm")}>确认合同</Button></> : <span>客户操作员只读；请由客户管理员决定</span>}</div> : null}
    {decision ? <DecisionDialog mode={decision} onClose={() => setDecision(null)} onSubmit={(mode) => { setDecision(null); actions.showToast(mode === "confirm" ? "合同已生效，并原子创建唯一安装项目。" : "V3 已拒绝；销售可创建新版本。"); }} /> : null}
  </div>;
}

export function InstallationContractPrototype({ screen, role, actions }) {
  if (screen.id === "WL-SAL07") return <ContractList screen={screen} actions={actions} />;
  if (screen.id === "WL-SAL08") return <ContractEditor screen={screen} actions={actions} />;
  if (screen.id === "WL-CUS11") return <ContractDetail screen={screen} role={role} actions={actions} customer />;
  return <ContractDetail screen={screen} role={role} actions={actions} customer={false} />;
}
