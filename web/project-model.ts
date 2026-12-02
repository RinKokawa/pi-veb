import { tr } from './i18n';
import type { Library, ProjectRow, Project } from '../src/protocol';

export type FamilyRow = ProjectRow & { ownUpdated: number; childIds: string[] };
export type ProjectGroup = Project & {
  label: string;
  members: Project[];
  rows: FamilyRow[];
  pinned: boolean;
};
export function projectGroups(lib: Library | null, all: ProjectRow[]): ProjectGroup[] {
  if (!lib) return [];
  const members = new Map<string, Project[]>();
  for (const p of lib.projects) {
    const k = p.group ?? p.id;
    const m = members.get(k) ?? [];
    m.push(p);
    members.set(k, m);
  }
  const groups = new Map<string, ProjectGroup>();
  for (const [k, list] of members) {
    const root = list.find((p) => p.id === k) ?? list[0];
    groups.set(k, {
      ...root,
      label: lib.layout.names[k] ?? root.name,
      members: list
        .slice()
        .sort((a, b) => Number(b.id === k) - Number(a.id === k) || a.path.localeCompare(b.path)),
      rows: [],
      pinned: lib.layout.pinned.includes(k),
    });
  }
  const byMember = new Map([...groups.values()].flatMap((g) => g.members.map((p) => [p.id, g] as const)));
  // Only explicit side/subagent relations are nested. Ordinary forks stay independent;
  // an orphan, ambiguous relation or cycle must never make a saved session disappear.
  const byId = new Map(all.map((r) => [r.project + ':' + r.id, r]));
  const roots = new Map<string, FamilyRow>();
  for (const r of all) {
    let p = r;
    const seen = new Set([r.id]);
    while (p.familyKind && p.parentId) {
      const next = byId.get(r.project + ':' + p.parentId);
      if (!next || seen.has(next.id)) {
        p = r;
        break;
      }
      seen.add(next.id);
      p = next;
    }
    const k = p.project + ':' + p.id;
    const root: FamilyRow = roots.get(k) ?? { ...p, ownUpdated: p.updated, childIds: [] };
    if (p !== r) root.childIds.push(r.id);
    root.updated = Math.max(root.updated, r.updated);
    root.busy ||= r.busy;
    roots.set(k, root);
  }
  for (const r of roots.values()) byMember.get(r.project)?.rows.push(r);
  const paths = new Map<string, ProjectGroup[]>();
  for (const g of groups.values()) {
    const name = g.label.toLowerCase();
    const v = paths.get(name) ?? [];
    v.push(g);
    paths.set(name, v);
  }
  for (const same of paths.values())
    if (same.length > 1) {
      const parents = same.map((g) => g.path.replaceAll('\\', '/').split('/').filter(Boolean).slice(0, -1));
      same.forEach((g, i) => {
        let n = 1;
        while (
          n < parents[i].length &&
          parents.some((p, j) => i !== j && p.slice(-n).join('/') === parents[i].slice(-n).join('/'))
        )
          n++;
        const suffix = parents[i].slice(-n).join('/');
        g.label += ` · ${suffix && !parents.some((p, j) => i !== j && p.slice(-n).join('/') === suffix) ? suffix : g.path}`;
      });
    }
  const rank = new Map(lib.layout.order.map((k, i) => [k, i]));
  return [...groups.values()].sort(
    (a, b) =>
      Number(b.pinned) - Number(a.pinned) ||
      (rank.get(a.id) ?? Infinity) - (rank.get(b.id) ?? Infinity) ||
      a.label.localeCompare(b.label),
  );
}
export const words = (s: string) => s.trim().toLowerCase().split(/\s+/).filter(Boolean);
export const matches = (q: string[], text: string) => q.every((w) => text.toLowerCase().includes(w));
export function dateSection(row: ProjectRow, today = new Date()) {
  const day = (back: number) =>
    new Date(today.getFullYear(), today.getMonth(), today.getDate() - back).getTime();
  return row.busy || row.updated >= day(0)
    ? tr('今天')
    : row.updated >= day(1)
      ? tr('昨天')
      : row.updated >= day(7)
        ? tr('过去 7 天')
        : tr('更早');
}
