import { SandboxShell } from "@/components/demo/sandbox-shell";

type SandboxPageProps = {
  params: Promise<{ sandboxId: string }>;
};

export default async function SandboxPage({ params }: SandboxPageProps) {
  const { sandboxId } = await params;
  return <SandboxShell expectedSandboxId={sandboxId} />;
}
