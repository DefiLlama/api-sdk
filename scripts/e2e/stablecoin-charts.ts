import type { DefiLlama, PeggedAsset } from "../../dist/index.js";

type Row = Awaited<ReturnType<DefiLlama["stablecoins"]["getChartsByChain"]>>[number];
type Fields = "totalMintedUSD" | "totalBridgedToUSD" | "totalUnreleased";

type Assert<T extends true> = T;
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends
  (<T>() => T extends B ? 1 : 2) ? true : false;

type OptionalAssets = Assert<Equal<Pick<Row, Fields>, Partial<Record<Fields, PeggedAsset>>>>;
type NumericUSD = Assert<Equal<NonNullable<Row[Fields]>["peggedUSD"], number | undefined>>;
type LegacyRow = Assert<{
  date: string;
  totalCirculating: PeggedAsset;
  totalCirculatingUSD: PeggedAsset;
} extends Row ? true : false>;
