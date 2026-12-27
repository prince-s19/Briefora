export declare const FORBIDDEN_PATTERNS: readonly RegExp[];
export declare function scanContent(filePath: string, content: string): string[];
export declare function runSecretScan(targetDirs?: string[], targetFiles?: string[]): string[];
