"use client";

import { useState, useCallback, useEffect, useRef } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeRaw from "rehype-raw";
import rehypeSanitize, { defaultSchema } from "rehype-sanitize";
import { visit } from "unist-util-visit";
import type { QuizQuestion, Understanding, UpdateResult } from "@/types";

// overflow-x:auto コンテナ内では CSS word-break が効かない。
// rehypeForceStrong で各テキスト要素に notion-wrap クラスを付与し、
// globals.css の !important ルールで確実に折り返しを強制する。
const WRAP_TAGS = new Set(["p", "li", "h1", "h2", "h3", "h4", "h5", "h6", "blockquote", "td", "th"]);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function rehypeForceStrong(): (tree: any) => void {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return (tree: any) => {
    const boldPattern = /\*\*\s*((?:[^*\n]|\*(?!\*))+?)\s*\*\*/g;

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    visit(tree, (node: any) => {
      if (!Array.isArray(node?.children)) return;

      // notion-wrap クラスを追加して globals.css の !important ルールで折り返しを強制
      if (node.type === "element" && WRAP_TAGS.has(node.tagName)) {
        node.properties = node.properties ?? {};
        const existing: string[] = Array.isArray(node.properties.className)
          ? (node.properties.className as string[])
          : node.properties.className
          ? [String(node.properties.className)]
          : [];
        node.properties.className = [...existing, "notion-wrap"];
      }

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const hasStars = node.children.some(
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (c: any) => c.type === "text" && typeof c.value === "string" && c.value.includes("*")
      );
      if (!hasStars) return;

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const newChildren: any[] = [];
      let buf = "";

      const flush = () => {
        if (!buf) return;
        boldPattern.lastIndex = 0;
        let last = 0;
        let m: RegExpExecArray | null;
        while ((m = boldPattern.exec(buf)) !== null) {
          if (m.index > last)
            newChildren.push({ type: "text", value: buf.slice(last, m.index) });
          newChildren.push({
            type: "element",
            tagName: "strong",
            properties: {},
            children: [{ type: "text", value: m[1].trim() }],
          });
          last = m.index + m[0].length;
        }
        if (last < buf.length)
          newChildren.push({ type: "text", value: buf.slice(last) });
        buf = "";
      };

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      for (const child of node.children as any[]) {
        if (child.type === "text") {
          buf += String(child.value ?? "");
        } else {
          flush();
          newChildren.push(child);
        }
      }
      flush();

      node.children = newChildren;
    });
  };
}

const sanitizeSchema = {
  ...defaultSchema,
  attributes: {
    ...defaultSchema.attributes,
    "*": [...(defaultSchema.attributes?.["*"] ?? []), "className", "class"],
    table: [...(defaultSchema.attributes?.table ?? []), "headerRow", "header-row"],
    td: [...(defaultSchema.attributes?.td ?? []), "colSpan", "rowSpan", "colspan", "rowspan"],
    th: [...(defaultSchema.attributes?.th ?? []), "colSpan", "rowSpan", "colspan", "rowspan"],
  },
};

const SUBJECT_COLORS: Record<string, string> = {
  労働基準法: "bg-red-100 text-red-700 border-red-200",
  労働安全衛生法: "bg-orange-100 text-orange-700 border-orange-200",
  労働者災害補償保険法: "bg-yellow-100 text-yellow-700 border-yellow-200",
  雇用保険法: "bg-green-100 text-green-700 border-green-200",
  労働保険徴収法: "bg-teal-100 text-teal-700 border-teal-200",
  健康保険法: "bg-blue-100 text-blue-700 border-blue-200",
  国民年金法: "bg-purple-100 text-purple-700 border-purple-200",
  厚生年金保険法: "bg-pink-100 text-pink-700 border-pink-200",
  一般常識: "bg-gray-100 text-gray-700 border-gray-200",
};

const IMPORTANCE_BADGE: Record<string, string> = {
  高: "bg-red-500 text-white",
  中: "bg-yellow-500 text-white",
  低: "bg-blue-400 text-white",
};

