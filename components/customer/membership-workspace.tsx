"use client";

import {
  ArrowRight,
  CheckCircle,
  Clock,
  EnvelopeSimple,
  Prohibit,
  ShieldCheck,
  UserMinus,
  UserCircle,
  UsersThree,
  Warning,
  X,
} from "@phosphor-icons/react";
import Image, { type StaticImageData } from "next/image";
import {
  type FormEvent,
  type MutableRefObject,
  useEffect,
  useRef,
  useState,
} from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  normalizeApiError,
  type ApiError,
  type SandboxResponse,
} from "@/lib/demo-api";
import {
  createPortalInvitation,
  deactivatePortalMembership,
  readCustomerPortalAccess,
  revokePortalInvitation,
  type CustomerPortalAccess,
  type PortalInvitation,
  type PortalMembership,
} from "@/lib/membership-api";
import tangWei from "@/product-ui/prototype/public/assets/avatars/tang-wei.jpg";
import zhouLan from "@/product-ui/prototype/public/assets/avatars/zhou-lan.jpg";

type LoadState =
  | { status: "loading" }
  | { status: "ready"; data: CustomerPortalAccess }
  | { status: "error"; error: ApiError };

type ConfirmedAction =
  | { type: "revoke"; invitation: PortalInvitation }
  | { type: "deactivate"; membership: PortalMembership };

const statusLabels = {
  pending: "待接受",
  accepted: "已接受",
  expired: "已过期",
  revoked: "已撤销",
} as const;

function formatDateTime(value: string) {
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(value));
}

function commandKeyFor(
  ref: MutableRefObject<{ fingerprint: string; key: string } | null>,
  fingerprint: string,
) {
  if (ref.current?.fingerprint === fingerprint) return ref.current.key;
  const command = { fingerprint, key: crypto.randomUUID() };
  ref.current = command;
  return command.key;
}

const memberPortraits: Record<string, StaticImageData> = {
  周岚: zhouLan,
  唐唯: tangWei,
};

function PortalAccessStatus({
  error,
  onRetry,
  onOpenRoleSwitcher,
}: {
  error?: ApiError;
  onRetry(): void;
  onOpenRoleSwitcher(): void;
}) {
  const forbidden = error?.error === "action_forbidden";
  return (
    <div className="screen-content portal-access-screen">
      <header className="page-header">
        <div className="page-header__main">
          <div className="page-header__meta">
            <span>WL-CUS14</span>
            <Badge tone="accent">P1</Badge>
          </div>
          <span className="eyebrow">客户成员关系 · 服务端权限</span>
          <h1>{forbidden ? "当前角色不能管理成员" : "正在读取客户成员"}</h1>
          <p>
            {forbidden
              ? "客户操作员可以查看客户资料、提交服务请求和执行服务验收，但成员管理只允许客户管理员。"
              : (error?.message ?? "正在从当前客户范围读取邀请与成员状态。")}
          </p>
        </div>
      </header>
      {forbidden ? (
        <section className="surface portal-permission-explanation" role="alert">
          <Prohibit size={27} weight="duotone" aria-hidden="true" />
          <span>
            <strong>唐唯没有成员管理权限</strong>
            <small>
              导航不会显示成员入口；直接访问和直接命令也由服务端返回
              403。可切换到周岚继续。
            </small>
          </span>
          <Button variant="secondary" onClick={onOpenRoleSwitcher}>
            切换到周岚
          </Button>
        </section>
      ) : error ? (
        <section className="surface portal-permission-explanation" role="alert">
          <Warning size={27} weight="duotone" aria-hidden="true" />
          <span>
            <strong>{error.message}</strong>
            <small>
              {error.correlationId
                ? `关联编号 ${error.correlationId}`
                : "输入与当前页面状态均已保留。"}
            </small>
          </span>
          <Button variant="secondary" onClick={onRetry}>
            重新读取
          </Button>
        </section>
      ) : (
        <section className="surface portal-loading" role="status">
          <Clock size={25} weight="duotone" aria-hidden="true" />
          <span>正在核对成员状态、邀请截止与当前角色边界…</span>
        </section>
      )}
    </div>
  );
}

