import type { ReactNode } from "react";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetScrollArea, SheetTitle } from "../ui/sheet";

type InputFilterSheetProps = {
  // シートの開閉状態。
  open: boolean;
  // シートの開閉通知。
  onOpenChange: (open: boolean) => void;
  // 表示位置（モバイルはボトムシート、PCは右側ドロワー）。
  side?: "bottom" | "right";
  // 配線済みのフィルタ・表示設定 UI（InputFilters / InputMemoryCalcSettings）を親から受け取る。
  children: ReactNode;
};

// 絞り込み・表示設定シート。モバイルではボトムシート、PC では右側ドロワーとして開く。
// props の再宣言を避けるため、フィルタ UI は配線済みの children として受け取る薄いラッパーに徹する。
export function InputFilterSheet({ open, onOpenChange, side = "bottom", children }: InputFilterSheetProps) {
  const isRightDrawer = side === "right";
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      {/* モバイルは iOS の safe-area を回避するボトムシート、PC は2列フィルタが収まる右側ドロワーにする */}
      <SheetContent
        side={side}
        className={
          isRightDrawer
            ? "w-full max-w-[460px]"
            : "max-h-[85dvh] pb-[calc(env(safe-area-inset-bottom)+1.25rem)]"
        }
      >
        <SheetHeader>
          <SheetTitle>絞り込みと表示設定</SheetTitle>
          <SheetDescription className="sr-only">
            キャラ一覧の絞り込み・ソート・必要メモピ計算の設定を行うシートです。
          </SheetDescription>
        </SheetHeader>
        <SheetScrollArea className="flex flex-col gap-4">{children}</SheetScrollArea>
      </SheetContent>
    </Sheet>
  );
}
