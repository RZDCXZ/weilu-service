import { useMemo, useState } from "react";
import {
  ArrowRight,
  CalendarBlank,
  CheckCircle,
  ClipboardText,
  FloppyDisk,
  HardHat,
  LockKey,
  MapPin,
  ShieldCheck,
  UserCircle,
  Warning,
  Wrench,
} from "@phosphor-icons/react";

import { Button, PageHeader, PriorityBadge } from "./components.jsx";

const candidates = [
  {
    key: "chen",
    name: "陈川",
    eligible: true,
    reason: "MC-AC7 安装技能 · 低压资格有效 · 工作时段内 · 无冲突",
  },
  {
    key: "lin",
    name: "林琪",
    eligible: false,
    reason: "缺少安装与 MC-AC7 产品技能",
  },
  {
    key: "zhao",
    name: "赵帆",
    eligible: false,
    reason: "安全资格在计划作业前失效",
  },
  {
    key: "sun",
    name: "孙宁",
    eligible: false,
    reason: "计划时段存在已确认任务冲突",
  },
];

const deviceChecks = [
  ["nameplate", "铭牌", "型号和制造信息与合同范围一致"],
  ["wiring", "线路", "线径、端接与路径完成复核"],
  ["protection", "保护", "上游保护与漏电保护通过"],
  ["grounding", "接地", "保护接地连续性通过"],
  ["powerOnSelfTest", "上电自检", "设备上电与自检无异常"],
  ["chargingStart", "充电开始", "授权后可正常启动充电"],
  ["chargingStop", "充电停止", "正常停止动作有效"],
  ["abnormalStop", "异常停止", "异常停止与恢复路径有效"],
  ["accessControl", "访问控制", "未授权访问被拒绝"],
];

function ProjectFacts({ status = "安装中" }) {
  return (
    <div className="install-proto-facts">
      <span>
        <ClipboardText size={18} weight="duotone" />
        <strong>IP-20260810-003</strong>
        <small>安装项目 · {status}</small>
      </span>
      <span>
        <MapPin size={18} weight="duotone" />
        <strong>青城云栖里民宿停车区</strong>
        <small>客户与站点已由合同冻结</small>
      </span>
      <span>
        <CalendarBlank size={18} weight="duotone" />
        <strong>08 月 10 日 16:00–20:00</strong>
        <small>站点可入场时段</small>
      </span>
    </div>
  );
}

function InstallationDispatch({ screen, actions }) {
  const [selected, setSelected] = useState("chen");
  const [scheduled, setScheduled] = useState(false);
  return (
    <div className="screen-content install-proto">
      <PageHeader
        screen={{
          ...screen,
          title: "安装项目排期",
          summary: "先核验技能、资格、时段与任务冲突，再锁定安装排期。",
        }}
        eyebrow="安装履约 / Installation delivery"
        status={{
          label: scheduled ? "已排期" : "待排期",
          tone: scheduled ? "success" : "accent",
        }}
      />
      <div className="install-proto-layout">
        <main>
          <ProjectFacts status={scheduled ? "已排期" : "待排期"} />
          <section className="surface install-proto-card">
            <header>
              <div>
                <span className="eyebrow">WL-DSP02 · 硬约束核验</span>
                <h2>为四台 MC-AC7 安排合格工程师</h2>
              </div>
              <PriorityBadge tone="warning">4 台计划设备</PriorityBadge>
            </header>
            <div className="install-proto-requirements">
              <span>
                <Wrench size={18} />
                安装 · AC 7kW
              </span>
              <span>
                <ShieldCheck size={18} />
                低压电气安全资格
              </span>
            </div>
            <div className="install-proto-candidates" role="radiogroup">
              {candidates.map((candidate) => (
                <label
                  className={candidate.eligible ? "is-eligible" : "is-blocked"}
                  key={candidate.key}
                >
                  <input
                    type="radio"
                    checked={selected === candidate.key}
                    disabled={!candidate.eligible || scheduled}
                    onChange={() => setSelected(candidate.key)}
                  />
                  <UserCircle size={30} weight="duotone" />
                  <span>
                    <strong>{candidate.name}</strong>
                    <small>{candidate.reason}</small>
                  </span>
                  <PriorityBadge
                    tone={candidate.eligible ? "success" : "danger"}
                  >
                    {candidate.eligible ? "可派遣" : "已阻断"}
                  </PriorityBadge>
                </label>
              ))}
            </div>
            <footer>
              <span>提交时再次核验技能、资格、时段和冲突</span>
              <Button
                disabled={scheduled}
                icon={ArrowRight}
                onClick={() => {
                  setScheduled(true);
                  actions.showToast("陈川已获派；安装项目进入已排期。");
                }}
              >
                {scheduled ? "排期已锁定" : "确认安装排期"}
              </Button>
            </footer>
          </section>
        </main>
        <aside className="surface install-proto-principles">
          <ShieldCheck size={28} weight="duotone" />
          <span className="eyebrow">派遣原则</span>
          <h2>四项约束全部通过</h2>
          <ul>
            <li>
              <CheckCircle />
              安装与产品技能匹配
            </li>
            <li>
              <CheckCircle />
              安全资格覆盖作业时段
            </li>
            <li>
              <CheckCircle />
              在工作和入场时段内
            </li>
            <li>
              <CheckCircle />
              无勘察或安装排期冲突
            </li>
          </ul>
          <p>主管也不能绕过安全硬约束。</p>
        </aside>
      </div>
    </div>
  );
}

