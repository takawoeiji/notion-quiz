"use client";

import { useEffect, useState, useCallback, useMemo } from "react";
import type {
  QuizQuestion,
  Filters,
  Understanding,
  SchemaOptions,
  SortMode,
  UpdateResult,
} from "@/types";
import { FilterPanel } from "@/components/FilterPanel";
import { FlashCard } from "@/components/FlashCard";
import { StatsBar } from "@/components/StatsBar";
import { RangeSelector, RANGE_SIZE } from "@/components/RangeSelector";
import { TodayReview } from "@/components/TodayReview";
import { TextReview } from "@/components/TextReview";
import { IMPORTANCE_RANK, dueQuestions, tokyoToday } from "@/lib/review";

const DEFAULT_UNDERSTANDING_ORDER = ["要復習", "要暗記", "不安あり", "覚えた", "完全に理解"];

const DEFAULT_FILTERS: Filters = {
  subject: "全て",
  importance: "全て",
  understanding: "全て",
};

const DEFAULT_SCHEMA: SchemaOptions = {
  subjects: [],
  understandings: [],
};

const STORAGE_KEY = "notion-quiz:progress";

type ViewMode = "text" | "today" | "all";

interface SavedProgress {
  filters: Filters;
  rangeStart: number | null;
  currentIndex: number;
  sortMode?: SortMode;
  autoAdvance?: boolean;
  viewMode?: ViewMode;
}

