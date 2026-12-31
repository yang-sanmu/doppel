import {
  ExternalLink,
  Loader2,
  Pencil,
  Play,
  RefreshCw,
  SlidersHorizontal,
  Square,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { StatusDot } from "@/components/ui/status-dot";
import { cn } from "@/lib/utils";
import {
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

/** 全部账号视图中的精简账号状态卡片。 */
export function IcloudAccountCard({
  account: acc,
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
  onOpenDetail,
}: AccountPanelProps & { onOpenDetail: () => void }) {
  const accAction = runtime.action;
  const accBusy = runtime.busy;
  const accRunning = runtime.running;
  const accEffectiveStatus = runtime.effectiveStatus;
  const accNeedsLogin = isAccountNeedsLogin(acc);
  const accIndicator = statusIndicator(accEffectiveStatus, accRunning);
  const accRoundRunning =
    accAction === "runNow" || (!accAction && accEffectiveStatus === "running");
  const accBatchProgress = accRoundRunning
    ? parseBatchProgress(acc.lastMessage, acc.config)
    : null;
  const {
    unused: accUnused,
    unknown: accUnknown,
    used: accUsed,
  } = countUsage(acc.emails);
  const accCloudCount = countCloudEmails(acc.emails);
  const accMaxCap = acc.config.maxEmailCount ?? null;
  const accCapReached = isAccountCapReached(acc);
  const accHasOverrides = hasAccountStrategyOverrides(acc.config);
  const canRemove =
    !disabled && !accBusy && !acc.browserOpen && !isDeletingBackground && !mutating;

  return (
    <section
      aria-label={acc.displayName}
      className={cn(
        "relative overflow-hidden rounded-panel border bg-panel transition-colors",
        accRunning ? "border-info shadow-panel" : "border-subtle"
      )}
    >
      {accRunning && (
        <div className="h-0.5 w-full overflow-hidden bg-info-soft">
          <div className="h-full w-full animate-pulse bg-info" />
        </div>
      )}

      <div className="space-y-2.5 p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => onOpenDetail()}
              className="truncate text-sm font-medium text-primary hover:text-accent cursor-pointer"
              title={`进入 ${acc.displayName} 详情`}
            >
              {acc.displayName}
            </button>
            <Badge variant={accIndicator.badge} className="gap-1.5 px-2 py-0.5 font-medium">
              {accRunning ? (
                <Loader2 className="size-3 animate-spin" />
              ) : (
                <StatusDot status={accIndicator.dot} />
              )}
              {accRunning
                ? runtime.deletingNow
                  ? "正在删除"
                  : "处理中"
                : STATUS[accEffectiveStatus]}
            </Badge>
            <Badge
              variant={acc.config.enabled ? "accent" : "neutral"}
              className="px-2 py-0.5 font-normal"
            >
              {acc.config.enabled ? "持续申请已开启" : "自动申请已关闭"}
            </Badge>
            {acc.config.overrides !== undefined && (
              <Badge variant="neutral" className="px-2 py-0.5 font-normal text-muted">
                {accHasOverrides ? "单独策略" : "沿用全局"}
              </Badge>
            )}
            {resolveSite(acc.config.site) === "global" && (
              <Badge variant="info" className="px-2 py-0.5 font-normal">
                icloud.com
              </Badge>
            )}
            {acc.browserOpen && (
              <Badge variant="warn" className="gap-1 px-2 py-0.5 font-normal">
                <StatusDot status="needs_login" />
                浏览器已打开
              </Badge>
            )}
          </div>
          <span
            className={cn(
              "text-2xs tabular",
              accCapReached ? "font-medium text-ok" : "text-muted"
            )}
            title={
              accMaxCap != null
                ? `云端现存 ${accCloudCount} 个 / 上限 ${accMaxCap} 个（本地共 ${acc.emails.length} 条）`
                : undefined
            }
          >
            {accMaxCap != null
              ? `云端 ${accCloudCount} / ${accMaxCap}`
              : `邮箱 ${acc.emails.length} 个`}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-control border border-subtle bg-sunken/60 px-2.5 py-2 text-xs text-secondary tabular">
          <span className="min-w-0 break-all">
            {strategySummary(acc.config)} · {networkLabel} ·{" "}
            {SITE_DOMAIN[resolveSite(acc.config.site)]}
          </span>
          <span>{scheduleSummaryText(acc)}</span>
          {acc.cooldownUntil && (
            <span className="text-warn">冷却至：{time(acc.cooldownUntil)}</span>
          )}
          <span>最近同步：{time(acc.lastSyncAt)}</span>
          <span className="text-muted">
            库存：<span className="font-medium text-ok">未使用 {accUnused}</span> · 待确认{" "}
            {accUnknown} · 已使用 {accUsed}
          </span>
        </div>

        {accBatchProgress && (
          <div className="space-y-1">
            <div className="flex items-center justify-between text-2xs text-info tabular">
              <span>本轮申请进度</span>
              <span>
                {accBatchProgress.current} / {accBatchProgress.total}
              </span>
            </div>
            <Progress value={accBatchProgress.percent} className="h-1.5" />
          </div>
        )}

        <p
          role="status"
          className={cn(
            "truncate text-xs",
            accRunning ? "font-medium text-info" : "text-muted"
          )}
          title={acc.lastMessage}
        >
          {acc.lastMessage || "尚未同步，请点击「打开登录」完成 Apple ID 登录后同步列表。"}
        </p>

        {acc.config.enabled && accNeedsLogin && (
          <div
            role="alert"
            className="rounded-control border border-warn bg-warn-soft px-2.5 py-1.5 text-xs text-warn"
          >
            自动申请已开启，但 iCloud 尚未登录或登录已失效。请点击“打开登录”完成登录并同步列表。
          </div>
        )}

        {acc.pendingEmail && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-warn bg-warn-soft px-2.5 py-1.5 text-xs text-warn">
            <span className="truncate">
              待核对地址：<strong className="font-mono">{acc.pendingEmail}</strong>
            </span>
            <div className="flex items-center gap-1.5">
              <Button
                size="sm"
                variant="outline"
                className="h-6 px-2 text-2xs"
                disabled={disabled || accBusy}
                onClick={() => onPerform("sync")}
              >
                同步列表核对
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="h-6 px-2 text-2xs"
                disabled={disabled || accBusy}
                onClick={() => onAcknowledge()}
              >
                我已在 iCloud 核对结果
              </Button>
            </div>
          </div>
        )}

        {acc.config.enabled &&
          acc.status === "paused" &&
          !accNeedsLogin &&
          !acc.pendingEmail && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-warn bg-warn-soft px-2.5 py-1.5 text-xs text-warn"
            >
              <span>自动申请已因页面或列表格式异常暂停，请检查后同步恢复。</span>
              <Button
                size="sm"
                variant="outline"
                className="h-6 px-2 text-2xs"
                disabled={disabled || accBusy}
                onClick={() => onPerform("sync")}
              >
                同步列表
              </Button>
            </div>
          )}

        <div className="flex flex-wrap items-center gap-1.5 border-t border-subtle pt-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 px-2 text-xs"
            disabled={disabled || accBusy}
            onClick={() => onPerform("open")}
          >
            {accAction === "open" ? (
              <Loader2 className="size-3 animate-spin" />
            ) : (
              <ExternalLink className="size-3" />
            )}
            打开登录
          </Button>
          {acc.browserOpen && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-7 px-2 text-xs"
              disabled={!connected || accBusy}
              onClick={() => onPerform("close")}
            >
              {accAction === "close" ? (
                <Loader2 className="size-3 animate-spin" />
              ) : (
                <Square className="size-3" />
              )}
              关闭浏览器
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 px-2 text-xs"
            disabled={disabled || accBusy}
            onClick={() => onPerform("sync")}
          >
            <RefreshCw
              className={cn("size-3", accAction === "sync" && "animate-spin")}
            />
            同步
          </Button>
          <Button
            type="button"
            size="sm"
            className="h-7 px-2.5 text-xs"
            title={
              accCapReached && accMaxCap != null
                ? `已达到单账号邮箱上限（${accCloudCount} / ${accMaxCap}），删除部分邮箱或调高上限后可继续`
                : "跳过本地冷却立即执行；成功申请后重新计时，零成功保留原冷却和下次自动申请时间"
            }
            disabled={
              disabled || Boolean(accAction) || isDeletingBackground || accCapReached
            }
            onClick={() => onPerform("runNow")}
          >
            {accRoundRunning ? (
              <Loader2 className="size-3 animate-spin" />
            ) : (
              <Play className="size-3" />
            )}
            立即执行
          </Button>
          {acc.config.enabled && (
            <Button
              type="button"
              size="sm"
              variant={accRunning ? "danger" : "outline"}
              className="h-7 px-2 text-xs"
              disabled={!connected}
              onClick={() => onStop()}
            >
              <Square className="size-3" />
              停止自动申请
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 px-2 text-xs"
            onClick={() => onConfig()}
          >
            <SlidersHorizontal className="size-3" />
            设置
          </Button>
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
            className="ml-auto h-7 px-2 text-xs text-danger"
            title={
              canRemove
                ? "移除此 iCloud 账号"
                : "账号正在执行任务或浏览器仍打开，请先关闭浏览器并等待任务结束"
            }
            disabled={!canRemove}
            onClick={() => onRemove()}
          >
            <Trash2 className="size-3" />
            移除
          </Button>
        </div>
      </div>
    </section>
  );
}
