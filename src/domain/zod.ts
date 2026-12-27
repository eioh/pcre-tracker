// 入力検査ライブラリ zod の共通の入り口。zod を使うモジュールは "zod" ではなくここから import する。
import { z } from "zod";

// zod 4 は高速化のため、動的なコード生成（new Function）が使えるかを初回の検査時に試す。
// 本番の CSP（public/_headers の script-src 'self'）では必ず拒否され、違反としてコンソールに残るため、試行自体を止める。
// 検査より先に設定する必要があるので、各スキーマの定義と同じ import 経路に置いている。
z.config({ jitless: true });

export { z };

// 1 要素を検査し、不正なら最初の問題だけを要素の位置付きで報告して undefined を返す。
function parseElement<T extends z.ZodType>(schema: T, value: unknown, key: string | number, ctx: z.RefinementCtx): { data: z.output<T> } | undefined {
  const result = schema.safeParse(value);
  if (result.success) {
    return { data: result.data };
  }
  const [issue] = result.error.issues;
  ctx.addIssue({ code: "custom", message: issue?.message ?? "不正な値です", path: [key, ...(issue?.path ?? [])] });
  return undefined;
}

// 最初の不正な要素で検査を打ち切る配列。受け付ける値は z.array と同じ。
// z.array は不正な要素をすべて記録するため、壊れた要素が大量にあるとメモリを使い切る恐れがある。
// 要素数が外部からの入力で決まる配列には、z.array ではなくこちらを使う。
export function failFastArray<T extends z.ZodType>(element: T) {
  return z.array(z.unknown()).transform((items, ctx): z.output<T>[] => {
    const parsedItems: z.output<T>[] = [];
    for (const [index, item] of items.entries()) {
      const parsed = parseElement(element, item, index, ctx);
      if (!parsed) {
        return z.NEVER;
      }
      parsedItems.push(parsed.data);
    }
    return parsedItems;
  });
}

// 最初の不正な値で検査を打ち切る、文字列キーの辞書。受け付ける値は z.record(z.string(), …) と同じ。
export function failFastRecord<T extends z.ZodType>(valueSchema: T) {
  return z.record(z.string(), z.unknown()).transform((record, ctx): Record<string, z.output<T>> => {
    const parsedRecord: Record<string, z.output<T>> = {};
    for (const [key, value] of Object.entries(record)) {
      const parsed = parseElement(valueSchema, value, key, ctx);
      if (!parsed) {
        return z.NEVER;
      }
      parsedRecord[key] = parsed.data;
    }
    return parsedRecord;
  });
}
