import { useEffect, useMemo, useState, type Dispatch, type SetStateAction } from "react";
import { AlertTriangle, ChevronRight, Maximize2, Trash2 } from "lucide-react";
import { cn } from "../lib/utils";
import { useIsMobile } from "../hooks/useIsMobile";
import { UE1_LEVEL_VALUES, UE2_LEVEL_VALUES } from "../domain/levels";
import type {
  CharacterProgress,
  ClanBattleFormation,
  ClanBattleMember,
  ClanBattleState,
  MasterCharacter,
  StoredStateV1,
} from "../domain/types";
import {
  CLAN_BATTLE_MAX_MEMBERS,
  createClanBattleFormation,
  createClanBattleMember,
  createClanBattleMonthGroup,
  duplicateClanBattleFormation,
  formatClanBattleDamage,
  getClanBattleMemberDiffs,
  isCurrentClanBattleMonth,
  moveClanBattleFormation,
  sortClanBattleMembers,
  sortClanBattleMonthGroups,
  toClanBattleDamage,
} from "../domain/clanBattle";
import { isCharacterNameMatched } from "../utils/nameSearch";
import { ClanBattleSidebar } from "./ClanBattleSidebar";
import { characterNameCellLayoutClass, panelClass } from "./input/uiStyles";
import { formatUeLevel } from "./input/formatters";
import { AttributeIconLabel, RoleIconLabel } from "./input/SemanticIconLabel";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "./ui/alert-dialog";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Checkbox } from "./ui/checkbox";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetScrollArea, SheetTitle } from "./ui/sheet";

type ClanBattleTabProps = {
  masterCharacters: MasterCharacter[];
  state: StoredStateV1;
  onChange: (nextClanBattle: ClanBattleState) => void;
  // 選択中の編成ID（タブ切り替えをまたいで保持するため親のUI状態で管理する）。
  selectedFormationId: string | null;
  onSelectFormation: (formationId: string | null) => void;
  // 月フォルダの折りたたみ状態（タブ切り替えをまたいで保持するため任意で親から受け取る）。
  collapsedGroupIds?: Set<string> | null;
  onCollapsedGroupIdsChange?: Dispatch<SetStateAction<Set<string> | null>>;
};

type SelectedFormation = {
  group: ClanBattleState["groups"][number];
  formation: ClanBattleFormation;
};

// 削除確認ダイアログで保持する削除対象の種別と表示情報。
type PendingDelete =
  | { type: "monthGroup"; groupId: string; title: string }
  | { type: "formation"; groupId: string; formationId: string; formationName: string }
  | { type: "member"; memberId: string; characterName: string };

// 未選択・選択先消失時の既定候補として、最新の年月（サイドバー表示順）から最初の編成を返す。
function findFirstFormation(state: ClanBattleState): SelectedFormation | null {
  for (const group of sortClanBattleMonthGroups(state.groups)) {
    const formation = group.formations[0];
    if (formation) {
      return { group, formation };
    }
  }
  return null;
}

// 選択中IDから現在の年月グループと編成を解決する。
function findSelectedFormation(state: ClanBattleState, selectedFormationId: string | null): SelectedFormation | null {
  if (!selectedFormationId) {
    return findFirstFormation(state);
  }
  for (const group of state.groups) {
    const formation = group.formations.find((item) => item.id === selectedFormationId);
    if (formation) {
      return { group, formation };
    }
  }
  return findFirstFormation(state);
}

// キャラ名検索の入力値から追加候補を絞り込む。
function filterCharacterCandidates(masterCharacters: MasterCharacter[], query: string): MasterCharacter[] {
  return masterCharacters.filter((character) =>
    isCharacterNameMatched(character.searchTokens && character.searchTokens.length > 0 ? character.searchTokens : character.name, query),
  );
}

// 専用1の保存値をSelect用の文字列に変換する。
function toUe1SelectValue(member: ClanBattleMember): string {
  return member.ue1SpEquipped ? "sp" : String(member.ue1Level ?? "null");
}

// 専用2の保存値をSelect用の文字列に変換する。
function toUe2SelectValue(member: ClanBattleMember): string {
  return String(member.ue2Level ?? "null");
}

// PC横1列行の選択欄クラスを返す（育成テーブルと同じフラットな操作感を維持する）。
function getMemberFieldClass(isMaxed: boolean, hasDiff: boolean): string {
  return cn(
    "absolute inset-0 h-full w-full min-w-0 rounded-none border-transparent bg-transparent px-2 shadow-none tabular-nums focus:ring-inset enabled:hover:bg-row-hover data-[state=open]:border-accent data-[state=open]:bg-input-bg [&>svg]:size-3 [&>svg]:opacity-0 enabled:hover:[&>svg]:opacity-70 focus-visible:[&>svg]:opacity-70 data-[state=open]:[&>svg]:opacity-70",
    isMaxed && "text-maxed-value",
    hasDiff && "pr-12",
  );
}

// 編集シート内の選択欄クラスを返す（入力面・枠線・常時シェブロンで編集可能であることを明示する）。
function getSheetFieldClass(isMaxed: boolean, hasDiff: boolean): string {
  return cn(
    "h-10 w-full min-w-0 rounded-[12px] border border-white/20 bg-input-bg px-3 shadow-none tabular-nums enabled:hover:border-accent/60 data-[state=open]:border-accent disabled:border-disabled-border disabled:bg-disabled-bg disabled:text-disabled-text disabled:opacity-100 [&>svg]:size-3.5 [&>svg]:opacity-70 disabled:[&>svg]:opacity-0",
    isMaxed && "text-maxed-value",
    // 右端シェブロンの位置を揃えたまま、警告アイコン分の余白を値側へ確保する。
    hasDiff && "[&>span]:pr-6",
  );
}

