import { useEffect, useImperativeHandle, useMemo, useState } from "react";
import {
  Copy,
  Filter,
  Pencil,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { IcloudAccountState, IcloudEmail } from "@/ipc/types";
import { useKeeperStore } from "@/store/keeperStore";
import { notify } from "@/lib/notify";
import {
  REMOTE,
  USAGE,
  countUsage,
  emailRowKey,
  filterSelectClass,
  searchText,
  selectedEmailText,
  time,
  type IcloudEmailRow,
  type MutationProps,
} from "./icloud-shared";
import type { IcloudNoteTarget } from "./icloud-account-dialogs";

export interface IcloudEmailTableHandle {
  /** 批量删除提交后，从选区中剔除已提交删除的邮箱。 */
  dropSubmitted: (submittedSet: ReadonlySet<string>) => void;
}

interface IcloudEmailTableProps extends MutationProps {
  ref?: React.Ref<IcloudEmailTableHandle>;
  accounts: readonly IcloudAccountState[];
  accountById: ReadonlyMap<string, IcloudAccountState>;
  /** 单账号视图时为该账号；全部账号视图时为 null。 */
  scopeAccount: IcloudAccountState | null;
  /** 当前视图标识，变化时重置页码与选区。 */
  scopeKey: string;
  isAccountBusy: (acc: IcloudAccountState) => boolean;
  isDeletingBackground: boolean;
  canBatchDelete: boolean;
  onOpenDelete: (text: string) => void;
  onEditNote: (target: IcloudNoteTarget) => void;
  onUpdateLocal: (
    targets: readonly { accountId: string; id: string }[],
    patch: { usage?: IcloudEmail["usage"] }
  ) => Promise<void>;
}

/** 邮箱筛选与数据表（总览与单账号共用，总览模式包含来源账户筛选与列）。筛选、选区与分页状态都在这里，搜索击键不会重渲染整页。 */
export function IcloudEmailTable({
  ref,
  accounts,
  accountById,
  scopeAccount,
  scopeKey,
  isAccountBusy,
  isDeletingBackground,
  canBatchDelete,
  onOpenDelete,
  onEditNote,
  onUpdateLocal,
  disabled,
  mutating,
  setMutating,
}: IcloudEmailTableProps) {
  const isOverviewMode = scopeAccount === null;
  const [accountFilter, setAccountFilter] = useState<string>("all");
  const [query, setQuery] = useState("");
  const [usage, setUsage] = useState("all");
  const [remote, setRemote] = useState("all");
  const [selected, setSelected] = useState(new Set<string>());
  const [page, setPage] = useState(0);

  // 若筛选的来源账号被移除，自动回退到「全部账户」
  useEffect(() => {
    if (accountFilter !== "all" && !accountById.has(accountFilter)) {
      setAccountFilter("all");
    }
  }, [accountFilter, accountById]);

  useEffect(() => {
    setPage(0);
    setSelected(new Set());
  }, [query, usage, remote, accountFilter, scopeKey]);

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
    if (scopeAccount) {
      return scopeAccount.emails.map(email => ({
        ...email,
        rowKey: emailRowKey(scopeAccount.accountId, email.id),
        accountId: scopeAccount.accountId,
        accountDisplayName: scopeAccount.displayName,
      }));
    }
    return allRows;
  }, [scopeAccount, allRows]);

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
  // 用函数式更新：筛选变化时上面的 setPage(0) 已在同一批次排队，这里不能用旧页码覆盖它
  useEffect(() => {
    if (page > pageCount - 1) {
      setPage(current => Math.min(current, pageCount - 1));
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

  useImperativeHandle(ref, () => ({
    dropSubmitted(submittedSet) {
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
    },
  }));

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
        await onUpdateLocal(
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
      await onUpdateLocal(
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

  const toggleRow = (rowKey: string, checked: boolean) =>
    setSelected(current => {
      const next = new Set(current);
      if (checked) next.add(rowKey);
      else next.delete(rowKey);
      return next;
    });

  const anySelectedRowAccountBusy = selectedRows.some(row => {
    const owner = accountById.get(row.accountId);
    return owner ? isAccountBusy(owner) : false;
  });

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
            onClick={() => onOpenDelete(selectedEmailText(filtered, selected))}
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
                          onEditNote({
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
                        onClick={() => onOpenDelete(row.email)}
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
  );
}
