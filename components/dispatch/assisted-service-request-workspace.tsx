"use client";

import {
  Camera,
  CheckCircle,
  FileImage,
  Headset,
  ShieldCheck,
  Siren,
  SpinnerGap,
  Warning,
} from "@phosphor-icons/react";
import { useEffect, useMemo, useRef, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { normalizeApiError, type SandboxResponse } from "@/lib/demo-api";
import {
  includesSafetySymptom,
  readAssistedServiceRequestOptions,
  serviceRequestCommandIdempotencyKey,
  serviceRequestFilesToAttachments,
  serviceRequestSymptomOptions,
  submitAssistedServiceRequest,
} from "@/lib/service-request-api";
import type {
  AssistedServiceRequestOptions,
  ServiceRequestSymptom,
  SubmitServiceRequestResult,
} from "@/src/server/sandbox/types";

export function AssistedServiceRequestWorkspace({
  sandbox,
}: {
  sandbox: SandboxResponse;
}) {
  const [options, setOptions] = useState<AssistedServiceRequestOptions>();
  const [deviceId, setDeviceId] = useState("");
  const [contactId, setContactId] = useState("");
  const [sourceChannel, setSourceChannel] = useState<
    "simulated_phone" | "simulated_email" | "in_person"
  >("simulated_phone");
  const [symptoms, setSymptoms] = useState<ServiceRequestSymptom[]>([
    "charging_stopped",
  ]);
  const [description, setDescription] = useState(
    "客户通过模拟电话报告设备连接后无法开始充电，现场人员已停止尝试并等待服务团队联系。",
  );
  const [attachments, setAttachments] = useState<File[]>([]);
  const [result, setResult] = useState<SubmitServiceRequestResult>();
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string>();
  const submitKeyRef = useRef<string | undefined>(undefined);
  const submitFingerprintRef = useRef<string | undefined>(undefined);

  useEffect(() => {
    let cancelled = false;
    void readAssistedServiceRequestOptions()
      .then((nextOptions) => {
        if (cancelled) return;
        setOptions(nextOptions);
        const preferredDevice =
          nextOptions.devices.find((device) => !device.activeRequest) ??
          nextOptions.devices[0];
        setDeviceId(preferredDevice?.id ?? "");
        setContactId(
          nextOptions.contacts.find(
            (contact) => contact.customerKey === preferredDevice?.customerKey,
          )?.id ?? "",
        );
      })
      .catch((caught: unknown) => {
        if (cancelled) return;
        setError(
          normalizeApiError(
            caught,
            "assisted_service_request_options_failed",
            "暂时无法读取可代录的客户设备与联系人",
          ).message,
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [sandbox.identityRevision, sandbox.sandboxId]);

  const selectedDevice = options?.devices.find(
    (device) => device.id === deviceId,
  );
  const availableContacts = useMemo(
    () =>
      options?.contacts.filter(
        (contact) => contact.customerKey === selectedDevice?.customerKey,
      ) ?? [],
    [options, selectedDevice?.customerKey],
  );
  const selectedContact = availableContacts.find(
    (contact) => contact.id === contactId,
  );
  const hasSafetySymptom = includesSafetySymptom(symptoms);

  const chooseAttachments = (files: FileList | null) => {
    if (!files) return;
    const nextFiles = Array.from(files);
    if (nextFiles.length > 3) {
      setError("最多添加 3 张模拟现场照片，请重新选择。");
      return;
    }
    const invalid = nextFiles.find(
      (file) =>
        !["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
        file.size > 5 * 1024 * 1024,
    );
    if (invalid) {
      setError("照片仅支持 JPEG、PNG 或 WebP，且每张不超过 5 MB。");
      return;
    }
    setAttachments(nextFiles);
    setError(undefined);
    setResult(undefined);
  };

  const toggleSymptom = (value: ServiceRequestSymptom) => {
    setSymptoms((current) =>
      current.includes(value)
        ? current.filter((symptom) => symptom !== value)
        : [...current, value],
    );
    setError(undefined);
    setResult(undefined);
  };

  const submit = async () => {
    if (!selectedDevice || !selectedContact) {
      setError("请选择有效客户设备和报告联系人。");
      return;
    }
    if (symptoms.length === 0) {
      setError("请至少记录一个客户报告的症状。");
      return;
    }
    const trimmedDescription = description.trim();
    if (trimmedDescription.length < 10) {
      setError("请用至少 10 个字记录客户原话和当前处置。");
      return;
    }
    const idempotencyKey = serviceRequestCommandIdempotencyKey(
      submitKeyRef,
      submitFingerprintRef,
      {
        expectedVersion: selectedDevice.activeRequest?.stateVersion ?? 0,
        deviceId,
        contactId,
        sourceChannel,
        symptoms,
        description: trimmedDescription,
        attachments: attachments.map((file) => ({
          name: file.name,
          mediaType: file.type,
          sizeBytes: file.size,
        })),
      },
    );
    setSubmitting(true);
    setError(undefined);
    setResult(undefined);
    try {
      const nextResult = await submitAssistedServiceRequest(sandbox, {
        idempotencyKey,
        expectedVersion: selectedDevice.activeRequest?.stateVersion ?? 0,
        deviceId,
        reportContactId: contactId,
        sourceChannel,
        symptoms,
        description: trimmedDescription,
        attachments: await serviceRequestFilesToAttachments(attachments),
      });
      setResult(nextResult);
      setOptions((current) =>
        current
          ? {
              ...current,
              devices: current.devices.map((device) =>
                device.id === nextResult.device.id
                  ? {
                      ...device,
                      status: nextResult.device.status,
                      activeRequest: {
                        id: nextResult.request.id,
                        reference: nextResult.request.reference,
                        stateVersion: nextResult.request.stateVersion,
                        status: nextResult.request.status,
                        severity: nextResult.request.severity,
                      },
                    }
                  : device,
              ),
            }
          : current,
      );
    } catch (caught: unknown) {
      setError(
        normalizeApiError(
          caught,
          "assisted_service_request_submit_failed",
          "协助报修暂时无法提交，请安全重试",
        ).message,
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="assisted-request-workspace">
        <div className="service-request-loading" role="status">
          <SpinnerGap
            size={24}
            className="service-request-spinner"
            aria-hidden
          />
          正在读取有效客户设备与联系人…
        </div>
      </div>
    );
  }

  return (
    <div className="assisted-request-workspace">
      <header className="assisted-request-header">
        <div>
          <div className="service-request-header__meta">
            <span>WL-DSP10</span>
            <Badge tone="accent">调度代录</Badge>
          </div>
          <span className="eyebrow">服务请求 / 协助报修</span>
          <h1>代客户记录真实报告</h1>
          <p>
            选择有效客户资产，冻结报告联系人、来源渠道和代录人；命中有效请求时追加为带来源补充并重评严重度。
          </p>
        </div>
        <div className="assisted-request-recorder">
          <Headset size={25} weight="duotone" aria-hidden />
          <span>
            <small>当前代录人</small>
            <strong>{options?.identity.displayName ?? "罗宁"}</strong>
          </span>
          <Badge tone="success">身份留痕</Badge>
        </div>
      </header>

      <div className="assisted-request-data-hint">
        <ShieldCheck size={20} weight="fill" aria-hidden />
        <p>
          <strong>合成演示资料</strong>
          设备、联系人、电话与邮件均为沙箱模拟数据，不对应真实客户。
        </p>
      </div>
      {error ? (
        <div className="service-request-error" role="alert">
          <Warning size={22} weight="fill" aria-hidden /> {error}
        </div>
      ) : null}
      {result ? (
        <div className="service-request-notice" role="status">
          <CheckCircle size={22} weight="fill" aria-hidden />
          {result.existingActiveRequest
            ? `设备已有请求 ${result.request.reference}，本次报告已作为带来源补充记录并重评严重度。`
            : `协助报修 ${result.request.reference} 已受理，联系人快照与代录来源已冻结。`}
        </div>
      ) : null}

      <div className="assisted-request-layout">
        <form
          className="assisted-request-form"
          data-draft-clean={result ? "true" : undefined}
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <section>
            <header>
              <span>01</span>
              <div>
                <h2>客户资产与报告来源</h2>
                <p>仅显示已有生效客户归属的设备；联系人按设备所属客户过滤。</p>
              </div>
            </header>
            <div className="assisted-request-fields assisted-request-fields--two">
              <label>
                <span>有效客户设备</span>
                <select
                  value={deviceId}
                  onChange={(event) => {
                    const nextDevice = options?.devices.find(
                      (device) => device.id === event.target.value,
                    );
                    setDeviceId(event.target.value);
                    setContactId(
                      options?.contacts.find(
                        (contact) =>
                          contact.customerKey === nextDevice?.customerKey,
                      )?.id ?? "",
                    );
                    setError(undefined);
                    setResult(undefined);
                  }}
                >
                  {options?.devices.map((device) => (
                    <option value={device.id} key={device.id}>
                      {device.customerName} · {device.serialNumber} ·{" "}
                      {device.location}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span>来源渠道</span>
                <select
                  value={sourceChannel}
                  onChange={(event) => {
                    setSourceChannel(
                      event.target.value as typeof sourceChannel,
                    );
                    setResult(undefined);
                  }}
                >
                  {options?.channels.map((channel) => (
                    <option value={channel.value} key={channel.value}>
                      {channel.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label className="assisted-request-field">
              <span>报告联系人</span>
              <select
                value={contactId}
                onChange={(event) => {
                  setContactId(event.target.value);
                  setResult(undefined);
                }}
              >
                {availableContacts.map((contact) => (
                  <option value={contact.id} key={contact.id}>
                    {contact.displayName} · {contact.title ?? "客户联系人"} ·{" "}
                    {contact.phone}
                  </option>
                ))}
              </select>
            </label>
          </section>

          {hasSafetySymptom ? (
            <div className="assisted-request-safety" role="alert">
              <Siren size={25} weight="fill" aria-hidden />
              <p>
                <strong>请先口头传达安全指引</strong>
                请客户停止使用、远离设备；受理后设备标记为停用待检，但不声称已远程断电。
              </p>
            </div>
          ) : null}

          <section>
            <header>
              <span>02</span>
              <div>
                <h2>按客户原话记录观察</h2>
                <p>严重度由服务端推导，调度不代客户选择级别。</p>
              </div>
            </header>
            <fieldset className="service-request-symptoms">
              <legend className="sr-only">客户报告的症状</legend>
              {serviceRequestSymptomOptions.map((option) => (
                <label key={option.value}>
                  <input
                    type="checkbox"
                    checked={symptoms.includes(option.value)}
                    onChange={() => toggleSymptom(option.value)}
                  />
                  <span>
                    <strong>{option.label}</strong>
                    <small>{option.hint}</small>
                  </span>
                </label>
              ))}
            </fieldset>
            <label className="service-request-description">
              <span>客户报告与当前处置</span>
              <textarea
                value={description}
                rows={5}
                minLength={10}
                maxLength={1000}
                onChange={(event) => {
                  setDescription(event.target.value);
                  setError(undefined);
                  setResult(undefined);
                }}
              />
              <small>{description.length} / 1000 字</small>
            </label>
          </section>

          <section>
            <header>
              <span>03</span>
              <div>
                <h2>客户提供的证据（可选）</h2>
                <p>模拟代收，最多 3 张；将作为私有不可变附件保存。</p>
              </div>
            </header>
            <label className="service-request-upload">
              <Camera size={24} weight="duotone" aria-hidden />
              <span>
                <strong>选择模拟附件</strong>
                <small>JPEG、PNG 或 WebP；每张不超过 5 MB</small>
              </span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                multiple
                onChange={(event) => chooseAttachments(event.target.files)}
              />
            </label>
            {attachments.length ? (
              <ul className="service-request-attachments">
                {attachments.map((file) => (
                  <li key={`${file.name}-${file.size}`}>
                    <FileImage size={18} weight="duotone" aria-hidden />
                    <span>{file.name}</span>
                    <small>{(file.size / 1024 / 1024).toFixed(1)} MB</small>
                  </li>
                ))}
              </ul>
            ) : null}
          </section>
        </form>

        <aside className="assisted-request-review">
          <span className="eyebrow">受理前核对</span>
          <h2>{selectedDevice?.customerName ?? "请选择客户设备"}</h2>
          <p>{selectedDevice?.siteName ?? "—"}</p>
          <dl>
            <div>
              <dt>设备</dt>
              <dd>{selectedDevice?.serialNumber ?? "—"}</dd>
            </div>
            <div>
              <dt>位置</dt>
              <dd>{selectedDevice?.location ?? "—"}</dd>
            </div>
            <div>
              <dt>报告人</dt>
              <dd>{selectedContact?.displayName ?? "—"}</dd>
            </div>
            <div>
              <dt>联系人快照</dt>
              <dd>{selectedContact?.phone ?? "—"}</dd>
            </div>
            <div>
              <dt>已有请求</dt>
              <dd>{selectedDevice?.activeRequest?.reference ?? "无"}</dd>
            </div>
          </dl>
          <div className="assisted-request-permission">
            <ShieldCheck size={21} weight="fill" aria-hidden />
            <span>
              <strong>代录不等于客户授权</strong>
              <small>
                罗宁可以记录报告，不能代客户确认安装、服务结果或其他客户专属决定。
              </small>
            </span>
          </div>
          <Button onClick={() => void submit()} disabled={submitting}>
            {submitting ? (
              <SpinnerGap
                className="service-request-spinner"
                size={19}
                aria-hidden
              />
            ) : (
              <Headset size={19} weight="fill" aria-hidden />
            )}
            {submitting ? "正在安全受理…" : "确认协助报修"}
          </Button>
        </aside>
      </div>
    </div>
  );
}
