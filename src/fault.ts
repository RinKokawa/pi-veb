export class Fault extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : 'Unknown error';
}