function InstallationTask({ screen, actions }) {
  const [started, setStarted] = useState(false);
  return (
    <div className="screen-content install-proto install-proto--mobile">
      <PageHeader
        screen={{
          ...screen,
          title: "现场安装任务",
          summary: "只依据已确认合同施工；现场登记设备，提交不可变测试版本。",
        }}
        eyebrow="陈川 / 当前获派工程师"
        status={{
          label: started ? "安装中" : "已排期",
          tone: started ? "warning" : "accent",
        }}
      />
      <ProjectFacts status={started ? "安装中" : "已排期"} />
      <div className="install-proto-task-layout">
        <main>
          <section className="surface install-proto-card">
            <header>
              <div>
                <span className="eyebrow">已确认合同 V3</span>
                <h2>四台 MC-AC7 · 现场安装范围</h2>
              </div>
              <LockKey size={22} />
            </header>
            <div className="install-proto-scope">
              <span>
                <strong>4 × MC-AC7</strong>
                <small>7kW 壁挂式交流充电设备</small>
              </span>
              <span>
                <strong>4 × 标准安装服务</strong>
                <small>合同范围内施工与调试</small>
              </span>
              <span>
                <strong>额外施工</strong>
                <small>停车区防撞与线路施工</small>
              </span>
            </div>
          </section>
          <section className="surface install-proto-card">
            <header>
              <div>
                <span className="eyebrow">计划设备</span>
                <h2>现场登记后才创建设备身份</h2>
              </div>
              <PriorityBadge>0 / 4</PriorityBadge>
            </header>
            <div className="install-proto-slots">
              {[1, 2, 3, 4].map((slot) => (
                <button key={slot} onClick={() => actions.navigate("WL-ENG06")}>
                  <span>{String(slot).padStart(2, "0")}</span>
                  <strong>待登记序列号</strong>
                  <small>MC-AC7 · 位置与铭牌待记录</small>
                  <ArrowRight size={17} />
                </button>
              ))}
            </div>
          </section>
        </main>
        <aside className="surface install-proto-principles">
          <HardHat size={28} weight="duotone" />
          <span className="eyebrow">项目级检查</span>
          <h2>交付完成前统一核对</h2>
          <ul>
            <li>场地恢复</li>
            <li>设备与安全标识</li>
            <li>使用说明</li>
          </ul>
          <p>逐设备测试与项目级检查全部通过后，才能提交客户整体验收。</p>
        </aside>
      </div>
      <div className="install-proto-fixed">
        <div>
          <small>当前动作</small>
          <strong>{started ? "登记第一台现场设备" : "开始现场安装"}</strong>
        </div>
        <Button
          onClick={() =>
            started ? actions.navigate("WL-ENG06") : setStarted(true)
          }
        >
          {started ? "进入设备登记" : "开始安装"}
        </Button>
      </div>
    </div>
  );
}

