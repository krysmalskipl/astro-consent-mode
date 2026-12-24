import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export interface VariantDefinition {
  srcDir: string;
  consent: Record<string, unknown>;
  requiresAstro6?: boolean;
}

const here = path.dirname(fileURLToPath(import.meta.url));
const variantsData = JSON.parse(
  readFileSync(path.join(here, 'variants.json'), 'utf8')
) as Record<string, VariantDefinition>;

export type VariantName =
  | 'basic-ga4-meta'
  | 'basic-ga4'
  | 'advanced-gtm-meta'
  | 'basic-ga4-meta-rev1'
  | 'basic-ga4-pl'
  | 'basic-ga4-meta-pl'
  | 'disabled'
  | 'csp'
  | 'client-router'
  | 'public-css'
  | 'badge-text'
  | 'badge-emoji'
  | 'gtm-analytics-only'
  | 'gtm-both'
  | 'auto-detect-doc'
  | 'hide-from-bots'
  | 'basic-meta-pl'
  | 'basic-meta'
  | 'basic-meta-clarity'
  | 'basic-meta-clarity-pl'
  | 'dev-no-badge'
  | 'dev-with-badge'
  | 'basic-ga4-both-cats'
  | 'auto-detect-browser';

export const VARIANTS = variantsData as Record<VariantName, VariantDefinition>;
