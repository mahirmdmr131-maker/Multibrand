declare module '*.mjs' {
  export function weighted(
    total: number,
    weights: { brandId: string; weight: number | string | bigint }[]
  ): { brandId: string; p: number }[];
}
