export const panelClass =
  "rounded-[8px] border border-panel-border bg-linear-to-br from-section-from to-section-to p-5 shadow-panel";
export const inputToolbarClass = "grid grid-cols-1 gap-3 lg:grid-cols-[repeat(auto-fit,minmax(180px,1fr))]";
export const sectionLabelClass = "mb-2 text-sm font-semibold text-sub";
// フィルタのトリガーに付ける強調スタイル。data-active="true"（既定値から変更済み）は枠線と薄い背景で強調し、
// data-active="false"（既定値）は値の文字を薄くして、設定中の項目が浮き上がるようにする。
export const filterTriggerClass =
  "data-[active=false]:text-muted data-[active=true]:border-accent/70 data-[active=true]:bg-accent/15 data-[active=true]:font-semibold";
export const filterSeparatorClass = "my-3 h-px bg-filter-separator";
export const memoryCalcSectionClass = "mt-0.5 pt-1";
export const memoryCalcGridClass = "grid grid-cols-1 gap-3";
export const tableWrapClass =
  "h-[calc(100dvh-310px)] min-h-[420px] overflow-auto rounded-[8px] border border-table-wrap-border bg-table-wrap-bg [overscroll-behavior-x:contain] [scrollbar-gutter:stable] [contain:layout_paint_size]";
export const tableSwitchClass = "inline-flex items-center gap-2 whitespace-nowrap text-sm";
export const sourceChipBaseClass = "rounded-full border px-2 py-0.5 text-[0.72rem] whitespace-nowrap";
export const characterNameCellLayoutClass = "grid gap-1";
export const characterTagLineClass = "flex flex-wrap items-center gap-2 text-[0.72rem] font-semibold leading-none";
