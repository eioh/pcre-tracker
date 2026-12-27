// 遅延読み込みするタブを包み、読み込み中の表示と、表示に失敗したときの案内を受け持つ。
// 失敗をここで受け止めないと、React がアプリ全体を取り除いて画面が真っ白になる。
import { Component, Suspense, type ReactNode } from "react";
import { Loader2, RefreshCw } from "lucide-react";
import { Button } from "./ui/button";

// 読み込み中と失敗の案内に共通する、タブと同じ見た目の枠。
const PANEL_CLASS_NAME =
  "flex min-h-[200px] items-center justify-center rounded-[8px] border border-panel-border bg-linear-to-br from-section-from to-section-to p-8";

// タブの読み込み中に表示するフォールバック。
function TabLoadingFallback() {
  return (
    <section className={PANEL_CLASS_NAME}>
      <p className="inline-flex items-center gap-2 text-sm text-muted">
        <Loader2 className="size-4 animate-spin text-accent" aria-hidden="true" />
        読み込み中...
      </p>
    </section>
  );
}

// タブを表示できなかったときの案内。
// 読み込みに失敗したタブは React.lazy が失敗を覚えているため、ページの再読み込みでしか復旧できない。
// 保留中の編集は App の pagehide で保存されるため、ここでは再読み込みだけを行う。
function TabErrorFallback() {
  return (
    <section role="alert" className={PANEL_CLASS_NAME}>
      <div className="text-center">
        <p className="m-0 text-sm font-semibold text-main">この画面を表示できませんでした</p>
        <p className="m-0 mt-1 text-xs text-muted">
          アプリの更新中か、通信が不安定な可能性があります。少し待ってから再読み込みしてください。
        </p>
        <Button size="sm" className="mt-4" onClick={() => window.location.reload()}>
          <RefreshCw className="size-4" aria-hidden="true" />
          再読み込み
        </Button>
      </div>
    </section>
  );
}

// タブの中で起きた読み込み・描画のエラーを受け止める境界（React ではクラスコンポーネントでのみ実装できる）。
class TabErrorBoundary extends Component<{ children: ReactNode }, { hasError: boolean }> {
  state = { hasError: false };

  // エラーが起きたら案内の表示へ切り替える。
  static getDerivedStateFromError() {
    return { hasError: true };
  }

  // エラーがなければ中身を、あれば案内を描画する。
  render() {
    return this.state.hasError ? <TabErrorFallback /> : this.props.children;
  }
}

// 遅延読み込みするタブの共通の入れ物。
export function LazyTab({ children }: { children: ReactNode }) {
  return (
    <TabErrorBoundary>
      <Suspense fallback={<TabLoadingFallback />}>{children}</Suspense>
    </TabErrorBoundary>
  );
}