// 差分項目名を受け取り、操作を妨げず選択欄の手前に表示する警告アイコンを返す。
function FieldDiffIcon({ label, inSheet = false }: { label: string; inSheet?: boolean }) {
  return (
    <span
      className={cn(
        "pointer-events-none absolute top-1/2 -translate-y-1/2 text-chip-master-text",
        inSheet ? "right-8" : "right-6",
      )}
      aria-label={`${label}に差分があります`}
    >
      <AlertTriangle className="size-4" aria-hidden="true" />
    </span>
  );
}

// 専用1のサマリー表示用テキストを返す（未実装は "-"、SPは "SP"、レベルは数値または "未装備"）。
function formatMemberUe1Summary(character: MasterCharacter | undefined, member: ClanBattleMember): string {
  if (!character?.implemented.ue1) {
    return "-";
  }
  if (member.ue1SpEquipped) {
    return "SP";
  }
  return member.ue1Level === null || member.ue1Level === 0 ? "未装備" : String(member.ue1Level);
}

// 専用2のサマリー表示用テキストを返す（未実装は "-"、レベルは数値または "未装備"）。
function formatMemberUe2Summary(character: MasterCharacter | undefined, member: ClanBattleMember): string {
  if (!character?.implemented.ue2) {
    return "-";
  }
  return member.ue2Level === null || member.ue2Level === 0 ? "未装備" : String(member.ue2Level);
}

// 編成キャラのサマリー行（スマホ・タブレット用）で各項目の差分警告をインライン表示する。
function InlineDiffIcon({ label }: { label: string }) {
  return <AlertTriangle className="size-3 shrink-0 text-chip-master-text" aria-label={`${label}に差分があります`} />;
}