const ANSWER_STYLE: Record<string, string> = {
  "〇": "bg-green-100 text-green-700 border-green-300",
  "✕": "bg-red-100 text-red-700 border-red-300",
  A: "bg-purple-100 text-purple-700 border-purple-300",
  B: "bg-purple-100 text-purple-700 border-purple-300",
  C: "bg-gray-100 text-gray-700 border-gray-300",
  D: "bg-blue-100 text-blue-700 border-blue-300",
  E: "bg-yellow-100 text-yellow-700 border-yellow-300",
};

// 理解度ボタンの色（Notionの設定順に対応）
const UNDERSTANDING_BUTTON_COLORS = [
  "bg-red-500 hover:bg-red-600 text-white",
  "bg-orange-400 hover:bg-orange-500 text-white",
  "bg-yellow-400 hover:bg-yellow-500 text-white",
  "bg-blue-400 hover:bg-blue-500 text-white",
  "bg-green-500 hover:bg-green-600 text-white",
];

const FALLBACK_UNDERSTANDING_OPTIONS = [
  "要復習",
  "要暗記",
  "部分的に理解",
  "まあまあ理解",
  "完全に理解",
];

/**
 * スマホ幅での表示用の短縮ラベル。
 * 指で押せる大きさ（高さ44px）にすると正式名では3行になり、
 * 画面を占有しすぎるため、狭い画面でだけ短く表示する。
 * Notionへ送る値は常に正式名なので、ここは見た目だけの置き換え。
 * 未知の選択肢が来たときは正式名をそのまま出す。
 */
const SHORT_UNDERSTANDING_LABELS: Record<string, string> = {
  部分的に理解: "部分的",
  まあまあ理解: "まあまあ",
  完全に理解: "完全理解",
};

interface Props {
  question: QuizQuestion;
  index: number;
  total: number;
  /** 範囲を絞っているときの全体での位置。全範囲表示中は null */
  globalIndex?: number | null;
  globalTotal?: number;
  onNext: () => void;
  onPrev: () => void;
  onUpdateUnderstanding: (
    id: string,
    understanding: Understanding,
    reviewCount: number
  ) => Promise<UpdateResult>;
  understandingOptions: string[];
  /** 理解度を記録したあと自動で次の問題へ進むか */
  autoAdvance: boolean;
  /** 最後の問題かどうか（自動送りの可否判定に使う） */
  isLast: boolean;
}

/** 理解度を記録してから次の問題へ移るまでの待ち時間（記録内容を目視できる長さ） */
const AUTO_ADVANCE_DELAY_MS = 900;

