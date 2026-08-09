import { randomUUID } from "node:crypto";

import { SandboxCreator } from "@/components/demo/sandbox-creator";
import { PortfolioBanner } from "@/components/shared/portfolio-banner";
import type { DemoMode } from "@/lib/demo-api";

type CreatingPageProps = {
  searchParams: Promise<{ mode?: string; requestId?: string }>;
};

export default async function CreatingPage({
  searchParams,
}: CreatingPageProps) {
  const params = await searchParams;
  const mode: DemoMode = params.mode === "quick" ? "quick" : "full";
  const requestId = /^[0-9a-f-]{36}$/i.test(params.requestId ?? "")
    ? (params.requestId as string)
    : randomUUID();

  return (
    <main className="init-page">
      <PortfolioBanner compact />
      <SandboxCreator key={requestId} mode={mode} requestId={requestId} />
    </main>
  );
}
