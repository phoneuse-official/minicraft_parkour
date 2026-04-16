export type VideoVariant = {
  id: string;
  title: string;
  script: string;
  enableBroll: boolean;
  recommended?: boolean;
};

export function getVariantPropsPath(variantId: string): string {
  return `public/generated/${variantId}.json`;
}

export function getVariantOutputPath(variantId: string): string {
  return `out-${variantId}.mp4`;
}