function PortalCommandDialog({
  action,
  pending,
  error,
  onClose,
  onSubmit,
}: {
  action: ConfirmedAction;
  pending: boolean;
  error?: ApiError;
  onClose(): void;
  onSubmit(reason?: string): void;
}) {
  const dialogRef = useRef<HTMLElement>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  const [reason, setReason] = useState("");

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const frame = window.requestAnimationFrame(() => {
      dialogRef.current
        ?.querySelector<HTMLElement>("[data-initial-focus]")
        ?.focus();
    });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !pending) onClose();
      if (event.key !== "Tab") return;
      const focusable = Array.from(
        dialogRef.current?.querySelectorAll<HTMLElement>(
          'button:not([disabled]), input:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ) ?? [],
      );
      const first = focusable[0];
      const last = focusable.at(-1);
      if (!first || !last) return;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.cancelAnimationFrame(frame);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [onClose, pending]);

  useEffect(() => {
    if (!error) return;
    const frame = window.requestAnimationFrame(() => errorRef.current?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, [error]);

  const isDeactivate = action.type === "deactivate";
  const subject =
    action.type === "revoke"
      ? action.invitation.inviteeName
      : action.membership.displayName;
  return (
    <div
      className="lead-dialog-overlay"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !pending) onClose();
      }}
    >
      <section
        ref={dialogRef}
        className="lead-dialog portal-command-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="portal-command-title"
      >
        <header className="lead-dialog__header">
          <div>
            <span className="eyebrow">正式业务命令 · 在线提交</span>
            <h2 id="portal-command-title">
              {isDeactivate ? `停用 ${subject}` : `撤销 ${subject} 的邀请`}
            </h2>
          </div>
          <button
            className="icon-button"
            type="button"
            aria-label="关闭确认面板"
            disabled={pending}
            onClick={onClose}
          >
            <X size={20} aria-hidden="true" />
          </button>
        </header>
        <div className="portal-command-consequence">
          <Warning size={22} weight="duotone" aria-hidden="true" />
          <span>
            <strong>
              {isDeactivate
                ? "成员将立即失去客户访问"
                : "原一次性令牌将立即失效"}
            </strong>
            <small>
              {isDeactivate
                ? "历史成员关系会保留；系统会在事务中再次检查最后一名有效客户管理员。"
                : "邀请记录与截止时间会保留为已撤销，不会删除或复用原令牌。"}
            </small>
          </span>
        </div>
        {isDeactivate ? (
          <label className="portal-reason-field">
            <span>停用原因</span>
            <textarea
              data-initial-focus
              required
              rows={3}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder="说明职责调整或访问结束的业务原因"
            />
          </label>
        ) : null}
        {error ? (
          <div
            ref={errorRef}
            className="lead-form-error"
            role="alert"
            tabIndex={-1}
          >
            <Warning size={19} aria-hidden="true" />
            <span>
              <strong>{error.message}</strong>
              <small>当前命令标识与输入已保留，可安全重试。</small>
            </span>
          </div>
        ) : null}
        <footer className="lead-dialog__actions">
          <Button
            data-initial-focus={!isDeactivate ? "true" : undefined}
            variant="secondary"
            disabled={pending}
            onClick={onClose}
          >
            返回
          </Button>
          <Button
            variant="danger"
            disabled={pending || (isDeactivate && reason.trim().length < 4)}
            onClick={() => onSubmit(isDeactivate ? reason : undefined)}
          >
            {pending
              ? "正在提交…"
              : isDeactivate
                ? "确认停用成员"
                : "确认撤销邀请"}
          </Button>
        </footer>
      </section>
    </div>
  );
}

