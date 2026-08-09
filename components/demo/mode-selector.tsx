"use client";

import {
  ArrowLeft,
  ArrowRight,
  Buildings,
  CheckCircle,
  Lightning,
} from "@phosphor-icons/react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { DemoMode } from "@/lib/demo-api";

const modes = [
  {
    value: "full" as const,
    duration: "15–20 分钟",
    title: "完整演示",
    description: "先查看从线索、勘察到安装验收的不可变历史，再推进当前售后。",
    benefits: [
      "跨角色事实链",
      "合同与版本证据",
      "完整安全售后流程",
      "指标与内部审计",
    ],
    icon: Buildings,
  },
  {
    value: "quick" as const,
    duration: "5–7 分钟",
    title: "快速售后",
    description:
      "直接定位第 3 台设备焦味故障，验证安全、SLA、派工、备件和验收。",
    benefits: [
      "安全危险不可降级",
      "响应与恢复双 SLA",
      "两次现场访问",
      "客户确认与审计",
    ],
    icon: Lightning,
  },
];

export function ModeSelector({ initialMode }: { initialMode: DemoMode }) {
  const router = useRouter();
  const [selectedMode, setSelectedMode] = useState<DemoMode>(initialMode);

  function continueToSandbox() {
    const requestId = crypto.randomUUID();
    router.push(`/demo/creating?mode=${selectedMode}&requestId=${requestId}`);
  }

  return (
    <>
      <div className="mode-grid" role="radiogroup" aria-label="演示模式">
        {modes.map((mode) => {
          const Icon = mode.icon;
          const selected = selectedMode === mode.value;
          return (
            <button
              className={cn("mode-card", selected && "is-selected")}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => setSelectedMode(mode.value)}
              key={mode.value}
            >
              <span className="mode-card__icon">
                <Icon size={27} weight="duotone" aria-hidden="true" />
              </span>
              <span className="eyebrow">{mode.duration}</span>
              <h2>{mode.title}</h2>
              <p>{mode.description}</p>
              <ol>
                {mode.benefits.map((benefit) => (
                  <li key={benefit}>
                    <CheckCircle
                      size={15}
                      weight="duotone"
                      aria-hidden="true"
                    />
                    {benefit}
                  </li>
                ))}
              </ol>
              <span className="mode-card__cta">
                选择{mode.title}
                <ArrowRight size={17} aria-hidden="true" />
              </span>
            </button>
          );
        })}
      </div>
      <div className="mode-page__actions">
        <Button variant="ghost" onClick={() => router.push("/")}>
          <ArrowLeft size={18} aria-hidden="true" /> 返回公开入口
        </Button>
        <Button onClick={continueToSandbox}>
          继续创建沙箱 <ArrowRight size={18} aria-hidden="true" />
        </Button>
      </div>
    </>
  );
}