export default function Home() {
  const [questions, setQuestions] = useState<QuizQuestion[]>([]);
  const [schema, setSchema] = useState<SchemaOptions>(DEFAULT_SCHEMA);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filters, setFilters] = useState<Filters>(DEFAULT_FILTERS);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [shuffle, setShuffle] = useState(false);
  const [shuffleOrder, setShuffleOrder] = useState<number[]>([]);
  const [rangeStart, setRangeStart] = useState<number | null>(null);
  const [restored, setRestored] = useState(false);
  const [sortMode, setSortMode] = useState<SortMode>("default");
  const [autoAdvance, setAutoAdvance] = useState(true);
  const [viewMode, setViewMode] = useState<ViewMode>("today");

  useEffect(() => {
    Promise.all([
      fetch("/api/questions").then((r) => r.json()),
      fetch("/api/schema").then((r) => r.json()),
    ])
      .then(([questionsData, schemaData]) => {
        if (Array.isArray(questionsData)) {
          setQuestions(questionsData);
        } else {
          setError("データの取得に失敗しました。APIトークンを確認してください。");
        }
        if (schemaData && Array.isArray(schemaData.subjects)) {
          setSchema(schemaData as SchemaOptions);
        }
      })
      .catch(() => setError("サーバーに接続できません。"))
      .finally(() => setLoading(false));
  }, []);

  // 科目・理解度をquestionデータから導出（スキーマAPIが失敗しても確実に動作）
  const effectiveSubjects = useMemo(() => {
    if (schema.subjects.length > 0) return schema.subjects;
    const set = new Set<string>();
    questions.forEach((q) => { if (q.subject) set.add(q.subject); });
    return Array.from(set).sort((a, b) => a.localeCompare(b, "ja"));
  }, [schema.subjects, questions]);

  const effectiveUnderstandings = useMemo(() => {
    if (schema.understandings.length > 0) return schema.understandings;
    // スキーマが取れないときは決まった順に並べ、0件の選択肢も出す
    const set = new Set<string>(DEFAULT_UNDERSTANDING_ORDER);
    questions.forEach((q) => { if (q.understanding) set.add(q.understanding as string); });
    return Array.from(set);
  }, [schema.understandings, questions]);

  const filtered = useMemo(() => {
    return questions.filter((q) => {
      if (filters.subject !== "全て" && q.subject !== filters.subject) return false;
      if (filters.importance !== "全て" && q.importance !== filters.importance) return false;
      if (filters.understanding !== "全て" && q.understanding !== filters.understanding) return false;
      return true;
    });
  }, [questions, filters]);

  const orderedFiltered = useMemo(() => {
    if (shuffle && shuffleOrder.length > 0) {
      return shuffleOrder.map((i) => filtered[i]).filter(Boolean);
    }
    if (sortMode === "priority") {
      // 重要度が高く、まだ復習していない（＝回数が少ない）ものから出す。
      // 同条件なら次回復習日が早い順、日付未設定は先に回す。
      return [...filtered].sort((a, b) => {
        const impDiff =
          (IMPORTANCE_RANK[b.importance ?? ""] ?? 0) - (IMPORTANCE_RANK[a.importance ?? ""] ?? 0);
        if (impDiff !== 0) return impDiff;

        const countDiff = a.reviewCount - b.reviewCount;
        if (countDiff !== 0) return countDiff;

        const aNext = a.nextReviewAt ?? "";
        const bNext = b.nextReviewAt ?? "";
        if (aNext !== bNext) return aNext.localeCompare(bNext);
        return 0;
      });
    }
    return filtered;
  }, [filtered, shuffle, shuffleOrder, sortMode]);

  // 選択中の学習範囲に絞り込む（rangeStart が null なら全件）
  const ranged = useMemo(() => {
    if (rangeStart === null) return orderedFiltered;
    return orderedFiltered.slice(rangeStart, rangeStart + RANGE_SIZE);
  }, [orderedFiltered, rangeStart]);

  // 前回の学習位置を復元する（データ取得完了後に一度だけ）
  useEffect(() => {
    if (loading || restored) return;
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const saved = JSON.parse(raw) as Partial<SavedProgress>;
        if (saved.filters) setFilters({ ...DEFAULT_FILTERS, ...saved.filters });
        if (saved.rangeStart === null || typeof saved.rangeStart === "number") {
          setRangeStart(saved.rangeStart);
        }
        if (typeof saved.currentIndex === "number") setCurrentIndex(saved.currentIndex);
        if (saved.sortMode === "default" || saved.sortMode === "priority") {
          setSortMode(saved.sortMode);
        }
        if (typeof saved.autoAdvance === "boolean") setAutoAdvance(saved.autoAdvance);
        if (saved.viewMode && ["text", "today", "all"].includes(saved.viewMode)) {
          setViewMode(saved.viewMode);
        }
      }
    } catch {
      // 保存データが壊れていても学習開始を妨げない
    }
    setRestored(true);
  }, [loading, restored]);

  // 学習位置を保存する（復元が済むまでは書き込まない）
  useEffect(() => {
    if (!restored) return;
    try {
      const progress: SavedProgress = {
        filters,
        rangeStart,
        currentIndex,
        sortMode,
        autoAdvance,
        viewMode,
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(progress));
    } catch {
      // プライベートブラウジング等で保存できなくても続行する
    }
  }, [restored, filters, rangeStart, currentIndex, sortMode, autoAdvance, viewMode]);

  // 問題数が減って範囲・位置が範囲外になった場合に補正する
  useEffect(() => {
    if (rangeStart !== null && rangeStart >= orderedFiltered.length) setRangeStart(null);
  }, [rangeStart, orderedFiltered.length]);

  useEffect(() => {
    if (ranged.length > 0 && currentIndex >= ranged.length) setCurrentIndex(ranged.length - 1);
  }, [ranged.length, currentIndex]);

  const handleFilterChange = useCallback((newFilters: Filters) => {
    setFilters(newFilters);
    setCurrentIndex(0);
    setRangeStart(null);
    setShuffle(false);
    setShuffleOrder([]);
  }, []);

  const handleRangeChange = useCallback((start: number | null) => {
    setRangeStart(start);
    setCurrentIndex(0);
  }, []);

  const handleSortModeChange = useCallback((mode: SortMode) => {
    setSortMode(mode);
    setCurrentIndex(0);
    setRangeStart(null);
  }, []);

  const handleShuffle = () => {
    const order = Array.from({ length: filtered.length }, (_, i) => i);
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    setShuffleOrder(order);
    setShuffle(true);
    setCurrentIndex(0);
  };

  const handleUnshuffle = () => {
    setShuffle(false);
    setShuffleOrder([]);
    setCurrentIndex(0);
  };

  const handleUpdateUnderstanding = async (
    id: string,
    understanding: Understanding,
    reviewCount: number
  ): Promise<UpdateResult> => {
    try {
      const res = await fetch("/api/update", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pageId: id, understanding, reviewCount }),
      });
      const data = await res.json();
      if (!res.ok || data.error) {
        return { verified: false, error: data.error ?? "更新に失敗しました" };
      }
      // 復習回数は「要復習なら据え置き」などサーバー側で決まるため、
      // 返ってきた実際の保存値で画面の状態を上書きする。
      const savedCount = typeof data.reviewCount === "number" ? data.reviewCount : reviewCount;
      setQuestions((prev) =>
        prev.map((q) =>
          q.id === id
            ? {
                ...q,
                understanding,
                reviewCount: savedCount,
                reviewedAt: data.reviewedAt ?? q.reviewedAt,
                nextReviewAt: data.nextReviewAt ?? q.nextReviewAt,
              }
            : q
        )
      );
      return {
        verified: data.verified ?? true,
        reviewCount: savedCount,
        reviewedAt: data.reviewedAt ?? null,
        nextReviewAt: data.nextReviewAt ?? null,
      };
    } catch {
      return { verified: false, error: "ネットワークエラーが発生しました" };
    }
  };

  const currentQuestion = ranged[currentIndex];

  if (loading) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="text-center space-y-3">
          <div className="w-10 h-10 border-4 border-indigo-500 border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-gray-500 text-sm">Notionからデータを読み込み中...</p>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center px-4">
        <div className="bg-white rounded-2xl shadow-sm border border-red-100 p-8 max-w-md w-full text-center space-y-4">
          <div className="text-4xl">⚠️</div>
          <h2 className="font-bold text-gray-800">接続エラー</h2>
          <p className="text-gray-600 text-sm">{error}</p>
          <div className="bg-gray-50 rounded-xl p-4 text-left text-sm space-y-2">
            <p className="font-semibold text-gray-700">設定手順：</p>
            <ol className="list-decimal list-inside space-y-1 text-gray-600">
              <li>Notion → 設定 → 接続先 でインテグレーションを作成</li>
              <li>トークンをコピー</li>
              <li><code className="bg-gray-200 px-1 rounded">.env.local</code> の <code className="bg-gray-200 px-1 rounded">NOTION_TOKEN</code> に貼り付け</li>
              <li>データベースページでインテグレーションを接続</li>
              <li>サーバーを再起動: <code className="bg-gray-200 px-1 rounded">npm run dev</code></li>
            </ol>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <div className="max-w-2xl mx-auto px-4 py-6 space-y-4">
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold text-gray-800">社労士試験 問題集</h1>
            <p className="text-xs text-gray-400 mt-0.5">
              本編のみ {questions.length} 問（統合済みは除外）
            </p>
          </div>
          {viewMode === "all" && <button
            onClick={shuffle ? handleUnshuffle : handleShuffle}
            className={`inline-flex items-center min-h-11 sm:min-h-0 px-4 py-2 rounded-xl text-sm font-medium transition-colors shrink-0 ${
              shuffle
                ? "bg-indigo-600 text-white hover:bg-indigo-700"
                : "bg-white text-gray-600 border border-gray-200 hover:bg-gray-50"
            }`}
          >
            {shuffle ? "🔀 シャッフル中" : "🔀 シャッフル"}
          </button>}
        </div>

        {/* View mode */}
        <div className="flex gap-1 bg-gray-200 rounded-xl p-1">
          {(
            [
              ["text", "テキスト"],
              ["today", `今日の復習（${dueQuestions(questions, tokyoToday()).length}）`],
              ["all", `すべて（${questions.length}）`],
            ] as Array<[ViewMode, string]>
          ).map(([mode, label]) => (
            <button
              key={mode}
              onClick={() => setViewMode(mode)}
              aria-pressed={viewMode === mode}
              className={`flex-1 min-h-11 rounded-lg text-sm font-medium transition-colors ${
                viewMode === mode ? "bg-white text-indigo-700 shadow-sm" : "text-gray-600"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {viewMode === "text" ? (
          <TextReview />
        ) : viewMode === "today" ? (
          <TodayReview
            questions={questions}
            onUpdateUnderstanding={handleUpdateUnderstanding}
            understandingOptions={effectiveUnderstandings}
            autoAdvance={autoAdvance}
            onShowAll={() => setViewMode("all")}
          />
        ) : (
          <>

        {/* Study options */}
        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4 flex flex-wrap items-center gap-x-5 gap-y-3">
          <div className="flex items-center gap-2">
            <span className="text-xs font-medium text-gray-500">出題順</span>
            <div className="flex gap-1.5">
              {(
                [
                  ["default", "登録順"],
                  ["priority", "重要度・未復習優先"],
                ] as Array<[SortMode, string]>
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  onClick={() => handleSortModeChange(mode)}
                  disabled={shuffle}
                  className={`inline-flex items-center min-h-9 sm:min-h-0 px-2.5 py-1 rounded-full text-xs font-medium transition-all disabled:opacity-40 ${
                    sortMode === mode && !shuffle
                      ? "bg-indigo-100 text-indigo-700 ring-2 ring-offset-1 ring-current"
                      : "bg-gray-100 text-gray-500 hover:bg-gray-200"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <label className="flex items-center gap-2 min-h-11 sm:min-h-0 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={autoAdvance}
              onChange={(e) => setAutoAdvance(e.target.checked)}
              className="w-5 h-5 sm:w-4 sm:h-4 accent-indigo-600"
            />
            <span className="text-xs font-medium text-gray-600">
              記録したら自動で次へ進む
            </span>
          </label>
        </div>

        {/* Stats */}
        <StatsBar questions={questions} />

        {/* Filters */}
        <FilterPanel
          filters={filters}
          onChange={handleFilterChange}
          total={questions.length}
          filtered={filtered.length}
          subjects={effectiveSubjects}
          understandings={effectiveUnderstandings}
        />

        {/* Range */}
        <RangeSelector
          total={orderedFiltered.length}
          rangeStart={rangeStart}
          onChange={handleRangeChange}
          shuffled={shuffle}
        />

        {/* Quiz */}
        {ranged.length === 0 ? (
          <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-12 text-center">
            <p className="text-gray-400 text-sm">条件に合う問題がありません</p>
          </div>
        ) : currentQuestion ? (
          <FlashCard
            key={currentQuestion.id + currentIndex}
            question={currentQuestion}
            index={currentIndex}
            total={ranged.length}
            globalIndex={rangeStart === null || shuffle ? null : rangeStart + currentIndex}
            globalTotal={orderedFiltered.length}
            onNext={() => setCurrentIndex((i) => Math.min(i + 1, ranged.length - 1))}
            onPrev={() => setCurrentIndex((i) => Math.max(i - 1, 0))}
            onUpdateUnderstanding={handleUpdateUnderstanding}
            understandingOptions={effectiveUnderstandings}
            autoAdvance={autoAdvance}
            isLast={currentIndex >= ranged.length - 1}
          />
        ) : null}
          </>
        )}
      </div>
    </div>
  );
}
