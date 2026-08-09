import {
  ArrowRight,
  CheckCircle,
  ClockCountdown,
  FileLock,
  Fingerprint,
  LinkSimple,
  ShieldCheck,
  Siren,
  Warehouse,
} from "@phosphor-icons/react/dist/ssr";
import Image, { type StaticImageData } from "next/image";
import Link from "next/link";

import { PortfolioBanner } from "@/components/shared/portfolio-banner";
import { Wordmark } from "@/components/shared/wordmark";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import chenChuan from "@/product-ui/prototype/public/assets/avatars/chen-chuan.jpg";
import hePing from "@/product-ui/prototype/public/assets/avatars/he-ping.jpg";
import linXia from "@/product-ui/prototype/public/assets/avatars/lin-xia.jpg";
import luoNing from "@/product-ui/prototype/public/assets/avatars/luo-ning.jpg";
import xuZheng from "@/product-ui/prototype/public/assets/avatars/xu-zheng.jpg";
import zhouLan from "@/product-ui/prototype/public/assets/avatars/zhou-lan.jpg";
import heroIllustration from "@/product-ui/prototype/public/assets/illustrations/field-ledger-hero.jpg";

const roles: Array<{
  name: string;
  role: string;
  scope: string;
  avatar: StaticImageData;
}> = [
  { name: "林夏", role: "销售", scope: "商业与交付关系", avatar: linXia },
  { name: "罗宁", role: "调度", scope: "服务请求与唯一责任", avatar: luoNing },
  {
    name: "陈川",
    role: "工程师",
    scope: "本人任务与现场证据",
    avatar: chenChuan,
  },
  {
    name: "何平",
    role: "仓库人员",
    scope: "备件数量与实物责任",
    avatar: hePing,
  },
  {
    name: "许峥",
    role: "主管",
    scope: "安全、例外、指标与审计",
    avatar: xuZheng,
  },
  {
    name: "周岚",
    role: "客户管理员",
    scope: "青城云栖里民宿",
    avatar: zhouLan,
  },
];

