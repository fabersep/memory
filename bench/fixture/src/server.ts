export interface Settings {
  port: number;
  host: string;
}

export function parsePort(raw: string): number {
  return Number(raw);
}

export function loadSettings(env: Record<string, string | undefined>): Settings {
  return { port: parsePort(env.PORT ?? '8080'), host: env.HOST ?? '127.0.0.1' };
}
