export type ToolMode = 'read-only' | 'coding';
export interface Summary {
  id: string;
  title: string;
  updated: number;
  busy: boolean;
}
export interface ChatLine {
  role: 'user' | 'assistant' | 'tool';
  text: string;
  at?: number;
}
export interface ImageInput {
  type: 'image';
  mimeType: string;
  data: string;
}
export interface Detail extends Summary {
  model: string | null;
  thinking: string;
  preset?: string;
  messages: ChatLine[];
  partial: string;
  error: string | null;
}
export interface Catalog {
  workspace: string;
  mode: ToolMode;
  sessions: Summary[];
}
export interface Project {
  id: string;
  path: string;
  name: string;
}
export interface Library {
  home: string;
  wide: boolean;
  projects: Project[];
  sessions: (Summary & { project: string })[];
}
export interface NativeView {
  messages: ChatLine[];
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
export interface Controls {
  models: { key: string; label: string }[];
  levels: string[];
  tools: { name: string; description: string }[];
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
}
export type Update =
  | { type: 'snapshot'; data: Detail }
  | { type: 'state'; summary: Summary; error: string | null }
  | { type: 'delta'; text: string }
  | { type: 'finish'; message: ChatLine | null; clearPartial: boolean };
