import { SandboxShell } from "@/components/demo/sandbox-shell";

type SandboxPageProps = {
  params: Promise<{ sandboxId: string }>;
  searchParams: Promise<{
    screen?: string | string[];
    customer?: string | string[];
  }>;
};

export default async function SandboxPage({
  params,
  searchParams,
}: SandboxPageProps) {
  const { sandboxId } = await params;
  const query = await searchParams;
  const screen = query.screen;
  const customer = query.customer;
  return (
    <SandboxShell
      expectedSandboxId={sandboxId}
      initialScreen={typeof screen === "string" ? screen : undefined}
      initialCustomerKey={typeof customer === "string" ? customer : undefined}
    />
  );
}
