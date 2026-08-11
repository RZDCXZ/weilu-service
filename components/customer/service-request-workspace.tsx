"use client";

import {
  ArrowLeft,
  ArrowRight,
  Camera,
  CheckCircle,
  ClockCountdown,
  FileImage,
  MapPin,
  ShieldCheck,
  Siren,
  SpinnerGap,
  Warning,
  Wrench,
} from "@phosphor-icons/react";
import Image from "next/image";
import { useEffect, useMemo, useRef, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { normalizeApiError, type SandboxResponse } from "@/lib/demo-api";
import {
  addServiceRequestSupplement,
  cancelServiceRequest,
  formatServiceMinutes,
  formatServiceRequestDate,
  includesSafetySymptom,
  isManageableServiceRequestStatus,
  readServiceRequest,
  readServiceRequestWorkspace,
  selectServiceRequestDetailId,
  serviceRequestCommandIdempotencyKey,
  serviceRequestFilesToAttachments,
  serviceRequestSymptomOptions,
  submitServiceRequest,
} from "@/lib/service-request-api";
import equipmentImage from "@/product-ui/prototype/public/assets/equipment/mc-ac7-courtyard.jpg";
import type {
  ServiceRequestDetail,
  ServiceRequestSymptom,
  ServiceRequestWorkspace,
} from "@/src/server/sandbox/types";

type CustomerServiceScreen =
  "WL-CUS02" | "WL-CUS03" | "WL-CUS04" | "WL-CUS05" | "WL-CUS06";

type ServiceDevice = ServiceRequestWorkspace["devices"][number];

const deviceStatusLabels: Record<ServiceDevice["status"], string> = {
  pending_acceptance: "待安装验收",
  active: "运行中",
  inactive_pending_inspection: "停用待检",
  retired: "已退役",
};

function statusTone(status: ServiceDevice["status"]) {
  if (status === "active") return "success" as const;
  if (status === "inactive_pending_inspection") return "danger" as const;
  return "neutral" as const;
}

function requestStatusLabel(status: string) {
  const labels: Record<string, string> = {
    submitted: "已受理",
    triage: "分诊中",
    in_progress: "处理中",
    waiting_acceptance: "待客户确认",
    cancellation_pending: "取消处理中",
    cancelled: "已取消",
    rejected: "服务商已拒绝",
  };
  return labels[status] ?? status;
}

function providerRejectionReasonLabel(code: string | undefined) {
  const labels: Record<string, string> = {
    invalid_customer_device_relationship: "客户设备关系无效",
    not_charging_device_after_sales: "非充电设备售后事项",
    no_meaningful_content: "明显无有效内容",
  };
  return code ? (labels[code] ?? "合法拒绝") : "合法拒绝";
}

function cancellationBlockerLabel(
  blocker: "safety_disposition" | "field_work" | "parts_reconciliation",
) {
  const labels = {
    safety_disposition: "主管完成安全处置",
    field_work: "核对已发生的现场工作",
    parts_reconciliation: "核对备件领用与退回",
  };
  return labels[blocker];
}

function assistedSourceLabel(
  channel: "simulated_phone" | "simulated_email" | "in_person" | null,
) {
  const labels = {
    simulated_phone: "模拟电话",
    simulated_email: "模拟邮件",
    in_person: "现场沟通",
  };
  return channel ? labels[channel] : "协助渠道";
}

function warrantyLabel(warranty: ServiceDevice["deviceWarranty"] | null) {
  if (!warranty) return "无有效记录";
  return warranty.status === "active"
    ? `有效至 ${new Intl.DateTimeFormat("zh-CN", {
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(new Date(warranty.endsAt))}`
    : "已过期";
}

function ScreenHeader({
  screenId,
  eyebrow,
  title,
  description,
  action,
}: {
  screenId: CustomerServiceScreen;
  eyebrow: string;
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <header className="service-request-header">
      <div>
        <div className="service-request-header__meta">
          <span>{screenId}</span>
          <Badge tone="accent">客户服务</Badge>
        </div>
        <span className="eyebrow">{eyebrow}</span>
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      {action ? (
        <div className="service-request-header__action">{action}</div>
      ) : null}
    </header>
  );
}

function SafetyGuidance({
  deviceStatus,
}: {
  deviceStatus: ServiceDevice["status"];
}) {
  const retired = deviceStatus === "retired";
  return (
    <section className="service-request-safety" role="alert">
      <Siren size={28} weight="fill" aria-hidden="true" />
      <div>
        <span>立即安全处置</span>
        <strong>
          停止使用设备，远离设备并避免触碰；如有明火请立即联系消防。
        </strong>
        <p>
          {retired
            ? "安全危险会被立即记录并通知服务团队；设备保持退役状态。这不代表设备已被远程断电，请勿自行拆机或尝试复位。"
            : "提交后设备将标记为“停用待检”，等待专业人员现场检查。这不代表设备已被远程断电，请勿自行拆机或尝试复位。"}
        </p>
      </div>
    </section>
  );
}

function LoadingState() {
  return (
    <div className="service-request-loading" role="status">
      <SpinnerGap size={24} className="service-request-spinner" aria-hidden />
      正在读取客户设备与服务状态…
    </div>
  );
}

export function ServiceRequestWorkspace({
  sandbox,
  screenId,
  onNavigate,
}: {
  sandbox: SandboxResponse;
  screenId: CustomerServiceScreen;
  onNavigate(screen: string): void;
}) {
  const [workspace, setWorkspace] = useState<ServiceRequestWorkspace>();
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>();
  const [detail, setDetail] = useState<ServiceRequestDetail>();
  const [symptoms, setSymptoms] = useState<ServiceRequestSymptom[]>([
    "burning_smell",
    "charging_stopped",
  ]);
  const [description, setDescription] = useState(
    "充电设备连接后无法启动，靠近设备时闻到明显焦味，已停止使用并让人员远离。",
  );
  const [attachments, setAttachments] = useState<File[]>([]);
  const [actionMode, setActionMode] = useState<"supplement" | "cancel">(
    "supplement",
  );
  const [cancelReason, setCancelReason] = useState(
    "现场情况已变化，暂时不再需要继续本次服务处理。",
  );
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const submitKeyRef = useRef<string | undefined>(undefined);
  const submitFingerprintRef = useRef<string | undefined>(undefined);
  const supplementKeyRef = useRef<string | undefined>(undefined);
  const supplementFingerprintRef = useRef<string | undefined>(undefined);
  const cancelKeyRef = useRef<string | undefined>(undefined);
  const cancelFingerprintRef = useRef<string | undefined>(undefined);

  useEffect(() => {
    let cancelled = false;
    void readServiceRequestWorkspace()
      .then((nextWorkspace) => {
        if (cancelled) return;
        setWorkspace(nextWorkspace);
        setSelectedDeviceId((current) => {
          if (
            current &&
            nextWorkspace.devices.some((item) => item.id === current)
          ) {
            return current;
          }
          return (
            nextWorkspace.devices.find((item) => item.ordinal === 3)?.id ??
            nextWorkspace.devices[0]?.id
          );
        });
      })
      .catch((caught: unknown) => {
        if (cancelled) return;
        setError(
          normalizeApiError(
            caught,
            "service_request_list_failed",
            "暂时无法读取客户设备与服务状态",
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

  const selectedDevice = useMemo(
    () => workspace?.devices.find((item) => item.id === selectedDeviceId),
    [selectedDeviceId, workspace],
  );
  const selectedSite = workspace?.sites.find(
    (item) => item.id === selectedDevice?.siteId,
  );
  const detailRequestId = selectServiceRequestDetailId({
    manageOnly: screenId === "WL-CUS06",
    selectedActiveRequestId: selectedDevice?.activeRequest?.id,
    selectedLatestRequestId: selectedDevice?.latestRequest?.id,
    fallbackActiveRequestId: workspace?.devices.find(
      (item) => item.activeRequest,
    )?.activeRequest?.id,
    fallbackLatestRequestId: workspace?.devices.find(
      (item) => item.latestRequest,
    )?.latestRequest?.id,
  });
  const isDetailLoading = detailLoading && Boolean(detailRequestId);
  const hasSafetySymptom = includesSafetySymptom(symptoms);

  useEffect(() => {
    if (!["WL-CUS05", "WL-CUS06"].includes(screenId) || detail || !workspace)
      return;
    if (!detailRequestId) return;
    let cancelled = false;
    void readServiceRequest(detailRequestId)
      .then((nextDetail) => {
        if (!cancelled) setDetail(nextDetail);
      })
      .catch((caught: unknown) => {
        if (cancelled) return;
        setError(
          normalizeApiError(
            caught,
            "service_request_detail_failed",
            "暂时无法读取服务请求详情",
          ).message,
        );
      })
      .finally(() => {
        if (!cancelled) setDetailLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [detail, detailRequestId, screenId, workspace]);

  const openDevice = (deviceId: string, target: CustomerServiceScreen) => {
    setSelectedDeviceId(deviceId);
    setDetail(undefined);
    setDetailLoading(true);
    setError(undefined);
    setNotice(undefined);
    onNavigate(target);
  };

  const toggleSymptom = (value: ServiceRequestSymptom) => {
    setSymptoms((current) =>
      current.includes(value)
        ? current.filter((item) => item !== value)
        : [...current, value],
    );
    setError(undefined);
    setNotice(undefined);
  };

  const chooseAttachments = (files: FileList | null) => {
    if (!files) return;
    const nextFiles = Array.from(files);
    if (nextFiles.length > 3) {
      setError("最多添加 3 张照片，请重新选择。");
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
  };

  const submit = async () => {
    if (!selectedDevice) {
      setError("请先选择设备。");
      return;
    }
    if (symptoms.length === 0) {
      setError("请至少选择一个观察到的症状。");
      return;
    }
    const trimmedDescription = description.trim();
    if (trimmedDescription.length < 10) {
      setError("请用至少 10 个字描述发生时间、现象和当前处置。");
      return;
    }
    const metadata = attachments.map((file) => ({
      name: file.name,
      mediaType: file.type as "image/jpeg" | "image/png" | "image/webp",
      sizeBytes: file.size,
    }));
    const idempotencyKey = serviceRequestCommandIdempotencyKey(
      submitKeyRef,
      submitFingerprintRef,
      {
        deviceId: selectedDevice.id,
        symptoms,
        description: trimmedDescription,
        attachments: metadata,
      },
    );
    setSubmitting(true);
    setError(undefined);
    setNotice(undefined);
    try {
      const uploadAttachments =
        await serviceRequestFilesToAttachments(attachments);
      const result = await submitServiceRequest(sandbox, {
        idempotencyKey,
        deviceId: selectedDevice.id,
        symptoms,
        description: trimmedDescription,
        attachments: uploadAttachments,
      });
      setDetail(result);
      setDetailLoading(false);
      setWorkspace((current) =>
        current
          ? {
              ...current,
              devices: current.devices.map((device) =>
                device.id === selectedDevice.id
                  ? {
                      ...device,
                      status: result.device.status,
                      activeRequest: {
                        id: result.request.id,
                        reference: result.request.reference,
                        status: "submitted",
                        severity: result.request.severity,
                        acceptedAt: result.request.acceptedAt,
                      },
                    }
                  : device,
              ),
            }
          : current,
      );
      setNotice(
        result.existingActiveRequest
          ? `该设备已有进行中的服务请求 ${result.request.reference}，已为你打开原请求，未重复创建。`
          : `服务请求 ${result.request.reference} 已受理。权益与 SLA 起算事实已同时冻结。`,
      );
      onNavigate("WL-CUS05");
    } catch (caught: unknown) {
      setError(
        normalizeApiError(
          caught,
          "service_request_submit_failed",
          "服务请求暂时无法提交，请安全重试",
        ).message,
      );
    } finally {
      setSubmitting(false);
    }
  };

  const submitSupplement = async () => {
    if (!detail) return;
    if (symptoms.length === 0) {
      setError("请至少选择一个这次新增观察到的症状。");
      return;
    }
    const trimmedDescription = description.trim();
    if (trimmedDescription.length < 10) {
      setError("请用至少 10 个字描述新增现象、发生时间和当前处置。");
      return;
    }
    const idempotencyKey = serviceRequestCommandIdempotencyKey(
      supplementKeyRef,
      supplementFingerprintRef,
      {
        requestId: detail.request.id,
        expectedVersion: detail.request.stateVersion,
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
    setNotice(undefined);
    try {
      const result = await addServiceRequestSupplement(
        sandbox,
        detail.request.id,
        {
          idempotencyKey,
          expectedVersion: detail.request.stateVersion,
          symptoms,
          description: trimmedDescription,
          attachments: await serviceRequestFilesToAttachments(attachments),
        },
      );
      setDetail(result);
      setNotice(
        `补充 V${result.supplements.at(-1)?.version ?? result.supplements.length} 已追加；原始报修保持不变。`,
      );
      supplementKeyRef.current = undefined;
      supplementFingerprintRef.current = undefined;
      setAttachments([]);
    } catch (caught: unknown) {
      setError(
        normalizeApiError(
          caught,
          "service_request_supplement_failed",
          "补充暂时无法提交，请安全重试",
        ).message,
      );
    } finally {
      setSubmitting(false);
    }
  };

  const submitCancellation = async () => {
    if (!detail) return;
    const reason = cancelReason.trim();
    if (reason.length < 8) {
      setError("请用至少 8 个字说明取消原因。");
      return;
    }
    const idempotencyKey = serviceRequestCommandIdempotencyKey(
      cancelKeyRef,
      cancelFingerprintRef,
      {
        requestId: detail.request.id,
        expectedVersion: detail.request.stateVersion,
        reason,
      },
    );
    setSubmitting(true);
    setError(undefined);
    setNotice(undefined);
    try {
      const result = await cancelServiceRequest(sandbox, detail.request.id, {
        idempotencyKey,
        expectedVersion: detail.request.stateVersion,
        reason,
      });
      setDetail(result);
      setNotice(
        result.cancellation?.status === "pending"
          ? "取消意愿已记录，SLA 已停止；现场或备件责任核对完成前保持取消处理中。"
          : "取消已完成，SLA 已停止并形成客户取消最终结果。",
      );
      cancelKeyRef.current = undefined;
      cancelFingerprintRef.current = undefined;
    } catch (caught: unknown) {
      setError(
        normalizeApiError(
          caught,
          "service_request_cancel_failed",
          "取消意愿暂时无法提交，请安全重试",
        ).message,
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="service-request-workspace">
        <LoadingState />
      </div>
    );
  }

  if (!workspace) {
    return (
      <div className="service-request-workspace">
        <div className="service-request-error" role="alert">
          <Warning size={22} weight="fill" aria-hidden />
          {error ?? "暂时无法读取客户服务工作区"}
        </div>
      </div>
    );
  }

  if (screenId === "WL-CUS02") {
    return (
      <div className="service-request-workspace">
        <ScreenHeader
          screenId={screenId}
          eyebrow={`${workspace.identity.displayName} / ${workspace.identity.role}`}
          title="站点与设备"
          description="只显示当前成员所属客户的站点与设备；设备状态、两类质保、服务合同和进行中请求分开呈现。"
        />
        {error ? (
          <div className="service-request-error" role="alert">
            <Warning size={22} weight="fill" aria-hidden />
            {error}
          </div>
        ) : null}
        {workspace.sites.map((site) => {
          const devices = workspace.devices.filter(
            (device) => device.siteId === site.id,
          );
          return (
            <section className="service-request-site" key={site.id}>
              <header>
                <div>
                  <span className="eyebrow">当前客户站点</span>
                  <h2>{site.name}</h2>
                  <p>
                    <MapPin size={16} weight="fill" aria-hidden />{" "}
                    {site.address}
                  </p>
                </div>
                <span>{devices.length} 台设备</span>
              </header>
              <div className="service-request-device-list">
                {devices.map((device) => (
                  <article
                    className="service-request-device-row"
                    key={device.id}
                  >
                    <div className="service-request-device-row__identity">
                      <span>第 {device.ordinal} 台设备</span>
                      <strong>{device.productModel}</strong>
                      <small>
                        {device.serialNumber} · {device.location}
                      </small>
                    </div>
                    <dl>
                      <div>
                        <dt>设备状态</dt>
                        <dd>
                          <Badge tone={statusTone(device.status)}>
                            {deviceStatusLabels[device.status]}
                          </Badge>
                        </dd>
                      </div>
                      <div>
                        <dt>设备质保</dt>
                        <dd>{warrantyLabel(device.deviceWarranty)}</dd>
                      </div>
                      <div>
                        <dt>安装质保</dt>
                        <dd>{warrantyLabel(device.installationWarranty)}</dd>
                      </div>
                      <div>
                        <dt>服务合同</dt>
                        <dd>
                          {device.serviceEntitlement.contractReference ??
                            "标准服务（无合同）"}
                        </dd>
                      </div>
                      <div>
                        <dt>请求记录</dt>
                        <dd>
                          {device.activeRequest
                            ? `${device.activeRequest.reference} · ${requestStatusLabel(device.activeRequest.status)}`
                            : device.latestRequest
                              ? `${device.latestRequest.reference} · ${requestStatusLabel(device.latestRequest.status)}`
                              : "无"}
                        </dd>
                      </div>
                    </dl>
                    <Button
                      variant="secondary"
                      onClick={() => openDevice(device.id, "WL-CUS03")}
                      aria-label={`查看第 ${device.ordinal} 台设备详情`}
                    >
                      查看设备 <ArrowRight size={17} aria-hidden />
                    </Button>
                  </article>
                ))}
              </div>
            </section>
          );
        })}
      </div>
    );
  }

  if (!selectedDevice) {
    return (
      <div className="service-request-workspace">
        <div className="service-request-error" role="alert">
          当前客户没有可用设备记录。
        </div>
      </div>
    );
  }

  if (screenId === "WL-CUS03") {
    return (
      <div className="service-request-workspace">
        <ScreenHeader
          screenId={screenId}
          eyebrow={`${selectedSite?.name ?? "当前站点"} / 第 ${selectedDevice.ordinal} 台设备`}
          title="设备详情"
          description="先核对设备与权益事实，再从这台设备发起服务请求。"
          action={
            <Button variant="secondary" onClick={() => onNavigate("WL-CUS02")}>
              <ArrowLeft size={17} aria-hidden /> 返回设备列表
            </Button>
          }
        />
        <section className="service-request-device-hero">
          <div className="service-request-device-hero__image">
            <Image
              src={equipmentImage}
              alt={`${selectedSite?.name ?? "客户站点"}第 ${selectedDevice.ordinal} 台 MC-AC7 充电设备`}
              priority
            />
            <span>真实演示设备合成图</span>
          </div>
          <div className="service-request-device-hero__facts">
            <span className="eyebrow">设备档案</span>
            <h2>{selectedDevice.productModel}</h2>
            <p>{selectedDevice.location}</p>
            <dl>
              <div>
                <dt>序列号</dt>
                <dd>{selectedDevice.serialNumber}</dd>
              </div>
              <div>
                <dt>站点</dt>
                <dd>{selectedSite?.name ?? "—"}</dd>
              </div>
              <div>
                <dt>位置</dt>
                <dd>{selectedDevice.location}</dd>
              </div>
            </dl>
          </div>
        </section>
        <section
          className="service-request-fact-ledger"
          aria-label="设备与服务事实"
        >
          <article>
            <span>01</span>
            <small>设备长期状态</small>
            <strong>{deviceStatusLabels[selectedDevice.status]}</strong>
            <p>该状态不等同于远程供电状态。</p>
          </article>
          <article>
            <span>02</span>
            <small>设备质保</small>
            <strong>{warrantyLabel(selectedDevice.deviceWarranty)}</strong>
            <p>仅为受理时费用判断事实之一。</p>
          </article>
          <article>
            <span>03</span>
            <small>安装质保</small>
            <strong>
              {warrantyLabel(selectedDevice.installationWarranty)}
            </strong>
            <p>与设备质保独立记录。</p>
          </article>
          <article>
            <span>04</span>
            <small>服务合同</small>
            <strong>
              {selectedDevice.serviceEntitlement.contractReference ??
                "无有效合同"}
            </strong>
            <p>
              {selectedDevice.serviceEntitlement.serviceLevel === "priority"
                ? "优先服务等级"
                : "标准服务等级"}
            </p>
          </article>
          <article>
            <span>05</span>
            <small>进行中请求</small>
            <strong>
              {selectedDevice.activeRequest?.reference ??
                selectedDevice.latestRequest?.reference ??
                "当前无请求记录"}
            </strong>
            <p>
              {selectedDevice.activeRequest
                ? requestStatusLabel(selectedDevice.activeRequest.status)
                : selectedDevice.latestRequest
                  ? `最近请求 · ${requestStatusLabel(selectedDevice.latestRequest.status)}`
                  : "可为这台设备提交新请求"}
            </p>
          </article>
        </section>
        <div className="service-request-primary-action">
          <div>
            <span className="eyebrow">下一步</span>
            <strong>
              {selectedDevice.activeRequest
                ? "这台设备已有进行中的服务请求"
                : "报告你实际观察到的现象"}
            </strong>
            <p>严重度与处理优先级由服务端依据事实判定，客户无需选择。</p>
          </div>
          <div className="service-request-action-buttons">
            {!selectedDevice.activeRequest && selectedDevice.latestRequest ? (
              <Button
                variant="secondary"
                onClick={() => {
                  setDetail(undefined);
                  setDetailLoading(true);
                  onNavigate("WL-CUS05");
                }}
              >
                查看最近请求
              </Button>
            ) : null}
            <Button
              onClick={() => {
                if (selectedDevice.activeRequest) {
                  setDetail(undefined);
                  setDetailLoading(true);
                  onNavigate("WL-CUS05");
                } else {
                  onNavigate("WL-CUS04");
                }
              }}
            >
              {selectedDevice.activeRequest ? "查看原请求" : "提交服务请求"}
              <ArrowRight size={18} aria-hidden />
            </Button>
          </div>
        </div>
      </div>
    );
  }

  if (screenId === "WL-CUS04") {
    return (
      <div className="service-request-workspace service-request-workspace--form">
        <ScreenHeader
          screenId={screenId}
          eyebrow={`${selectedSite?.name ?? "当前站点"} / 第 ${selectedDevice.ordinal} 台设备`}
          title="提交服务请求"
          description="只需报告可观察到的症状和事实；系统会在受理时判定处理级别并冻结权益与 SLA。"
          action={
            <Button variant="secondary" onClick={() => onNavigate("WL-CUS03")}>
              <ArrowLeft size={17} aria-hidden /> 返回设备详情
            </Button>
          }
        />
        {hasSafetySymptom ? (
          <SafetyGuidance deviceStatus={selectedDevice.status} />
        ) : null}
        {error ? (
          <div className="service-request-error" role="alert">
            <Warning size={22} weight="fill" aria-hidden /> {error}
          </div>
        ) : null}
        <div className="service-request-form-layout">
          <form
            className="service-request-form"
            onSubmit={(event) => {
              event.preventDefault();
              void submit();
            }}
          >
            <section className="service-request-form-section">
              <header>
                <span>01</span>
                <div>
                  <h2>选择观察到的症状</h2>
                  <p>可多选。选择焦味、烟雾或异常发热后会立即显示安全指引。</p>
                </div>
              </header>
              <fieldset className="service-request-symptoms">
                <legend className="sr-only">观察到的症状</legend>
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
            </section>
            <section className="service-request-form-section">
              <header>
                <span>02</span>
                <div>
                  <h2>描述发生的情况</h2>
                  <p>
                    建议包括发生时间、看到或闻到的现象，以及你已经采取的处置。
                  </p>
                </div>
              </header>
              <label className="service-request-description">
                <span>情况描述</span>
                <textarea
                  value={description}
                  onChange={(event) => {
                    setDescription(event.target.value);
                    setError(undefined);
                  }}
                  rows={5}
                  minLength={10}
                  maxLength={1000}
                  aria-describedby="service-request-description-hint"
                />
                <small id="service-request-description-hint">
                  {description.length} / 1000 字；请勿填写故障等级或处理优先级。
                </small>
              </label>
            </section>
            <section className="service-request-form-section">
              <header>
                <span>03</span>
                <div>
                  <h2>添加现场照片（可选）</h2>
                  <p>最多 3 张，每张不超过 5 MB。请在安全距离外拍摄。</p>
                </div>
              </header>
              <label className="service-request-upload">
                <Camera size={24} weight="duotone" aria-hidden />
                <span>
                  <strong>选择照片</strong>
                  <small>JPEG、PNG 或 WebP</small>
                </span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  multiple
                  onChange={(event) => chooseAttachments(event.target.files)}
                />
              </label>
              {attachments.length ? (
                <ul
                  className="service-request-attachments"
                  aria-label="已选照片"
                >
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
            <div className="service-request-mobile-actions">
              <Button type="submit" disabled={submitting}>
                {submitting ? (
                  <SpinnerGap
                    className="service-request-spinner"
                    size={19}
                    aria-hidden
                  />
                ) : (
                  <ShieldCheck size={19} weight="fill" aria-hidden />
                )}
                {submitting ? "正在安全受理…" : "确认并提交"}
              </Button>
            </div>
          </form>
          <aside className="service-request-review">
            <span className="eyebrow">受理前核对</span>
            <h2>第 {selectedDevice.ordinal} 台设备</h2>
            <p>{selectedDevice.location}</p>
            <dl>
              <div>
                <dt>设备序列号</dt>
                <dd>{selectedDevice.serialNumber}</dd>
              </div>
              <div>
                <dt>服务等级</dt>
                <dd>
                  {selectedDevice.serviceEntitlement.serviceLevel === "priority"
                    ? "优先服务"
                    : "标准服务"}
                </dd>
              </div>
              <div>
                <dt>费用判断</dt>
                <dd>受理后待诊断</dd>
              </div>
              <div>
                <dt>安全症状</dt>
                <dd>{hasSafetySymptom ? "已报告" : "未报告"}</dd>
              </div>
            </dl>
            <div className="service-request-review__boundary">
              <CheckCircle size={19} weight="fill" aria-hidden />
              <span>
                <strong>一次受理，一条事实链</strong>
                <small>
                  重复提交会返回原请求，不会创建第二个工单或 SLA 周期。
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
                <ShieldCheck size={19} weight="fill" aria-hidden />
              )}
              {submitting ? "正在安全受理…" : "确认并提交"}
            </Button>
          </aside>
        </div>
      </div>
    );
  }

  if (screenId === "WL-CUS06") {
    if (detail && !isManageableServiceRequestStatus(detail.request.status)) {
      return (
        <div className="service-request-workspace service-request-workspace--manage">
          <ScreenHeader
            screenId="WL-CUS06"
            eyebrow={`${workspace.identity.displayName} / 请求结果只读`}
            title="该请求已结束"
            description="服务商拒绝、取消或完成后的请求只保留事实与结果，不再接受补充或取消命令。"
            action={
              <Button
                variant="secondary"
                onClick={() => onNavigate("WL-CUS05")}
              >
                <ArrowLeft size={17} aria-hidden /> 返回请求详情
              </Button>
            }
          />
          <section className="service-request-empty">
            <ShieldCheck size={34} weight="duotone" aria-hidden />
            <h2>这是只读的历史请求</h2>
            <p>返回请求详情查看服务结果与客户时间线。</p>
            <Button onClick={() => onNavigate("WL-CUS05")}>查看请求详情</Button>
          </section>
        </div>
      );
    }
    return (
      <div className="service-request-workspace service-request-workspace--manage">
        <ScreenHeader
          screenId="WL-CUS06"
          eyebrow={`${workspace.identity.displayName} / 追加事实或取消意愿`}
          title="补充与取消"
          description="原始报修永久保留。你可以追加新观察和证据，或提出取消意愿，但不能改写已经提交的内容。"
          action={
            <Button variant="secondary" onClick={() => onNavigate("WL-CUS05")}>
              <ArrowLeft size={17} aria-hidden /> 返回请求详情
            </Button>
          }
        />
        {notice ? (
          <div className="service-request-notice" role="status">
            <CheckCircle size={22} weight="fill" aria-hidden /> {notice}
          </div>
        ) : null}
        {error ? (
          <div className="service-request-error" role="alert">
            <Warning size={22} weight="fill" aria-hidden /> {error}
          </div>
        ) : null}
        {isDetailLoading ? <LoadingState /> : null}
        {!isDetailLoading && !detail ? (
          <section className="service-request-empty">
            <Wrench size={34} weight="duotone" aria-hidden />
            <h2>没有可补充的进行中服务请求</h2>
            <p>返回设备列表选择一台设备，或先提交新的服务请求。</p>
            <Button onClick={() => onNavigate("WL-CUS02")}>返回设备列表</Button>
          </section>
        ) : null}
        {detail ? (
          <div className="service-request-manage-layout">
            <aside className="service-request-original-record">
              <div>
                <span className="eyebrow">原始报修 · 只读</span>
                <Badge tone="success">不可变</Badge>
              </div>
              <h2>{detail.request.reference}</h2>
              <p>{detail.request.description}</p>
              <dl>
                <div>
                  <dt>报告人</dt>
                  <dd>{detail.request.contactSnapshot.displayName}</dd>
                </div>
                <div>
                  <dt>来源</dt>
                  <dd>
                    {detail.request.origin.type === "assisted"
                      ? `调度代录 · ${detail.request.origin.recordedBy?.displayName ?? "罗宁"}`
                      : "客户门户"}
                  </dd>
                </div>
                <div>
                  <dt>受理时间</dt>
                  <dd>{formatServiceRequestDate(detail.request.acceptedAt)}</dd>
                </div>
                <div>
                  <dt>当前状态</dt>
                  <dd>{requestStatusLabel(detail.request.status)}</dd>
                </div>
              </dl>
              {detail.request.attachments.length ? (
                <ul className="service-request-record-files">
                  {detail.request.attachments.map((attachment) => (
                    <li key={attachment.id}>
                      <FileImage size={18} weight="duotone" aria-hidden />
                      <a href={attachment.downloadUrl} target="_blank">
                        {attachment.name}
                      </a>
                    </li>
                  ))}
                </ul>
              ) : (
                <small>原始报修未附照片</small>
              )}
            </aside>

            <main className="service-request-manage-panel">
              <div className="service-request-action-tabs" role="tablist">
                <button
                  type="button"
                  role="tab"
                  aria-selected={actionMode === "supplement"}
                  className={
                    actionMode === "supplement" ? "is-active" : undefined
                  }
                  onClick={() => {
                    setActionMode("supplement");
                    setError(undefined);
                    setNotice(undefined);
                  }}
                >
                  追加新情况
                  <small>保留为下一个不可变版本</small>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={actionMode === "cancel"}
                  className={actionMode === "cancel" ? "is-active" : undefined}
                  onClick={() => {
                    setActionMode("cancel");
                    setError(undefined);
                    setNotice(undefined);
                  }}
                >
                  提出取消
                  <small>立即停止未结束的 SLA</small>
                </button>
              </div>

              {actionMode === "supplement" ? (
                <form
                  className="service-request-manage-form"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void submitSupplement();
                  }}
                >
                  {hasSafetySymptom ? (
                    <SafetyGuidance deviceStatus={detail.device.status} />
                  ) : null}
                  <header>
                    <span className="eyebrow">
                      下一版本 V{detail.supplements.length + 1}
                    </span>
                    <h2>只填写这次新增观察</h2>
                    <p>
                      系统会重新判定严重度；安全症状可以升级处置，之后的普通补充不会降级已有安全历史。
                    </p>
                  </header>
                  <fieldset className="service-request-symptoms">
                    <legend className="sr-only">补充观察到的症状</legend>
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
                    <span>新增情况说明</span>
                    <textarea
                      value={description}
                      placeholder="例如：半小时前新增异常发热，已继续保持停用并设置隔离提示。"
                      rows={5}
                      minLength={10}
                      maxLength={1000}
                      onChange={(event) => {
                        setDescription(event.target.value);
                        setError(undefined);
                      }}
                    />
                    <small>{description.length} / 1000 字</small>
                  </label>
                  <label className="service-request-upload">
                    <Camera size={24} weight="duotone" aria-hidden />
                    <span>
                      <strong>添加新证据（可选）</strong>
                      <small>模拟资料 · 最多 3 张；原附件不会被替换</small>
                    </span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      multiple
                      onChange={(event) =>
                        chooseAttachments(event.target.files)
                      }
                    />
                  </label>
                  {attachments.length ? (
                    <ul
                      className="service-request-attachments"
                      aria-label="新增附件"
                    >
                      {attachments.map((file) => (
                        <li key={`${file.name}-${file.size}`}>
                          <FileImage size={18} weight="duotone" aria-hidden />
                          <span>{file.name}</span>
                          <small>
                            {(file.size / 1024 / 1024).toFixed(1)} MB
                          </small>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  <Button type="submit" disabled={submitting}>
                    {submitting ? (
                      <SpinnerGap
                        className="service-request-spinner"
                        size={19}
                        aria-hidden
                      />
                    ) : (
                      <ShieldCheck size={19} weight="fill" aria-hidden />
                    )}
                    {submitting ? "正在追加…" : "确认追加新版本"}
                  </Button>
                </form>
              ) : (
                <form
                  className="service-request-cancel-form"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void submitCancellation();
                  }}
                >
                  <header>
                    <span className="eyebrow">取消后果</span>
                    <h2>先停止计时，再核对未结责任</h2>
                    <p>
                      提交后会立即停止尚未结束的
                      SLA。没有现场工作或备件流转时直接形成客户取消结果；否则显示“取消处理中”。
                    </p>
                  </header>
                  <div className="service-request-cancel-consequences">
                    <article>
                      <strong>立即发生</strong>
                      <p>记录提交人和原因，停止响应与恢复 SLA。</p>
                    </article>
                    <article>
                      <strong>可能需要后续处理</strong>
                      <p>主管安全处置、现场工作确认或备件核对。</p>
                    </article>
                    <article>
                      <strong>不会发生</strong>
                      <p>不会删除原报修、补充版本或客户可见证据。</p>
                    </article>
                  </div>
                  <label className="service-request-description">
                    <span>取消原因</span>
                    <textarea
                      value={cancelReason}
                      rows={5}
                      minLength={8}
                      maxLength={500}
                      onChange={(event) => {
                        setCancelReason(event.target.value);
                        setError(undefined);
                      }}
                    />
                    <small>{cancelReason.length} / 500 字</small>
                  </label>
                  <div className="service-request-review__boundary">
                    <Warning size={19} weight="fill" aria-hidden />
                    <span>
                      <strong>提交的是取消意愿</strong>
                      <small>
                        若仍有责任待核对，页面会明确显示阻塞，不会提前标记为最终取消。
                      </small>
                    </span>
                  </div>
                  <Button
                    type="submit"
                    disabled={submitting || Boolean(detail.cancellation)}
                  >
                    {submitting ? (
                      <SpinnerGap
                        className="service-request-spinner"
                        size={19}
                        aria-hidden
                      />
                    ) : (
                      <Warning size={19} weight="fill" aria-hidden />
                    )}
                    {detail.cancellation
                      ? detail.cancellation.status === "pending"
                        ? "取消处理中"
                        : "取消已完成"
                      : submitting
                        ? "正在记录取消意愿…"
                        : "确认提出取消"}
                  </Button>
                </form>
              )}
            </main>
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <div className="service-request-workspace service-request-workspace--detail">
      <ScreenHeader
        screenId="WL-CUS05"
        eyebrow={`${workspace.identity.displayName} / 客户可见服务事实`}
        title="服务请求详情"
        description="设备、请求、工单、履约结果与客户确认保持为五个独立状态；客户时间线不混入内部审计。"
        action={
          <Button variant="secondary" onClick={() => onNavigate("WL-CUS02")}>
            <ArrowLeft size={17} aria-hidden /> 返回设备列表
          </Button>
        }
      />
      {notice ? (
        <div className="service-request-notice" role="status">
          <CheckCircle size={22} weight="fill" aria-hidden /> {notice}
        </div>
      ) : null}
      {error ? (
        <div className="service-request-error" role="alert">
          <Warning size={22} weight="fill" aria-hidden /> {error}
        </div>
      ) : null}
      {isDetailLoading ? <LoadingState /> : null}
      {!isDetailLoading && !detail ? (
        <section className="service-request-empty">
          <Wrench size={34} weight="duotone" aria-hidden />
          <h2>这台设备当前没有进行中的服务请求</h2>
          <p>你可以返回设备详情，报告实际观察到的现象。</p>
          <Button onClick={() => onNavigate("WL-CUS03")}>返回设备详情</Button>
        </section>
      ) : null}
      {detail ? (
        <>
          {detail.safetyGuidance ? (
            <SafetyGuidance deviceStatus={detail.device.status} />
          ) : null}
          <section className="service-request-detail-title">
            <div>
              <span className="eyebrow">服务请求</span>
              <h2>{detail.request.reference}</h2>
              <p>
                {detail.device.serialNumber} · {detail.device.location}
              </p>
            </div>
            <div>
              <Badge tone={detail.safetyHazard ? "danger" : "accent"}>
                {detail.safetyHazard ? "安全风险" : "标准受理"}
              </Badge>
              <strong>{requestStatusLabel(detail.request.status)}</strong>
              <small>
                受理于 {formatServiceRequestDate(detail.request.acceptedAt)}
              </small>
            </div>
          </section>
          {detail.cancellation ? (
            <section
              className={`service-request-cancellation-state service-request-cancellation-state--${detail.cancellation.status}`}
              role="status"
            >
              <div>
                <span className="eyebrow">客户取消意愿</span>
                <h2>
                  {detail.cancellation.status === "pending"
                    ? "取消处理中"
                    : "取消已完成"}
                </h2>
                <p>{detail.cancellation.reason}</p>
              </div>
              <div>
                <strong>
                  SLA 已于
                  {detail.sla.responseStoppedAt
                    ? ` ${formatServiceRequestDate(detail.sla.responseStoppedAt)} `
                    : "提交取消时"}
                  停止
                </strong>
                {detail.cancellation.blockers.length ? (
                  <ul>
                    {detail.cancellation.blockers.map((blocker) => (
                      <li key={blocker}>{cancellationBlockerLabel(blocker)}</li>
                    ))}
                  </ul>
                ) : (
                  <p>无现场或备件阻塞，已形成客户取消最终结果。</p>
                )}
              </div>
            </section>
          ) : null}
          <section className="service-request-report-ledger">
            <header>
              <div>
                <span className="eyebrow">报修事实台账</span>
                <h2>原始报告与补充版本分别保留</h2>
              </div>
              <Badge tone="success">不可变</Badge>
            </header>
            <article className="service-request-report-version">
              <div>
                <span>原始</span>
                <div>
                  <strong>{detail.request.contactSnapshot.displayName}</strong>
                  <small>
                    {detail.request.origin.type === "assisted"
                      ? `调度代录 · ${detail.request.origin.recordedBy?.displayName ?? "罗宁"}`
                      : "客户门户"}
                    {" · "}
                    {formatServiceRequestDate(detail.request.acceptedAt)}
                  </small>
                </div>
              </div>
              <p>{detail.request.description}</p>
            </article>
            {detail.supplements.map((supplement) => (
              <article
                className="service-request-report-version"
                key={supplement.id}
              >
                <div>
                  <span>V{supplement.version}</span>
                  <div>
                    <strong>{supplement.submittedBy.displayName}</strong>
                    <small>
                      {supplement.source === "assisted"
                        ? `调度代录 · ${supplement.reportContactSnapshot?.displayName ?? "报告联系人"} · ${assistedSourceLabel(supplement.sourceChannel)}`
                        : "客户门户"}
                      {" · "}
                      {formatServiceRequestDate(supplement.submittedAt)}
                    </small>
                  </div>
                </div>
                <p>{supplement.description}</p>
                <small>
                  症状：
                  {supplement.symptoms
                    .map(
                      (symptom) =>
                        serviceRequestSymptomOptions.find(
                          (option) => option.value === symptom,
                        )?.label ?? symptom,
                    )
                    .join("、")}
                </small>
                {supplement.attachments.length ? (
                  <ul className="service-request-record-files">
                    {supplement.attachments.map((attachment) => (
                      <li key={attachment.id}>
                        <FileImage size={18} weight="duotone" aria-hidden />
                        <a href={attachment.downloadUrl} target="_blank">
                          {attachment.name}
                        </a>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </article>
            ))}
          </section>
          {detail.request.attachments.length ? (
            <section
              className="service-request-attachment-records"
              aria-labelledby="service-request-attachment-title"
            >
              <div>
                <span className="eyebrow">私有附件</span>
                <h2 id="service-request-attachment-title">现场照片</h2>
              </div>
              <ul>
                {detail.request.attachments.map((attachment) => (
                  <li key={attachment.id}>
                    <span>
                      <strong>{attachment.name}</strong>
                      <small>
                        {(attachment.sizeBytes / 1024).toFixed(1)} KB ·
                        已移除图片元数据
                      </small>
                    </span>
                    <a href={attachment.downloadUrl} target="_blank">
                      查看原始证据
                    </a>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          <section
            className="service-request-dimensions"
            aria-label="服务状态五维视图"
          >
            <article>
              <span>01</span>
              <small>设备状态</small>
              <strong>{deviceStatusLabels[detail.device.status]}</strong>
              <p>远程供电状态：未知</p>
            </article>
            <article>
              <span>02</span>
              <small>请求状态</small>
              <strong>{requestStatusLabel(detail.request.status)}</strong>
              <p>版本 {detail.request.stateVersion}</p>
            </article>
            <article>
              <span>03</span>
              <small>工单状态</small>
              <strong>{detail.workOrder?.reference ?? "待创建"}</strong>
              <p>{detail.workOrder?.status ?? "尚无工单"}</p>
            </article>
            <article>
              <span>04</span>
              <small>履约结果</small>
              <strong>
                {detail.fulfillmentResult?.type === "customer_cancelled"
                  ? "客户取消 · 最终"
                  : detail.fulfillmentResult?.type === "provider_rejected"
                    ? `服务商拒绝 · ${providerRejectionReasonLabel(
                        detail.fulfillmentResult.reasonCode,
                      )}`
                    : detail.fulfillmentResult
                      ? "已记录"
                      : "待工程师记录"}
              </strong>
              <p>
                {detail.fulfillmentResult?.type === "provider_rejected"
                  ? detail.fulfillmentResult.reasonDetail
                  : "与工单状态独立"}
              </p>
            </article>
            <article>
              <span>05</span>
              <small>客户确认</small>
              <strong>
                {detail.customerConfirmation?.result === "not_applicable"
                  ? detail.fulfillmentResult?.type === "provider_rejected"
                    ? "服务拒绝后不适用"
                    : "取消后不适用"
                  : detail.customerConfirmation
                    ? "已确认"
                    : "尚未确认"}
              </strong>
              <p>不会由履约结果自动代替</p>
            </article>
          </section>
          <section className="service-request-sla">
            <header>
              <div>
                <span className="eyebrow">
                  双 SLA 时钟 · 第 {detail.sla.cycleNumber} 周期
                </span>
                <h2>响应与恢复分别计时</h2>
              </div>
              <Badge>{detail.sla.appliedCalendarVersion}</Badge>
            </header>
            <div>
              <article>
                <ClockCountdown size={25} weight="duotone" aria-hidden />
                <span>响应目标</span>
                <strong>
                  {formatServiceMinutes(detail.sla.responseTargetMinutes)}
                </strong>
                <dl>
                  <div>
                    <dt>起算</dt>
                    <dd>
                      {formatServiceRequestDate(detail.sla.responseStartedAt)}
                    </dd>
                  </div>
                  <div>
                    <dt>截止</dt>
                    <dd>
                      {formatServiceRequestDate(detail.sla.responseDueAt)}
                    </dd>
                  </div>
                  <div>
                    <dt>结果</dt>
                    <dd>
                      {detail.sla.responseResult === "cancelled"
                        ? "因客户取消停止"
                        : (detail.sla.responseResult ?? "计时中")}
                    </dd>
                  </div>
                </dl>
              </article>
              {detail.sla.restorationTargetMinutes !== null &&
              detail.sla.restorationStartedAt &&
              detail.sla.restorationDueAt ? (
                <article>
                  <Wrench size={25} weight="duotone" aria-hidden />
                  <span>恢复目标</span>
                  <strong>
                    {formatServiceMinutes(detail.sla.restorationTargetMinutes)}
                  </strong>
                  <dl>
                    <div>
                      <dt>起算</dt>
                      <dd>
                        {formatServiceRequestDate(
                          detail.sla.restorationStartedAt,
                        )}
                      </dd>
                    </div>
                    <div>
                      <dt>截止</dt>
                      <dd>
                        {formatServiceRequestDate(detail.sla.restorationDueAt)}
                      </dd>
                    </div>
                    <div>
                      <dt>结果</dt>
                      <dd>
                        {detail.sla.restorationResult === "cancelled"
                          ? "因客户取消停止"
                          : (detail.sla.restorationResult ?? "计时中")}
                      </dd>
                    </div>
                  </dl>
                </article>
              ) : (
                <article>
                  <Wrench size={25} weight="duotone" aria-hidden />
                  <span>恢复目标</span>
                  <strong>不适用</strong>
                  <p>咨询维护只承诺响应时限，不启动恢复计时。</p>
                </article>
              )}
            </div>
          </section>
          <section className="service-request-snapshot">
            <header>
              <div>
                <span className="eyebrow">受理时权益快照</span>
                <h2>冻结事实，不随当前合同变化</h2>
              </div>
              <Badge tone="success">不可变</Badge>
            </header>
            <dl>
              <div>
                <dt>服务等级</dt>
                <dd>
                  {detail.entitlementSnapshot.serviceLevel === "priority"
                    ? "优先服务"
                    : "标准服务"}
                </dd>
              </div>
              <div>
                <dt>合同版本</dt>
                <dd>
                  {detail.entitlementSnapshot.contractVersionNumber
                    ? `V${detail.entitlementSnapshot.contractVersionNumber}`
                    : "无有效合同"}
                </dd>
              </div>
              <div>
                <dt>设备质保</dt>
                <dd>
                  {detail.entitlementSnapshot.deviceWarranty
                    ? "已冻结"
                    : "无有效质保"}
                </dd>
              </div>
              <div>
                <dt>安装质保</dt>
                <dd>
                  {detail.entitlementSnapshot.installationWarranty
                    ? "已冻结"
                    : "无有效质保"}
                </dd>
              </div>
              <div>
                <dt>服务日历</dt>
                <dd>{detail.entitlementSnapshot.serviceCalendarVersion}</dd>
              </div>
              <div>
                <dt>费用责任</dt>
                <dd>待诊断</dd>
              </div>
            </dl>
          </section>
          <section className="service-request-timeline" id="customer-timeline">
            <header>
              <div>
                <span className="eyebrow">客户时间线</span>
                <h2>只显示客户可见事件</h2>
              </div>
              <a href="#customer-timeline">复制此处定位</a>
            </header>
            <ol>
              {detail.timeline.map((event) => (
                <li key={event.id}>
                  <span aria-hidden />
                  <div>
                    <strong>{event.summary}</strong>
                    <small>{formatServiceRequestDate(event.occurredAt)}</small>
                  </div>
                </li>
              ))}
            </ol>
          </section>
          <div className="service-request-detail-actions">
            <Button variant="secondary" onClick={() => onNavigate("WL-CUS02")}>
              返回设备列表
            </Button>
            {!detail.cancellation &&
            isManageableServiceRequestStatus(detail.request.status) ? (
              <Button
                variant="secondary"
                onClick={() => {
                  setSymptoms([]);
                  setDescription("");
                  setAttachments([]);
                  setError(undefined);
                  setNotice(undefined);
                  onNavigate("WL-CUS06");
                }}
              >
                补充或取消
              </Button>
            ) : null}
            <Button
              onClick={() =>
                document
                  .getElementById("customer-timeline")
                  ?.scrollIntoView({ behavior: "smooth" })
              }
            >
              查看客户时间线 <ArrowRight size={17} aria-hidden />
            </Button>
          </div>
        </>
      ) : null}
    </div>
  );
}
