import type {
  InstallationAcceptanceRejectionReason,
  InstallationDeviceChecks,
  InstallationProject,
  InstallationProjectCommandResult,
  InstallationProjectList,
  InstallationProjectSchedulingOptions,
} from "@/src/server/sandbox/types";

import { readApiResponse, type SandboxResponse } from "@/lib/demo-api";

function readInstallationResponse<T>(
  response: Response,
  error: string,
  message: string,
) {
  return readApiResponse<T>(response, error, message);
}

export function readInstallationProjects() {
  return fetch("/api/installation-projects", { cache: "no-store" }).then(
    (response) =>
      readInstallationResponse<InstallationProjectList>(
        response,
        "installation_project_list_failed",
        "暂时无法读取安装项目",
      ),
  );
}

export function readInstallationProject(projectId: string) {
  return fetch(`/api/installation-projects/${projectId}`, {
    cache: "no-store",
  }).then((response) =>
    readInstallationResponse<InstallationProject>(
      response,
      "installation_project_read_failed",
      "暂时无法读取安装项目详情",
    ),
  );
}

export function readInstallationSchedulingOptions(projectId: string) {
  return fetch(`/api/installation-projects/${projectId}/scheduling-options`, {
    cache: "no-store",
  }).then((response) =>
    readInstallationResponse<InstallationProjectSchedulingOptions>(
      response,
      "installation_schedule_options_failed",
      "暂时无法读取安装排期约束",
    ),
  );
}

type InstallationCommandInput = {
  projectId: string;
  expectedVersion: number;
  idempotencyKey: string;
};

function postInstallationCommand(
  sandbox: SandboxResponse,
  commandKey: string,
  input: InstallationCommandInput & Record<string, unknown>,
) {
  const { projectId, ...body } = input;
  return fetch(
    `/api/installation-projects/${projectId}/commands/${commandKey}`,
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-weilu-csrf-token": sandbox.csrfToken,
      },
      body: JSON.stringify({
        identityRevision: sandbox.identityRevision,
        ...body,
      }),
    },
  ).then((response) =>
    readInstallationResponse<InstallationProjectCommandResult>(
      response,
      "installation_project_command_failed",
      "安装项目命令暂时无法提交",
    ),
  );
}

export function scheduleInstallationProject(
  sandbox: SandboxResponse,
  input: InstallationCommandInput & {
    engineerKey: string;
    startsAt: string;
    endsAt: string;
  },
) {
  return postInstallationCommand(sandbox, "schedule", input);
}

export function startInstallationProject(
  sandbox: SandboxResponse,
  input: InstallationCommandInput,
) {
  return postInstallationCommand(sandbox, "start", input);
}

export function registerInstallationDevice(
  sandbox: SandboxResponse,
  input: InstallationCommandInput & {
    productModel: string;
    serialNumber: string;
    location: string;
    nameplateReference: string;
  },
) {
  return postInstallationCommand(sandbox, "register-device", input);
}

export function submitInstallationDeviceTest(
  sandbox: SandboxResponse,
  input: InstallationCommandInput & {
    deviceId: string;
    checks: InstallationDeviceChecks;
    notes: string;
    correctsVersionId: string | null;
    correctionReason: string | null;
  },
) {
  return postInstallationCommand(sandbox, "submit-device-test", input);
}

export function submitInstallationProjectChecks(
  sandbox: SandboxResponse,
  input: InstallationCommandInput & {
    checks: {
      siteRestoration: "passed" | "failed";
      labels: "passed" | "failed";
      userInstructions: "passed" | "failed";
    };
    notes: string;
    correctsVersionId: string | null;
    correctionReason: string | null;
  },
) {
  return postInstallationCommand(sandbox, "submit-project-checks", input);
}

export function submitInstallationForAcceptance(
  sandbox: SandboxResponse,
  input: InstallationCommandInput,
) {
  return postInstallationCommand(sandbox, "submit-for-acceptance", input);
}

export function acceptInstallationProject(
  sandbox: SandboxResponse,
  input: InstallationCommandInput,
) {
  return postInstallationCommand(sandbox, "accept", input);
}

export function rejectInstallationProject(
  sandbox: SandboxResponse,
  input: InstallationCommandInput & {
    reasonCode: InstallationAcceptanceRejectionReason;
    reasonDetail: string;
  },
) {
  return postInstallationCommand(sandbox, "reject", input);
}
