import { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Filter,
  Layers,
  Loader2,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  ShieldCheck,
  SlidersHorizontal,
  Square,
  Tag,
  Trash2,
  X,
} from "lucide-react";
import { Page, PageHeader, PageBody } from "@/components/layout/page";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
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
  USAGE,
  REMOTE,
  STATUS,
  DEFAULT_GLOBAL_CONFIG,
  NETWORK,
  MISSING_NODE,
  SITE_DOMAIN,
  resolveSite,
  ACTION,
  ACTION_RUNNING_TEXT,
  HISTORY_ACTION_LABELS,
  filterSelectClass,
  time,
  searchText,
  IcloudEmailRow,
  emailRowKey,
  selectedEmailText,
  buildLocalDeletePlan,
  countCloudEmails,
  countUsage,
  isAccountCapReached,
  hasAccountStrategyOverrides,
  strategySummary,
  globalStrategySummary,
  statusIndicator,
  isAccountNeedsLogin,
  scheduleSummaryText,
  accountTabTag,
  parseDeleteProgress,
  parseBatchProgress,
  CombinedHistoryEntry,
  EMPTY_ACCOUNTS,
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
} from "./icloud-account-dialogs";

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

  // 视图与筛选状态
  const [activeTab, setActiveTab] = useState<string>("all");
  const [accountFilter, setAccountFilter] = useState<string>("all");
  const [query, setQuery] = useState("");
  const [usage, setUsage] = useState("all");
  const [remote, setRemote] = useState("all");
  const [selected, setSelected] = useState(new Set<string>());
  const [page, setPage] = useState(0);

  // 账号级操作与全局状态
  const [accountActions, setAccountActions] = useState<Record<string, keyof typeof ACTION>>({});
  const inFlightAccountsRef = useRef(new Set<string>());
  const [mutating, setMutating] = useState(false);
  const [loadError, setLoadError] = useState(false);

  // 弹窗目标（草稿与输入状态各自保存在弹窗组件内部，避免击键重渲染整页）
  const [configAccountId, setConfigAccountId] = useState<string | null>(null);
  const [globalConfigOpen, setGlobalConfigOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [renameAccountId, setRenameAccountId] = useState<string | null>(null);
  const [removeAccountId, setRemoveAccountId] = useState<string | null>(null);
  const [edit, setEdit] = useState<{
    accountId: string;
    accountDisplayName: string;
    id: string;
    email: string;
    note: string;
  } | null>(null);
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
    if (accountFilter !== "all" && overview && !accountById.has(accountFilter)) {
      setAccountFilter("all");
    }
  }, [accountFilter, overview, accountById]);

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

  useEffect(() => {
    setPage(0);
    setSelected(new Set());
  }, [query, usage, remote, accountFilter, activeTab]);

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

  // 组装表格行数据
  const allRows = useMemo<IcloudEmailRow[]>(() => {
    const merged: IcloudEmailRow[] = [];
    for (const acc of accounts) {
      for (const email of acc.emails) {
        merged.push({
          ...email,
          rowKey: emailRowKey(acc.accountId, email.id),
          accountId: acc.accountId,
          accountDisplayName: acc.displayName,
        });
      }
    }
    merged.sort((a, b) => {
      const ta = Date.parse(a.createdAt);
      const tb = Date.parse(b.createdAt);
      return (Number.isFinite(tb) ? tb : 0) - (Number.isFinite(ta) ? ta : 0);
    });
    return merged;
  }, [accounts]);

  const scopeRows = useMemo<IcloudEmailRow[]>(() => {
    if (!isOverviewMode && selectedAccount) {
      return selectedAccount.emails.map(email => ({
        ...email,
        rowKey: emailRowKey(selectedAccount.accountId, email.id),
        accountId: selectedAccount.accountId,
        accountDisplayName: selectedAccount.displayName,
      }));
    }
    return allRows;
  }, [isOverviewMode, selectedAccount, allRows]);

  const accountScopedRows = useMemo<IcloudEmailRow[]>(() => {
    if (!isOverviewMode || accountFilter === "all") return scopeRows;
    return scopeRows.filter(row => row.accountId === accountFilter);
  }, [isOverviewMode, accountFilter, scopeRows]);

  const {
    unused: unusedCount,
    used: usedCount,
    unknown: unknownCount,
  } = useMemo(() => countUsage(accountScopedRows), [accountScopedRows]);

  const hasFilters =
    query.length > 0 ||
    usage !== "all" ||
    remote !== "all" ||
    (isOverviewMode && accountFilter !== "all");

  const filtered = useMemo(() => {
    const keywords = searchText(query).trim().split(/\s+/).filter(Boolean);
    return accountScopedRows.filter(row => {
      if (usage !== "all" && row.usage !== usage) return false;
      if (remote !== "all" && row.remoteState !== remote) return false;
      if (!keywords.length) return true;
      const fields = isOverviewMode
        ? [row.email, row.accountDisplayName, row.label, row.cloudNote, row.localNote]
        : [row.email, row.label, row.cloudNote, row.localNote];
      const text = searchText(fields.join(" "));
      return keywords.every(keyword => text.includes(keyword));
    });
  }, [accountScopedRows, usage, remote, query, isOverviewMode]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / 50));
  const currentPage = Math.min(page, pageCount - 1);
  const visible = filtered.slice(currentPage * 50, currentPage * 50 + 50);
  const selectedRows = filtered.filter(row => selected.has(row.rowKey));

  // 当数据缩减或条目因状态变更离开当前筛选集时，钳制页码并清理不可见选中键，避免幽灵选区与跳页
  useEffect(() => {
    if (page > pageCount - 1) {
      setPage(Math.max(0, pageCount - 1));
    }
  }, [page, pageCount]);

  useEffect(() => {
    setSelected(current => {
      if (current.size === 0) return current;
      const validKeys = new Set(filtered.map(row => row.rowKey));
      let changed = false;
      const next = new Set<string>();
      for (const key of current) {
        if (validKeys.has(key)) next.add(key);
        else changed = true;
      }
      return changed ? next : current;
    });
  }, [filtered]);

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
    if (accountFilter === removedId) setAccountFilter("all");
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

  const copyRows = async (keys: Set<string>, markUsed = false) => {
    if (mutating) return;
    const matched = filtered.filter(row => keys.has(row.rowKey));
    const text = selectedEmailText(filtered, keys);
    if (!text) return;
    setMutating(true);
    let copied = false;
    try {
      await navigator.clipboard.writeText(text);
      copied = true;
      if (markUsed) {
        await updateLocalItems(
          matched.map(row => ({ accountId: row.accountId, id: row.id })),
          { usage: "used" }
        );
      }
      notify.success(markUsed ? "已复制并标记为已使用" : "已复制，每行一个邮箱");
    } catch (error) {
      notify.error(
        copied ? "邮箱已复制，但标记失败，请重试标记" : "复制失败，使用状态未改变",
        error
      );
    } finally {
      setMutating(false);
    }
  };

  const markSelected = async (value: IcloudEmail["usage"]) => {
    if (!selectedRows.length || mutating) return;
    setMutating(true);
    try {
      await updateLocalItems(
        selectedRows.map(row => ({ accountId: row.accountId, id: row.id })),
        { usage: value }
      );
      notify.success(`已标记为${USAGE[value]}`);
    } catch (error) {
      notify.error("更新使用状态失败", error);
    } finally {
      setMutating(false);
    }
  };

  const openDelete = (text: string) => {
    setDeleteDialog(current => ({
      open: true,
      initialText: text,
      nonce: current.nonce + 1,
    }));
  };

  const handleDeleteSubmitted = (submittedSet: ReadonlySet<string>) => {
    const latestAccounts = useKeeperStore.getState().icloud?.accounts ?? accounts;
    const emailByKey = new Map<string, string>();
    for (const acc of latestAccounts) {
      for (const item of acc.emails) {
        emailByKey.set(emailRowKey(acc.accountId, item.id), item.email.toLowerCase());
      }
    }
    setSelected(
      current =>
        new Set(
          [...current].filter(key => {
            const email = emailByKey.get(key);
            return email !== undefined && !submittedSet.has(email);
          })
        )
    );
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

  const toggleRow = (rowKey: string, checked: boolean) =>
    setSelected(current => {
      const next = new Set(current);
      if (checked) next.add(rowKey);
      else next.delete(rowKey);
      return next;
    });

  // 派生状态
  const selectedEffectiveStatus = selectedAccount
    ? effectiveAccountStatus(selectedAccount)
    : null;
  const selectedActiveAction = selectedAccount
    ? getAccountAction(selectedAccount.accountId)
    : null;
  const selectedBusy = selectedAccount ? isAccountBusy(selectedAccount) : false;
  const selectedRunning = selectedAccount ? isAccountRunning(selectedAccount) : false;
  const selectedNeedsLogin = selectedAccount ? isAccountNeedsLogin(selectedAccount) : false;
  const selectedIndicator =
    selectedAccount && selectedEffectiveStatus
      ? statusIndicator(selectedEffectiveStatus, selectedRunning)
      : null;
  const selectedRoundRunning =
    selectedActiveAction === "runNow" ||
    (!selectedActiveAction && selectedEffectiveStatus === "running");
  const selectedBatchProgress =
    selectedAccount && selectedRoundRunning
      ? parseBatchProgress(selectedAccount.lastMessage, selectedAccount.config)
      : null;
  const selectedCanRemove = Boolean(
    selectedAccount &&
      !disabled &&
      !selectedBusy &&
      !selectedAccount.browserOpen &&
      !isDeletingBackground &&
      !mutating
  );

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
      : Boolean(selectedAccount && selectedAccount.bound && !selectedBusy));

  const anySelectedRowAccountBusy = selectedRows.some(row => {
    const owner = accountById.get(row.accountId);
    return owner ? isAccountBusy(owner) : false;
  });

  const deleteRunningHeadline = cancellingDelete
    ? "正在停止后台批量删除，等待当前邮箱处理完成…"
    : coolingDelete
    ? "已触发 Apple 频率限流，冷却结束后将自动继续删除剩余邮箱…"
    : activeDeleteOp?.stage === "syncing" || activeDeleteOp?.state === "queued"
    ? "正在同步云端列表并准备后台批量删除…"
    : "正在后台批量删除 iCloud 邮箱…";

  const selectedAccountCapReached = selectedAccount
    ? isAccountCapReached(selectedAccount)
    : false;
  const selectedCloudCount = selectedAccount ? countCloudEmails(selectedAccount.emails) : 0;
  const selectedMaxEmailCount = selectedAccount?.config.maxEmailCount ?? null;
  const selectedHasOverrides = selectedAccount
    ? hasAccountStrategyOverrides(selectedAccount.config)
    : false;
  const selectedRunningHeadline = selectedActiveAction
    ? ACTION_RUNNING_TEXT[selectedActiveAction]
    : selectedAccount?.status === "running"
    ? `正在执行自动申请（${strategySummary(selectedAccount.config)}）…`
    : "正在后台处理 iCloud 任务…";

  const tableHeaders = isOverviewMode
    ? [
        "选择",
        "邮箱",
        "来源账户",
        "iCloud 标签",
        "iCloud 备注",
        "本地备注",
        "使用状态",
        "云端状态",
        "创建时间",
        "操作",
      ]
    : [
        "选择",
        "邮箱",
        "iCloud 标签",
        "iCloud 备注",
        "本地备注",
        "使用状态",
        "云端状态",
        "创建时间",
        "操作",
      ];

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
            {accounts.map(acc => {
              const accAction = getAccountAction(acc.accountId);
              const accBusy = isAccountBusy(acc);
              const accRunning = isAccountRunning(acc);
              const accEffectiveStatus = effectiveAccountStatus(acc);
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
                  key={acc.accountId}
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
                          onClick={() => setActiveTab(acc.accountId)}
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
                            ? isAccountDeletingNow(acc)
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
                        {strategySummary(acc.config)} · {networkLabel(acc.config)} ·{" "}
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
                            onClick={() => void perform(acc.accountId, "sync")}
                          >
                            同步列表核对
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-6 px-2 text-2xs"
                            disabled={disabled || accBusy}
                            onClick={() => setAcknowledgeAccountId(acc.accountId)}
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
                            onClick={() => void perform(acc.accountId, "sync")}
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
                        onClick={() => void perform(acc.accountId, "open")}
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
                          disabled={!connection.connected || accBusy}
                          onClick={() => void perform(acc.accountId, "close")}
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
                        onClick={() => void perform(acc.accountId, "sync")}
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
                        onClick={() => void perform(acc.accountId, "runNow")}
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
                          disabled={!connection.connected}
                          onClick={() => void stopAccount(acc.accountId)}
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
                        onClick={() => openConfig(acc)}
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
                        onClick={() => setRenameAccountId(acc.accountId)}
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
                        onClick={() => setRemoveAccountId(acc.accountId)}
                      >
                        <Trash2 className="size-3" />
                        移除
                      </Button>
                    </div>
                  </div>
                </section>
              );
            })}
          </div>
        )}

        {/* 单账号视图：单账号全部操作与状态收拢在同一面板内 */}
        {!isOverviewMode && selectedAccount && selectedIndicator && (
          <>
            <section
              aria-label={`账号详情：${selectedAccount.displayName}`}
              className={cn(
                "relative overflow-hidden rounded-panel border bg-panel transition-colors",
                selectedRunning ? "border-info shadow-panel" : "border-subtle"
              )}
            >
              {selectedRunning && (
                <div className="h-1 w-full overflow-hidden bg-info-soft">
                  <div className="h-full w-full animate-pulse bg-info" />
                </div>
              )}

              <div className="space-y-3 p-4">
                {/* 账号身份与生命周期管理 */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="text-sm font-semibold text-primary">
                      {selectedAccount.displayName}
                    </span>
                    <Badge
                      variant={selectedIndicator.badge}
                      className="gap-1.5 px-2.5 py-0.5 font-medium"
                    >
                      {selectedRunning ? (
                        <Loader2 className="size-3 animate-spin" />
                      ) : (
                        <StatusDot status={selectedIndicator.dot} />
                      )}
                      {selectedRunning
                        ? isAccountDeletingNow(selectedAccount)
                          ? "正在删除"
                          : "处理中"
                        : STATUS[selectedEffectiveStatus ?? selectedAccount.status]}
                    </Badge>
                    <Badge
                      variant={selectedAccount.config.enabled ? "accent" : "neutral"}
                      className="px-2 py-0.5 font-normal"
                    >
                      {selectedAccount.config.enabled ? "持续申请已开启" : "自动申请已关闭"}
                    </Badge>
                    {selectedAccount.config.overrides !== undefined && (
                      <Badge variant="neutral" className="px-2 py-0.5 font-normal text-muted">
                        {selectedHasOverrides ? "单独策略" : "沿用全局"}
                      </Badge>
                    )}
                    {resolveSite(selectedAccount.config.site) === "global" && (
                      <Badge variant="info" className="px-2 py-0.5 font-normal">
                        icloud.com
                      </Badge>
                    )}
                    {selectedAccount.browserOpen && (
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
                      onClick={() => setRenameAccountId(selectedAccount.accountId)}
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
                        selectedCanRemove
                          ? "移除此 iCloud 账号"
                          : "账号正在执行任务或浏览器仍打开，请先关闭浏览器并等待任务结束"
                      }
                      disabled={!selectedCanRemove}
                      onClick={() => setRemoveAccountId(selectedAccount.accountId)}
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
                      disabled={disabled || selectedBusy}
                      onClick={() => void perform(selectedAccount.accountId, "open")}
                    >
                      {selectedActiveAction === "open" ? (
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
                        !connection.connected || selectedBusy || !selectedAccount.browserOpen
                      }
                      onClick={() => void perform(selectedAccount.accountId, "close")}
                    >
                      {selectedActiveAction === "close" ? (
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
                      disabled={disabled || selectedBusy}
                      onClick={() => void perform(selectedAccount.accountId, "sync")}
                    >
                      <RefreshCw
                        className={cn(
                          "size-3.5",
                          selectedActiveAction === "sync" && "animate-spin"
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
                      onClick={() => openConfig(selectedAccount)}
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
                        selectedAccountCapReached && selectedMaxEmailCount != null
                          ? `已达到单账号邮箱上限（${selectedCloudCount} / ${selectedMaxEmailCount}），无法继续申请`
                          : undefined
                      }
                      disabled={
                        disabled ||
                        selectedBusy ||
                        !selectedAccount.bound ||
                        !!selectedAccount.pendingEmail ||
                        selectedAccountCapReached
                      }
                      onClick={() => void perform(selectedAccount.accountId, "create")}
                    >
                      {selectedActiveAction === "create" ? (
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
                        selectedAccountCapReached && selectedMaxEmailCount != null
                          ? `已达到单账号邮箱上限（${selectedCloudCount} / ${selectedMaxEmailCount}），删除部分邮箱或调高上限后可继续`
                          : "跳过本地冷却立即执行；成功申请后重新计时，零成功保留原冷却和下次自动申请时间"
                      }
                      disabled={
                        disabled ||
                        Boolean(selectedActiveAction) ||
                        isDeletingBackground ||
                        selectedAccountCapReached
                      }
                      onClick={() => void perform(selectedAccount.accountId, "runNow")}
                    >
                      {selectedRoundRunning ? (
                        <Loader2 className="size-3.5 animate-spin" />
                      ) : (
                        <Play className="size-3.5" />
                      )}
                      立即执行一轮
                    </Button>
                    {selectedAccount.config.enabled && (
                      <Button
                        type="button"
                        size="sm"
                        variant={selectedRunning ? "danger" : "outline"}
                        className="h-8 text-xs"
                        disabled={!connection.connected}
                        onClick={() => void stopAccount(selectedAccount.accountId)}
                      >
                        <Square className="size-3" />
                        停止自动申请
                      </Button>
                    )}
                  </div>
                </div>

                {selectedRunning && !isDeletingBackground && (
                  <div className="rounded-control border border-info bg-info-soft px-3.5 py-2.5 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2 font-medium text-info">
                        <Activity className="size-4 shrink-0 animate-pulse" />
                        <span>{selectedRunningHeadline}</span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {selectedBatchProgress && (
                          <Badge variant="info" className="tabular">
                            本轮进度 {selectedBatchProgress.current} / {selectedBatchProgress.total}
                          </Badge>
                        )}
                        {selectedAccount.pendingEmail && (
                          <Badge variant="warn" className="font-mono font-normal">
                            待确认：{selectedAccount.pendingEmail}
                          </Badge>
                        )}
                      </div>
                    </div>
                    {selectedBatchProgress && (
                      <div className="mt-2">
                        <Progress value={selectedBatchProgress.percent} className="h-1.5" />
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
                      {strategySummary(selectedAccount.config)} ·{" "}
                      <span className="break-all font-normal text-secondary">
                        {networkLabel(selectedAccount.config)} ·{" "}
                        {SITE_DOMAIN[resolveSite(selectedAccount.config.site)]}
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
                      title={`${selectedAccount.config.label}${
                        selectedAccount.config.note ? ` · ${selectedAccount.config.note}` : ""
                      }`}
                    >
                      标签：
                      <strong className="font-medium text-primary">
                        {selectedAccount.config.label || "—"}
                      </strong>
                      {selectedAccount.config.note
                        ? ` · 备注：${selectedAccount.config.note}`
                        : " · 无固定备注"}
                    </p>
                  </div>

                  <div className="space-y-1 tabular">
                    <div className="flex items-center gap-1.5 text-muted">
                      <Clock className="size-3" />
                      <span>调度计划</span>
                    </div>
                    <div className="flex flex-col gap-0.5 text-secondary">
                      <span>{scheduleSummaryText(selectedAccount)}</span>
                      {selectedAccount.cooldownUntil && (
                        <span className="text-warn">
                          冷却至：{time(selectedAccount.cooldownUntil)}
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
                        <span>最近同步：{time(selectedAccount.lastSyncAt)}</span>
                        {selectedMaxEmailCount != null && (
                          <span
                            className={cn(
                              "font-medium",
                              selectedAccountCapReached ? "text-ok" : "text-primary"
                            )}
                          >
                            上限 {selectedCloudCount} / {selectedMaxEmailCount}
                          </span>
                        )}
                      </div>
                      {selectedMaxEmailCount != null && (
                        <Progress
                          aria-label="单账号邮箱上限进度"
                          value={Math.min(
                            100,
                            Math.round((selectedCloudCount / selectedMaxEmailCount) * 100)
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
                      selectedRunning ? "text-info" : "text-secondary"
                    )}
                  >
                    {selectedAccount.lastMessage ||
                      "请在专用浏览器中手动登录，勾选“保持登录/信任此浏览器”后同步列表。"}
                  </span>
                  {["not_logged_in", "needs_login"].includes(selectedAccount.status) &&
                    selectedAccount.lastMessage && (
                      <span>
                        登录时请勾选“保持登录 / 信任此浏览器”，以便关闭窗口后继续申请。
                      </span>
                    )}
                  {selectedAccount.browserOpen &&
                    selectedAccount.config.enabled &&
                    !selectedAccount.busy && (
                      <span className="text-warn">
                        手动浏览器打开期间自动申请暂停，关闭浏览器后继续。
                      </span>
                    )}
                </div>
              </div>
            </section>

            {selectedAccountCapReached && selectedMaxEmailCount != null && !selectedNeedsLogin && (
              <div
                role="status"
                className="flex flex-wrap items-center justify-between gap-3 rounded-panel border border-ok/40 bg-ok-soft px-4 py-2.5 text-xs text-ok"
              >
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="size-4 shrink-0" />
                  <span>
                    {selectedAccount.config.enabled
                      ? `当前云端已有 ${selectedCloudCount} 个邮箱，已达到单账号邮箱上限（${selectedMaxEmailCount} 个），自动申请已暂停。删除部分邮箱使其低于上限或调高上限后将自动恢复。`
                      : `当前云端已有 ${selectedCloudCount} 个邮箱，已达到单账号邮箱上限（${selectedMaxEmailCount} 个），已停止继续申请。删除部分邮箱使其低于上限或调高上限后可继续申请。`}
                  </span>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 text-xs"
                  onClick={() => openConfig(selectedAccount)}
                >
                  调整上限
                </Button>
              </div>
            )}

            {selectedAccount.config.enabled && selectedNeedsLogin && (
              <div
                role="alert"
                className="rounded-panel border border-warn bg-warn-soft px-4 py-2.5 text-xs leading-5 text-warn"
              >
                自动申请已开启，但 iCloud 尚未登录或登录已失效。请点击“打开 iCloud /
                登录”，登录并同步成功后等待 {selectedAccount.config.intervalMinutes}{" "}
                分钟开始申请；请关闭专用浏览器，以便后台自动运行。
              </div>
            )}

            {selectedAccount.pendingEmail && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-panel border border-warn bg-warn-soft px-4 py-2.5 text-xs text-warn">
                <p>
                  待核对地址：
                  <strong className="font-mono">{selectedAccount.pendingEmail}</strong>。
                  {selectedAccount.busy
                    ? "正在处理，完成后自动同步确认结果…"
                    : selectedAccount.nextRunAt
                    ? `将于 ${time(selectedAccount.nextRunAt)} 自动同步核对，期间不会重复创建；也可立即点击“同步列表核对”。`
                    : "请点击“同步列表核对”与 iCloud 核对；若云端未找到该地址，同步后将自动清除待核对标记。"}
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 text-xs"
                    disabled={disabled || selectedBusy}
                    onClick={() => void perform(selectedAccount.accountId, "sync")}
                  >
                    <RefreshCw
                      className={cn(
                        "size-3.5",
                        selectedActiveAction === "sync" && "animate-spin"
                      )}
                    />
                    同步列表核对
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 text-xs"
                    disabled={disabled || selectedBusy}
                    onClick={() => setAcknowledgeAccountId(selectedAccount.accountId)}
                  >
                    我已在 iCloud 核对结果
                  </Button>
                </div>
              </div>
            )}

            {selectedAccount.config.enabled &&
              selectedAccount.status === "paused" &&
              !selectedNeedsLogin &&
              !selectedAccount.pendingEmail && (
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
                    disabled={disabled || selectedBusy}
                    onClick={() => void perform(selectedAccount.accountId, "sync")}
                  >
                    <RefreshCw
                      className={cn(
                        "size-3.5",
                        selectedActiveAction === "sync" && "animate-spin"
                      )}
                    />
                    同步列表
                  </Button>
                </div>
              )}
          </>
        )}

        {/* 邮箱筛选与数据表（总览与单账号共用，总览模式包含来源账户筛选与列） */}
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-64 sm:w-72">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute left-2.5 top-2 size-3.5 text-muted"
              />
              <Input
                id="icloud-search"
                className="h-8 pl-8 text-xs"
                aria-label="搜索邮箱"
                placeholder={
                  isOverviewMode
                    ? "搜索邮箱、账户、标签或备注（空格分隔多词）…"
                    : "搜索邮箱、标签或备注（空格分隔多词）…"
                }
                value={query}
                onChange={event => setQuery(event.target.value)}
              />
            </div>

            {isOverviewMode && (
              <select
                id="icloud-account-filter"
                aria-label="来源账户筛选"
                className={filterSelectClass}
                value={accountFilter}
                onChange={event => setAccountFilter(event.target.value)}
              >
                <option value="all">全部账户</option>
                {accounts.map(acc => (
                  <option key={acc.accountId} value={acc.accountId}>
                    {acc.displayName} ({acc.emails.length})
                  </option>
                ))}
              </select>
            )}

            <div className="flex items-center rounded-control border border-subtle bg-sunken p-0.5 text-xs tabular">
              {(
                [
                  { key: "all", label: "全部", count: accountScopedRows.length },
                  { key: "unused", label: "未使用", count: unusedCount },
                  { key: "unknown", label: "待确认", count: unknownCount },
                  { key: "used", label: "已使用", count: usedCount },
                ] as const
              ).map(tab => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setUsage(tab.key)}
                  className={cn(
                    "rounded-chip px-2 py-1 text-xs transition-colors cursor-pointer",
                    usage === tab.key
                      ? "bg-panel font-medium text-primary shadow-panel"
                      : "text-muted hover:text-secondary"
                  )}
                >
                  {tab.label} <span className="opacity-75">({tab.count})</span>
                </button>
              ))}
            </div>

            <select
              id="icloud-usage-filter"
              aria-label="使用状态筛选"
              className={`${filterSelectClass} sr-only`}
              value={usage}
              onChange={event => setUsage(event.target.value)}
            >
              <option value="all">全部使用状态</option>
              {Object.entries(USAGE).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>

            <select
              id="icloud-remote-filter"
              aria-label="云端状态筛选"
              className={filterSelectClass}
              value={remote}
              onChange={event => setRemote(event.target.value)}
            >
              <option value="all">全部云端状态</option>
              {Object.entries(REMOTE).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>

            {hasFilters && (
              <Button
                size="sm"
                variant="ghost"
                className="h-8 px-2.5 text-xs text-muted hover:text-primary"
                onClick={() => {
                  setQuery("");
                  setUsage("all");
                  setRemote("all");
                  setAccountFilter("all");
                }}
              >
                <X className="size-3.5" />
                清除筛选
              </Button>
            )}

            <span className="ml-auto flex items-center gap-1.5 text-xs text-muted tabular">
              <Filter className="size-3" />
              共 {scopeRows.length} 个 · 筛选 {filtered.length} 个 · 已选{" "}
              <strong
                className={cn(
                  "font-medium",
                  selectedRows.length > 0 ? "text-accent" : "text-secondary"
                )}
              >
                {selectedRows.length}
              </strong>{" "}
              个
            </span>
          </div>

          <div className="overflow-hidden rounded-panel border border-line bg-panel">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-subtle bg-sunken px-3 py-1.5 text-xs">
              <div className="flex flex-wrap items-center gap-1">
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-7 px-2 text-xs"
                  onClick={() =>
                    setSelected(new Set([...selected, ...visible.map(row => row.rowKey)]))
                  }
                >
                  选择当前页
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-7 px-2 text-xs"
                  onClick={() => setSelected(new Set(filtered.map(row => row.rowKey)))}
                >
                  选择全部筛选结果
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-7 px-2 text-xs"
                  disabled={!selectedRows.length}
                  onClick={() => setSelected(new Set())}
                >
                  清空选择
                </Button>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 px-2.5 text-xs text-danger"
                  disabled={!canBatchDelete}
                  onClick={() => openDelete(selectedEmailText(filtered, selected))}
                >
                  <Trash2 className="size-3.5" />
                  批量删除
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 px-2.5 text-xs"
                  disabled={!selectedRows.length || mutating}
                  onClick={() => void copyRows(selected)}
                >
                  <Copy className="size-3.5" />
                  复制选中
                </Button>
                <Button
                  size="sm"
                  variant={selectedRows.length ? "default" : "outline"}
                  className="h-7 px-2.5 text-xs"
                  disabled={
                    !selectedRows.length ||
                    disabled ||
                    mutating ||
                    anySelectedRowAccountBusy
                  }
                  onClick={() => void copyRows(selected, true)}
                >
                  复制并标记已使用
                </Button>
                <div className="mx-0.5 hidden h-3.5 w-px bg-subtle sm:block" />
                {(["unused", "used", "unknown"] as const).map(value => (
                  <Button
                    key={value}
                    size="sm"
                    variant="ghost"
                    className="h-7 px-2 text-xs"
                    disabled={
                      !selectedRows.length ||
                      disabled ||
                      mutating ||
                      anySelectedRowAccountBusy
                    }
                    onClick={() => void markSelected(value)}
                  >
                    标记{USAGE[value]}
                  </Button>
                ))}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-subtle bg-sunken/50 text-xs text-muted">
                  <tr>
                    {tableHeaders.map(label => (
                      <th key={label} className="whitespace-nowrap px-3 py-2 font-medium">
                        {label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-subtle bg-panel">
                  {visible.map(row => {
                    const isRowSelected = selected.has(row.rowKey);
                    const ownerAcc = accountById.get(row.accountId);
                    const rowBusy = ownerAcc ? isAccountBusy(ownerAcc) : false;
                    return (
                      <tr
                        key={row.rowKey}
                        className={cn(
                          "transition-colors hover:bg-hover",
                          isRowSelected && "bg-accent-soft/40"
                        )}
                      >
                        <td className="px-3 py-2">
                          <Checkbox
                            aria-label={`选择 ${row.email}`}
                            checked={isRowSelected}
                            onCheckedChange={checked => toggleRow(row.rowKey, checked === true)}
                          />
                        </td>
                        <td className="whitespace-nowrap px-3 py-2 font-mono text-xs text-primary">
                          {row.email}
                        </td>
                        {isOverviewMode && (
                          <td className="whitespace-nowrap px-3 py-2">
                            <Badge
                              variant="neutral"
                              className="max-w-36 truncate font-normal"
                              title={row.accountDisplayName}
                            >
                              {row.accountDisplayName}
                            </Badge>
                          </td>
                        )}
                        <td
                          className="max-w-40 truncate px-3 py-2 text-xs text-secondary"
                          title={row.label}
                        >
                          {row.label}
                        </td>
                        <td
                          className="max-w-48 truncate px-3 py-2 text-xs text-secondary"
                          title={row.cloudNote}
                        >
                          {row.cloudNote || "—"}
                        </td>
                        <td
                          className="max-w-48 truncate px-3 py-2 text-xs text-secondary"
                          title={row.localNote}
                        >
                          {row.localNote || "—"}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2">
                          <Badge
                            variant={
                              row.usage === "unused"
                                ? "ok"
                                : row.usage === "used"
                                ? "neutral"
                                : "warn"
                            }
                            className="font-normal"
                          >
                            {USAGE[row.usage]}
                          </Badge>
                        </td>
                        <td className="whitespace-nowrap px-3 py-2">
                          <Badge
                            variant={
                              row.remoteState === "active"
                                ? "ok"
                                : row.remoteState === "missing"
                                ? "danger"
                                : "neutral"
                            }
                            className="font-normal"
                          >
                            {REMOTE[row.remoteState]}
                          </Badge>
                        </td>
                        <td className="whitespace-nowrap px-3 py-2 text-xs text-muted tabular">
                          {time(row.createdAt)}
                        </td>
                        <td className="px-3 py-2">
                          <div className="flex items-center">
                            <Button
                              size="icon-sm"
                              variant="ghost"
                              aria-label={`复制 ${row.email}`}
                              disabled={mutating}
                              onClick={() => void copyRows(new Set([row.rowKey]))}
                            >
                              <Copy className="size-3.5" />
                            </Button>
                            <Button
                              size="icon-sm"
                              variant="ghost"
                              aria-label={`编辑 ${row.email} 的本地备注`}
                              disabled={disabled || mutating || rowBusy}
                              onClick={() =>
                                setEdit({
                                  accountId: row.accountId,
                                  accountDisplayName: row.accountDisplayName,
                                  id: row.id,
                                  email: row.email,
                                  note: row.localNote,
                                })
                              }
                            >
                              <Pencil className="size-3.5" />
                            </Button>
                            <Button
                              size="icon-sm"
                              variant="ghost"
                              className="text-danger"
                              aria-label={`删除 ${row.email}`}
                              disabled={
                                disabled ||
                                rowBusy ||
                                isDeletingBackground ||
                                !!ownerAcc?.pendingEmail
                              }
                              onClick={() => openDelete(row.email)}
                            >
                              <Trash2 className="size-3.5" />
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {!visible.length && (
                <p className="p-8 text-center text-xs text-muted">
                  {scopeRows.length
                    ? "没有符合筛选条件的邮箱"
                    : "登录后同步列表，已有邮箱将标为待确认"}
                </p>
              )}
            </div>

            <div className="flex items-center justify-between border-t border-subtle bg-sunken/40 px-3 py-1.5 text-xs text-muted tabular">
              <span>每页 50 条</span>
              <div className="flex items-center gap-2">
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7 px-2 text-xs"
                  disabled={currentPage === 0}
                  onClick={() => setPage(currentPage - 1)}
                >
                  上一页
                </Button>
                <span>
                  {currentPage + 1} / {pageCount}
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7 px-2 text-xs"
                  disabled={currentPage + 1 >= pageCount}
                  onClick={() => setPage(currentPage + 1)}
                >
                  下一页
                </Button>
              </div>
            </div>
          </div>
        </div>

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
