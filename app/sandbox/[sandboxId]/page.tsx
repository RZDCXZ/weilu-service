import { SandboxShell } from "@/components/demo/sandbox-shell";

type SandboxPageProps = {
  params: Promise<{ sandboxId: string }>;
  searchParams: Promise<{ screen?: string | string[] }>;
};

export default async function SandboxPage({
  params,
  searchParams,
}: SandboxPageProps) {
  const { sandboxId } = await params;
  const screen = (await searchParams).screen;
  return (
    <SandboxShell
      expectedSandboxId={sandboxId}
      initialScreen={typeof screen === "string" ? screen : undefined}
    />
  );
}