function InstallationTest({ screen, actions }) {
  const storageKey = "weilu-installation-prototype-draft";
  const restored =
    typeof window !== "undefined" && window.sessionStorage.getItem(storageKey);
  const [serial, setSerial] = useState("MCA7-2026-0001");
  const [location, setLocation] = useState("民宿后院 01 号车位");
  const [registered, setRegistered] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [notice, setNotice] = useState(
    restored ? "已恢复当前浏览器会话中的安装草稿" : "草稿尚未保存",
  );
  const [checks, setChecks] = useState({});
  const completedChecks = deviceChecks.filter(
    ([key]) => checks[key] === "passed" || checks[key] === "failed",
  ).length;
  const complete = completedChecks === deviceChecks.length;
  const failed = useMemo(
    () => Object.values(checks).some((value) => value === "failed"),
    [checks],
  );
  const save = () => {
    window.sessionStorage.setItem(
      storageKey,
      JSON.stringify({ serial, location, checks }),
    );
    setNotice("草稿已保存到当前沙箱与浏览器会话");
    actions.showToast("安装草稿已保存；正式动作仍需在线提交。");
  };
  return (
    <div className="screen-content install-proto install-proto--mobile">
      <PageHeader
        screen={{
          ...screen,
          title: "设备登记与安装测试",
          summary: "现场登记设备身份，分段完成九项测试并提交不可变版本。",
        }}
        eyebrow="陈川 / IP-20260810-003"
        status={{
          label: submitted
            ? failed
              ? "技术未完成"
              : "V1 已锁定"
            : registered
              ? "设备待测试"
              : "待登记",
          tone: failed ? "danger" : submitted ? "success" : "accent",
        }}
      />
      <nav className="install-proto-segments" aria-label="安装记录分段">
        <button className={!registered ? "is-active" : ""}>01 设备登记</button>
        <button className={registered && !submitted ? "is-active" : ""}>
          02 逐项测试
        </button>
        <button className={submitted ? "is-active" : ""}>03 提交结果</button>
      </nav>
      <div className="install-proto-draft">
        <FloppyDisk size={18} />
        <span>{notice}</span>
      </div>
      <div className="install-proto-test-layout">
        <main>
          <section className="surface install-proto-card">
            <header>
              <div>
                <span className="eyebrow">设备 01 / 04</span>
                <h2>{registered ? "MC-AC7 · 待验收设备" : "登记现场实物"}</h2>
              </div>
              {registered ? (
                <PriorityBadge tone="success">序列号已占用</PriorityBadge>
              ) : null}
            </header>
            <div className="install-proto-fields">
              <label>
                <span>产品型号</span>
                <input value="MC-AC7" disabled />
              </label>
              <label>
                <span>厂商序列号</span>
                <input
                  autoFocus={!registered}
                  value={serial}
                  disabled={registered}
                  onChange={(event) => setSerial(event.target.value)}
                />
              </label>
              <label>
                <span>安装位置</span>
                <input
                  value={location}
                  disabled={registered}
                  onChange={(event) => setLocation(event.target.value)}
                />
              </label>
              <label>
                <span>铭牌证据</span>
                <input value="合成铭牌照片 01" disabled={registered} readOnly />
              </label>
            </div>
            {!registered ? (
              <div className="install-proto-inline-actions">
                <Button variant="secondary" icon={FloppyDisk} onClick={save}>
                  保存草稿
                </Button>
                <Button onClick={() => setRegistered(true)}>
                  登记并占用序列号
                </Button>
              </div>
            ) : null}
          </section>
          {registered ? (
            <section className="surface install-proto-card">
              <header>
                <div>
                  <span className="eyebrow">九项强制测试</span>
                  <h2>分段完成安装与功能检查</h2>
                </div>
                <PriorityBadge
                  tone={failed ? "danger" : complete ? "success" : "accent"}
                >
                  {failed
                    ? "存在失败"
                    : complete
                      ? "9 / 9 已确认"
                      : `${completedChecks} / 9 已确认`}
                </PriorityBadge>
              </header>
              <div className="install-proto-checks">
                {deviceChecks.map(([key, label, hint], index) => (
                  <fieldset key={key} disabled={submitted}>
                    <legend>
                      <b>{String(index + 1).padStart(2, "0")}</b>
                      <span>
                        <strong>{label}</strong>
                        <small>{hint}</small>
                      </span>
                    </legend>
                    <label>
                      <input
                        type="radio"
                        checked={checks[key] === "passed"}
                        onChange={() =>
                          setChecks((value) => ({ ...value, [key]: "passed" }))
                        }
                      />
                      通过
                    </label>
                    <label>
                      <input
                        type="radio"
                        checked={checks[key] === "failed"}
                        onChange={() =>
                          setChecks((value) => ({ ...value, [key]: "failed" }))
                        }
                      />
                      失败
                    </label>
                  </fieldset>
                ))}
              </div>
              {submitted ? (
                <div
                  className={`install-proto-result ${failed ? "is-failed" : ""}`}
                >
                  <LockKey size={20} />
                  <span>
                    <strong>
                      {failed
                        ? "技术未完成，不能进入客户验收"
                        : "安装测试 V1 已提交并锁定"}
                    </strong>
                    <small>修正只能创建保留 V1 的新版本。</small>
                  </span>
                </div>
              ) : null}
            </section>
          ) : null}
        </main>
        <aside className="surface install-proto-principles">
          <Warning size={27} weight="duotone" />
          <span className="eyebrow">证据边界</span>
          <h2>提交后不可修改</h2>
          <p>
            序列号在厂商范围唯一。项目取消仍保留设备来源，后续由主管记录实物处置。
          </p>
          <ul>
            <li>不预生成设备身份</li>
            <li>不提供手工补录或批量导入</li>
            <li>测试更正形成新版本</li>
          </ul>
        </aside>
      </div>
      {registered && !submitted ? (
        <div className="install-proto-fixed">
          <div>
            <small>设备 01 · 草稿</small>
            <strong>
              {!complete
                ? `还需确认 ${deviceChecks.length - completedChecks} 项`
                : failed
                  ? "存在强制测试失败"
                  : "九项测试已填写"}
            </strong>
          </div>
          <Button variant="secondary" icon={FloppyDisk} onClick={save}>
            保存
          </Button>
          <Button
            disabled={!complete}
            onClick={() => {
              setSubmitted(true);
              actions.showToast(
                failed
                  ? "V1 已锁定；项目保持技术未完成。"
                  : "安装测试 V1 已提交并锁定。",
              );
            }}
          >
            提交测试 V1
          </Button>
        </div>
      ) : null}
    </div>
  );
}

export function InstallationProjectPrototype({ screen, actions }) {
  if (screen.id === "WL-DSP02")
    return <InstallationDispatch screen={screen} actions={actions} />;
  if (screen.id === "WL-ENG05")
    return <InstallationTask screen={screen} actions={actions} />;
  return <InstallationTest screen={screen} actions={actions} />;
}