// スマホ・タブレット向けの編成キャラ編集ボトムシート。
function ClanBattleMemberEditSheet({
  member,
  character,
  diffs,
  onOpenChange,
  onUpdateMember,
  onRequestDelete,
}: {
  member: ClanBattleMember | null;
  character: MasterCharacter | undefined;
  diffs: string[];
  onOpenChange: (open: boolean) => void;
  onUpdateMember: (memberId: string, patch: Partial<ClanBattleMember>) => void;
  onRequestDelete: (memberId: string, characterName: string) => void;
}) {
  const hasDiff = diffs.length > 0;
  const isStarMaxed = member ? member.star === (character?.implemented.star6 ? 6 : 5) : false;
  const isConnectRankMaxed = member ? member.connectRank === 15 : false;
  const isUe1Maxed = Boolean(
    member &&
      character?.implemented.ue1 &&
      (character.implemented.ue1Sp ? member.ue1SpEquipped : member.ue1Level === UE1_LEVEL_VALUES.at(-1)),
  );
  const isUe2Maxed = Boolean(member && character?.implemented.ue2 && member.ue2Level === UE2_LEVEL_VALUES.at(-1));

  return (
    <Sheet open={member !== null} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="max-h-[85dvh] pb-[calc(env(safe-area-inset-bottom)+1.25rem)]">
        {member ? (
          <>
            <SheetHeader>
              {character ? (
                <div className="flex items-center gap-1.5">
                  <AttributeIconLabel attribute={character.attribute} />
                  <RoleIconLabel role={character.role} />
                </div>
              ) : null}
              <SheetTitle className="text-lg">{member.characterName}</SheetTitle>
              <SheetDescription className={hasDiff ? "text-chip-master-text" : undefined}>
                {hasDiff ? (
                  <span className="inline-flex items-center gap-1">
                    <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />
                    育成入力と差分があります（{diffs.join("・")}）
                  </span>
                ) : (
                  "編成キャラの育成条件を編集"
                )}
              </SheetDescription>
            </SheetHeader>

            <SheetScrollArea className="grid content-start gap-4">
              <div className="grid grid-cols-2 gap-3">
                <Label className="flex min-h-10 cursor-pointer items-center gap-2 rounded-[12px] border border-white/20 bg-input-bg px-3 text-sm font-normal text-main">
                  <Checkbox
                    checked={member.support}
                    onCheckedChange={(checked) => onUpdateMember(member.id, { support: checked === true })}
                  />
                  <span>サポート</span>
                </Label>

                <Label className="relative flex min-h-10 cursor-pointer items-center gap-2 rounded-[12px] border border-white/20 bg-input-bg px-3 text-sm font-normal text-main">
                  <Checkbox
                    checked={member.limitBreak}
                    onCheckedChange={(checked) => onUpdateMember(member.id, { limitBreak: checked === true })}
                  />
                  <span>限界突破</span>
                  {diffs.includes("限界突破") ? (
                    <span className="ml-auto text-chip-master-text" aria-label="限界突破に差分があります">
                      <AlertTriangle className="size-4" aria-hidden="true" />
                    </span>
                  ) : null}
                </Label>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="grid gap-1.5">
                  <Label htmlFor="cb-member-sheet-star" className="text-xs font-semibold text-muted">
                    ☆
                  </Label>
                  <Select
                    value={String(member.star)}
                    onValueChange={(value) => onUpdateMember(member.id, { star: Number(value) as CharacterProgress["star"] })}
                  >
                    <div className="relative">
                      <SelectTrigger id="cb-member-sheet-star" className={getSheetFieldClass(isStarMaxed, diffs.includes("☆"))}>
                        <SelectValue />
                      </SelectTrigger>
                      {diffs.includes("☆") ? <FieldDiffIcon label="☆" inSheet /> : null}
                    </div>
                    <SelectContent>
                      {Array.from({ length: character?.implemented.star6 ? 6 : 5 }, (_, index) => index + 1).map((star) => (
                        <SelectItem key={star} value={String(star)}>
                          {star}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="grid gap-1.5">
                  <Label htmlFor="cb-member-sheet-connect-rank" className="text-xs font-semibold text-muted">
                    コネクトRANK
                  </Label>
                  <Select
                    value={String(member.connectRank)}
                    onValueChange={(value) =>
                      onUpdateMember(member.id, { connectRank: Number(value) as CharacterProgress["connectRank"] })
                    }
                  >
                    <div className="relative">
                      <SelectTrigger
                        id="cb-member-sheet-connect-rank"
                        className={getSheetFieldClass(isConnectRankMaxed, diffs.includes("コネクトRANK"))}
                      >
                        <SelectValue />
                      </SelectTrigger>
                      {diffs.includes("コネクトRANK") ? <FieldDiffIcon label="コネクトRANK" inSheet /> : null}
                    </div>
                    <SelectContent>
                      <SelectItem value="0">未開放</SelectItem>
                      {Array.from({ length: 15 }, (_, index) => index + 1).map((rank) => (
                        <SelectItem key={rank} value={String(rank)}>
                          {rank}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="grid gap-1.5">
                  <Label htmlFor="cb-member-sheet-ue1" className="text-xs font-semibold text-muted">
                    専用1
                  </Label>
                  <Select
                    value={character?.implemented.ue1 ? toUe1SelectValue(member) : "null"}
                    disabled={!character?.implemented.ue1}
                    onValueChange={(value) =>
                      onUpdateMember(member.id, {
                        ue1Level: value === "sp" ? 370 : (Number(value) as CharacterProgress["ue1Level"]),
                        ue1SpEquipped: value === "sp",
                      })
                    }
                  >
                    <div className="relative">
                      <SelectTrigger id="cb-member-sheet-ue1" className={getSheetFieldClass(isUe1Maxed, diffs.includes("専用1"))}>
                        <SelectValue />
                      </SelectTrigger>
                      {diffs.includes("専用1") ? <FieldDiffIcon label="専用1" inSheet /> : null}
                    </div>
                    <SelectContent>
                      {!character?.implemented.ue1 ? <SelectItem value="null">-</SelectItem> : null}
                      {UE1_LEVEL_VALUES.map((level) => (
                        <SelectItem key={level} value={String(level)}>
                          {formatUeLevel(level)}
                        </SelectItem>
                      ))}
                      {character?.implemented.ue1Sp ? <SelectItem value="sp">SP</SelectItem> : null}
                    </SelectContent>
                  </Select>
                </div>

                <div className="grid gap-1.5">
                  <Label htmlFor="cb-member-sheet-ue2" className="text-xs font-semibold text-muted">
                    専用2
                  </Label>
                  <Select
                    value={character?.implemented.ue2 ? toUe2SelectValue(member) : "null"}
                    disabled={!character?.implemented.ue2}
                    onValueChange={(value) =>
                      onUpdateMember(member.id, { ue2Level: Number(value) as CharacterProgress["ue2Level"] })
                    }
                  >
                    <div className="relative">
                      <SelectTrigger id="cb-member-sheet-ue2" className={getSheetFieldClass(isUe2Maxed, diffs.includes("専用2"))}>
                        <SelectValue />
                      </SelectTrigger>
                      {diffs.includes("専用2") ? <FieldDiffIcon label="専用2" inSheet /> : null}
                    </div>
                    <SelectContent>
                      {!character?.implemented.ue2 ? <SelectItem value="null">-</SelectItem> : null}
                      {UE2_LEVEL_VALUES.map((level) => (
                        <SelectItem key={level} value={String(level)}>
                          {formatUeLevel(level)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="border-t border-table-border pt-3">
                <Button
                  variant="outline"
                  className="min-h-10 w-full border-danger/60 bg-danger-bg/40 text-danger hover:border-danger-strong hover:text-danger-strong"
                  onClick={() => {
                    // 確認ダイアログのネストを防ぐため、シートを閉じてから削除確認ダイアログを開く。
                    onOpenChange(false);
                    onRequestDelete(member.id, member.characterName);
                  }}
                >
                  <Trash2 className="size-4" aria-hidden="true" />
                  このキャラを編成から削除
                </Button>
              </div>
            </SheetScrollArea>
          </>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}

// 削除対象に応じた確認ダイアログのタイトルと本文を返す。
function getDeleteDialogContent(pendingDelete: PendingDelete): { title: string; description: string } {
  switch (pendingDelete.type) {
    case "monthGroup":
      return {
        title: "年月グループを削除しますか？",
        description: `「${pendingDelete.title}」と中の編成を削除します。この操作は取り消せません。`,
      };
    case "formation":
      return {
        title: "編成を削除しますか？",
        description: `「${pendingDelete.formationName}」を削除します。この操作は取り消せません。`,
      };
    case "member":
      return {
        title: "キャラを編成から削除しますか？",
        description: `「${pendingDelete.characterName}」をこの編成から削除します。`,
      };
  }
}

// TLを画面最前面で編集するためのモーダルを表示する。
function TimelineModal({
  formationName,
  value,
  isMobile,
  onChange,
  onClose,
}: {
  formationName: string;
  value: string;
  isMobile: boolean;
  onChange: (value: string) => void;
  onClose: () => void;
}) {
  useEffect(() => {
    // TL拡大表示中だけEscキーで閉じられるよう、モーダル側で一時的にキーイベントを購読する。
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        onClose();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="timeline-modal-title"
    >
      <section className="grid h-[86vh] w-full max-w-[980px] grid-rows-[auto_1fr_auto] gap-3 rounded-[8px] border border-panel-border bg-popover-bg p-5 shadow-panel">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 id="timeline-modal-title" className="m-0 text-base font-semibold text-main">
              TL拡大表示
            </h3>
            <p className="m-0 text-sm text-muted">{formationName}</p>
          </div>
          <Button variant="outline" size="sm" onClick={onClose}>
            閉じる
          </Button>
        </div>
        <textarea
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className="min-h-0 w-full resize-none rounded-[8px] border border-white/20 bg-input-bg p-4 font-mono text-sm leading-7 text-main outline-none focus:border-accent-strong focus:ring-2 focus:ring-accent-strong/40"
          placeholder="1:30　○×○×○　オートON"
        />
        <p className="m-0 text-xs text-muted">
          {isMobile
            ? "閉じるボタンで戻れます。入力内容は編成のTLへ反映されます。"
            : "Escキーまたは閉じるボタンで戻れます。入力内容は編成のTLへ反映されます。"}
        </p>
      </section>
    </div>
  );
}

// クラバト編成の年月、編成、キャラ、TLを1画面で管理する。
// マスター・保存状態・変更通知を受け取り、編成キャラを育成テーブルと同じフラットな入力行で表示する。
export function ClanBattleTab({
  masterCharacters,
  state,
  onChange,
  selectedFormationId,
  onSelectFormation: setSelectedFormationId,
  collapsedGroupIds,
  onCollapsedGroupIdsChange,
}: ClanBattleTabProps) {
  // 1024px未満（スマホ・タブレット縦）では5人一覧性を優先し、サマリー行＋編集シート方式で表示する。
  const isMobile = useIsMobile();
  const [characterSearchText, setCharacterSearchText] = useState("");
  const [isTimelineModalOpen, setIsTimelineModalOpen] = useState(false);
  const [editingMemberId, setEditingMemberId] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<PendingDelete | null>(null);
  const selected = findSelectedFormation(state.clanBattle, selectedFormationId);
  const selectedGroup = selected?.group ?? null;
  const selectedFormation = selected?.formation ?? null;
  // シートで編集中のメンバーは最新stateから解決し、編成切替や削除時に自動でシートを閉じる。
  const editingMember =
    isMobile && editingMemberId && selectedFormation
      ? (selectedFormation.members.find((member) => member.id === editingMemberId) ?? null)
      : null;
  // タブ表示時、未保存・削除済みIDで既定候補へフォールバックした場合は表示中の編成IDを保存値へ反映して選択を固定する。
  // 表示時の1回だけに限定し、編成追加直後など親のstate反映前の一時的な不一致で選択を上書きしないようにする。
  useEffect(() => {
    const resolvedFormationId = selected?.formation.id ?? null;
    if (resolvedFormationId !== selectedFormationId) {
      setSelectedFormationId(resolvedFormationId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 表示時の初期解決のみを意図し、以降の選択変更はイベントハンドラ側で行う。
  }, []);
  const characterByName = useMemo(() => new Map(masterCharacters.map((character) => [character.name, character])), [masterCharacters]);
  const characterCandidates = useMemo(
    () => filterCharacterCandidates(masterCharacters, characterSearchText).slice(0, 80),
    [characterSearchText, masterCharacters],
  );
  // clanBattle全体を受け取る更新関数で、親の保存状態と選択IDを同期する。
  // 選択IDにnullを渡した場合（選択中の編成を削除した場合）は、更新後の状態で最新月の先頭編成を選び直す。
  const updateClanBattle = (updater: (previous: ClanBattleState) => ClanBattleState, nextSelectedFormationId?: string | null): void => {
    const nextState = updater(state.clanBattle);
    onChange(nextState);
    if (nextSelectedFormationId !== undefined) {
      setSelectedFormationId(nextSelectedFormationId ?? findFirstFormation(nextState)?.formation.id ?? null);
    }
  };

  // 年月グループを追加し、同じ年月が既にある場合は既存グループを使う。
  const handleAddMonthGroup = (year: number, month: number): void => {
    updateClanBattle((previous) => {
      if (previous.groups.some((group) => group.year === year && group.month === month)) {
        return previous;
      }
      return {
        groups: [...previous.groups, createClanBattleMonthGroup(year, month)],
      };
    });
  };

  // 年月グループ削除の確認ダイアログを開く。
  const handleDeleteMonthGroup = (groupId: string): void => {
    const targetGroup = state.clanBattle.groups.find((group) => group.id === groupId);
    if (!targetGroup) {
      return;
    }
    setPendingDelete({
      type: "monthGroup",
      groupId,
      title: `${targetGroup.year}年${targetGroup.month}月`,
    });
  };

  // 指定した年月グループの末尾へ編成を追加する。
  const handleAddFormation = (groupId: string, name: string): void => {
    const formation = createClanBattleFormation(name);
    updateClanBattle(
      (previous) => ({
        groups: previous.groups.map((group) =>
          group.id === groupId ? { ...group, formations: [...group.formations, formation] } : group,
        ),
      }),
      formation.id,
    );
  };

  // 指定編成を同じ年月グループの末尾に複製し、複製先を選択状態にする。
  const handleCopyFormation = (groupId: string, formationId: string): void => {
    const group = state.clanBattle.groups.find((item) => item.id === groupId);
    const formation = group?.formations.find((item) => item.id === formationId);
    if (!formation) {
      return;
    }
    const duplicated = duplicateClanBattleFormation(formation);
    updateClanBattle(
      (previous) => ({
        groups: previous.groups.map((item) =>
          item.id === groupId ? { ...item, formations: [...item.formations, duplicated] } : item,
        ),
      }),
      duplicated.id,
    );
  };

  // ドラッグ終了時に編成を月またぎで移動して保存する。選択IDは渡さず、選択状態はidベースで自然に維持させる。
  const handleMoveFormation = (formationId: string, toGroupId: string, toIndex: number): void => {
    const moved = moveClanBattleFormation(state.clanBattle, formationId, toGroupId, toIndex);
    if (moved === state.clanBattle) {
      return;
    }
    updateClanBattle(() => moved);
  };

  // 編成削除の確認ダイアログを開く。
  const handleDeleteFormation = (groupId: string, formationId: string, formationName: string): void => {
    setPendingDelete({
      type: "formation",
      groupId,
      formationId,
      formationName,
    });
  };

  // 選択中編成の一部を更新する。
  const updateSelectedFormation = (patch: Partial<ClanBattleFormation>): void => {
    if (!selectedGroup || !selectedFormation) {
      return;
    }
    updateClanBattle((previous) => ({
      groups: previous.groups.map((group) =>
        group.id === selectedGroup.id
          ? {
              ...group,
              formations: group.formations.map((formation) =>
                formation.id === selectedFormation.id ? { ...formation, ...patch } : formation,
              ),
            }
          : group,
      ),
    }));
  };

  // 編成内キャラの一部を更新し、サポートは最大1人に制限する。
  const updateMember = (memberId: string, patch: Partial<ClanBattleMember>): void => {
    if (!selectedFormation) {
      return;
    }
    const nextMembers = selectedFormation.members.map((member) => {
      if (patch.support === true && member.id !== memberId) {
        return { ...member, support: false };
      }
      return member.id === memberId ? { ...member, ...patch } : member;
    });
    updateSelectedFormation({ members: nextMembers });
  };

  // 候補から選んだキャラ名を入力として、育成入力の現在値をコピーして編成へ追加し、formationOrder順に並べ直す。
  const handleAddMember = (characterName: string): void => {
    if (!selectedFormation || selectedFormation.members.length >= CLAN_BATTLE_MAX_MEMBERS) {
      return;
    }
    const progress = state.progressByName[characterName];
    if (!progress) {
      return;
    }
    const nextMembers = sortClanBattleMembers(
      [...selectedFormation.members, createClanBattleMember(characterName, progress)],
      characterByName,
    );
    updateSelectedFormation({ members: nextMembers });
    setCharacterSearchText("");
  };

  // キャラ削除の確認ダイアログを開く。
  const handleDeleteMember = (memberId: string, characterName: string): void => {
    if (!selectedFormation) {
      return;
    }
    setPendingDelete({
      type: "member",
      memberId,
      characterName,
    });
  };

  // 削除確認ダイアログで確定された対象を実際に削除する。
  const handleConfirmDelete = (): void => {
    if (!pendingDelete) {
      return;
    }
    if (pendingDelete.type === "monthGroup") {
      updateClanBattle(
        (previous) => ({
          groups: previous.groups.filter((group) => group.id !== pendingDelete.groupId),
        }),
        selectedGroup?.id === pendingDelete.groupId ? null : selectedFormationId,
      );
    } else if (pendingDelete.type === "formation") {
      updateClanBattle(
        (previous) => ({
          groups: previous.groups.map((group) =>
            group.id === pendingDelete.groupId
              ? { ...group, formations: group.formations.filter((formation) => formation.id !== pendingDelete.formationId) }
              : group,
          ),
        }),
        selectedFormationId === pendingDelete.formationId ? null : selectedFormationId,
      );
    } else if (selectedFormation) {
      updateSelectedFormation({
        members: selectedFormation.members.filter((member) => member.id !== pendingDelete.memberId),
      });
    }
    setPendingDelete(null);
  };

  return (
    <section className="grid gap-4 xl:grid-cols-[340px_minmax(0,1fr)]">
      <ClanBattleSidebar
        groups={state.clanBattle.groups}
        selectedFormationId={selectedFormation?.id ?? null}
        onSelectFormation={setSelectedFormationId}
        onAddMonthGroup={handleAddMonthGroup}
        onDeleteMonthGroup={handleDeleteMonthGroup}
        onAddFormation={handleAddFormation}
        onCopyFormation={handleCopyFormation}
        onMoveFormation={handleMoveFormation}
        collapsedGroupIds={collapsedGroupIds}
        onCollapsedGroupIdsChange={onCollapsedGroupIdsChange}
      />

      <section className={`${panelClass} min-w-0`}>
        {!selectedGroup || !selectedFormation ? (
          <div className="flex min-h-[420px] items-center justify-center rounded-[8px] border border-dashed border-white/20 text-sm text-muted">
            年月グループと編成を追加すると詳細を編集できます。
          </div>
        ) : (
          <div className="grid gap-5">
            <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_220px_auto] lg:items-start">
              <label className="grid gap-1.5 text-sm text-muted">
                編成名
                <Input
                  value={selectedFormation.name}
                  onChange={(event) => updateSelectedFormation({ name: event.target.value })}
                />
                <span className="hidden text-xs text-muted opacity-0 lg:inline" aria-hidden="true">
                  -
                </span>
              </label>
              <label className="grid gap-1.5 text-sm text-muted">
                与ダメージ
                <Input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  value={selectedFormation.damage}
                  onChange={(event) => updateSelectedFormation({ damage: toClanBattleDamage(event.target.value) })}
                />
                <span className="text-xs text-muted">{formatClanBattleDamage(selectedFormation.damage)}</span>
              </label>
              {/* コンパクト幅では全幅に広げず右寄せの控えめなサイズにし、スクロール中の誤タップを防ぐ。 */}
              <Button
                variant="outline"
                size="sm"
                className="h-10 justify-self-end border-danger/60 bg-danger-bg/40 text-danger hover:border-danger-strong hover:text-danger-strong lg:mb-[22px] lg:self-end"
                onClick={() => handleDeleteFormation(selectedGroup.id, selectedFormation.id, selectedFormation.name)}
              >
                <Trash2 className="size-4" />
                編成削除
              </Button>
            </div>

            <section className="grid gap-3">
              <div className="flex flex-col gap-2 lg:flex-row lg:items-end lg:justify-between">
                <div>
                  <h3 className="m-0 text-sm font-semibold text-sub">編成キャラ</h3>
                  <p className="m-0 mt-1 text-xs text-muted">編成順（隊列の並び）で自動的に並びます。サポートは最大1人です。</p>
                </div>
                <div className="grid gap-2 sm:min-w-[320px]">
                  <div className="relative">
                    <Input
                      value={characterSearchText}
                      placeholder="キャラ検索"
                      onChange={(event) => {
                        setCharacterSearchText(event.target.value);
                      }}
                    />
                    {characterSearchText.trim() ? (
                      <div className="absolute left-0 right-0 top-[calc(100%+0.25rem)] z-20 max-h-56 overflow-auto rounded-[8px] border border-white/20 bg-popover-bg p-1 shadow-panel">
                        {characterCandidates.length === 0 ? (
                          <p className="m-0 px-3 py-2 text-sm text-muted">候補がありません</p>
                        ) : (
                          characterCandidates.map((character) => (
                            <button
                              key={character.name}
                              type="button"
                              className="flex w-full items-center justify-between rounded-md px-3 py-2 text-left text-sm text-muted transition hover:bg-white/10 hover:text-main"
                              onClick={() => {
                                handleAddMember(character.name);
                              }}
                            >
                              <span className="truncate font-semibold">{character.name}</span>
                              <span className="ml-2 shrink-0 text-xs text-muted">{character.limited ? "限定" : "恒常"}</span>
                            </button>
                          ))
                        )}
                      </div>
                    ) : null}
                  </div>
                </div>
              </div>

              <div className="overflow-x-auto rounded-[8px] border border-table-wrap-border bg-table-wrap-bg">
                {selectedFormation.members.length === 0 ? (
                  <p className="rounded-[8px] border border-dashed border-white/20 p-4 text-center text-sm text-muted">
                    キャラを追加してください。
                  </p>
                ) : null}
                {selectedFormation.members.map((member) => {
                  const character = characterByName.get(member.characterName);
                  const isCurrentMonth = isCurrentClanBattleMonth(selectedGroup);
                  const diffs = isCurrentMonth ? getClanBattleMemberDiffs(member, state.progressByName[member.characterName]) : [];
                  const hasDiff = diffs.length > 0;
                  const isStarMaxed = member.star === (character?.implemented.star6 ? 6 : 5);
                  const isConnectRankMaxed = member.connectRank === 15;
                  const isUe1Maxed = Boolean(
                    character?.implemented.ue1 &&
                      (character.implemented.ue1Sp ? member.ue1SpEquipped : member.ue1Level === UE1_LEVEL_VALUES.at(-1)),
                  );
                  const isUe2Maxed = Boolean(character?.implemented.ue2 && member.ue2Level === UE2_LEVEL_VALUES.at(-1));

                  // スマホ・タブレット（1024px未満）: 5人編成を一望できるサマリー行。タップで編集ボトムシートを開く。
                  if (isMobile) {
                    const ue1Summary = formatMemberUe1Summary(character, member);
                    const ue2Summary = formatMemberUe2Summary(character, member);
                    return (
                      <article
                        key={member.id}
                        className={cn(
                          "flex min-w-0 items-center border-b border-table-border last:border-b-0 odd:bg-row-odd even:bg-row-even hover:bg-row-hover",
                          hasDiff && "border-l-2 border-l-accent",
                        )}
                      >
                        <button
                          type="button"
                          aria-label={`${member.characterName}の編成設定を編集`}
                          onClick={() => setEditingMemberId(member.id)}
                          className="flex min-h-[72px] min-w-0 flex-1 items-center justify-between gap-2 px-3 py-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/40"
                        >
                          <span className="grid min-w-0 flex-1 gap-1">
                            {/* 1段目: 属性・ロール + キャラ名 + サポ/限突バッジ */}
                            <span className="flex min-w-0 items-center gap-1.5">
                              {character ? (
                                <span className="inline-flex shrink-0 items-center gap-1">
                                  <AttributeIconLabel attribute={character.attribute} />
                                  <RoleIconLabel role={character.role} />
                                </span>
                              ) : null}
                              <span className="min-w-0 truncate text-sm font-bold text-main">{member.characterName}</span>
                              {member.support ? (
                                <Badge className="shrink-0 border-accent/50 bg-accent/15 text-accent">サポ</Badge>
                              ) : null}
                              {diffs.includes("限界突破") ? (
                                <span className="inline-flex shrink-0 items-center gap-0.5 text-[0.72rem] font-semibold text-chip-master-text">
                                  {member.limitBreak ? "限突" : "限突未"}
                                  <InlineDiffIcon label="限界突破" />
                                </span>
                              ) : member.limitBreak ? (
                                <Badge variant="muted" className="shrink-0">
                                  限突
                                </Badge>
                              ) : null}
                            </span>

                            {/* 2段目: 育成状況サマリー（最大育成はゴールド、差分項目は警告アイコンを添える） */}
                            <span className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs tabular-nums leading-tight">
                              <span className={cn("inline-flex items-center gap-0.5", isStarMaxed ? "text-maxed-value" : "text-muted")}>
                                ☆{member.star}
                                {diffs.includes("☆") ? <InlineDiffIcon label="☆" /> : null}
                              </span>
                              <span className={cn("inline-flex items-center gap-0.5", isConnectRankMaxed ? "text-maxed-value" : "text-muted")}>
                                CR{member.connectRank}
                                {diffs.includes("コネクトRANK") ? <InlineDiffIcon label="コネクトRANK" /> : null}
                              </span>
                              <span className={cn("inline-flex items-center gap-0.5", isUe1Maxed ? "text-maxed-value" : "text-muted")}>
                                専用1: {ue1Summary}
                                {diffs.includes("専用1") ? <InlineDiffIcon label="専用1" /> : null}
                              </span>
                              <span className={cn("inline-flex items-center gap-0.5", isUe2Maxed ? "text-maxed-value" : "text-muted")}>
                                専用2: {ue2Summary}
                                {diffs.includes("専用2") ? <InlineDiffIcon label="専用2" /> : null}
                              </span>
                            </span>
                          </span>
                          <ChevronRight className="size-4 shrink-0 text-muted" aria-hidden="true" />
                        </button>
                      </article>
                    );
                  }

                  // PC（1024px以上）: サイドバー併置時にも横スクロールが出ない横1列フラット行。
                  return (
                    <article
                      key={member.id}
                      className={cn(
                        "grid min-w-[820px] grid-cols-[minmax(160px,1.2fr)_56px_88px_80px_112px_120px_112px_44px] items-stretch gap-x-1 border-b border-table-border px-2 last:border-b-0 odd:bg-row-odd even:bg-row-even hover:bg-row-hover",
                        hasDiff && "border-l-2 border-l-accent",
                      )}
                    >
                      {/* 育成入力と同じく、属性・ロールのアイコンを名前の上の段に置く。 */}
                      <div className="flex min-h-[72px] min-w-0 items-center px-2">
                        <div className={cn(characterNameCellLayoutClass, "min-w-0")}>
                          {character ? (
                            <div className="flex items-center gap-1.5">
                              <AttributeIconLabel attribute={character.attribute} />
                              <RoleIconLabel role={character.role} />
                            </div>
                          ) : null}
                          <p className="m-0 truncate text-sm font-semibold">{member.characterName}</p>
                        </div>
                      </div>

                      <label className="relative grid min-h-[72px] grid-rows-[auto_1fr] gap-1 pt-2 text-xs text-muted">
                        サポート
                        <span className="relative inline-flex min-h-11 cursor-pointer items-center px-2 hover:bg-row-hover">
                          <Checkbox checked={member.support} onCheckedChange={(checked) => updateMember(member.id, { support: checked === true })} />
                        </span>
                      </label>

                      <label className="relative grid min-h-[72px] grid-rows-[auto_1fr] gap-1 pt-2 text-xs text-muted">
                        限界突破
                        <span className="relative inline-flex min-h-11 cursor-pointer items-center gap-2 px-2 pr-10 hover:bg-row-hover">
                          <Checkbox checked={member.limitBreak} onCheckedChange={(checked) => updateMember(member.id, { limitBreak: checked === true })} />
                          <span>{member.limitBreak ? "済" : "未"}</span>
                          {hasDiff && diffs.includes("限界突破") ? <FieldDiffIcon label="限界突破" /> : null}
                        </span>
                      </label>

                      <label className="relative grid min-h-[72px] grid-rows-[auto_1fr] gap-1 pt-2 text-xs text-muted">
                        ☆
                        <Select value={String(member.star)} onValueChange={(value) => updateMember(member.id, { star: Number(value) as CharacterProgress["star"] })}>
                          <div className="relative min-h-11">
                            <SelectTrigger className={getMemberFieldClass(isStarMaxed, diffs.includes("☆"))}>
                              <SelectValue />
                            </SelectTrigger>
                            {hasDiff && diffs.includes("☆") ? <FieldDiffIcon label="☆" /> : null}
                          </div>
                          <SelectContent>
                            {Array.from({ length: character?.implemented.star6 ? 6 : 5 }, (_, index) => index + 1).map((star) => (
                              <SelectItem key={star} value={String(star)}>
                                {star}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </label>

                      <label className="relative grid min-h-[72px] grid-rows-[auto_1fr] gap-1 pt-2 text-xs text-muted">
                        コネクトRANK
                        <Select
                          value={String(member.connectRank)}
                          onValueChange={(value) => updateMember(member.id, { connectRank: Number(value) as CharacterProgress["connectRank"] })}
                        >
                          <div className="relative min-h-11">
                            <SelectTrigger className={getMemberFieldClass(isConnectRankMaxed, diffs.includes("コネクトRANK"))}>
                              <SelectValue />
                            </SelectTrigger>
                            {hasDiff && diffs.includes("コネクトRANK") ? <FieldDiffIcon label="コネクトRANK" /> : null}
                          </div>
                          <SelectContent>
                            <SelectItem value="0">未開放</SelectItem>
                            {Array.from({ length: 15 }, (_, index) => index + 1).map((rank) => (
                              <SelectItem key={rank} value={String(rank)}>
                                {rank}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </label>

                      <label className="relative grid min-h-[72px] grid-rows-[auto_1fr] gap-1 pt-2 text-xs text-muted">
                        専用1
                        <Select
                          value={character?.implemented.ue1 ? toUe1SelectValue(member) : "null"}
                          disabled={!character?.implemented.ue1}
                          onValueChange={(value) =>
                            updateMember(member.id, {
                              ue1Level: value === "sp" ? 370 : (Number(value) as CharacterProgress["ue1Level"]),
                              ue1SpEquipped: value === "sp",
                            })
                          }
                        >
                          <div className="relative min-h-11">
                            <SelectTrigger className={getMemberFieldClass(isUe1Maxed, diffs.includes("専用1"))}>
                              <SelectValue />
                            </SelectTrigger>
                            {hasDiff && diffs.includes("専用1") ? <FieldDiffIcon label="専用1" /> : null}
                          </div>
                          <SelectContent>
                            {/* 未実装の装備は空欄にせず、育成テーブルと同じ「-」で操作不可を示す。 */}
                            {!character?.implemented.ue1 ? <SelectItem value="null">-</SelectItem> : null}
                            {UE1_LEVEL_VALUES.map((level) => (
                              <SelectItem key={level} value={String(level)}>
                                {formatUeLevel(level)}
                              </SelectItem>
                            ))}
                            {character?.implemented.ue1Sp ? <SelectItem value="sp">SP</SelectItem> : null}
                          </SelectContent>
                        </Select>
                      </label>

                      <label className="relative grid min-h-[72px] grid-rows-[auto_1fr] gap-1 pt-2 text-xs text-muted">
                        専用2
                        <Select
                          value={character?.implemented.ue2 ? toUe2SelectValue(member) : "null"}
                          disabled={!character?.implemented.ue2}
                          onValueChange={(value) => updateMember(member.id, { ue2Level: Number(value) as CharacterProgress["ue2Level"] })}
                        >
                          <div className="relative min-h-11">
                            <SelectTrigger className={getMemberFieldClass(isUe2Maxed, diffs.includes("専用2"))}>
                              <SelectValue />
                            </SelectTrigger>
                            {hasDiff && diffs.includes("専用2") ? <FieldDiffIcon label="専用2" /> : null}
                          </div>
                          <SelectContent>
                            {!character?.implemented.ue2 ? <SelectItem value="null">-</SelectItem> : null}
                            {UE2_LEVEL_VALUES.map((level) => (
                              <SelectItem key={level} value={String(level)}>
                                {formatUeLevel(level)}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </label>

                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-full w-full rounded-none text-danger hover:text-danger-strong"
                        aria-label={`${member.characterName}を削除`}
                        onClick={() => handleDeleteMember(member.id, member.characterName)}
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    </article>
                  );
                })}
              </div>
            </section>

            <section className="grid min-h-[360px] gap-2">
              <div className="flex items-center justify-between gap-2">
                <Label>TL</Label>
                <Button variant="outline" size="sm" onClick={() => setIsTimelineModalOpen(true)}>
                  <Maximize2 className="size-4" />
                  拡大表示
                </Button>
              </div>
              <textarea
                value={selectedFormation.timeline}
                onChange={(event) => updateSelectedFormation({ timeline: event.target.value })}
                className="min-h-[320px] w-full resize-y rounded-[8px] border border-white/20 bg-input-bg p-4 font-mono text-sm leading-7 text-main outline-none focus:border-accent-strong focus:ring-2 focus:ring-accent-strong/40"
                placeholder="1:30　○×○×○　オートON"
              />
            </section>
          </div>
        )}
      </section>

      {isTimelineModalOpen && selectedFormation ? (
        <TimelineModal
          formationName={selectedFormation.name}
          value={selectedFormation.timeline}
          isMobile={isMobile}
          onChange={(timeline) => updateSelectedFormation({ timeline })}
          onClose={() => setIsTimelineModalOpen(false)}
        />
      ) : null}

      <ClanBattleMemberEditSheet
        member={editingMember}
        character={editingMember ? characterByName.get(editingMember.characterName) : undefined}
        diffs={
          editingMember && selectedGroup && isCurrentClanBattleMonth(selectedGroup)
            ? getClanBattleMemberDiffs(editingMember, state.progressByName[editingMember.characterName])
            : []
        }
        onOpenChange={(open) => {
          if (!open) {
            setEditingMemberId(null);
          }
        }}
        onUpdateMember={updateMember}
        onRequestDelete={handleDeleteMember}
      />

      <AlertDialog
        open={pendingDelete !== null}
        onOpenChange={(open) => {
          if (!open) {
            setPendingDelete(null);
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{pendingDelete ? getDeleteDialogContent(pendingDelete).title : ""}</AlertDialogTitle>
            <AlertDialogDescription>{pendingDelete ? getDeleteDialogContent(pendingDelete).description : ""}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>キャンセル</AlertDialogCancel>
            <AlertDialogAction onClick={handleConfirmDelete}>削除する</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
