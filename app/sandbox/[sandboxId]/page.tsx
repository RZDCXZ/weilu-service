import { SandboxShell } from "@/components/demo/sandbox-shell";

type SandboxPageProps = {
  params: Promise<{ sandboxId: string }>;
  searchParams: Promise<{
    screen?: string | string[];
    customer?: string | string[];
    request?: string | string[];
    workOrder?: string | string[];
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
  const request = query.request;
  const workOrder = query.workOrder;
  return (
    <SandboxShell
      expectedSandboxId={sandboxId}
      initialScreen={typeof screen === "string" ? screen : undefined}
      initialCustomerKey={typeof customer === "string" ? customer : undefined}
      initialRequestId={typeof request === "string" ? request : undefined}
      initialWorkOrderId={typeof workOrder === "string" ? workOrder : undefined}
    />
  );
}
