import { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  Clock,
  Layers,
  Loader2,
  Plus,
  RefreshCw,
  Settings2,
  Square,
  X,
} from "lucide-react";
import { Page, PageHeader, PageBody } from "@/components/layout/page";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { StatusDot } from "@/components/ui/status-dot";
import type {
  IcloudAccountState,
  IcloudConfig,
  IcloudEmail,
  Operation,
} from "@/ipc/types";
import { useKeeperStore } from "@/store/keeperStore";
import { notify } from "@/lib/notify";
import { proxyNodeLabels } from "@/lib/proxy-node-labels";
import { cn } from "@/lib/utils";
import {
  DEFAULT_GLOBAL_CONFIG,
  NETWORK,
  MISSING_NODE,
  ACTION,
  HISTORY_ACTION_LABELS,
  time,
  emailRowKey,
  buildLocalDeletePlan,
  globalStrategySummary,
  statusIndicator,
  accountTabTag,
  parseDeleteProgress,
  CombinedHistoryEntry,
  EMPTY_ACCOUNTS,
  type AccountPanelProps,
  type AccountRuntime,
} from "./icloud-shared";
import { IcloudDeleteDialog } from "./icloud-delete-dialog";
import { IcloudConfigDialog } from "./icloud-config-dialog";
import { IcloudGlobalConfigDialog } from "./icloud-global-config-dialog";
import {
  IcloudAcknowledgeDialog,
  IcloudAddAccountDialog,
  IcloudNoteDialog,
  IcloudRemoveAccountDialog,
  IcloudRenameAccountDialog,
  type IcloudNoteTarget,
} from "./icloud-account-dialogs";
import { IcloudAccountCard } from "./icloud-account-card";
import { IcloudAccountDetail } from "./icloud-account-detail";
import { IcloudEmailTable, type IcloudEmailTableHandle } from "./icloud-email-table";

