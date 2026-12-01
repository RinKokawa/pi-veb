/** Shared by the standalone CLI and the Pi extension. Zero is an explicit opt-in, never a fallback. */
export const DEFAULT_DESK_PORT = 35844;

export function deskPort(option?: string | number, env?: string): number {
  const value = option ?? env ?? DEFAULT_DESK_PORT;
  if (!/^\d+$/.test(String(value)) || !Number.isSafeInteger(Number(value)) || Number(value) > 65535) {
    throw new Error('端口必须是 0–65535 的整数（--port 或 PI_VUE_DESK_PORT）。');
  }
  return Number(value);
}
