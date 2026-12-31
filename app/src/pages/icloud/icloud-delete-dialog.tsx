import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Loader2,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import type {
  IcloudAccountState,
  IcloudDeletePlan,
  Operation,
} from "@/ipc/types";
import { notify } from "@/lib/notify";
import {
  MAX_DELETE_BATCH,
  parseDeleteInput,
  buildLocalDeletePlan,
  isAccountNeedsLogin,
} from "./icloud-shared";

interface IcloudDeleteDialogProps {
  open: boolean;
  initialText: string;
  accounts: readonly IcloudAccountState[];
  accountById: ReadonlyMap<string, IcloudAccountState>;
  connected: boolean;
  disabled: boolean;
  isDeletingBackground: boolean;
  isAccountOwnBusy: (acc: IcloudAccountState) => boolean;
  planIcloudDelete: (emails: [string, ...string[]]) => Promise<IcloudDeletePlan>;
  startIcloudDelete: (
    emails: [string, ...string[]],
    options?: { syncUnmatched?: boolean }
  ) => Promise<Operation>;
  onOpenChange: (open: boolean) => void;
  onSubmitted: (submittedSet: ReadonlySet<string>) => void;
  onRefresh: () => Promise<void>;
}

export function IcloudDeleteDialog({
  open,
  initialText,
  accounts,
  accountById,
  connected,
  disabled,
  isDeletingBackground,
  isAccountOwnBusy,
  planIcloudDelete,
  startIcloudDelete,
  onOpenChange,
  onSubmitted,
  onRefresh,
}: IcloudDeleteDialogProps) {
  const [deleteText, setDeleteText] = useState(initialText);
  const [syncUnmatched, setSyncUnmatched] = useState(true);
  const [submittingDelete, setSubmittingDelete] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [serverDeletePlan, setServerDeletePlan] = useState<{
    key: string;
    plan: IcloudDeletePlan;
  } | null>(null);
  const [planningDelete, setPlanningDelete] = useState(false);
  const prevOpenRef = useRef(false);
  const prevEmailsKeyRef = useRef("");

  const deletion = useMemo(
    () => (open ? parseDeleteInput(deleteText) : { emails: [], error: "" }),
    [open, deleteText]
  );
  const deleteEmailsKey = deletion.error ? "" : deletion.emails.join("\n");
  const accountsPlanSignature = useMemo(() => {
    if (!open) return "";
    return accounts
      .map(
        acc =>
          `${acc.accountId}:${acc.displayName}:${acc.emails
            .map(item => `${item.email.toLowerCase()}=${item.remoteState}`)
            .join(",")}`
      )
      .join("|");
  }, [open, accounts]);
  const deletePlanKey = deleteEmailsKey ? `${deleteEmailsKey}\0${accountsPlanSignature}` : "";

  useEffect(() => {
    const justOpened = open && !prevOpenRef.current;
    const emailsChanged = deleteEmailsKey !== prevEmailsKeyRef.current;
    prevOpenRef.current = open;
    prevEmailsKeyRef.current = deleteEmailsKey;

    if (!open || !connected || !deleteEmailsKey || !deletePlanKey) {
      setServerDeletePlan(null);
      setPlanningDelete(false);
      return;
    }

    let cancelled = false;
    const targetKey = deletePlanKey;
    const validEmails = deleteEmailsKey.split("\n") as [string, ...string[]];

    const runPlan = async () => {
      setPlanningDelete(true);
      try {
        const result = await planIcloudDelete(validEmails);
        if (
          !cancelled &&
          result &&
          typeof result === "object" &&
          Array.isArray(result.groups) &&
          Array.isArray(result.unmatched)
        ) {
          setServerDeletePlan({ key: targetKey, plan: result });
        }
      } catch {
        // 预分组失败时保留本地实时计算结果，不打断用户输入
      } finally {
        if (!cancelled) setPlanningDelete(false);
      }
    };

    if (justOpened || !emailsChanged) {
      void runPlan();
      return () => {
        cancelled = true;
      };
    }

    const debounceMs = validEmails.length > 500 ? 350 : 120;
    const timer = window.setTimeout(() => {
      void runPlan();
    }, debounceMs);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, connected, deleteEmailsKey, deletePlanKey, planIcloudDelete]);

  const localDeletePlan = useMemo(() => {
    if (deletion.error || !deletion.emails.length) return null;
    return buildLocalDeletePlan(accounts, deletion.emails);
  }, [accounts, deletion.error, deletion.emails]);

  const deletePlan =
    serverDeletePlan && serverDeletePlan.key === deletePlanKey
      ? serverDeletePlan.plan
      : localDeletePlan;

  const pendingPlanAccounts = useMemo(() => {
    if (!deletePlan) return [];
    const blocked: IcloudAccountState[] = [];
    for (const group of deletePlan.groups) {
      const acc = accountById.get(group.accountId);
      if (acc && (acc.pendingEmail || acc.status === "uncertain")) {
        blocked.push(acc);
      }
    }
    return blocked;
  }, [deletePlan, accountById]);

  const deleteEmails = async () => {
    if (
      isDeletingBackground ||
      disabled ||
      submittingDelete ||
      deletion.error ||
      !deletion.emails.length ||
      !accounts.length
    ) {
      return;
    }
    const submittedEmails = deletion.emails as [string, ...string[]];
    const submittedSet = new Set(submittedEmails);
    setSubmittingDelete(true);
    setDeleteError("");
    try {
      const result = await startIcloudDelete(
        submittedEmails,
        syncUnmatched ? undefined : { syncUnmatched: false }
      );
      if (result.state === "succeeded" || result.state === "queued" || result.state === "running") {
        onSubmitted(submittedSet);
      }
      if (result.state === "succeeded") {
        notify.success("删除操作完成，请查看处理记录");
        await onRefresh();
      } else if (result.state === "queued" || result.state === "running") {
        notify.info(
          "已转入后台批量删除",
          `共 ${submittedEmails.length} 个邮箱，可切换页面或随时停止`
        );
      } else {
        setDeleteError("删除结果尚未完全确认。请查看处理记录并同步列表，核对后再重试。");
        notify.error("删除邮箱失败", result.error ?? result.message ?? "删除未完成");
        await onRefresh();
      }
    } catch (error) {
      setDeleteError("删除结果尚未完全确认。请查看处理记录并同步列表，核对后再重试。");
      notify.error("删除邮箱失败", error);
      await onRefresh();
    } finally {
      setSubmittingDelete(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={nextOpen => {
        if (!nextOpen && submittingDelete) return;
        onOpenChange(nextOpen);
      }}
    >
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>删除 iCloud 邮箱</DialogTitle>
          <DialogDescription>
            支持粘贴或勾选跨账号混合邮箱（单次最多 {MAX_DELETE_BATCH} 个），多账号将自动并行执行（最多 6 并发）；单条失败自动同步核对重试并跳过继续，触发 Apple 限流将自动冷却并在冷却后继续删除，删除后无法恢复。
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <Label htmlFor="icloud-delete-emails">待删除邮箱（每行一个）</Label>
          <Textarea
            id="icloud-delete-emails"
            className="min-h-44 font-mono text-xs"
            value={deleteText}
            onChange={event => {
              setDeleteText(event.target.value);
              setDeleteError("");
            }}
            disabled={submittingDelete}
            placeholder={"first@icloud.com\nsecond@icloud.com"}
          />
          <p className="text-xs text-muted">
            已去重 {deletion.emails.length} 个邮箱。同步确认云端不存在的邮箱会移除本地记录；本地和云端均未找到才跳过。
          </p>

          {deletePlan && !deletion.error && deletion.emails.length > 0 && (
            <div
              role="region"
              aria-label="删除归属预览"
              className="space-y-2 rounded-control border border-subtle bg-sunken/70 p-3 text-xs"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-primary">
                  归属预览（共 {deletePlan.total} 个）
                </span>
                {planningDelete && (
                  <span className="inline-flex items-center gap-1 text-2xs text-muted">
                    <Loader2 className="size-3 animate-spin" />
                    校验归属中…
                  </span>
                )}
              </div>

              <div className="flex flex-wrap gap-2">
                {deletePlan.groups.map(group => {
                  const acc = accountById.get(group.accountId);
                  const liveDisplayName = acc?.displayName ?? group.displayName;
                  const accWarnReason = acc
                    ? acc.pendingEmail || acc.status === "uncertain"
                      ? "该账号有待核对记录，删除前将自动同步核对"
                      : isAccountNeedsLogin(acc)
                      ? "该账号尚未登录或登录已失效"
                      : isAccountOwnBusy(acc)
                      ? "该账号正在执行其他任务，批量删除可能会等待或被跳过"
                      : null
                    : null;
                  return (
                    <div
                      key={group.accountId}
                      className="inline-flex items-center gap-1.5 rounded-chip border border-subtle bg-panel px-2.5 py-1"
                    >
                      <span className="font-medium text-primary">{liveDisplayName}</span>
                      <Badge variant="info" className="px-1.5 py-0 text-2xs tabular">
                        {group.emails.length} 个
                      </Badge>
                      {accWarnReason && (
                        <span
                          className="inline-flex items-center text-warn"
                          title={accWarnReason}
                        >
                          <AlertTriangle className="size-3" />
                        </span>
                      )}
                    </div>
                  );
                })}

                {deletePlan.unmatched.length > 0 && (
                  <div className="inline-flex items-center gap-1.5 rounded-chip border border-warn/40 bg-warn-soft px-2.5 py-1 text-warn">
                    <span>未命中本地缓存</span>
                    <Badge variant="warn" className="px-1.5 py-0 text-2xs tabular">
                      {deletePlan.unmatched.length} 个
                    </Badge>
                  </div>
                )}
              </div>

              {pendingPlanAccounts.length > 0 && (
                <p role="status" className="text-xs text-secondary">
                  账号「{pendingPlanAccounts.map(acc => acc.displayName).join("、")}
                  」有待核对记录，开始删除时将自动先同步列表核对，无需手动同步。
                </p>
              )}

              {deletePlan.unmatched.length > 0 && (
                <label className="flex items-start gap-2 pt-1 text-2xs text-secondary cursor-pointer">
                  <Checkbox
                    id="icloud-delete-sync-unmatched"
                    checked={syncUnmatched}
                    disabled={submittingDelete}
                    onCheckedChange={checked => setSyncUnmatched(checked === true)}
                  />
                  <span>
                    对未命中本地缓存的 {deletePlan.unmatched.length}{" "}
                    个邮箱，先同步所有已绑定空闲账号再二次匹配（关闭后将直接跳过未命中邮箱）
                  </span>
                </label>
              )}

              {deletePlan.groups.length === 0 &&
                deletePlan.unmatched.length > 0 &&
                !syncUnmatched && (
                  <p className="text-2xs text-muted">
                    当前所有邮箱均未命中本地缓存且已关闭自动同步，提交后将全部跳过。
                  </p>
                )}
            </div>
          )}

          {(deletion.error || deleteError) && (
            <p role="alert" className="text-xs text-danger">
              {deletion.error || deleteError}
            </p>
          )}
          {submittingDelete && (
            <p role="status" className="text-sm text-secondary">
              正在提交后台删除任务…
            </p>
          )}
        </div>
        <DialogFooter>
          <Button
            variant="outline"
            disabled={submittingDelete}
            onClick={() => onOpenChange(false)}
          >
            取消
          </Button>
          <Button
            variant="danger"
            disabled={
              disabled ||
              isDeletingBackground ||
              submittingDelete ||
              !!deletion.error ||
              !deletion.emails.length ||
              !accounts.length
            }
            onClick={() => void deleteEmails()}
          >
            {submittingDelete ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <Trash2 className="size-4" />
            )}
            {submittingDelete ? "正在提交…" : `永久删除 ${deletion.emails.length} 个邮箱`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
