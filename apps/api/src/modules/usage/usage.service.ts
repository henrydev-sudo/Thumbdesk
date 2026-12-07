import { formatCredits, PRICE_LABELS, PRICE_KEYS, type OrganizationUsage, type PriceKey, type ProjectCredits, type UsageGroup, type UsageQuery, type UsageReport } from '@thumbdesk/shared';
import { db } from '../../db/client.js';
import { currentOrganizationId, requireRole } from '../../lib/request-context.js';
import { findOrganizations } from '../admin/admin.queries.js';
import { findModelCosts, findProjectSpends, findRevenue, findSpendLines, organizationBalances, type SpendLine } from '../credits/credits.queries.js';
import { isBillingOn, reconcileLedger } from '../credits/credits.service.js';
import { requireProject } from '../projects/projects.service.js';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Whole UTC days, `to` included: the last 30 days when not given. */
function rangeOf(query: UsageQuery): { from: Date; to: Date; fromDay: string; toDay: string } {
  const today = new Date(new Date().toISOString().slice(0, 10));
  const to = query.to ? new Date(query.to) : today;
  const from = query.from ? new Date(query.from) : new Date(to.getTime() - 29 * DAY_MS);
  // At most a year, so one request never reads the whole ledger.
  const start = to.getTime() - from.getTime() > 366 * DAY_MS ? new Date(to.getTime() - 366 * DAY_MS) : from;
  return { from: start, to: new Date(to.getTime() + DAY_MS), fromDay: start.toISOString().slice(0, 10), toDay: to.toISOString().slice(0, 10) };
}

function labelOfKey(key: string | null): string {
  return key && (PRICE_KEYS as readonly string[]).includes(key) ? PRICE_LABELS[key as PriceKey] : (key ?? 'Other');
}

function projectOf(line: SpendLine): { key: string; label: string } {
  if (line.projectId) return { key: line.projectId, label: line.projectName ?? 'Project' };
  if (line.standardName) return { key: `topic:${line.standardName}`, label: `Topic · ${line.standardName}` };
  return { key: 'other', label: 'Other' };
}

/** Sums the lines by a key, biggest first; days keep their order. */
function groupBy(lines: SpendLine[], keyOf: (l: SpendLine) => { key: string; label: string }, byKey = false): UsageGroup[] {
  const groups = new Map<string, UsageGroup>();
  for (const line of lines) {
    const { key, label } = keyOf(line);
    const group = groups.get(key) ?? { key, label, amountMc: 0, count: 0 };
    group.amountMc += line.amountMc;
    group.count += 1;
    groups.set(key, group);
  }
  return [...groups.values()].sort(byKey ? (a, b) => a.key.localeCompare(b.key) : (a, b) => b.amountMc - a.amountMc || a.label.localeCompare(b.label));
}

/** The owner sees everyone's spending; a member sees their own. */
async function linesFor(query: UsageQuery): Promise<{ lines: SpendLine[]; scope: 'mine' | 'organization'; range: ReturnType<typeof rangeOf> }> {
  const context = requireRole('org_owner', 'member');
  const range = rangeOf(query);
  const scope = context.role === 'org_owner' ? 'organization' : 'mine';
  const lines = isBillingOn() ? await findSpendLines(db, currentOrganizationId(), range, scope === 'mine' ? context.userId : null) : [];
  return { lines, scope, range };
}

export async function usageReport(query: UsageQuery): Promise<UsageReport> {
  const { lines, scope, range } = await linesFor(query);
  const isOwner = scope === 'organization';
  return {
    from: range.fromDay,
    to: range.toDay,
    scope,
    totalMc: lines.reduce((sum, l) => sum + l.amountMc, 0),
    count: lines.length,
    byDay: groupBy(lines, (l) => ({ key: l.at.toISOString().slice(0, 10), label: l.at.toISOString().slice(0, 10) }), true),
    byProject: groupBy(lines, projectOf),
    byAgent: groupBy(lines, (l) => ({ key: l.priceKey ?? 'other', label: labelOfKey(l.priceKey) })),
    byMember: isOwner ? groupBy(lines, (l) => ({ key: l.memberUserId ?? 'none', label: l.memberName ?? '—' })) : null,
    byChannel: isOwner ? groupBy(lines, (l) => ({ key: l.channelName ?? 'none', label: l.channelName ?? (l.standardName ? 'Topic analysis' : '—') })) : null,
  };
}

