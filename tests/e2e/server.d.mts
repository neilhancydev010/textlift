export function serve(port?: number, base?: string): Promise<{ url: string; edit(name: string, change: (text: string) => string): void; stop(): Promise<unknown> }>;