export function MembershipWorkspace({
  sandbox,
  customerKey,
  screenId,
  onOpenRoleSwitcher,
}: {
  sandbox: SandboxResponse;
  customerKey: string;
  screenId: "WL-SAL11" | "WL-CUS14" | "WL-SUP03";
  onOpenRoleSwitcher(): void;
}) {
  const [revision, setRevision] = useState(0);
  const [state, setState] = useState<LoadState>({ status: "loading" });
  const [inviteeName, setInviteeName] = useState("");
  const [inviteeEmail, setInviteeEmail] = useState("");
  const [recoveryReason, setRecoveryReason] = useState("");
  const [pending, setPending] = useState(false);
  const [formError, setFormError] = useState<ApiError>();
  const [resultMessage, setResultMessage] = useState<string>();
  const [confirmedAction, setConfirmedAction] = useState<ConfirmedAction>();
  const [actionError, setActionError] = useState<ApiError>();
  const formErrorRef = useRef<HTMLDivElement>(null);
  const invitationCommand = useRef<{ fingerprint: string; key: string } | null>(
    null,
  );
  const actionCommand = useRef<{ fingerprint: string; key: string } | null>(
    null,
  );

  useEffect(() => {
    const controller = new AbortController();
    void readCustomerPortalAccess(customerKey, controller.signal)
      .then((data) => setState({ status: "ready", data }))
      .catch((value: unknown) => {
        if (controller.signal.aborted) return;
        setState({
          status: "error",
          error: normalizeApiError(
            value,
            "customer_portal_access_failed",
            "暂时无法读取客户成员与邀请",
          ),
        });
      });
    return () => controller.abort();
  }, [customerKey, revision]);

  useEffect(() => {
    if (!formError) return;
    const frame = window.requestAnimationFrame(() =>
      formErrorRef.current?.focus(),
    );
    return () => window.cancelAnimationFrame(frame);
  }, [formError]);

  if (state.status !== "ready") {
    return (
      <PortalAccessStatus
        error={state.status === "error" ? state.error : undefined}
        onRetry={() => {
          setState({ status: "loading" });
          setRevision((value) => value + 1);
        }}
        onOpenRoleSwitcher={onOpenRoleSwitcher}
      />
    );
  }

  const access = state.data;
  const capabilities = access.capabilities;
  const activeAdministrators = access.members.filter(
    (membership) =>
      membership.membershipRole === "customer_admin" &&
      membership.status === "active",
  ).length;
  const canCreateInvitation =
    capabilities.canInviteFirstAdmin ||
    capabilities.canInviteOperator ||
    capabilities.canRecoverAdministrator;
  const invitationLabel = capabilities.canInviteFirstAdmin
    ? "发送首位管理员邀请"
    : capabilities.canRecoverAdministrator
      ? "发起恢复管理员邀请"
      : "邀请客户操作员";
  const heading =
    screenId === "WL-SAL11"
      ? "首位客户管理员邀请"
      : screenId === "WL-SUP03"
        ? "客户管理员入口恢复"
        : "客户成员";

  const submitInvitation = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const payload = {
      inviteeName: inviteeName.trim(),
      inviteeEmail: inviteeEmail.trim().toLowerCase(),
      ...(capabilities.canRecoverAdministrator
        ? { reason: recoveryReason.trim() }
        : {}),
    };
    const fingerprint = JSON.stringify(payload);
    setPending(true);
    setFormError(undefined);
    setResultMessage(undefined);
    try {
      const result = await createPortalInvitation(sandbox, customerKey, {
        ...payload,
        idempotencyKey: commandKeyFor(invitationCommand, fingerprint),
      });
      setResultMessage(
        result.replayed
          ? "已返回原邀请结果，没有生成第二个令牌。"
          : `${result.invitation.inviteeName} 的邀请已发出，截止 ${formatDateTime(result.invitation.expiresAt)}。`,
      );
      invitationCommand.current = null;
      setInviteeName("");
      setInviteeEmail("");
      setRecoveryReason("");
      setRevision((value) => value + 1);
    } catch (value: unknown) {
      setFormError(
        normalizeApiError(
          value,
          "portal_invitation_create_failed",
          "门户邀请暂时无法创建，请保留输入并安全重试",
        ),
      );
    } finally {
      setPending(false);
    }
  };

  const submitConfirmedAction = async (reason?: string) => {
    if (!confirmedAction) return;
    const fingerprint = JSON.stringify({
      type: confirmedAction.type,
      id:
        confirmedAction.type === "revoke"
          ? confirmedAction.invitation.id
          : confirmedAction.membership.id,
      version:
        confirmedAction.type === "revoke"
          ? confirmedAction.invitation.version
          : confirmedAction.membership.version,
      reason: reason?.trim() ?? null,
    });
    setPending(true);
    setActionError(undefined);
    try {
      if (confirmedAction.type === "revoke") {
        await revokePortalInvitation(
          sandbox,
          customerKey,
          confirmedAction.invitation.id,
          {
            expectedVersion: confirmedAction.invitation.version,
            idempotencyKey: commandKeyFor(actionCommand, fingerprint),
          },
        );
        setResultMessage("待接受邀请已撤销，原令牌不能再使用。");
      } else {
        await deactivatePortalMembership(
          sandbox,
          customerKey,
          confirmedAction.membership.id,
          {
            expectedVersion: confirmedAction.membership.version,
            idempotencyKey: commandKeyFor(actionCommand, fingerprint),
            reason: reason?.trim() ?? "",
          },
        );
        setResultMessage("客户成员关系已停用，历史记录继续保留。");
      }
      actionCommand.current = null;
      setConfirmedAction(undefined);
      setRevision((value) => value + 1);
    } catch (value: unknown) {
      setActionError(
        normalizeApiError(
          value,
          "portal_command_failed",
          "门户命令暂时无法提交，请保留当前输入并安全重试",
        ),
      );
    } finally {
      setPending(false);
    }
  };

  return (
    <div className="screen-content portal-access-screen">
      <header className="page-header">
        <div className="page-header__main">
          <div className="page-header__meta">
            <span>{screenId}</span>
            <Badge tone="accent">P1</Badge>
            <Badge tone="neutral">{access.members.length} 名成员</Badge>
          </div>
          <span className="eyebrow">
            {access.identity.displayName} / {access.identity.role} ·{" "}
            {access.customer.displayName}
          </span>
          <h1>{heading}</h1>
          <p>邀请、成员状态与最后管理员保护均由服务端成员关系推导。</p>
        </div>
      </header>

      <section className="portal-rule-strip" aria-label="客户门户规则">
        <span>
          <Clock size={20} weight="duotone" aria-hidden="true" />
          <small>邀请截止</small>
          <strong>创建后 24 小时</strong>
        </span>
        <span>
          <EnvelopeSimple size={20} weight="duotone" aria-hidden="true" />
          <small>一次性令牌</small>
          <strong>发起人不可查看</strong>
        </span>
        <span>
          <ShieldCheck size={20} weight="duotone" aria-hidden="true" />
          <small>管理员保护</small>
          <strong>至少保留 1 名有效管理员</strong>
        </span>
      </section>

      {resultMessage ? (
        <div className="lead-command-result" role="status">
          <CheckCircle size={20} weight="fill" aria-hidden="true" />
          <span>
            <strong>业务事实已提交</strong>
            <small>{resultMessage}</small>
          </span>
        </div>
      ) : null}

      <div className="portal-access-grid">
        <section className="surface ledger-panel portal-members-panel">
          <div className="lead-section-heading">
            <div>
              <span className="eyebrow">一个客户可有多名门户用户</span>
              <h2>当前成员</h2>
            </div>
            <Badge tone="neutral">{activeAdministrators} 名有效管理员</Badge>
          </div>
          {access.members.length === 0 ? (
            <div className="lead-inline-empty">
              <UsersThree size={22} weight="duotone" aria-hidden="true" />
              <span>
                <strong>尚无客户成员</strong>
                <small>销售只能从这里发出首位客户管理员邀请。</small>
              </span>
            </div>
          ) : (
            <div className="portal-member-list">
              {access.members.map((membership) => {
                const portrait = memberPortraits[membership.displayName];
                const isLastAdministrator =
                  membership.status === "active" &&
                  membership.membershipRole === "customer_admin" &&
                  activeAdministrators === 1;
                return (
                  <article key={membership.id}>
                    {portrait ? (
                      <Image
                        className="portal-member-avatar"
                        src={portrait}
                        width={42}
                        height={42}
                        alt=""
                      />
                    ) : (
                      <UserCircle
                        className="portal-member-avatar portal-member-avatar--icon"
                        size={42}
                        weight="duotone"
                        aria-hidden="true"
                      />
                    )}
                    <span>
                      <strong>{membership.displayName}</strong>
                      <small>{membership.email}</small>
                      <small>
                        加入于 {formatDateTime(membership.activatedAt)} · V
                        {membership.version}
                      </small>
                    </span>
                    <div className="portal-member-state">
                      <Badge
                        tone={
                          membership.status === "active" ? "success" : "neutral"
                        }
                      >
                        {membership.status === "active" ? "有效" : "已停用"}
                      </Badge>
                      <Badge tone="neutral">
                        {membership.membershipRole === "customer_admin"
                          ? "客户管理员"
                          : "客户操作员"}
                      </Badge>
                    </div>
                    {capabilities.canDeactivateMember &&
                    membership.status === "active" ? (
                      <button
                        className="portal-row-command"
                        type="button"
                        disabled={isLastAdministrator}
                        aria-label={
                          isLastAdministrator
                            ? `${membership.displayName} 是最后一名有效客户管理员，不能停用`
                            : `停用 ${membership.displayName} 的客户成员关系`
                        }
                        title={
                          isLastAdministrator
                            ? "至少保留一名有效客户管理员"
                            : undefined
                        }
                        onClick={() => {
                          setActionError(undefined);
                          setConfirmedAction({
                            type: "deactivate",
                            membership,
                          });
                        }}
                      >
                        <UserMinus size={18} aria-hidden="true" />
                        {isLastAdministrator ? "最后管理员" : "停用"}
                      </button>
                    ) : null}
                  </article>
                );
              })}
            </div>
          )}
        </section>

        <aside className="portal-access-aside">
          <form
            className="surface ledger-panel portal-invite-form"
            onSubmit={submitInvitation}
          >
            <span className="eyebrow">当前唯一主要动作</span>
            <h2>{invitationLabel}</h2>
            {canCreateInvitation ? (
              <>
                <label>
                  <span>受邀人称谓</span>
                  <input
                    required
                    minLength={2}
                    value={inviteeName}
                    onChange={(event) => setInviteeName(event.target.value)}
                    placeholder="仅使用合成演示称谓"
                  />
                </label>
                <label>
                  <span>合成收件地址</span>
                  <input
                    required
                    type="email"
                    value={inviteeEmail}
                    onChange={(event) => setInviteeEmail(event.target.value)}
                    placeholder="name@example.invalid"
                  />
                </label>
                {capabilities.canRecoverAdministrator ? (
                  <label>
                    <span>恢复原因</span>
                    <textarea
                      required
                      minLength={4}
                      rows={3}
                      value={recoveryReason}
                      onChange={(event) =>
                        setRecoveryReason(event.target.value)
                      }
                      placeholder="说明唯一管理员为什么无法访问"
                    />
                  </label>
                ) : null}
                <div className="portal-token-boundary">
                  <ShieldCheck size={20} weight="duotone" aria-hidden="true" />
                  <span>
                    <strong>令牌明文不会显示在此页面</strong>
                    <small>服务商人员和主管都不能代替受邀人接受邀请。</small>
                  </span>
                </div>
                {formError ? (
                  <div
                    ref={formErrorRef}
                    className="lead-form-error"
                    role="alert"
                    tabIndex={-1}
                  >
                    <Warning size={18} aria-hidden="true" />
                    <span>
                      <strong>{formError.message}</strong>
                      <small>输入与命令标识已保留，可安全重试。</small>
                    </span>
                  </div>
                ) : null}
                <Button type="submit" disabled={pending}>
                  {pending ? "正在提交…" : invitationLabel}
                  <ArrowRight size={17} aria-hidden="true" />
                </Button>
              </>
            ) : (
              <div className="portal-disabled-reason">
                <Prohibit size={22} weight="duotone" aria-hidden="true" />
                <span>
                  <strong>当前状态不允许发出邀请</strong>
                  <small>
                    {screenId === "WL-SAL11"
                      ? "该客户已经有有效管理员；后续操作员由客户管理员邀请。"
                      : "恢复邀请只在客户恰好只有一名有效管理员时开放。"}
                  </small>
                </span>
              </div>
            )}
          </form>

          <section className="surface ledger-panel portal-invitations-panel">
            <div className="lead-section-heading">
              <div>
                <span className="eyebrow">保留全部状态</span>
                <h2>邀请记录</h2>
              </div>
            </div>
            {access.invitations.length === 0 ? (
              <p className="portal-empty-copy">当前客户还没有门户邀请。</p>
            ) : (
              <div className="portal-invitation-list">
                {access.invitations.map((invitation) => {
                  const canRevoke =
                    invitation.status === "pending" &&
                    ((access.identity.identityKey === "sales" &&
                      invitation.invitationKind === "initial_admin") ||
                      (access.identity.identityKey === "customer_admin" &&
                        invitation.invitationKind === "member") ||
                      (access.identity.identityKey === "supervisor" &&
                        invitation.invitationKind === "recovery"));
                  return (
                    <article key={invitation.id}>
                      <span>
                        <strong>{invitation.inviteeName}</strong>
                        <small>{invitation.inviteeEmail}</small>
                        <small>
                          截止 {formatDateTime(invitation.expiresAt)} · V
                          {invitation.version}
                        </small>
                        {invitation.reason ? (
                          <small>原因：{invitation.reason}</small>
                        ) : null}
                      </span>
                      <Badge
                        tone={
                          invitation.status === "accepted"
                            ? "success"
                            : invitation.status === "pending"
                              ? "accent"
                              : "neutral"
                        }
                      >
                        {statusLabels[invitation.status]}
                      </Badge>
                      {canRevoke ? (
                        <button
                          className="portal-row-command"
                          type="button"
                          onClick={() => {
                            setActionError(undefined);
                            setConfirmedAction({ type: "revoke", invitation });
                          }}
                        >
                          撤销
                        </button>
                      ) : null}
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        </aside>
      </div>

      {confirmedAction ? (
        <PortalCommandDialog
          action={confirmedAction}
          pending={pending}
          error={actionError}
          onClose={() => {
            setConfirmedAction(undefined);
            setActionError(undefined);
            actionCommand.current = null;
          }}
          onSubmit={(reason) => void submitConfirmedAction(reason)}
        />
      ) : null}
    </div>
  );
}
