export type ToolMode = 'read-only' | 'coding';
export interface Summary { id: string; title: string; updated: number; busy: boolean }
export interface ChatLine { role: 'user' | 'assistant' | 'tool'; text: string }
export interface Detail extends Summary {
  model: string | null;
  messages: ChatLine[];
  partial: string;
  error: string | null;
}
export interface Catalog { workspace: string; mode: ToolMode; sessions: Summary[] }
export type Update =
  | { type: 'snapshot'; data: Detail }
  | { type: 'state'; summary: Summary; error: string | null }
  | { type: 'delta'; text: string }
  | { type: 'finish'; message: ChatLine | null; clearPartial: boolean };
