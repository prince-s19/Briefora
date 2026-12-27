export declare function validateProdEnv(
  env?: Record<string, string | undefined>,
  options?: { strict?: boolean },
): { ok: boolean; missing: string[]; warnings: string[] };
