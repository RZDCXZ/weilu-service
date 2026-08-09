import { ModeSelector } from "@/components/demo/mode-selector";
import { PortfolioBanner } from "@/components/shared/portfolio-banner";
import { Wordmark } from "@/components/shared/wordmark";
import type { DemoMode } from "@/lib/demo-api";

type DemoPageProps = {
  searchParams: Promise<{ mode?: string }>;
};

export default async function DemoPage({ searchParams }: DemoPageProps) {
  const params = await searchParams;
  const initialMode: DemoMode = params.mode === "quick" ? "quick" : "full";

  return (
    <main className="mode-page">
      <PortfolioBanner compact />
      <Wordmark className="wordmark--center" />
      <section className="mode-page__intro">
        <span className="eyebrow">选择演示入口</span>
        <h1>同一份确定性数据，两条理解路径。</h1>
        <p>模式只决定导览入口，不改变数据基线和普通业务能力。</p>
      </section>
      <ModeSelector initialMode={initialMode} />
    </main>
  );
}
