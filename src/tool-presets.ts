import { Fault } from './fault.js';
import type { ToolMode, ToolPresetOption } from './protocol.js';

const reading = ['read', 'grep', 'find', 'ls'];
const development = ['read', 'bash', 'edit', 'write'];
const full = [...new Set([...development, ...reading])];

export interface ToolPolicy {
  allowed: string[];
  presets: ToolPresetOption[];
}

/** The startup ceiling controls registration. A preset only selects within it. */
export function toolPolicy(mode: ToolMode, defaults?: readonly string[]): ToolPolicy {
  const coding = mode === 'coding';
  const allowed = coding ? full : reading;
  const configured = defaults === undefined ? (coding ? development : reading) : defaults;
  return {
    allowed: [...allowed],
    presets: [
      { id: 'configured', enabled: true, tools: [...new Set(configured.filter((n) => allowed.includes(n)))] },
      { id: 'none', enabled: true, tools: [] },
      { id: 'read-only', enabled: true, tools: [...reading] },
      { id: 'default', enabled: coding, tools: [...development] },
      { id: 'full', enabled: coding, tools: [...full] },
    ],
  };
}

export function resolvePreset(policy: ToolPolicy, id: unknown): ToolPresetOption {
  const option = policy.presets.find((p) => p.id === id);
  if (!option) throw new Fault(400, '未知工具预设。');
  if (!option.enabled || option.tools.some((n) => !policy.allowed.includes(n)))
    throw new Fault(403, '当前实例只允许读取工具。开发工具需在受信任项目用 --coding 单独启动。');
  return option;
}
