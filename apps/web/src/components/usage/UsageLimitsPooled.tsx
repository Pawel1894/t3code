import {
  CHATGPT_USAGE_URL,
  collectHttpQuotaSources,
  collectLimitAccounts,
  collectLimitPools,
  displayLimitWindows,
  type LimitAccount,
  type LimitPool,
  type LimitPoolMember,
  type LimitPoolWindow,
  paceRemainingPercent,
  remainingPercent,
  type ResetCreditChoice,
} from "@t3tools/shared/usageLimits";
import { T, Var, useGT, useMessages } from "gt-react";
import type { Popover as PopoverPrimitive } from "@base-ui/react/popover";
import { normalizeProviderAccentColor } from "@t3tools/client-runtime/state/provider-instance-display";
import { AlertTriangleIcon, ExternalLinkIcon, TicketIcon } from "lucide-react";
import {
  createContext,
  Fragment,
  type ReactNode,
  type RefObject,
  use,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import { ensureLocalApi } from "../../localApi";
import { usePrimarySettings } from "../../hooks/useSettings";
import { cn } from "../../lib/utils";
import { formatUpcomingTimestamp } from "../../timestampFormat";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import { providerClients } from "../settings/providerDriverMeta";
import { RedactedSensitiveText } from "../settings/RedactedSensitiveText";
import { Button } from "../ui/button";
import { OpenAI } from "../Icons";
import { Alert, AlertTitle } from "../ui/alert";
import { Badge } from "../ui/badge";
import { Popover, PopoverCreateHandle, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { PaceIcon, ResetCreditDialog, barColor, usePaceMark, useResetCredit } from "./UsageLimits";
import {
  collectExternalUsageLinks,
  collectLimitNotices,
  cursorUsageWindowDetails,
  formatDuration,
  formatResetsIn,
  resetCreditChoices,
} from "@t3tools/shared/usageLimitsCopy";

function accountInitials(email: string): string {
  const [local = "", domain = ""] = email.split("@");
  return `${local[0] ?? ""}${domain[0] ?? ""}`.toUpperCase() || "?";
}

function accountHue(email: string): number {
  let hash = 0;
  for (let index = 0; index < email.length; index += 1) {
    hash = (hash * 31 + email.charCodeAt(index)) | 0;
  }
  return Math.abs(hash) % 360;
}

function AccountChip({ email }: { readonly email: string }) {
  const hue = accountHue(email);
  const gt = useGT();
  return (
    <span
      role="img"
      aria-label={gt("Account {initials}", { initials: accountInitials(email) })}
      className="inline-flex size-4 shrink-0 items-center justify-center rounded-full text-3xs leading-none font-semibold"
      style={{ backgroundColor: `oklch(0.85 0.08 ${hue})`, color: `oklch(0.35 0.1 ${hue})` }}
    >
      {accountInitials(email)}
    </span>
  );
}

function AccountAvatar({
  account,
  className,
}: {
  readonly account: LimitAccount;
  readonly className?: string;
}) {
  if (account.redeem) {
    return (
      <ProviderInstanceIcon
        driverKind={account.driver}
        displayName={
          account.displayName ??
          providerClients.get(account.driver)?.label ??
          String(account.driver)
        }
        accentColor={account.accentColor}
        showBadge={Boolean(account.displayName)}
        indicatorBackground="var(--popover)"
        className={cn("size-5", className)}
        iconClassName="size-4 text-foreground/80"
      />
    );
  }
  return account.email ? <AccountChip email={account.email} /> : null;
}

function Row({ label, children }: { readonly label: string; readonly children: ReactNode }) {
  return (
    <div className="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-x-3">
      <span className="text-muted-foreground">{label}</span>
      <span className="min-w-0 text-foreground tabular-nums">{children}</span>
    </div>
  );
}

function SegmentPopover({
  account,
  window,
  reset,
  now,
  redeem,
  onRedeem,
}: {
  readonly account: LimitAccount;
  readonly window: LimitPoolMember["window"];
  readonly reset: LimitPoolWindow["resets"][number] | undefined;
  readonly now: number;
  readonly redeem: ReturnType<typeof useResetCredit> | null;
  readonly onRedeem: (choice: ResetCreditChoice) => void;
}) {
  const timestampFormat = usePrimarySettings((settings) => settings.timestampFormat);
  const gt = useGT();
  const m = useMessages();
  const remaining = remainingPercent(window);
  const timeLeft = paceRemainingPercent(window, now);
  const resetsIn = formatResetsIn(window, now, m, "in");
  const where =
    account.environments.length > 0
      ? account.environments.map((environment) => environment.label).join(", ")
      : account.sourceLabel;
  const choices =
    redeem && account.redeem && account.limits.resetCredits?.availableCount
      ? resetCreditChoices(account.limits.resetCredits, account.redeem.input, now, true, m)
      : [];
  return (
    <div className="flex w-72 max-w-[calc(100vw-3rem)] flex-col gap-2.5 text-xs">
      <div className="flex min-w-0 flex-col gap-0.5">
        <span className="flex items-center gap-2 text-sm font-medium text-foreground">
          <AccountAvatar account={account} />
          <span className="truncate">
            {account.displayName ?? providerClients.get(account.driver)?.label ?? account.driver}
          </span>
        </span>
        {account.email ? (
          <RedactedSensitiveText
            value={account.email}
            ariaLabel={gt("Toggle account email visibility")}
            revealTooltip={gt("Click to reveal email")}
            hideTooltip={gt("Click to hide email")}
            className="w-fit"
          />
        ) : null}
      </div>
      <div className="flex flex-col gap-1 border-t border-border/60 pt-2.5">
        {account.plan ? (
          <Row label={gt("Plan", { $context: "subscription plan" })}>{account.plan}</Row>
        ) : null}
        {where ? (
          <Row
            label={
              account.environments.length > 0
                ? gt("Signed in")
                : gt("Via", { $context: "signed in through a source" })
            }
          >
            {where}
          </Row>
        ) : null}
      </div>
      <div className="flex flex-col gap-1 border-t border-border/60 pt-2.5">
        <Row label={gt("Left", { $context: "remaining usage" })}>{remaining}%</Row>
        {window.resetsAt ? (
          <Row label={gt("Resets", { $context: "when the usage window resets" })}>
            {formatUpcomingTimestamp(window.resetsAt, timestampFormat, now, undefined, m)}
            {resetsIn ? ` · ${resetsIn}` : ""}
          </Row>
        ) : null}
        {timeLeft !== null ? (
          <Row label={gt("Even pace")}>{gt("{timeLeft}% left by now", { timeLeft })}</Row>
        ) : null}
        {reset && reset.restoresPercent > 0 ? (
          <Row label={gt("Restores", { $context: "a reset credit restores part of the pool" })}>
            {gt("+{percent}% of pool", { percent: reset.restoresPercent })}
          </Row>
        ) : null}
      </div>
      {choices.length > 0 && redeem ? (
        <div className="flex flex-col gap-1.5 border-t border-border/60 pt-2.5 text-muted-foreground">
          {choices.map((choice) => (
            <span key={choice.key} className="flex items-center gap-3">
              <span className="tabular-nums">{choice.summary}</span>
              {choice.availableCount > 0 ? (
                <Button
                  size="xs"
                  variant="outline"
                  disabled={redeem.busy || !redeem.canManageProviders}
                  className="ms-auto"
                  onClick={() => onRedeem(choice)}
                >
                  {redeem.busy ? gt("Using…") : choice.actionLabel}
                </Button>
              ) : null}
            </span>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/**
 * Every segment on the page shares one popover, so hovering or clicking another
 * segment moves it instead of opening a second one. The payload is the segment
 * it currently describes.
 */
type SegmentPayload = Omit<Parameters<typeof SegmentPopover>[0], "now" | "onRedeem">;
const SegmentPopoverContext = createContext<ReturnType<
  typeof PopoverCreateHandle<SegmentPayload>
> | null>(null);

function ActiveSegmentPopover({
  handle,
  actions,
  payload,
  pools,
  now,
}: {
  readonly handle: ReturnType<typeof PopoverCreateHandle<SegmentPayload>>;
  readonly actions: RefObject<PopoverPrimitive.Root.Actions | null>;
  readonly payload: SegmentPayload;
  readonly pools: readonly LimitPool[];
  readonly now: number;
}) {
  const available = pools.some((pool) =>
    displayLimitWindows(pool).some((window) =>
      window.members.some(
        (member) =>
          member.account.key === payload.account.key &&
          member.window.id === payload.window.id &&
          member.window.kind === payload.window.kind &&
          Boolean(member.account.redeem) === Boolean(payload.redeem),
      ),
    ),
  );
  // The trigger is gone, so the popup has nothing to anchor to: an exit transition would
  // slide it to the viewport origin. Unmount it outright, which also clears Base UI's
  // active-trigger bookkeeping so the segment can open again when it comes back.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- closes the popover handle and unmounts the Base UI popup before paint when its trigger is gone
  useLayoutEffect(() => {
    if (available) return;
    handle.close();
    actions.current?.unmount();
  }, [available, handle, actions]);
  return (
    <PopoverPopup side="top" sideOffset={6}>
      <SegmentPopover
        {...payload}
        now={now}
        onRedeem={(choice) => {
          handle.close();
          payload.redeem?.confirm(choice);
        }}
      />
    </PopoverPopup>
  );
}

type AccountWindowRow = {
  readonly key: string;
  readonly label: string;
  readonly member: LimitPoolMember | null;
  readonly reset: LimitPoolWindow["resets"][number] | undefined;
};

/** The account's row in each displayed window, or a "$0 cap" row for a monthly window it skips. */
function accountWindowRows(
  account: LimitAccount,
  windows: ReadonlyArray<LimitPoolWindow & { readonly displayLabel: string }>,
): readonly AccountWindowRow[] {
  return windows.flatMap((window) => {
    const member = window.members.find((candidate) => candidate.account.key === account.key);
    const zeroCap = window.kind === "monthly" && account.limits.zeroSpendCap;
    if (!member && !zeroCap) return [];
    return [
      {
        key: `${window.kind}:${window.id}`,
        label: window.displayLabel,
        member: member ?? null,
        reset: window.resets.find((reset) => reset.member.account.key === account.key),
      },
    ];
  });
}

function resetAt(row: AccountWindowRow) {
  const at = row.member?.window.resetsAt ? Date.parse(row.member.window.resetsAt) : Number.NaN;
  return Number.isFinite(at) ? at : null;
}

/**
 * The empty window that keeps the account blocked longest: the account is back only when it resets.
 * Ties go to the later, longer window, since an empty weekly pins the session reset to its own.
 */
function exhaustedRow(rows: readonly AccountWindowRow[]) {
  return rows
    .filter((row) => row.member && remainingPercent(row.member.window) === 0)
    .reduce<AccountWindowRow | undefined>(
      (best, row) => (best && (resetAt(row) ?? -1) < (resetAt(best) ?? -1) ? best : row),
      undefined,
    );
}

/** Usable accounts first, most headroom on top; exhausted ones last, soonest back first. */
function sortAccounts(
  accounts: readonly LimitAccount[],
  rowsOf: (account: LimitAccount) => readonly AccountWindowRow[],
) {
  const rank = (account: LimitAccount) => {
    const rows = rowsOf(account);
    const exhausted = exhaustedRow(rows);
    if (exhausted) return [1, resetAt(exhausted) ?? Number.POSITIVE_INFINITY] as const;
    const first = rows.find((row) => row.member)?.member?.window;
    return [0, first ? -remainingPercent(first) : 0] as const;
  };
  return [...accounts]
    .map((account) => ({ account, rank: rank(account) }))
    .sort((left, right) => left.rank[0] - right.rank[0] || left.rank[1] - right.rank[1])
    .map(({ account }) => account);
}

/**
 * The confirm is a sibling of the popover, not a child: dialogs stack under
 * popovers, and the popover closes as the confirm opens.
 */
function AccountCard({
  account,
  ...props
}: {
  readonly account: LimitAccount;
  readonly rows: readonly AccountWindowRow[];
  readonly color: string;
  readonly now: number;
}) {
  return account.redeem ? (
    <RedeemableAccountCard account={account} redeemAt={account.redeem} {...props} />
  ) : (
    <AccountCardBody account={account} redeem={null} {...props} />
  );
}

function RedeemableAccountCard({
  redeemAt,
  ...props
}: Omit<Parameters<typeof AccountCardBody>[0], "redeem"> & {
  readonly redeemAt: NonNullable<LimitAccount["redeem"]>;
}) {
  const redeem = useResetCredit(redeemAt.environmentId);
  const gt = useGT();
  return (
    <AccountCardBody redeem={redeem} {...props}>
      <ResetCreditDialog
        open={redeem.confirming}
        onOpenChange={redeem.setConfirming}
        choice={redeem.choice}
        onConfirm={() => void redeem.redeem()}
        disabled={!redeem.canManageProviders}
      />
      {/* The popover closed before the confirm, so progress and the outcome need a home outside it. */}
      {redeem.busy || redeem.status ? (
        <span role="status" className="text-xs text-muted-foreground">
          {redeem.busy ? gt("Using reset credit…") : redeem.status}
        </span>
      ) : null}
    </AccountCardBody>
  );
}

function AccountCardBody({
  account,
  rows,
  redeem,
  color,
  now,
  children,
}: {
  readonly account: LimitAccount;
  readonly rows: readonly AccountWindowRow[];
  readonly redeem: ReturnType<typeof useResetCredit> | null;
  readonly color: string;
  readonly now: number;
  readonly children?: ReactNode;
}) {
  const gt = useGT();
  const m = useMessages();
  const credits = account.limits.resetCredits?.availableCount ?? 0;
  const exhausted = exhaustedRow(rows);
  const backIn = exhausted?.member ? formatResetsIn(exhausted.member.window, now, m, "in") : null;
  const where = [
    account.plan,
    account.environments.length > 0
      ? account.environments.map((environment) => environment.label).join(", ")
      : account.sourceLabel,
  ].filter(Boolean);
  return (
    <div className="flex min-w-0 flex-col gap-3 rounded-lg border border-border/60 p-3">
      <div className="flex min-w-0 items-start gap-2.5">
        <AccountAvatar account={account} className="mt-0.5" />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="truncate text-sm font-medium text-foreground">
            {account.displayName ??
              (account.email ? (
                <RedactedSensitiveText
                  value={account.email}
                  ariaLabel={gt("Toggle account email visibility")}
                  revealTooltip={gt("Click to reveal email")}
                  hideTooltip={gt("Click to hide email")}
                />
              ) : (
                (providerClients.get(account.driver)?.label ?? String(account.driver))
              ))}
          </span>
          {where.length > 0 ? (
            <span className="truncate text-xs text-muted-foreground">{where.join(" · ")}</span>
          ) : null}
        </div>
        {credits ? (
          <span className="inline-flex shrink-0 items-center gap-0.5 text-xs font-semibold text-foreground tabular-nums">
            <TicketIcon className="size-3" aria-hidden />
            {credits}
            <span className="sr-only">
              {gt(
                "{count, plural, one {{count} reset credit banked} other {{count} reset credits banked}}",
                { count: credits },
              )}
            </span>
          </span>
        ) : null}
      </div>
      {exhausted ? (
        <Badge variant="warning" className="self-start">
          {backIn
            ? gt("{window} limit reached · back {backIn}", { window: exhausted.label, backIn })
            : gt("{window} limit reached", { window: exhausted.label })}
        </Badge>
      ) : null}
      <div className="flex flex-col">
        {rows.map((row) =>
          row.member ? (
            <AccountWindowRowTrigger
              key={row.key}
              account={account}
              row={row}
              window={row.member.window}
              redeem={redeem}
              color={color}
              now={now}
            />
          ) : (
            <div
              key={row.key}
              className="grid grid-cols-[6rem_minmax(0,1fr)] items-center gap-3 px-1.5 py-1 text-xs"
            >
              <span className="truncate text-muted-foreground">{row.label}</span>
              <span className="text-muted-foreground">{gt("$0 cap")}</span>
            </div>
          ),
        )}
      </div>
      {children}
    </div>
  );
}

function AccountWindowRowTrigger({
  account,
  row,
  window,
  redeem,
  color,
  now,
}: {
  readonly account: LimitAccount;
  readonly row: AccountWindowRow;
  readonly window: LimitPoolMember["window"];
  readonly redeem: ReturnType<typeof useResetCredit> | null;
  readonly color: string;
  readonly now: number;
}) {
  const popover = use(SegmentPopoverContext) ?? undefined;
  const payload: SegmentPayload = { account, window, reset: row.reset, redeem };
  const remaining = remainingPercent(window);
  const timeLeft = paceRemainingPercent(window, now);
  const [barRef, paceMark] = usePaceMark(timeLeft);
  const m = useMessages();
  const gt = useGT();
  const resetsIn = formatResetsIn(window, now, m);
  const refillIn = formatResetsIn(window, now, m, "refill");
  return (
    <PopoverTrigger
      handle={popover}
      payload={payload}
      openOnHover
      render={
        <button
          type="button"
          aria-label={[
            gt("{label}: {remaining}% left", { label: row.label, remaining }),
            resetsIn,
            timeLeft === null ? null : gt("{timeLeft}% of the window left", { timeLeft }),
          ]
            .filter(Boolean)
            .join(", ")}
          className="grid min-w-0 cursor-pointer grid-cols-[6rem_minmax(0,1fr)_2.5rem_4.5rem] items-center gap-3 rounded-md px-1.5 py-1 text-start text-xs outline-none hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset data-[popup-open]:bg-accent/50"
        />
      }
    >
      <span className="truncate text-muted-foreground">{row.label}</span>
      <span ref={barRef} aria-hidden className="relative h-3">
        {/* Clip both layers so the pace gap shows the card behind it. */}
        <span className="absolute inset-0" style={paceMark?.gap}>
          <span className="absolute inset-x-0 inset-y-1 rounded-full bg-muted" />
          {remaining > 0 ? (
            <span
              className="absolute inset-y-1 left-0 rounded-full"
              style={{ width: `${remaining}%`, backgroundColor: color }}
            />
          ) : null}
        </span>
        {paceMark ? (
          <span
            className="absolute inset-y-0 w-0.5 -translate-x-1/2 rounded-full bg-foreground"
            style={paceMark.tick}
          />
        ) : null}
      </span>
      <span className="text-end font-medium text-foreground tabular-nums">{remaining}%</span>
      <span className="truncate text-end text-muted-foreground tabular-nums">{refillIn ?? ""}</span>
    </PopoverTrigger>
  );
}

function PoolWindowSummary({
  pool,
  label,
  description,
  now,
}: {
  readonly pool: LimitPoolWindow;
  readonly label: string;
  readonly description?: string | undefined;
  readonly now: number;
}) {
  const m = useMessages();
  const nextRefill = pool.resets.find((reset) => reset.at > now && reset.restoresPercent > 0);
  return (
    <div className="flex flex-col gap-1 rounded-lg border border-border/60 p-3">
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className="flex items-baseline gap-2">
        <span className="text-2xl font-semibold text-foreground tabular-nums">
          {pool.remainingPercent}%
        </span>
        <span className="inline-flex items-center gap-2 text-sm text-muted-foreground">
          <span>
            <T context="remaining usage percentage">left</T>
          </span>
          {pool.pace ? <PaceIcon pace={pool.pace} /> : null}
        </span>
      </span>
      {nextRefill && pool.columns.length > 1 ? (
        <span className="text-xs text-muted-foreground tabular-nums">
          <T context="usage limit refill">
            <span className="font-medium text-foreground">
              ↻ +<Var>{nextRefill.restoresPercent}</Var>%
            </span>{" "}
            in <Var>{formatDuration(nextRefill.at - now, m)}</Var>
          </T>
        </span>
      ) : null}
      {description ? <p className="text-xs text-muted-foreground">{description}</p> : null}
    </div>
  );
}

function PoolSection({ pool, now }: { readonly pool: LimitPool; readonly now: number }) {
  const color = barColor(pool.driver);
  const label = providerClients.get(pool.driver)?.label ?? String(pool.driver);
  const m = useMessages();
  const gt = useGT();
  const windows = displayLimitWindows(pool).map((window) => {
    const details =
      pool.driver === "cursor" ? cursorUsageWindowDetails(window.id, pool, m) : undefined;
    return {
      ...window,
      displayLabel: details?.label ?? window.label,
      description: details?.description,
    };
  });
  const rowsByAccount = new Map(
    pool.accounts.map((account) => [account.key, accountWindowRows(account, windows)]),
  );
  const rowsOf = (account: LimitAccount) => rowsByAccount.get(account.key) ?? [];
  const accounts = sortAccounts(pool.accounts, rowsOf);
  const exhaustedCount = accounts.filter((account) => exhaustedRow(rowsOf(account))).length;
  return (
    <section className="flex flex-col gap-3">
      <h2 className="flex items-center gap-2 text-sm font-medium text-foreground">
        <ProviderInstanceIcon
          driverKind={pool.driver}
          displayName={label}
          indicatorBackground="var(--background)"
          className="size-5"
          iconClassName="size-4 text-foreground/80"
        />
        {label}
        {accounts.length > 1 ? (
          <span className="text-xs font-normal text-muted-foreground tabular-nums">
            {exhaustedCount > 0
              ? gt("{count, plural, one {# account} other {# accounts}} · {limited} at a limit", {
                  count: accounts.length,
                  limited: exhaustedCount,
                })
              : gt("{count, plural, one {# account} other {# accounts}}", {
                  count: accounts.length,
                })}
          </span>
        ) : null}
      </h2>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(12rem,1fr))] gap-3">
        {windows.map((window) => (
          <PoolWindowSummary
            key={`${window.kind}:${window.id}`}
            pool={window}
            label={window.displayLabel}
            description={window.description}
            now={now}
          />
        ))}
      </div>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,20rem),1fr))] gap-3">
        {accounts.map((account) => (
          <AccountCard
            key={account.key}
            account={account}
            rows={rowsOf(account)}
            color={normalizeProviderAccentColor(account.accentColor) ?? color}
            now={now}
          />
        ))}
      </div>
    </section>
  );
}

export function UsageLimitsPooled({
  presentations,
  now,
}: {
  readonly presentations: Parameters<typeof collectLimitAccounts>[0];
  readonly now: number;
}) {
  const gt = useGT();
  const m = useMessages();
  const [segmentPopover] = useState(() => PopoverCreateHandle<SegmentPayload>());
  const segmentPopoverActions = useRef<PopoverPrimitive.Root.Actions | null>(null);
  const pools = collectLimitPools(collectLimitAccounts(presentations), now);
  const quotaSources = collectHttpQuotaSources(presentations);
  const notices = collectLimitNotices(presentations, m);
  const externalLinks = collectExternalUsageLinks(presentations, m);
  return (
    <div className="flex flex-col gap-8">
      {pools.length === 0 &&
      notices.length === 0 &&
      externalLinks.length === 0 &&
      quotaSources.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          <T>No provider on the selected environments reports subscription limits.</T>
        </p>
      ) : null}
      <SegmentPopoverContext value={segmentPopover}>
        {pools.map((pool) => (
          <Fragment key={pool.driver}>
            <PoolSection pool={pool} now={now} />
          </Fragment>
        ))}
      </SegmentPopoverContext>
      <Popover handle={segmentPopover} actionsRef={segmentPopoverActions}>
        {({ payload }) =>
          payload ? (
            <ActiveSegmentPopover
              handle={segmentPopover}
              actions={segmentPopoverActions}
              payload={payload}
              pools={pools}
              now={now}
            />
          ) : null
        }
      </Popover>
      {quotaSources.map((source) => (
        <section key={source.key} className="space-y-3 rounded-xl border p-4">
          <h2 className="text-sm font-medium">{source.label}</h2>
          {source.quotaAccounts?.map((account) => (
            <div key={account.id} className="space-y-1">
              <h3 className="text-sm font-medium">{account.label}</h3>
              {account.windows.map((window) => {
                const reset = formatResetsIn(window, now, m);
                return (
                  <div
                    key={window.id}
                    className="flex justify-between gap-3 text-sm text-muted-foreground"
                  >
                    <span>{window.label}</span>
                    <span>
                      {gt("{remaining}% left", { remaining: remainingPercent(window) })}
                      {reset ? ` · ${reset}` : ""}
                    </span>
                  </div>
                );
              })}
            </div>
          ))}
        </section>
      ))}
      {externalLinks.map((link) => (
        <section
          key={link.url}
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4"
        >
          <div className="flex min-w-0 flex-1 items-center gap-3">
            {link.url === CHATGPT_USAGE_URL ? (
              <OpenAI className="size-5 shrink-0" aria-hidden="true" />
            ) : null}
            <div className="min-w-0 space-y-1">
              <h2 className="text-sm font-medium">{link.label}</h2>
              <p className="text-xs break-words text-muted-foreground">
                {link.accounts.join(", ")}
              </p>
              {link.url === CHATGPT_USAGE_URL ? (
                <p className="text-xs text-muted-foreground">
                  <T>View usage in ChatGPT with your connected account.</T>
                </p>
              ) : link.message ? (
                <p className="max-w-xl text-xs text-muted-foreground">{link.message}</p>
              ) : null}
            </div>
          </div>
          <Button
            variant="ghost-muted"
            size="xs"
            onClick={() => void ensureLocalApi().shell.openExternal(link.url)}
          >
            {gt("Manage usage")}
            <ExternalLinkIcon className="size-3.5" aria-hidden="true" />
          </Button>
        </section>
      ))}
      <LimitNotices notices={notices} />
    </div>
  );
}

function LimitNotices({ notices }: { readonly notices: readonly string[] }) {
  if (notices.length === 0) return null;
  return (
    <Alert variant="warning" controlAlignment="first-line">
      <AlertTriangleIcon />
      {notices.map((notice) => (
        <AlertTitle key={notice} className="break-words">
          {notice}
        </AlertTitle>
      ))}
    </Alert>
  );
}
