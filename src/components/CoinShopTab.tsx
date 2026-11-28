import coinShopData from "../data/coinShopMemoryPiece.json";
import { memorySourceLabelMap } from "./input/constants";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./ui/tabs";
import type { MemoryPieceSource } from "../domain/types";

const COIN_TYPES: MemoryPieceSource[] = [
  "dungeon_coin",
  "arena_coin",
  "p_arena_coin",
  "clan_coin",
  "master_coin",
];

type SplitCharacterName = {
  main: string;
  variant: string | null;
};

// キャラ名を「基本名」と「（衣装名）」へ分割し、狭幅カードでも括弧の途中で不自然に折り返さないようにする。
function splitShopCharacterName(name: string): SplitCharacterName {
  const match = /^(.+?)(（.+）)$/.exec(name);
  if (!match) {
    return { main: name, variant: null };
  }
  return { main: match[1]!, variant: match[2]! };
}

// 複数人キャラ（例: ミソギ＆ミミ＆キョウカ）を「＆」単位の塊に分け、名前途中で1文字だけ落ちないようにする。
function renderMainCharacterName(main: string) {
  if (!main.includes("＆")) {
    return <span>{main}</span>;
  }
  const parts = main.split("＆");
  return (
    <span className="inline-flex flex-wrap justify-center">
      {parts.map((part, index) => (
        <span key={`${part}-${index}`} className="whitespace-nowrap">
          {part}
          {index < parts.length - 1 ? "＆" : ""}
        </span>
      ))}
    </span>
  );
}

// コインショップで交換可能なメモリーピース一覧を表示するタブ。
export function CoinShopTab() {
  return (
    <section className="grid min-w-0 gap-5">
      {/* タブ列の最小内容幅でgrid項目が膨張しないよう、親幅まで縮小可能にする。 */}
      <Tabs defaultValue="dungeon_coin" className="min-w-0">
        {/* 360px幅でも5タブすべてが横スクロールなしで1行に収まるよう、モバイルでは余白と文字サイズを締める。 */}
        <TabsList className="mb-5 flex w-full justify-between gap-0 sm:inline-flex sm:w-auto sm:justify-start sm:gap-1">
          {COIN_TYPES.map((coinType) => (
            <TabsTrigger
              key={coinType}
              value={coinType}
              className="min-h-10 grow justify-center px-1.5 pb-2.5 pt-2 text-xs sm:grow-0 sm:px-4 sm:pb-3 sm:text-sm"
            >
              {memorySourceLabelMap[coinType]}
            </TabsTrigger>
          ))}
        </TabsList>

        {COIN_TYPES.map((coinType) => {
          const names = (coinShopData as Record<string, string[]>)[coinType] ?? [];
          return (
            <TabsContent key={coinType} value={coinType}>
              {/* ゲーム内のショップ表示（1行4キャラ）に合わせ、タブレット以上（md）は4列・スマホは2列で並べる。 */}
              <ul className="m-0 grid list-none grid-cols-2 gap-2 p-0 md:grid-cols-4">
                {names.map((name) => {
                  const { main, variant } = splitShopCharacterName(name);
                  return (
                    <li
                      key={name}
                      className="flex min-h-[44px] min-w-0 flex-wrap content-center items-baseline justify-center gap-x-0.5 rounded-[8px] border border-panel-border bg-panel-from px-2.5 py-2 text-center text-sm leading-snug text-main [overflow-wrap:anywhere]"
                    >
                      {renderMainCharacterName(main)}
                      {variant ? (
                        <span className="max-w-full whitespace-nowrap text-xs text-sub">{variant}</span>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </TabsContent>
          );
        })}
      </Tabs>
    </section>
  );
}