export function IcloudPage() {
  const overview = useKeeperStore(s => s.icloud);
  const proxies = useKeeperStore(s => s.proxies);
  const nodeLabels = useMemo(() => proxyNodeLabels(proxies), [proxies]);
  const networkLabel = (config: IcloudConfig) =>
    config.proxyId != null
      ? nodeLabels.get(config.proxyId) ?? MISSING_NODE
      : NETWORK[config.networkMode];
  const connection = useKeeperStore(s => s.connection);
  const draining = useKeeperStore(s => s.draining);
  const operations = useKeeperStore(s => s.operations);
  const dismissedDeleteOpId = useKeeperStore(s => s.dismissedIcloudDeleteOpId);
  const runOperation = useKeeperStore(s => s.runOperation);
  const refreshIcloud = useKeeperStore(s => s.refreshIcloud);
  const stopIcloudAccount = useKeeperStore(s => s.stopIcloudAccount);
  const updateIcloudLocal = useKeeperStore(s => s.updateIcloudLocal);
  const planIcloudDelete = useKeeperStore(s => s.planIcloudDelete);
  const startIcloudDelete = useKeeperStore(s => s.startIcloudDelete);
  const cancelIcloudDelete = useKeeperStore(s => s.cancelIcloudDelete);
  const dismissIcloudDeleteNotice = useKeeperStore(s => s.dismissIcloudDeleteNotice);

  const accounts = overview?.accounts ?? EMPTY_ACCOUNTS;
  const globalConfig = overview?.globalConfig ?? DEFAULT_GLOBAL_CONFIG;
  const accountById = useMemo(
    () => new Map(accounts.map(acc => [acc.accountId, acc])),
    [accounts]
  );

  // 视图状态（筛选、选区与分页在 IcloudEmailTable 内部）
  const [activeTab, setActiveTab] = useState<string>("all");

  // 账号级操作与全局状态
  const [accountActions, setAccountActions] = useState<Record<string, keyof typeof ACTION>>({});
  const inFlightAccountsRef = useRef(new Set<string>());
  const tableRef = useRef<IcloudEmailTableHandle>(null);
  const [mutating, setMutating] = useState(false);
  const [loadError, setLoadError] = useState(false);

  // 弹窗目标（草稿与输入状态各自保存在弹窗组件内部，避免击键重渲染整页）
  const [configAccountId, setConfigAccountId] = useState<string | null>(null);
  const [globalConfigOpen, setGlobalConfigOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [renameAccountId, setRenameAccountId] = useState<string | null>(null);
  const [removeAccountId, setRemoveAccountId] = useState<string | null>(null);
  const [edit, setEdit] = useState<IcloudNoteTarget | null>(null);
  const [acknowledgeAccountId, setAcknowledgeAccountId] = useState<string | null>(null);

  // 跨账号批量删除弹窗状态（正文与预分组隔离在 IcloudDeleteDialog 内部，避免击键重渲染整页）
  const [deleteDialog, setDeleteDialog] = useState({
    open: false,
    initialText: "",
    nonce: 0,
  });
  const [stoppingDelete, setStoppingDelete] = useState(false);

  const selectedAccount =
    activeTab === "all" ? null : accountById.get(activeTab) ?? null;
  const isOverviewMode = activeTab === "all" || !selectedAccount;

  const configAccount = configAccountId ? accountById.get(configAccountId) ?? null : null;
  const renameAccount = renameAccountId ? accountById.get(renameAccountId) ?? null : null;
  const removeAccount = removeAccountId ? accountById.get(removeAccountId) ?? null : null;
  const acknowledgeAccount = acknowledgeAccountId
    ? accountById.get(acknowledgeAccountId) ?? null
    : null;

  // 若当前查看或筛选的账号被移除，自动回退到「全部账号」
  useEffect(() => {
    if (activeTab !== "all" && overview && !accountById.has(activeTab)) {
      setActiveTab("all");
    }
  }, [activeTab, overview, accountById]);

  useEffect(() => {
    if (configAccountId && overview && !accountById.has(configAccountId)) {
      setConfigAccountId(null);
    }
    if (renameAccountId && overview && !accountById.has(renameAccountId)) {
      setRenameAccountId(null);
    }
    if (removeAccountId && overview && !accountById.has(removeAccountId)) {
      setRemoveAccountId(null);
    }
    if (
      acknowledgeAccountId &&
      overview &&
      (!acknowledgeAccount || !acknowledgeAccount.pendingEmail)
    ) {
      setAcknowledgeAccountId(null);
    }
    if (
      edit &&
      overview &&
      !accountById.get(edit.accountId)?.emails.some(item => item.id === edit.id)
    ) {
      setEdit(null);
    }
  }, [
    configAccountId,
    renameAccountId,
    removeAccountId,
    acknowledgeAccountId,
    acknowledgeAccount,
    edit,
    overview,
    accountById,
  ]);

  // 后台批量删除状态追踪
  const activeDeleteOp = operations.find(
    op => op.kind === "icloud-delete" && (op.state === "queued" || op.state === "running")
  );
  const latestDeleteOp = operations.reduce<Operation | undefined>(
    (latest, op) =>
      op.kind === "icloud-delete" && (!latest || op.startedAt > latest.startedAt) ? op : latest,
    undefined
  );
  const latestDeleteTerminal =
    !!latestDeleteOp &&
    ["succeeded", "failed", "timed_out", "cancelled"].includes(latestDeleteOp.state);
  const anyAccountDeleting = accounts.some(acc => acc.status === "deleting");
  const isDeletingBackground = !!activeDeleteOp || (anyAccountDeleting && !latestDeleteTerminal);
  const disabled = !connection.connected || draining;

  const deleteProgress = activeDeleteOp ? parseDeleteProgress(activeDeleteOp.result) : null;
  const deleteAttempted = deleteProgress
    ? Math.min(deleteProgress.total, deleteProgress.processed + deleteProgress.failed)
    : 0;
  const deletePercent = activeDeleteOp
    ? typeof activeDeleteOp.progress === "number"
      ? Math.max(0, Math.min(100, Math.round(activeDeleteOp.progress * 100)))
      : deleteProgress && deleteProgress.total > 0
      ? Math.max(0, Math.min(100, Math.round((deleteAttempted / deleteProgress.total) * 100)))
      : 0
    : null;
  const cancellingDelete = activeDeleteOp?.stage === "cancelling";
  const coolingDelete = !cancellingDelete && activeDeleteOp?.stage === "cooldown";
  const coolingActiveAccounts =
    deleteProgress?.activeAccounts.filter(item => item.stage === "cooldown") ?? [];
  const runningActiveAccounts =
    deleteProgress?.activeAccounts.filter(item => item.stage !== "cooldown") ?? [];
  const earliestDeleteRetryAt = useMemo(() => {
    if (deleteProgress?.retryAt) return deleteProgress.retryAt;
    let best: { ms: number; iso: string } | null = null;
    for (const item of coolingActiveAccounts) {
      if (!item.retryAt) continue;
      const ms = Date.parse(item.retryAt);
      if (Number.isFinite(ms) && (!best || ms < best.ms)) {
        best = { ms, iso: item.retryAt };
      }
    }
    return best?.iso ?? null;
  }, [deleteProgress?.retryAt, coolingActiveAccounts]);
  const latestDeleteProgress =
    latestDeleteOp && !isDeletingBackground ? parseDeleteProgress(latestDeleteOp.result) : null;
  const isStaleDeletingState = (acc: IcloudAccountState) =>
    acc.status === "deleting" && latestDeleteTerminal;

  const effectiveAccountStatus = (acc: IcloudAccountState): IcloudAccountState["status"] =>
    isStaleDeletingState(acc) ? "idle" : acc.status;

  const pendingOrUncertainAccounts = useMemo(() => {
    if (!latestDeleteProgress?.remainingEmails.length) return [];
    const remainingPlan = buildLocalDeletePlan(accounts, latestDeleteProgress.remainingEmails);
    const involvedIds = new Set<string>(remainingPlan.groups.map(group => group.accountId));
    if (remainingPlan.unmatched.length > 0 && latestDeleteProgress.currentAccountId) {
      involvedIds.add(latestDeleteProgress.currentAccountId);
    }
    return accounts.filter(
      acc =>
        involvedIds.has(acc.accountId) &&
        (effectiveAccountStatus(acc) === "uncertain" || !!acc.pendingEmail)
    );
  }, [accounts, latestDeleteProgress, latestDeleteTerminal]);
  const showDeleteRecovery =
    !deleteDialog.open &&
    !isDeletingBackground &&
    !!latestDeleteOp &&
    latestDeleteOp.id !== dismissedDeleteOpId &&
    ["failed", "timed_out", "cancelled"].includes(latestDeleteOp.state) &&
    !!latestDeleteProgress &&
    latestDeleteProgress.remainingEmails.length > 0;

  const activeAccountOpAction = useMemo(() => {
    const map: Record<string, keyof typeof ACTION> = {};
    const kindToAction: Record<string, keyof typeof ACTION> = {
      "icloud-open": "open",
      "icloud-close": "close",
      "icloud-sync": "sync",
      "icloud-create": "create",
      "icloud-runNow": "runNow",
    };
    for (const op of operations) {
      if (op.state !== "queued" && op.state !== "running") continue;
      const action = kindToAction[op.kind];
      if (action && op.resourceId && !map[op.resourceId]) {
        map[op.resourceId] = action;
      }
    }
    return map;
  }, [operations]);

  const getAccountAction = (accountId: string): keyof typeof ACTION | null =>
    accountActions[accountId] ?? activeAccountOpAction[accountId] ?? null;

  const isAccountCoolingInDelete = (acc: IcloudAccountState) =>
    isDeletingBackground &&
    (Boolean(
      deleteProgress?.activeAccounts.some(
        item => item.accountId === acc.accountId && item.stage === "cooldown"
      )
    ) ||
      (coolingDelete &&
        (deleteProgress?.activeAccounts.length ?? 0) === 0 &&
        deleteProgress?.currentAccountId === acc.accountId) ||
      (acc.busy && effectiveAccountStatus(acc) === "cooldown"));

  const isAccountDeletingNow = (acc: IcloudAccountState) => {
    if (isAccountCoolingInDelete(acc)) return false;
    return (
      (acc.status === "deleting" && !latestDeleteTerminal) ||
      (isDeletingBackground &&
        ((deleteProgress?.activeAccounts.length ?? 0) > 0
          ? Boolean(
              deleteProgress?.activeAccounts.some(
                item => item.accountId === acc.accountId && item.stage !== "cooldown"
              )
            )
          : deleteProgress?.currentAccountId === acc.accountId))
    );
  };

  const isAccountOwnBusy = (acc: IcloudAccountState) =>
    Boolean(getAccountAction(acc.accountId)) || (acc.busy && !isStaleDeletingState(acc));

  const isAccountBusy = (acc: IcloudAccountState) =>
    isAccountOwnBusy(acc) || isDeletingBackground;

  const isAccountRunning = (acc: IcloudAccountState) => {
    if (isAccountCoolingInDelete(acc)) return false;
    return (
      isAccountOwnBusy(acc) ||
      effectiveAccountStatus(acc) === "running" ||
      isAccountDeletingNow(acc)
    );
  };

  const refresh = async () => {
    try {
      await refreshIcloud();
      setLoadError(false);
    } catch (error) {
      setLoadError(true);
      notify.error("读取 iCloud 状态失败", error);
    }
  };

  useEffect(() => {
    if (connection.connected) void refresh();
  }, [connection.connected]);

  const combinedHistory = useMemo<CombinedHistoryEntry[]>(() => {
    if (!isOverviewMode && selectedAccount) {
      return selectedAccount.history.map(entry => ({
        ...entry,
        accountId: selectedAccount.accountId,
        accountDisplayName: selectedAccount.displayName,
      }));
    }
    const entries: CombinedHistoryEntry[] = [];
    for (const acc of accounts) {
      for (const entry of acc.history) {
        entries.push({
          ...entry,
          accountId: acc.accountId,
          accountDisplayName: acc.displayName,
        });
      }
    }
    entries.sort((a, b) => {
      const ta = Date.parse(a.at);
      const tb = Date.parse(b.at);
      return (Number.isFinite(tb) ? tb : 0) - (Number.isFinite(ta) ? ta : 0);
    });
    return entries;
  }, [isOverviewMode, selectedAccount, accounts]);

  // 操作处理器
  const openConfig = (acc: IcloudAccountState) => setConfigAccountId(acc.accountId);

  const openGlobalConfig = () => setGlobalConfigOpen(true);

  const perform = async (accountId: string, action: keyof typeof ACTION) => {
    if (inFlightAccountsRef.current.has(accountId)) return;
    inFlightAccountsRef.current.add(accountId);
    setAccountActions(current => ({ ...current, [accountId]: action }));
    try {
      await runOperation(`icloud.${action}`, { accountId });
      const latestAccounts = useKeeperStore.getState().icloud?.accounts ?? [];
      const accountName = latestAccounts.find(acc => acc.accountId === accountId)?.displayName;
      notify.success(`${ACTION[action]}完成`, latestAccounts.length > 1 ? accountName : undefined);
    } catch (error) {
      notify.error(`${ACTION[action]}失败`, error);
    } finally {
      await refresh();
      inFlightAccountsRef.current.delete(accountId);
      setAccountActions(current => {
        const next = { ...current };
        delete next[accountId];
        return next;
      });
    }
  };

  const stopAccount = async (accountId: string) => {
    try {
      await stopIcloudAccount(accountId);
    } catch (error) {
      notify.error("停止自动申请失败", error);
    }
  };

  const openAddAccount = () => setAddOpen(true);

  const removeAccountBlocked =
    !removeAccount ||
    isAccountBusy(removeAccount) ||
    removeAccount.browserOpen ||
    isDeletingBackground;
  const mutation = { disabled, mutating, setMutating };

  const handleAccountRemoved = (removedId: string) => {
    if (activeTab === removedId) setActiveTab("all");
    if (edit?.accountId === removedId) setEdit(null);
  };

  const updateLocalItems = async (
    targets: readonly { accountId: string; id: string }[],
    patch: { usage?: IcloudEmail["usage"]; localNote?: string }
  ) => {
    if (!targets.length) return;
    const seen = new Set<string>();
    const items: { accountId: string; id: string }[] = [];
    for (const target of targets) {
      const key = emailRowKey(target.accountId, target.id);
      if (!seen.has(key)) {
        seen.add(key);
        items.push({ accountId: target.accountId, id: target.id });
      }
    }
    if (!items.length) return;
    await updateIcloudLocal({
      items: items as [
        { accountId: string; id: string },
        ...{ accountId: string; id: string }[],
      ],
      ...patch,
    });
  };

  const openDelete = (text: string) => {
    setDeleteDialog(current => ({
      open: true,
      initialText: text,
      nonce: current.nonce + 1,
    }));
  };

  const handleDeleteSubmitted = (submittedSet: ReadonlySet<string>) => {
    tableRef.current?.dropSubmitted(submittedSet);
    setDeleteDialog(current => ({ ...current, open: false }));
  };

  const handleCancelDelete = async () => {
    if (!connection.connected || stoppingDelete) return;
    setStoppingDelete(true);
    try {
      await cancelIcloudDelete();
      notify.info("已请求停止批量删除", "将在当前邮箱处理完成后停止");
    } catch (error) {
      notify.error("停止批量删除失败", error);
    } finally {
      setStoppingDelete(false);
    }
  };

  const runtimeOf = (acc: IcloudAccountState): AccountRuntime => ({
    action: getAccountAction(acc.accountId),
    busy: isAccountBusy(acc),
    running: isAccountRunning(acc),
    effectiveStatus: effectiveAccountStatus(acc),
    deletingNow: isAccountDeletingNow(acc),
  });

  const panelProps = (acc: IcloudAccountState): AccountPanelProps => ({
    account: acc,
    runtime: runtimeOf(acc),
    networkLabel: networkLabel(acc.config),
    disabled,
    mutating,
    connected: connection.connected,
    isDeletingBackground,
    onPerform: action => void perform(acc.accountId, action),
    onStop: () => void stopAccount(acc.accountId),
    onConfig: () => openConfig(acc),
    onRename: () => setRenameAccountId(acc.accountId),
    onRemove: () => setRemoveAccountId(acc.accountId),
    onAcknowledge: () => setAcknowledgeAccountId(acc.accountId),
  });

  const tabOrder = useMemo(
    () => ["all", ...accounts.map(acc => acc.accountId)],
    [accounts]
  );

  const handleTabKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const currentId = isOverviewMode ? "all" : selectedAccount?.accountId ?? "all";
    const currentIndex = tabOrder.indexOf(currentId);
    if (currentIndex < 0) return;
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight") nextIndex = (currentIndex + 1) % tabOrder.length;
    else if (event.key === "ArrowLeft")
      nextIndex = (currentIndex - 1 + tabOrder.length) % tabOrder.length;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = tabOrder.length - 1;
    if (nextIndex !== null) {
      event.preventDefault();
      setActiveTab(tabOrder[nextIndex]!);
      const tabs = event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]');
      tabs[nextIndex]?.focus();
    }
  };

  const canBatchDelete =
    !disabled &&
    !isDeletingBackground &&
    (isOverviewMode
      ? accounts.some(acc => acc.bound && !isAccountBusy(acc))
      : Boolean(selectedAccount && selectedAccount.bound && !isAccountBusy(selectedAccount)));

  const deleteRunningHeadline = cancellingDelete
    ? "正在停止后台批量删除，等待当前邮箱处理完成…"
    : coolingDelete
    ? "已触发 Apple 频率限流，冷却结束后将自动继续删除剩余邮箱…"
    : activeDeleteOp?.stage === "syncing" || activeDeleteOp?.state === "queued"
    ? "正在同步云端列表并准备后台批量删除…"
    : "正在后台批量删除 iCloud 邮箱…";


  return (
    <Page>
      <PageHeader
        title="iCloud 隐私邮箱"
        description={
          isOverviewMode
            ? "多账号独立 Chrome Profile 隔离登录与自动申请，支持全局策略配置、单账号邮箱上限与跨账号批量删除。"
            : `当前查看账号：${selectedAccount?.displayName ?? ""} · 独立 Chrome Profile 与自动申请策略。`
        }
        actions={
          <>
            <Button
              size="sm"
              variant="outline"
              disabled={!connection.connected}
              onClick={() => void refresh()}
            >
              <RefreshCw className="size-3.5" />
              刷新状态
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={!connection.connected}
              onClick={openGlobalConfig}
            >
              <Settings2 className="size-3.5" />
              全局配置
            </Button>
            <Button
              size="sm"
              disabled={disabled || mutating}
              onClick={openAddAccount}
            >
              <Plus className="size-3.5" />
              添加账号
            </Button>
          </>
        }
      />

      <PageBody className="space-y-4 pb-10">
        {loadError && (
          <div
            role="alert"
            className="flex items-center justify-between rounded-panel border border-danger bg-danger-soft px-3.5 py-2 text-xs text-danger"
          >
            <span>状态读取失败，当前数据可能过期。</span>
            <Button
              size="sm"
              variant="ghost"
              className="h-7 px-2 text-xs"
              onClick={() => void refresh()}
            >
              重试读取
            </Button>
          </div>
        )}

        {!overview && !loadError && (
          <p className="flex items-center gap-2 text-xs text-muted">
            <Loader2 className="size-4 animate-spin" />
            正在读取 iCloud 配置…
          </p>
        )}

        {/* 多账号切换栏（专注视图切换，右侧附带全局策略只读摘要） */}
        {overview && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-panel border border-subtle bg-panel px-2.5 py-2">
            <div
              role="tablist"
              aria-label="iCloud 账号切换栏"
              onKeyDown={handleTabKeyDown}
              className="flex flex-wrap items-center gap-1.5"
            >
              <button
                type="button"
                role="tab"
                tabIndex={isOverviewMode ? 0 : -1}
                aria-selected={isOverviewMode}
                onClick={() => setActiveTab("all")}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-control border px-3 py-1.5 text-xs transition-colors cursor-pointer",
                  isOverviewMode
                    ? "border-accent/40 bg-accent-soft/60 font-medium text-primary shadow-panel"
                    : "border-transparent bg-sunken/70 text-secondary hover:border-subtle hover:text-primary"
                )}
              >
                <Layers className="size-3.5 text-accent" />
                <span>全部账号 ({accounts.length})</span>
              </button>

              {accounts.map(acc => {
                const isSelected = !isOverviewMode && selectedAccount?.accountId === acc.accountId;
                const deletingAcc = isAccountDeletingNow(acc);
                const coolingAcc = isAccountCoolingInDelete(acc);
                const accRunning = isAccountRunning(acc);
                const accEffectiveStatus = effectiveAccountStatus(acc);
                const accIndicator = statusIndicator(accEffectiveStatus, accRunning);
                const tag = accountTabTag(
                  acc,
                  accEffectiveStatus,
                  accRunning,
                  deletingAcc,
                  coolingAcc
                );

                return (
                  <button
                    key={acc.accountId}
                    type="button"
                    role="tab"
                    tabIndex={isSelected ? 0 : -1}
                    aria-selected={isSelected}
                    onClick={() => setActiveTab(acc.accountId)}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-control border px-3 py-1.5 text-xs transition-colors cursor-pointer",
                      isSelected
                        ? "border-accent/40 bg-accent-soft/60 font-medium text-primary shadow-panel"
                        : "border-transparent bg-sunken/70 text-secondary hover:border-subtle hover:text-primary"
                    )}
                  >
                    {accRunning ? (
                      <Loader2 className="size-3 animate-spin text-info" />
                    ) : (
                      <StatusDot status={accIndicator.dot} />
                    )}
                    <span className="max-w-36 truncate">{acc.displayName}</span>
                    {tag && (
                      <Badge
                        variant={tag.variant}
                        className="px-1.5 py-0 text-2xs font-normal leading-4"
                      >
                        {tag.label}
                      </Badge>
                    )}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              aria-label="查看或修改全局申请配置"
              disabled={!connection.connected}
              onClick={openGlobalConfig}
              className="inline-flex items-center gap-1.5 rounded-chip border border-subtle bg-sunken/80 px-2.5 py-1 text-2xs text-secondary transition-colors hover:border-line hover:text-primary disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer tabular"
              title="点击修改全局申请配置（所有未单独设置的账号均沿用此策略）"
            >
              <Settings2 className="size-3 text-muted" />
              <span>全局默认：{globalStrategySummary(globalConfig)}</span>
            </button>
          </div>
        )}

        {/* 全局跨账号后台批量删除进度条（总览与分账号视图均可见） */}
        {isDeletingBackground && (
          <div
            className={cn(
              "overflow-hidden rounded-panel border shadow-panel",
              coolingDelete
                ? "border-warn bg-warn-soft"
                : "border-info bg-info-soft"
            )}
          >
            <div
              className={cn(
                "h-1 w-full overflow-hidden",
                coolingDelete ? "bg-warn-soft" : "bg-info-soft"
              )}
            >
              <div
                className={cn(
                  "h-full w-full",
                  coolingDelete ? "bg-warn/70" : "animate-pulse bg-info"
                )}
              />
            </div>
            <div className="space-y-2 px-4 py-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div
                  className={cn(
                    "flex flex-wrap items-center gap-2 font-medium",
                    coolingDelete ? "text-warn" : "text-info"
                  )}
                >
                  <Badge
                    variant={coolingDelete ? "warn" : "info"}
                    className="gap-1.5 px-2.5 py-0.5 font-medium"
                  >
                    {coolingDelete ? (
                      <Clock className="size-3" />
                    ) : (
                      <Loader2 className="size-3 animate-spin" />
                    )}
                    {cancellingDelete
                      ? "正在停止删除"
                      : coolingDelete
                      ? "冷却等待续删"
                      : "正在后台删除"}
                  </Badge>
                  {coolingDelete ? (
                    <Clock className="size-4 shrink-0" />
                  ) : (
                    <Activity className="size-4 shrink-0 animate-pulse" />
                  )}
                  <span>{deleteRunningHeadline}</span>
                  {coolingDelete ? (
                    <>
                      {earliestDeleteRetryAt && (
                        <Badge variant="warn" className="font-normal tabular">
                          预计 {time(earliestDeleteRetryAt)} 自动继续
                        </Badge>
                      )}
                      {coolingActiveAccounts.length > 1 ? (
                        <>
                          <Badge variant="neutral" className="font-normal">
                            冷却等待 {coolingActiveAccounts.length} 个账号
                          </Badge>
                          <span className="font-normal text-secondary">
                            {coolingActiveAccounts.map(a => a.displayName).join("、")}
                          </span>
                        </>
                      ) : (
                        (coolingActiveAccounts[0]?.displayName ??
                          deleteProgress?.currentAccountName) && (
                          <Badge variant="neutral" className="font-normal">
                            账号：
                            {coolingActiveAccounts[0]?.displayName ??
                              deleteProgress?.currentAccountName}
                          </Badge>
                        )
                      )}
                    </>
                  ) : deleteProgress && coolingActiveAccounts.length > 0 && runningActiveAccounts.length > 0 ? (
                    <>
                      <Badge variant="accent" className="font-normal">
                        删除中 {runningActiveAccounts.length} 个
                      </Badge>
                      <Badge variant="warn" className="font-normal">
                        冷却等待 {coolingActiveAccounts.length} 个
                      </Badge>
                      {earliestDeleteRetryAt && (
                        <span className="font-normal text-secondary tabular">
                          最早 {time(earliestDeleteRetryAt)} 续删
                        </span>
                      )}
                    </>
                  ) : deleteProgress && deleteProgress.activeAccounts.length > 1 ? (
                    <>
                      <Badge variant="accent" className="font-normal">
                        并行 {deleteProgress.activeAccounts.length} 个账号
                      </Badge>
                      <span className="font-normal text-secondary">
                        {deleteProgress.activeAccounts.map(a => a.displayName).join("、")}
                      </span>
                    </>
                  ) : (
                    <>
                      {deleteProgress?.currentAccountName && (
                        <Badge variant="neutral" className="font-normal">
                          账号：{deleteProgress.currentAccountName}
                        </Badge>
                      )}
                      {deleteProgress?.currentEmail && (
                        <span className="font-mono font-normal text-secondary">
                          当前：{deleteProgress.currentEmail}
                        </span>
                      )}
                    </>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {deleteProgress && (
                    <>
                      <Badge variant={coolingDelete ? "warn" : "info"} className="tabular">
                        删除进度 {deleteAttempted} / {deleteProgress.total}（
                        {deletePercent ?? 0}%）
                      </Badge>
                      <Badge variant="neutral" className="tabular font-normal">
                        已删 {deleteProgress.count} · 跳过 {deleteProgress.skipped}
                        {deleteProgress.failed > 0 ? ` · 失败 ${deleteProgress.failed}` : ""}
                      </Badge>
                    </>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    variant="danger"
                    className="h-7 px-2.5 text-xs"
                    disabled={!connection.connected || cancellingDelete || stoppingDelete}
                    onClick={() => void handleCancelDelete()}
                  >
                    {stoppingDelete || cancellingDelete ? (
                      <Loader2 className="size-3 animate-spin" />
                    ) : (
                      <Square className="size-3" />
                    )}
                    {cancellingDelete || stoppingDelete ? "正在停止…" : "停止批量删除"}
                  </Button>
                </div>
              </div>
              <Progress aria-label="批量删除进度" value={deletePercent ?? 0} className="h-1.5" />
              <div className="flex flex-wrap items-center justify-between gap-2 text-2xs text-secondary">
                <span>{activeDeleteOp?.message || "正在跨账号同步并删除目标邮箱…"}</span>
                <span className="text-muted">
                  {coolingDelete
                    ? "冷却期间已自动关闭无头浏览器释放资源，可自由切换页面或随时停止"
                    : "可自由切换页面或复制其他邮箱，完成后自动通知"}
                </span>
              </div>
            </div>
          </div>
        )}

        {/* 未完成批量删除恢复提示条 */}
        {showDeleteRecovery && latestDeleteOp && latestDeleteProgress && (
          <div
            role="region"
            aria-label="未完成的批量删除"
            className={cn(
              "flex flex-wrap items-center justify-between gap-3 rounded-panel border px-4 py-2.5 text-xs",
              latestDeleteOp.state === "cancelled"
                ? "border-warn bg-warn-soft text-warn"
                : "border-danger bg-danger-soft text-danger"
            )}
          >
            <div className="space-y-0.5">
              <p className="font-medium">
                {latestDeleteOp.state === "cancelled"
                  ? `批量删除已停止：已删除 ${latestDeleteProgress.count} 个，跳过 ${latestDeleteProgress.skipped} 个，剩余 ${latestDeleteProgress.remainingEmails.length} 个未处理。`
                  : `批量删除未全部完成：已删除 ${latestDeleteProgress.count} 个，跳过 ${latestDeleteProgress.skipped} 个，剩余 ${latestDeleteProgress.remainingEmails.length} 个未处理。`}
              </p>
              <p className="text-secondary">
                {pendingOrUncertainAccounts.length > 0
                  ? `${
                      latestDeleteOp.error?.message ? `${latestDeleteOp.error.message}；` : ""
                    }账号「${pendingOrUncertainAccounts.map(a => a.displayName).join("、")}」状态待核对，直接点击继续删除将自动先同步核对；也可单独手动同步。`
                  : latestDeleteOp.error?.message ||
                    latestDeleteOp.message ||
                    "请检查处理记录后再继续。"}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {pendingOrUncertainAccounts.map(acc => (
                <Button
                  key={acc.accountId}
                  size="sm"
                  variant="outline"
                  className="h-7 text-xs"
                  disabled={disabled || isAccountBusy(acc)}
                  onClick={() => void perform(acc.accountId, "sync")}
                >
                  <RefreshCw
                    className={cn(
                      "size-3.5",
                      getAccountAction(acc.accountId) === "sync" && "animate-spin"
                    )}
                  />
                  同步 {acc.displayName}
                </Button>
              ))}
              <Button
                size="sm"
                variant="outline"
                className="h-7 text-xs"
                disabled={disabled || isDeletingBackground}
                onClick={() => openDelete(latestDeleteProgress.remainingEmails.join("\n"))}
              >
                继续删除剩余 {latestDeleteProgress.remainingEmails.length} 个
              </Button>
              <Button
                size="icon-sm"
                variant="ghost"
                className="h-7 w-7"
                aria-label="关闭未完成删除提示"
                onClick={() => dismissIcloudDeleteNotice(latestDeleteOp.id)}
              >
                <X className="size-3.5" />
              </Button>
            </div>
          </div>
        )}

        {/* 空状态：尚未添加任何 iCloud 账号 */}
        {overview && accounts.length === 0 && !loadError && (
          <div className="flex flex-col items-center justify-center gap-3 rounded-panel border border-dashed border-subtle bg-panel px-6 py-10 text-center">
            <p className="text-sm font-medium text-primary">尚未添加 iCloud 账号</p>
            <p className="max-w-md text-xs text-muted">
              添加账号后系统会为其创建独立的 Chrome Profile，可分别登录不同 Apple ID 并独立配置自动申请策略。
            </p>
            <Button
              size="sm"
              disabled={disabled || mutating}
              onClick={openAddAccount}
            >
              <Plus className="size-3.5" />
              添加第一个 iCloud 账号
            </Button>
          </div>
        )}

        {/* 全部账号视图：精简账号状态卡片条 */}
        {overview && accounts.length > 0 && isOverviewMode && (
          <div
            className={cn(
              "grid grid-cols-1 gap-3",
              accounts.length > 1 && "lg:grid-cols-2"
            )}
          >
            {accounts.map(acc => (
              <IcloudAccountCard
                key={acc.accountId}
                {...panelProps(acc)}
                onOpenDetail={() => setActiveTab(acc.accountId)}
              />
            ))}
          </div>
        )}

        {/* 单账号视图：单账号全部操作与状态收拢在同一面板内 */}
        {!isOverviewMode && selectedAccount && (
          <IcloudAccountDetail {...panelProps(selectedAccount)} />
        )}

        {/* 邮箱筛选与数据表（总览与单账号共用，总览模式包含来源账户筛选与列） */}
        <IcloudEmailTable
          ref={tableRef}
          accounts={accounts}
          accountById={accountById}
          scopeAccount={isOverviewMode ? null : selectedAccount}
          scopeKey={activeTab}
          isAccountBusy={isAccountBusy}
          isDeletingBackground={isDeletingBackground}
          canBatchDelete={canBatchDelete}
          onOpenDelete={openDelete}
          onEditNote={setEdit}
          onUpdateLocal={updateLocalItems}
          {...mutation}
        />

        {/* 最近操作历史（单账号视图仅显示该账号，总览视图汇总全部账号并带账户标签） */}
        {!!combinedHistory.length && (
          <details className="rounded-panel border border-subtle bg-panel px-4 py-2.5">
            <summary className="cursor-pointer text-xs font-medium text-secondary">
              最近申请、同步与删除记录（{combinedHistory.length}）
            </summary>
            <div className="mt-2.5 divide-y divide-subtle border-t border-subtle pt-1">
              {combinedHistory.map((entry, index) => {
                const outcomeDot =
                  entry.outcome === "ok"
                    ? "ok"
                    : entry.outcome === "skipped"
                    ? "unknown"
                    : ["started", "retry", "cooldown", "uncertain", "unchanged", "cancelled"].includes(
                        entry.outcome
                      )
                    ? "needs_login"
                    : "failed";
                return (
                  <div
                    key={`${entry.accountId}-${entry.at}-${index}`}
                    className="flex flex-wrap items-center gap-2 py-1.5 text-xs"
                  >
                    <StatusDot status={outcomeDot} />
                    <span className="text-muted tabular">{time(entry.at)}</span>
                    {isOverviewMode && (
                      <Badge variant="neutral" className="px-1.5 py-0 text-2xs font-normal">
                        {entry.accountDisplayName}
                      </Badge>
                    )}
                    <Badge variant="neutral" className="px-1.5 py-0 text-2xs font-normal">
                      {HISTORY_ACTION_LABELS[entry.action] ?? entry.action}
                    </Badge>
                    <span className="text-secondary">{entry.message}</span>
                  </div>
                );
              })}
            </div>
          </details>
        )}
      </PageBody>

      {/* 跨账号批量删除弹窗（含归属预览） */}
      <IcloudDeleteDialog
        key={deleteDialog.nonce}
        open={deleteDialog.open}
        initialText={deleteDialog.initialText}
        accounts={accounts}
        accountById={accountById}
        connected={connection.connected}
        disabled={disabled}
        isDeletingBackground={isDeletingBackground}
        isAccountOwnBusy={isAccountOwnBusy}
        planIcloudDelete={planIcloudDelete}
        startIcloudDelete={startIcloudDelete}
        onOpenChange={nextOpen => setDeleteDialog(current => ({ ...current, open: nextOpen }))}
        onSubmitted={handleDeleteSubmitted}
        onRefresh={refresh}
      />

      {/* 单账号申请策略设置弹窗（策略项留空沿用全局，可单独覆盖） */}
      <IcloudConfigDialog
        account={configAccount}
        globalConfig={globalConfig}
        accountBusy={configAccount ? isAccountBusy(configAccount) : false}
        loadError={loadError}
        onClose={() => setConfigAccountId(null)}
        {...mutation}
      />

      {/* 全局申请配置弹窗 */}
      <IcloudGlobalConfigDialog
        open={globalConfigOpen}
        globalConfig={globalConfig}
        accounts={accounts}
        loadError={loadError}
        onClose={() => setGlobalConfigOpen(false)}
        {...mutation}
      />

      <IcloudAddAccountDialog
        open={addOpen}
        onClose={() => setAddOpen(false)}
        onAdded={setActiveTab}
        {...mutation}
      />
      <IcloudRenameAccountDialog
        account={renameAccount}
        onClose={() => setRenameAccountId(null)}
        {...mutation}
      />
      <IcloudRemoveAccountDialog
        account={removeAccount}
        blocked={removeAccountBlocked}
        onClose={() => setRemoveAccountId(null)}
        onRemoved={handleAccountRemoved}
        {...mutation}
      />
      <IcloudNoteDialog
        target={edit}
        onClose={() => setEdit(null)}
        onSave={(target, note) =>
          updateLocalItems([{ accountId: target.accountId, id: target.id }], { localNote: note })
        }
        {...mutation}
      />
      <IcloudAcknowledgeDialog
        account={acknowledgeAccount}
        onClose={() => setAcknowledgeAccountId(null)}
        {...mutation}
      />
    </Page>
  );
}