const facts = [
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

const evidence = [
  {
    icon: Fingerprint,
    title: "对象级授权",
    body: "切换身份后重新验证对象与命令权限。",
  },
  {
    icon: ClockCountdown,
    title: "双 SLA",
    body: "目标、日历、暂停、预警和超时都可下钻。",
  },
  {
    icon: FileLock,
    title: "不可变版本",
    body: "提交后通过版本与更正表达，不静默覆盖。",
  },
  {
    icon: Warehouse,
    title: "库存事务",
    body: "预留、发放、保管、隔离与补偿流水守恒。",
  },
  {
    icon: LinkSimple,
    title: "内部审计",
    body: "操作者、角色、差异、原因与幂等键完整。",
  },
];

export default function PublicLanding() {
  return (
    <main className="public-page">
      <PortfolioBanner />
      <header className="public-header">
        <Wordmark />
        <nav aria-label="公开入口导航">
          <a href="#fact-chain">事实链</a>
          <a href="#roles">角色</a>
          <a href="#evidence">可验证证据</a>
          <span>设计覆盖 WL-G00–G03</span>
        </nav>
      </header>

      <section className="hero" aria-labelledby="hero-title">
        <Image
          className="hero__illustration"
          src={heroIllustration}
          alt="壁挂式交流充电设备现场安装线稿"
          priority
          fill
          sizes="100vw"
        />
        <div className="hero__copy">
          <span className="eyebrow">成都区域充电设施服务 · 公开作品集 RC</span>
          <h1 id="hero-title">
            从安装需求到设备售后，
            <br />
            连接每一次承诺、现场动作和客户确认。
          </h1>
          <p>
            维履把线索、勘察、安装、设备权益、SLA、现场履约和备件责任连接成一条可操作、可核对、可审计的事实链。
          </p>
          <div className="hero__actions">
            <Link
              className={cn(buttonVariants({ size: "lg" }), "hero-link")}
              href="/demo?mode=full"
            >
              <span>
                完整演示 <small>15–20 分钟</small>
              </span>
              <ArrowRight size={20} aria-hidden="true" />
            </Link>
            <Link
              className={cn(
                buttonVariants({ variant: "secondary", size: "lg" }),
                "hero-link",
              )}
              href="/demo?mode=quick"
            >
              <span>
                快速售后 <small>5–7 分钟</small>
              </span>
              <ArrowRight size={20} aria-hidden="true" />
            </Link>
          </div>
          <div className="hero__assurance">
            <ShieldCheck size={18} weight="duotone" aria-hidden="true" />
            <span>
              无需注册 · 独立沙箱固定存活 24 小时 · 所有主体与文件均为合成数据
            </span>
          </div>
        </div>

        <aside className="hero-story" aria-label="主演示故事">
          <div className="hero-story__top">
            <span className="eyebrow">主演示故事</span>
            <Badge tone="danger">安全危险</Badge>
            <small>SR-20260809-003</small>
          </div>
          <h2>青城云栖里民宿</h2>
          <p>四台 MC-AC7 设备中的第 3 台出现焦味并停止充电。</p>
          <dl>
            <div>
              <dt>诊断</dt>
              <dd>接触器制造缺陷</dd>
            </div>
            <div>
              <dt>责任</dt>
              <dd>设备质保</dd>
            </div>
            <div>
              <dt>履约</dt>
              <dd>两次服务访问</dd>
            </div>
          </dl>
          <div className="hero-story__safety">
            <Siren size={17} weight="fill" aria-hidden="true" />
            停用待检，不代表远程断电
          </div>
        </aside>
      </section>

      <section className="public-section" id="fact-chain">
        <div className="section-intro">
          <span className="eyebrow">一条事实链，而不是一组孤立模块</span>
          <h2>从承诺到证据，每一步都能回看来源与后果。</h2>
          <p>
            同一业务对象跨角色保持一致编号、状态和时间线；客户事实与内部审计各自完整。
          </p>
        </div>
        <div className="fact-chain" aria-label="业务事实链">
          {facts.map((fact, index) => (
            <div
              className={cn("fact-chain__step", index === 0 && "is-active")}
              key={fact}
            >
              <CheckCircle
                size={18}
                weight={index === 0 ? "duotone" : "regular"}
                aria-hidden="true"
              />
              <span>{fact}</span>
              {index < facts.length - 1 ? (
                <ArrowRight
                  className="fact-chain__arrow"
                  size={13}
                  aria-hidden="true"
                />
              ) : null}
            </div>
          ))}
        </div>
      </section>

      <section className="public-section" id="roles">
        <div className="section-intro">
          <span className="eyebrow">服务端签发身份</span>
          <h2>切换角色，看到同一事实在不同职责下的真实视图。</h2>
          <p>
            导航只显示当前职责；对象级动作仍由服务端授权，不是前端权限预览。
          </p>
        </div>
        <div className="role-cards">
          {roles.map((item) => (
            <article key={item.role}>
              <Image
                className="avatar avatar--lg"
                src={item.avatar}
                alt={`${item.name}，${item.role}`}
              />
              <div>
                <h3>{item.name}</h3>
                <strong>{item.role}</strong>
                <p>{item.scope}</p>
              </div>
            </article>
          ))}
        </div>
      </section>

      <section className="public-section" id="evidence">
        <div className="section-intro">
          <span className="eyebrow">可验证证据</span>
          <h2>不靠演示开关，靠业务事实证明。</h2>
        </div>
        <div className="evidence-principles">
          {evidence.map(({ icon: Icon, title, body }) => (
            <article key={title}>
              <Icon size={25} weight="duotone" aria-hidden="true" />
              <h3>{title}</h3>
              <p>{body}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="public-boundary">
        <div>
          <span className="eyebrow">诚实边界</span>
          <h2>真实规则，不是真实客户资料。</h2>
        </div>
        <ul>
          <li>公开作品集 RC，非生产用途</li>
          <li>所有人物、地址、设备、距离与文件均为合成数据</li>
          <li>不提供地图、遥测、远程控制、支付或电子签章</li>
          <li>业务确认不具有电子签名法律效果</li>
        </ul>
        <Link className={buttonVariants({ size: "lg" })} href="/demo?mode=full">
          创建 24 小时演示沙箱 <ArrowRight size={20} aria-hidden="true" />
        </Link>
      </section>

      <footer className="public-footer">
        <strong>维履 · Weilu Service</strong>
        <span>公开作品集 RC · 合成数据 · 非生产用途</span>
      </footer>
    </main>
  );
}
