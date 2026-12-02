export type ToolMode = 'read-only' | 'coding';
export type ToolPreset = 'configured' | 'none' | 'read-only' | 'default' | 'full';
export interface ToolPresetOption {
  id: ToolPreset;
  /** Disabled presets describe their required tools, not tools granted to this instance. */
  enabled: boolean;
  tools: string[];
}
export interface Summary {
  id: string;
  title: string;
  /** Only generated fallback titles may be localized. A user's identical title stays verbatim. */
  untitled?: boolean;
  updated: number;
  busy: boolean;
  parentId?: string;
  created?: number;
  /** Read-only UI metadata for this authorized native record, never a delete/hide permission. */
  archivedAt?: number;
  familyKind?: 'side' | 'subagent';
}
export interface RecordedUsage {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  cost: number;
}
export interface Meter {
  usage: RecordedUsage | null;
  context: number | null;
  model: string | null;
  thinking: string;
}
export interface ToolLabel {
  key?: string;
  name: string;
  file?: string;
}
export interface ChatLine {
  role: 'user' | 'assistant' | 'tool';
  text: string;
  at?: number;
  calls?: ToolLabel[];
  result?: { key?: string; name: string; failed: boolean };
  thought?: boolean;
  model?: string;
  provider?: string;
  usage?: RecordedUsage;
  compaction?: { tokens: number };
}
export interface ImageInput {
  type: 'image';
  mimeType: string;
  data: string;
}
export interface Detail extends Summary {
  /** Browser locators stay stable; this is the ID a Pi terminal resumes. */
  nativeId?: string;
  revision?: string;
  readOnlyReason?: string;
  truncated?: boolean;
  fragment?: boolean;
  meter?: Meter;
  /** Window on the live SDK selection, not a pending settings edit. */
  contextWindow?: number;
  model: string | null;
  thinking: string;
  preset?: ToolPreset;
  messages: ChatLine[];
  partial: string;
  error: string | null;
}
export interface Catalog {
  workspace: string;
  mode: ToolMode;
  toolPresets: ToolPresetOption[];
  sessions: Summary[];
}
export interface Project {
  id: string;
  path: string;
  name: string;
  /** Presentation group only. API requests always target the actual cwd's id. */
  group?: string;
  checkout?: string;
}
export type ProjectRow = Summary & { project: string };
export interface ProjectLayout {
  revision: number;
  names: Record<string, string>;
  pinned: string[];
  order: string[];
}
export interface Library {
  home: string;
  wide: boolean;
  projects: Project[];
  sessions: ProjectRow[];
  deskSessions: ProjectRow[];
  layout: ProjectLayout;
}
export interface NativeView extends Detail {
  nativeId: string;
  revision: string;
  truncated: boolean;
}
export interface FileItem {
  name: string;
  path: string;
  directory: boolean;
}
export interface FileView {
  path: string;
  text: string;
  truncated: boolean;
  bytes: number;
}
export interface ModelCard {
  key: string;
  label: string;
  provider: string;
  context: number;
  output: number;
  reasoning: boolean;
  images: boolean;
}
export interface ListedModel extends ModelCard {
  id: string;
  enabled: boolean;
  contextOverride: number | null;
}
export interface ModelProvider {
  id: string;
  name: string;
  custom: boolean;
  configured: boolean;
  auth: 'oauth' | 'key' | 'local';
  quota: boolean;
}
export interface ModelList {
  models: ListedModel[];
  providers: ModelProvider[];
  defaultKey: string | null;
  settingsPath: string;
  localEdits: boolean;
  revision: string;
}
export interface ModelEdit {
  key: string;
  enabled?: boolean;
  contextOverride?: number | null;
}
export type QuotaRow = { group: string; period: 'rolling' | 'weekly' | 'balance'; reset?: number } & (
  | { unit: 'percent'; remaining: number }
  | { unit: 'money'; remaining: number; currency: 'CNY' | 'USD' }
  | { unit: 'count'; count: number; total: number }
  | { unit: 'unlimited' }
);
export interface QuotaReport {
  at: number;
  rows: QuotaRow[];
}
export interface ResourceItem {
  id: string;
  name: string;
  scope: '项目' | '全局';
  source: string;
  description: string;
  readable?: boolean;
}
export type ResourceKind = 'skills' | 'agents' | 'plugins' | 'mcp';
export interface ResourceList {
  items: ResourceItem[];
  warnings: string[];
}
export interface HistoryItem {
  entry: string;
  parent: string | null;
  role: ChatLine['role'];
  label: string;
  index: number;
  at?: number;
}
export interface HistoryTree {
  leaf: string | null;
  items: HistoryItem[];
  truncated: boolean;
}
export interface ToolField {
  name: string;
  type: string;
  required: boolean;
  description: string;
}
export interface Controls {
  models: ModelCard[];
  levels: string[];
  tools: { name: string; description: string; fields: ToolField[] }[];
  activeTools: string[];
  model: string | null;
  thinking: string;
}
export interface Info {
  messages: number;
  toolCalls: number;
  input: number;
  output: number;
  cost: number;
  context: number | null;
  window: number | null;
  user: number;
  assistant: number;
  results: number;
  cacheRead: number;
  cacheWrite: number;
}
export type Update =
  | { type: 'reload' }
  | { type: 'snapshot'; data: Detail }
  | { type: 'state'; summary: Summary; error: string | null }
  | { type: 'delta'; text: string }
  | { type: 'finish'; message: ChatLine | null; clearPartial: boolean };
