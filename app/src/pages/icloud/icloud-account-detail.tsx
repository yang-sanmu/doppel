import {
  Activity,
  CheckCircle2,
  Clock,
  ExternalLink,
  Loader2,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  Square,
  Tag,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { StatusDot } from "@/components/ui/status-dot";
import { cn } from "@/lib/utils";
import {
  ACTION_RUNNING_TEXT,
  SITE_DOMAIN,
  STATUS,
  countCloudEmails,
  countUsage,
  hasAccountStrategyOverrides,
  isAccountCapReached,
  isAccountNeedsLogin,
  parseBatchProgress,
  resolveSite,
  scheduleSummaryText,
  statusIndicator,
  strategySummary,
  time,
  type AccountPanelProps,
} from "./icloud-shared";

/** 单账号视图：该账号的全部操作与状态收拢在同一面板内。 */
export function IcloudAccountDetail({
  account,
  runtime,
  networkLabel,
  disabled,
  mutating,
  connected,
  isDeletingBackground,
  onPerform,
  onStop,
  onConfig,
  onRename,
  onRemove,
  onAcknowledge,
}: AccountPanelProps) {
  const { action: activeAction, busy, running, effectiveStatus } = runtime;
  const needsLogin = isAccountNeedsLogin(account);
  const indicator = statusIndicator(effectiveStatus, running);
  const roundRunning = activeAction === "runNow" || (!activeAction && effectiveStatus === "running");
  const batchProgress = roundRunning ? parseBatchProgress(account.lastMessage, account.config) : null;
  const canRemove =
    !disabled && !busy && !account.browserOpen && !isDeletingBackground && !mutating;
  const capReached = isAccountCapReached(account);
  const cloudCount = countCloudEmails(account.emails);
  const maxEmailCount = account.config.maxEmailCount ?? null;
  const hasOverrides = hasAccountStrategyOverrides(account.config);
  const { unused: unusedCount, used: usedCount, unknown: unknownCount } = countUsage(account.emails);
  const runningHeadline = activeAction
    ? ACTION_RUNNING_TEXT[activeAction]
    : account.status === "running"
    ? `正在执行自动申请（${strategySummary(account.config)}）…`
    : "正在后台处理 iCloud 任务…";

  return (
    <>
      <section
        aria-label={`账号详情：${account.displayName}`}
        className={cn(
          "relative overflow-hidden rounded-panel border bg-panel transition-colors",
          running ? "border-info shadow-panel" : "border-subtle"
        )}
      >
        {running && (
          <div className="h-1 w-full overflow-hidden bg-info-soft">
            <div className="h-full w-full animate-pulse bg-info" />
          </div>
        )}

        <div className="space-y-3 p-4">
          {/* 账号身份与生命周期管理 */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="text-sm font-semibold text-primary">
                {account.displayName}
              </span>
              <Badge
                variant={indicator.badge}
                className="gap-1.5 px-2.5 py-0.5 font-medium"
              >
                {running ? (
                  <Loader2 className="size-3 animate-spin" />
                ) : (
                  <StatusDot status={indicator.dot} />
                )}
                {running
                  ? runtime.deletingNow
                    ? "正在删除"
                    : "处理中"
                  : STATUS[effectiveStatus]}
              </Badge>
              <Badge
                variant={account.config.enabled ? "accent" : "neutral"}
                className="px-2 py-0.5 font-normal"
              >
                {account.config.enabled ? "持续申请已开启" : "自动申请已关闭"}
              </Badge>
              {account.config.overrides !== undefined && (
                <Badge variant="neutral" className="px-2 py-0.5 font-normal text-muted">
                  {hasOverrides ? "单独策略" : "沿用全局"}
                </Badge>
              )}
              {resolveSite(account.config.site) === "global" && (
                <Badge variant="info" className="px-2 py-0.5 font-normal">
                  icloud.com
                </Badge>
              )}
              {account.browserOpen && (
                <Badge variant="warn" className="gap-1.5 px-2 py-0.5 font-normal">
                  <StatusDot status="needs_login" />
                  专用浏览器已打开
                </Badge>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="h-7 px-2 text-xs"
                disabled={disabled || mutating}
                onClick={() => onRename()}
              >
                <Pencil className="size-3" />
                重命名
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="h-7 px-2 text-xs text-danger"
                title={
                  canRemove
                    ? "移除此 iCloud 账号"
                    : "账号正在执行任务或浏览器仍打开，请先关闭浏览器并等待任务结束"
                }
                disabled={!canRemove}
                onClick={() => onRemove()}
              >
                <Trash2 className="size-3" />
                移除账号
              </Button>
            </div>
          </div>

          {/* 单账号专属操作条：左侧浏览器与同步，右侧申请与策略 */}
          <div
            role="toolbar"
            aria-label="单账号操作栏"
            className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-subtle bg-sunken/50 px-3 py-2"
          >
            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-8 text-xs"
                disabled={disabled || busy}
                onClick={() => onPerform("open")}
              >
                {activeAction === "open" ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <ExternalLink className="size-3.5" />
                )}
                打开 iCloud / 登录
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-8 text-xs"
                disabled={
                  !connected || busy || !account.browserOpen
                }
                onClick={() => onPerform("close")}
              >
                {activeAction === "close" ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <Square className="size-3.5" />
                )}
                关闭浏览器
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-8 text-xs"
                disabled={disabled || busy}
                onClick={() => onPerform("sync")}
              >
                <RefreshCw
                  className={cn(
                    "size-3.5",
                    activeAction === "sync" && "animate-spin"
                  )}
                />
                同步列表
              </Button>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-8 text-xs"
                onClick={() => onConfig()}
              >
                <SlidersHorizontal className="size-3.5" />
                申请设置
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-8 text-xs"
                title={
                  capReached && maxEmailCount != null
                    ? `已达到单账号邮箱上限（${cloudCount} / ${maxEmailCount}），无法继续申请`
                    : undefined
                }
                disabled={
                  disabled ||
                  busy ||
                  !account.bound ||
                  !!account.pendingEmail ||
                  capReached
                }
                onClick={() => onPerform("create")}
              >
                {activeAction === "create" ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <Plus className="size-3.5" />
                )}
                申请 1 个
              </Button>
              <Button
                type="button"
                size="sm"
                className="h-8 text-xs"
                title={
                  capReached && maxEmailCount != null
                    ? `已达到单账号邮箱上限（${cloudCount} / ${maxEmailCount}），删除部分邮箱或调高上限后可继续`
                    : "跳过本地冷却立即执行；成功申请后重新计时，零成功保留原冷却和下次自动申请时间"
                }
                disabled={
                  disabled ||
                  Boolean(activeAction) ||
                  isDeletingBackground ||
                  capReached
                }
                onClick={() => onPerform("runNow")}
              >
                {roundRunning ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <Play className="size-3.5" />
                )}
                立即执行一轮
              </Button>
              {account.config.enabled && (
                <Button
                  type="button"
                  size="sm"
                  variant={running ? "danger" : "outline"}
                  className="h-8 text-xs"
                  disabled={!connected}
                  onClick={() => onStop()}
                >
                  <Square className="size-3" />
                  停止自动申请
                </Button>
              )}
            </div>
          </div>

          {running && !isDeletingBackground && (
            <div className="rounded-control border border-info bg-info-soft px-3.5 py-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 font-medium text-info">
                  <Activity className="size-4 shrink-0 animate-pulse" />
                  <span>{runningHeadline}</span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {batchProgress && (
                    <Badge variant="info" className="tabular">
                      本轮进度 {batchProgress.current} / {batchProgress.total}
                    </Badge>
                  )}
                  {account.pendingEmail && (
                    <Badge variant="warn" className="font-mono font-normal">
                      待确认：{account.pendingEmail}
                    </Badge>
                  )}
                </div>
              </div>
              {batchProgress && (
                <div className="mt-2">
                  <Progress value={batchProgress.percent} className="h-1.5" />
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 gap-2.5 rounded-control border border-subtle bg-sunken/60 p-3 text-xs sm:grid-cols-2 xl:grid-cols-4">
            <div className="space-y-1">
              <div className="flex items-center gap-1.5 text-muted">
                <SlidersHorizontal className="size-3" />
                <span>申请策略与网络</span>
              </div>
              <p className="font-medium text-primary">
                {strategySummary(account.config)} ·{" "}
                <span className="break-all font-normal text-secondary">
                  {networkLabel} ·{" "}
                  {SITE_DOMAIN[resolveSite(account.config.site)]}
                </span>
              </p>
            </div>

            <div className="space-y-1">
              <div className="flex items-center gap-1.5 text-muted">
                <Tag className="size-3" />
                <span>默认标签与云端备注</span>
              </div>
              <p
                className="truncate text-secondary"
                title={`${account.config.label}${
                  account.config.note ? ` · ${account.config.note}` : ""
                }`}
              >
                标签：
                <strong className="font-medium text-primary">
                  {account.config.label || "—"}
                </strong>
                {account.config.note
                  ? ` · 备注：${account.config.note}`
                  : " · 无固定备注"}
              </p>
            </div>

            <div className="space-y-1 tabular">
              <div className="flex items-center gap-1.5 text-muted">
                <Clock className="size-3" />
                <span>调度计划</span>
              </div>
              <div className="flex flex-col gap-0.5 text-secondary">
                <span>{scheduleSummaryText(account)}</span>
                {account.cooldownUntil && (
                  <span className="text-warn">
                    冷却至：{time(account.cooldownUntil)}
                  </span>
                )}
              </div>
            </div>

            <div className="space-y-1 tabular">
              <div className="flex items-center gap-1.5 text-muted">
                <ShieldCheck className="size-3" />
                <span>同步与库存统计</span>
              </div>
              <div className="flex flex-col gap-0.5 text-secondary">
                <div className="flex items-center justify-between gap-2">
                  <span>最近同步：{time(account.lastSyncAt)}</span>
                  {maxEmailCount != null && (
                    <span
                      className={cn(
                        "font-medium",
                        capReached ? "text-ok" : "text-primary"
                      )}
                    >
                      上限 {cloudCount} / {maxEmailCount}
                    </span>
                  )}
                </div>
                {maxEmailCount != null && (
                  <Progress
                    aria-label="单账号邮箱上限进度"
                    value={Math.min(
                      100,
                      Math.round((cloudCount / maxEmailCount) * 100)
                    )}
                    className="my-0.5 h-1.5"
                  />
                )}
                <span className="text-muted">
                  库存：
                  <span className="font-medium text-ok">未使用 {unusedCount}</span> · 待确认{" "}
                  {unknownCount} · 已使用 {usedCount}
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
            <span
              role="status"
              className={cn(
                "font-medium",
                running ? "text-info" : "text-secondary"
              )}
            >
              {account.lastMessage ||
                "请在专用浏览器中手动登录，勾选“保持登录/信任此浏览器”后同步列表。"}
            </span>
            {["not_logged_in", "needs_login"].includes(account.status) &&
              account.lastMessage && (
                <span>
                  登录时请勾选“保持登录 / 信任此浏览器”，以便关闭窗口后继续申请。
                </span>
              )}
            {account.browserOpen &&
              account.config.enabled &&
              !account.busy && (
                <span className="text-warn">
                  手动浏览器打开期间自动申请暂停，关闭浏览器后继续。
                </span>
              )}
          </div>
        </div>
      </section>

      {capReached && maxEmailCount != null && !needsLogin && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-panel border border-ok/40 bg-ok-soft px-4 py-2.5 text-xs text-ok"
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 className="size-4 shrink-0" />
            <span>
              {account.config.enabled
                ? `当前云端已有 ${cloudCount} 个邮箱，已达到单账号邮箱上限（${maxEmailCount} 个），自动申请已暂停。删除部分邮箱使其低于上限或调高上限后将自动恢复。`
                : `当前云端已有 ${cloudCount} 个邮箱，已达到单账号邮箱上限（${maxEmailCount} 个），已停止继续申请。删除部分邮箱使其低于上限或调高上限后可继续申请。`}
            </span>
          </div>
          <Button
            size="sm"
            variant="outline"
            className="h-7 text-xs"
            onClick={() => onConfig()}
          >
            调整上限
          </Button>
        </div>
      )}

      {account.config.enabled && needsLogin && (
        <div
          role="alert"
          className="rounded-panel border border-warn bg-warn-soft px-4 py-2.5 text-xs leading-5 text-warn"
        >
          自动申请已开启，但 iCloud 尚未登录或登录已失效。请点击“打开 iCloud /
          登录”，登录并同步成功后等待 {account.config.intervalMinutes}{" "}
          分钟开始申请；请关闭专用浏览器，以便后台自动运行。
        </div>
      )}

      {account.pendingEmail && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-panel border border-warn bg-warn-soft px-4 py-2.5 text-xs text-warn">
          <p>
            待核对地址：
            <strong className="font-mono">{account.pendingEmail}</strong>。
            {account.busy
              ? "正在处理，完成后自动同步确认结果…"
              : account.nextRunAt
              ? `将于 ${time(account.nextRunAt)} 自动同步核对，期间不会重复创建；也可立即点击“同步列表核对”。`
              : "请点击“同步列表核对”与 iCloud 核对；若云端未找到该地址，同步后将自动清除待核对标记。"}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              className="h-7 text-xs"
              disabled={disabled || busy}
              onClick={() => onPerform("sync")}
            >
              <RefreshCw
                className={cn(
                  "size-3.5",
                  activeAction === "sync" && "animate-spin"
                )}
              />
              同步列表核对
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="h-7 text-xs"
              disabled={disabled || busy}
              onClick={() => onAcknowledge()}
            >
              我已在 iCloud 核对结果
            </Button>
          </div>
        </div>
      )}

      {account.config.enabled &&
        account.status === "paused" &&
        !needsLogin &&
        !account.pendingEmail && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-panel border border-warn bg-warn-soft px-4 py-2.5 text-xs text-warn"
          >
            <p>
              自动申请已因页面或列表格式异常暂停，请打开 iCloud 检查页面后点击“同步列表”恢复。
            </p>
            <Button
              size="sm"
              variant="outline"
              className="h-7 text-xs"
              disabled={disabled || busy}
              onClick={() => onPerform("sync")}
            >
              <RefreshCw
                className={cn(
                  "size-3.5",
                  activeAction === "sync" && "animate-spin"
                )}
              />
              同步列表
            </Button>
          </div>
        )}
    </>
  );
}
