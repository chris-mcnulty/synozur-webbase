// Types for the offline Tribal import helper (used by the api-server release script).
export type LandingPageExport = {
  format: string;
  version: number;
  page: Record<string, unknown>;
};
export function mergeTribalExport(current: LandingPageExport, patch: Record<string, unknown>): LandingPageExport;
