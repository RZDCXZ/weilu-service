export type DemoMode = "full" | "quick";

export type SandboxResponse = {
  sandboxId: string;
  generation: number;
  createdAt: string;
  expiresAt: string;
  mode: DemoMode;
  tourEntry: "WL-SAL03" | "WL-CUS04";
  replayed: boolean;
  sandboxPath: string;
  currentIdentity: {
    identityKey: string;
    displayName: string;
    role: string;
  };
};

export type ApiError = {
  error: string;
  message: string;
  correlationId?: string;
};