/** A spreadsheet cell: quoted, and never read as a formula. */
function cell(value: string | number | null): string {
  const text = value === null ? '' : String(value);
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
}

/** The Usage page's lines as CSV, one spend per row, for the owner's accounts. */
export async function usageCsv(query: UsageQuery): Promise<{ fileName: string; body: string }> {
  const { lines, range } = await linesFor(query);
  const header = ['Time (UTC)', 'Member', 'Project', 'Channel', 'Work', 'Credits', 'Price version'];
  const rows = lines.map((l) => [l.at.toISOString(), l.memberName, projectOf(l).label, l.channelName, labelOfKey(l.priceKey), formatCredits(l.amountMc), l.priceVersion].map(cell).join(','));
  return { fileName: `thumbdesk-usage-${range.fromDay}-${range.toDay}.csv`, body: `﻿${[header.map(cell).join(','), ...rows].join('\r\n')}\r\n` };
}

/** The Export screen's cost line: what this thumbnail used, by agent. */
export async function projectCredits(projectId: string): Promise<ProjectCredits> {
  await requireProject(db, projectId);
  if (!isBillingOn()) return { isBillingOn: false, totalMc: 0, byAgent: [] };
  const rows = await findProjectSpends(db, currentOrganizationId(), projectId);
  const byAgent = rows.map((r) => ({ key: r.priceKey ?? 'other', label: labelOfKey(r.priceKey), amountMc: r.amountMc, count: r.count })).sort((a, b) => b.amountMc - a.amountMc);
  return { isBillingOn: true, totalMc: byAgent.reduce((sum, g) => sum + g.amountMc, 0), byAgent };
}

/** Platform admin: credits earned against what the models cost, per organisation and agent, and each ledger's check. */
export async function organizationUsages(query: UsageQuery): Promise<{ from: string; to: string; organizations: OrganizationUsage[] }> {
  requireRole('platform_admin');
  const range = rangeOf(query);
  const [orgs, revenue, costs, balances] = await Promise.all([findOrganizations(db), findRevenue(db, range), findModelCosts(db, range), organizationBalances(db)]);
  const organizations: OrganizationUsage[] = [];
  for (const org of orgs) {
    const agents = new Map<string, OrganizationUsage['byAgent'][number]>();
    const entry = (key: string) => {
      const found = agents.get(key) ?? { key, label: labelOfKey(key), revenueMc: 0, costMicroUsd: 0, count: 0 };
      agents.set(key, found);
      return found;
    };
    for (const r of revenue.filter((x) => x.organizationId === org.id)) {
      const e = entry(r.priceKey ?? 'other');
      e.revenueMc += r.amountMc;
      e.count += r.count;
    }
    let unpricedRuns = 0;
    for (const c of costs.filter((x) => x.organizationId === org.id)) {
      entry(c.agentId).costMicroUsd += c.costMicroUsd;
      unpricedRuns += c.unpriced;
    }
    const byAgent = [...agents.values()].sort((a, b) => b.revenueMc - a.revenueMc || b.costMicroUsd - a.costMicroUsd);
    const ledgerProblems = await reconcileLedger(org.id);
    organizations.push({
      organizationId: org.id,
      name: org.name,
      balanceMc: balances.get(org.id) ?? 0,
      revenueMc: byAgent.reduce((sum, a) => sum + a.revenueMc, 0),
      costMicroUsd: byAgent.reduce((sum, a) => sum + a.costMicroUsd, 0),
      unpricedRuns,
      byAgent,
      isLedgerSound: ledgerProblems.length === 0,
      ledgerProblems,
    });
  }
  return { from: range.fromDay, to: range.toDay, organizations };
}
