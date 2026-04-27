import "server-only";

import os from "node:os";
import path from "node:path";

import type { CompanyId } from "@/config/brand";
import { getCompanyScopedVariantId } from "@/lib/variant";

const DEFAULT_GENERATED_DIR = path.join(
  /*turbopackIgnore: true*/ os.tmpdir(),
  "minicraft-parkour-generated",
);
const SAFE_GENERATED_SEGMENT = /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/;

export const GENERATED_DIR =
  process.env.GENERATED_DIR?.trim() || DEFAULT_GENERATED_DIR;
export const GENERATED_BROLL_DIR = path.join(
  /*turbopackIgnore: true*/ GENERATED_DIR,
  "broll",
);
export const GENERATED_RENDERS_DIR = path.join(
  /*turbopackIgnore: true*/ GENERATED_DIR,
  "renders",
);
export const HISTORY_PATH = path.join(
  /*turbopackIgnore: true*/ GENERATED_DIR,
  "history.json",
);

export function generatedAssetUrl(...parts: string[]): string {
  return `/generated/${parts.map((part) => encodeURIComponent(part)).join("/")}`;
}

export function getGeneratedPropsPath(
  companyId: CompanyId,
  variantId: string,
): string {
  return path.join(
    /*turbopackIgnore: true*/ GENERATED_DIR,
    `${getCompanyScopedVariantId(companyId, variantId)}.json`,
  );
}

export function getGeneratedRenderPath(
  companyId: CompanyId,
  variantId: string,
): string {
  return path.join(
    /*turbopackIgnore: true*/ GENERATED_RENDERS_DIR,
    `${getCompanyScopedVariantId(companyId, variantId)}.mp4`,
  );
}

export function resolveGeneratedPath(parts: string[]): string | null {
  if (
    parts.length === 0 ||
    parts.some((part) => !SAFE_GENERATED_SEGMENT.test(part))
  ) {
    return null;
  }

  const root = path.resolve(/*turbopackIgnore: true*/ GENERATED_DIR);
  const filePath = path.resolve(root, ...parts);
  if (filePath === root || !filePath.startsWith(`${root}${path.sep}`)) {
    return null;
  }

  return filePath;
}