export function FlashCard({
  question,
  index,
  total,
  globalIndex = null,
  globalTotal,
  onNext,
  onPrev,
  onUpdateUnderstanding,
  understandingOptions,
  autoAdvance,
  isLast,
}: Props) {
  const [revealed, setRevealed] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [savedUnderstanding, setSavedUnderstanding] = useState<string | null>(null);
  const [savedNextReviewAt, setSavedNextReviewAt] = useState<string | null>(null);
  const [updateError, setUpdateError] = useState<string | null>(null);
  const [verificationFailed, setVerificationFailed] = useState(false);
  const [pageContent, setPageContent] = useState<string | null>(null);
  const [pageContentOpen, setPageContentOpen] = useState(false);
  const [pageContentLoading, setPageContentLoading] = useState(false);
  const [advancing, setAdvancing] = useState(false);

  const advanceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // カード切り替えやアンマウント時にタイマーを片付ける
  useEffect(() => {
    return () => {
      if (advanceTimer.current) clearTimeout(advanceTimer.current);
    };
  }, []);

  const handleReveal = () => setRevealed(true);

  const cancelAutoAdvance = () => {
    if (advanceTimer.current) {
      clearTimeout(advanceTimer.current);
      advanceTimer.current = null;
    }
    setAdvancing(false);
  };

  const handleUnderstanding = async (value: Understanding) => {
    // 記録済み・送信中の連打を無視する（二重記録の防止）
    if (updating || savedUnderstanding) return;
    setUpdating(true);
    setUpdateError(null);
    setVerificationFailed(false);
    try {
      const result = await onUpdateUnderstanding(question.id, value, question.reviewCount);
      if (result.error) {
        setUpdateError(result.error);
      } else {
        setSavedUnderstanding(value);
        setSavedNextReviewAt(result.nextReviewAt ?? null);
        if (!result.verified) {
          setVerificationFailed(true);
        }
        // 記録が確実に取れたときだけ自動で次へ進む
        if (autoAdvance && result.verified && !isLast) {
          setAdvancing(true);
          advanceTimer.current = setTimeout(() => {
            advanceTimer.current = null;
            handleNext();
          }, AUTO_ADVANCE_DELAY_MS);
        }
      }
    } finally {
      setUpdating(false);
    }
  };

  const handleTogglePageContent = useCallback(async () => {
    if (pageContentOpen) {
      setPageContentOpen(false);
      return;
    }
    setPageContentOpen(true);
    if (pageContent !== null) return;
    setPageContentLoading(true);
    try {
      const res = await fetch(`/api/page-content/${question.id}`);
      const data = await res.json();
      setPageContent(data.markdown ?? "（本文なし）");
    } catch {
      setPageContent("（取得に失敗しました）");
    } finally {
      setPageContentLoading(false);
    }
  }, [question.id, pageContent, pageContentOpen]);

  const resetCardState = () => {
    setRevealed(false);
    setSavedUnderstanding(null);
    setSavedNextReviewAt(null);
    setUpdateError(null);
    setVerificationFailed(false);
    setPageContent(null);
    setPageContentOpen(false);
    setAdvancing(false);
  };

  const handleNext = () => {
    cancelAutoAdvance();
    resetCardState();
    onNext();
  };

  const handlePrev = () => {
    cancelAutoAdvance();
    resetCardState();
    onPrev();
  };

  const subjectColor = question.subject
    ? SUBJECT_COLORS[question.subject] ?? "bg-gray-100 text-gray-700"
    : "bg-gray-100 text-gray-700";

  const activeOptions =
    understandingOptions.length > 0 ? understandingOptions : FALLBACK_UNDERSTANDING_OPTIONS;

  // 数字キー（1〜）で理解度を記録する。入力欄にフォーカスがあるときは無効。
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const el = document.activeElement;
      const tag = el?.tagName?.toLowerCase();
      if (tag === "input" || tag === "textarea" || (el as HTMLElement)?.isContentEditable) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.key === "ArrowRight") {
        if (index < total - 1) handleNext();
        return;
      }
      if (e.key === "ArrowLeft") {
        if (index > 0) handlePrev();
        return;
      }
      if (!revealed) {
        // 未公開のときはスペース/Enterで答えを開く
        if (e.key === " " || e.key === "Enter") {
          e.preventDefault();
          handleReveal();
        }
        return;
      }
      const n = Number(e.key);
      if (Number.isInteger(n) && n >= 1 && n <= activeOptions.length) {
        e.preventDefault();
        handleUnderstanding(activeOptions[n - 1]);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revealed, activeOptions, index, total, updating, savedUnderstanding]);

  return (
    <div className="flex flex-col gap-4">
      {/* Progress */}
      <div className="flex items-center gap-3">
        <div className="flex-1 bg-gray-200 rounded-full h-2">
          <div
            className="bg-indigo-500 h-2 rounded-full transition-all duration-300"
            style={{ width: `${((index + 1) / total) * 100}%` }}
          />
        </div>
        <span className="text-sm font-medium text-gray-600 whitespace-nowrap">
          {index + 1} / {total}
          {globalIndex !== null && globalTotal ? (
            <span className="ml-1.5 text-xs font-normal text-gray-400">
              （全体 {globalIndex + 1} / {globalTotal}）
            </span>
          ) : null}
        </span>
      </div>

      {/* Card */}
      <div className="bg-white rounded-2xl shadow-sm border border-gray-100">
        {/* Card header - overflow-hidden on header to clip bg color to rounded corners */}
        <div className={`px-6 py-4 border-b rounded-t-2xl overflow-hidden ${subjectColor}`}>
          <div className="flex items-start justify-between gap-3">
            <div className="flex-1">
              <div className="flex items-center gap-2 mb-1 flex-wrap">
                {question.subject && (
                  <span className="text-xs font-medium">{question.subject}</span>
                )}
                {question.importance && (
                  <span
                    className={`text-xs font-bold px-2 py-0.5 rounded-full ${
                      IMPORTANCE_BADGE[question.importance] ?? "bg-gray-300 text-gray-700"
                    }`}
                  >
                    重要度: {question.importance}
                  </span>
                )}
                {question.reviewCount > 0 && (
                  <span className="text-xs text-gray-500">復習{question.reviewCount}回</span>
                )}
              </div>
              <h2 className="text-lg font-bold text-gray-800 leading-snug">
                {question.title || "（タイトルなし）"}
              </h2>
            </div>
          </div>
          {question.tags.length > 0 && (
            <div className="flex flex-wrap gap-1 mt-2">
              {question.tags.map((tag) => (
                <span
                  key={tag}
                  className="text-xs px-2 py-0.5 rounded-full bg-white/60 text-gray-600"
                >
                  {tag}
                </span>
              ))}
            </div>
          )}
        </div>

        {/* Question content */}
        {question.questionContent && (
          <div className="px-6 py-5 border-b border-gray-100">
            <p className="text-xs font-semibold text-gray-400 uppercase mb-2">問題</p>
            <p className="text-gray-800 leading-relaxed whitespace-pre-wrap">
              {question.questionContent}
            </p>
          </div>
        )}

        {/* Answer section */}
        {!revealed ? (
          <div className="px-6 py-8 flex justify-center">
            <button
              onClick={handleReveal}
              className="px-8 py-3 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold rounded-xl transition-colors shadow-sm"
            >
              答えを見る
            </button>
          </div>
        ) : (
          <div className="px-6 py-5 space-y-4">
            {/* Answer badge */}
            {question.answer && (
              <div>
                <p className="text-xs font-semibold text-gray-400 uppercase mb-2">正解 / 重要度ランク</p>
                <span
                  className={`inline-flex items-center px-4 py-1.5 rounded-full text-lg font-bold border ${
                    ANSWER_STYLE[question.answer] ?? "bg-gray-100 text-gray-700"
                  }`}
                >
                  {question.answer}
                </span>
              </div>
            )}

            {/* Explanation */}
            {question.answerSummary && (
              <div>
                <p className="text-xs font-semibold text-gray-400 uppercase mb-2">解答要旨</p>
                <div className="bg-gray-50 rounded-xl p-4 text-sm text-gray-700 leading-relaxed whitespace-pre-wrap">
                  {question.answerSummary}
                </div>
              </div>
            )}

            {/* Related law */}
            {question.relatedLaw && (
              <div>
                <p className="text-xs font-semibold text-gray-400 uppercase mb-1">関連法令条文</p>
                <p className="text-sm text-gray-600">{question.relatedLaw}</p>
              </div>
            )}

            {/* Page body content toggle — 理解度の記録より前に本文を読み切れるよう上に置く */}
            <div className="border-t border-gray-100 pt-4">
              <button
                onClick={handleTogglePageContent}
                className="flex items-center gap-2 min-h-11 sm:min-h-0 text-sm font-medium text-indigo-600 hover:text-indigo-800 transition-colors"
              >
                <span className={`transition-transform duration-200 ${pageContentOpen ? "rotate-90" : ""}`}>▶</span>
                {pageContentOpen ? "Notionページ本文を閉じる" : "Notionページ本文を見る"}
              </button>

              {pageContentOpen && (
                <div className="mt-3 bg-gray-50 rounded-xl p-4 text-sm text-gray-700 overflow-x-auto">
                  {pageContentLoading ? (
                    <div className="flex items-center gap-2 text-gray-400">
                      <div className="w-4 h-4 border-2 border-gray-300 border-t-indigo-500 rounded-full animate-spin" />
                      読み込み中...
                    </div>
                  ) : pageContent ? (
                    <div className="notion-content text-sm text-gray-700 leading-relaxed" style={{ wordBreak: "break-all", overflowWrap: "anywhere" }}>
                      <ReactMarkdown
                        remarkPlugins={[remarkGfm]}
                        rehypePlugins={[rehypeRaw, [rehypeSanitize, sanitizeSchema], rehypeForceStrong]}
                      >
                        {pageContent}
                      </ReactMarkdown>
                    </div>
                  ) : null}
                </div>
              )}
            </div>

            {/* Understanding rating — 本文を読み終えてから押す */}
            <div className="border-t border-gray-100 pt-4">
              <p className="text-xs font-semibold text-gray-400 uppercase mb-2">
                理解度を記録{savedUnderstanding && !updateError && " ✓"}
              </p>
              {updateError ? (
                <div className="space-y-2">
                  <div className="text-sm text-red-600 font-medium bg-red-50 rounded-lg px-3 py-2">
                    記録に失敗しました: {updateError}
                  </div>
                  <button
                    onClick={() => setUpdateError(null)}
                    className="text-xs font-medium text-indigo-600 hover:text-indigo-800"
                  >
                    もう一度試す
                  </button>
                </div>
              ) : savedUnderstanding ? (
                <div className="space-y-1.5">
                  <div className={`text-sm font-medium ${verificationFailed ? "text-orange-600" : "text-green-600"}`}>
                    「{savedUnderstanding}」を記録しました
                    {verificationFailed && (
                      <span className="ml-2 text-xs text-orange-500">
                        ※ Notionで確認できませんでした。再度お試しください。
                      </span>
                    )}
                  </div>
                  {savedNextReviewAt && (
                    <p className="text-xs text-gray-500">
                      次回の復習日：{savedNextReviewAt}
                    </p>
                  )}
                  {advancing && (
                    <div className="flex items-center gap-2 pt-1">
                      <span className="text-xs text-gray-400">まもなく次の問題へ…</span>
                      <button
                        onClick={cancelAutoAdvance}
                        className="text-xs font-medium text-indigo-600 hover:text-indigo-800 underline"
                      >
                        このページに留まる
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap gap-2">
                    {activeOptions.map((opt, i) => {
                      const short = SHORT_UNDERSTANDING_LABELS[opt] ?? opt;
                      return (
                        <button
                          key={opt}
                          onClick={() => handleUnderstanding(opt)}
                          disabled={updating}
                          aria-label={opt}
                          className={`inline-flex items-center justify-center min-h-11 px-4 rounded-lg text-sm font-medium transition-colors disabled:opacity-50 disabled:cursor-wait sm:min-h-0 sm:py-1.5 sm:px-3 ${
                            UNDERSTANDING_BUTTON_COLORS[i % UNDERSTANDING_BUTTON_COLORS.length]
                          }`}
                        >
                          <span className="opacity-60 mr-1 text-xs">{i + 1}</span>
                          {/* 狭い画面は短縮名、広い画面は正式名 */}
                          <span className="sm:hidden">{short}</span>
                          <span className="hidden sm:inline">{opt}</span>
                        </button>
                      );
                    })}
                  </div>
                  {/* キーボード操作の案内はPC幅のときだけ出す（スマホでは意味がないため） */}
                  <p className="hidden sm:block text-xs text-gray-400 mt-2">
                    数字キー {activeOptions.length > 1 ? `1〜${activeOptions.length}` : "1"} でも記録できます
                    {autoAdvance && !isLast ? "。記録すると自動で次の問題へ進みます。" : "。"}
                  </p>
                  {autoAdvance && !isLast && (
                    <p className="sm:hidden text-xs text-gray-400 mt-2">
                      記録すると自動で次の問題へ進みます。
                    </p>
                  )}
                </>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Navigation */}
      <div className="flex justify-between gap-3">
        <button
          onClick={handlePrev}
          disabled={index === 0}
          className="inline-flex items-center justify-center min-h-11 px-6 rounded-xl border border-gray-200 text-gray-600 font-medium hover:bg-gray-50 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
        >
          ← 前へ
        </button>
        <button
          onClick={handleNext}
          disabled={index === total - 1}
          className="inline-flex items-center justify-center min-h-11 px-6 rounded-xl bg-indigo-600 text-white font-medium hover:bg-indigo-700 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
        >
          次へ →
        </button>
      </div>
    </div>
  );
}
