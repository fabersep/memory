const entries = new Map<string, string>();

export function remember(key: string, value: string): void {
  entries.set(key, value);
}

export function recall(key: string): string | undefined {
  return entries.get(key);
}

export function clearCache(): void {
  entries.clear();
}
