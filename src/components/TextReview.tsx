"use client";

import { useEffect, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import type { TextQuestion, TextResult } from "@/types";
import { TODAY_SET_SIZE, tokyoToday } from "@/lib/review";
import { TEXT_INTERVAL_DAYS, TEXT_RESULTS, dueTextQuestions, isTextDue } from "@/lib/text-review";

const RESULT_STYLE: Record<TextResult, string> = {
  言えなかった: "bg-red-500 hover:bg-red-600",
  言えた: "bg-green-600 hover:bg-green-700",
};

const NOT_SHARED_MESSAGE =
  "アプリがNotionの「社労士テキスト振り返りDB」を読めません。NotionでこのDBを開き、右上の「…」→「接続」から、質問回答DBと同じ接続先を追加してください。";

export function TextReview() {
  const [questions, setQuestions] = useState<TextQuestion[] | null>(null);
  const [setIds, setSetIds] = useState<string[]>([]);
  const [index, setIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState(false);

  const today = tokyoToday();

  useEffect(() => {
    let active = true;
    fetch("/api/text")
      .then(async (r) => {
        const data = await r.json();
        if (!active) return;
        if (!Array.isArray(data)) {
          setLoadError(data?.error === "not_shared" ? NOT_SHARED_MESSAGE : "問題を読み込めませんでした。");
          return;
        }
        setQuestions(data);
        // 記録しても並びがずれないよう、1セット分のIDを固定する
        setSetIds(dueTextQuestions(data, tokyoToday()).slice(0, TODAY_SET_SIZE).map((q) => q.id));
      })
      .catch(() => active && setLoadError("サーバーに接続できません。"));
    return () => {
      active = false;
    };
  }, []);

  if (loadError) {
    return (
      <div className="bg-white rounded-2xl border border-red-100 p-6 text-sm text-gray-700 leading-relaxed">
        {loadError}
      </div>
    );
  }
  if (!questions) {
    return <p className="p-8 text-center text-sm text-gray-500">問題を読み込み中...</p>;
  }

  const due = dueTextQuestions(questions, today);
  const current = setIds
    .map((id) => questions.find((q) => q.id === id))
    .filter((q): q is TextQuestion => q !== undefined);
  const question = current[index];
  const isLast = index >= current.length - 1;
  const recorded = question !== undefined && !isTextDue(question, today);
  const failed = current.filter((q) => !isTextDue(q, today) && q.result === "言えなかった").length;
  const passed = current.filter((q) => !isTextDue(q, today) && q.result === "言えた").length;

  const move = (to: number) => {
    setIndex(to);
    setRevealed(false);
    setSaveError(false);
  };

  const record = async (result: TextResult) => {
    if (saving) return;
    setSaving(true);
    setSaveError(false);
    try {
      const res = await fetch("/api/text", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pageId: question.id, result, reviewCount: question.reviewCount }),
      });
      const saved = await res.json();
      if (!res.ok || saved.result !== result) throw new Error("not saved");
      setQuestions((prev) => prev!.map((q) => (q.id === question.id ? { ...q, ...saved } : q)));
      if (!isLast) move(index + 1);
    } catch {
      setSaveError(true);
    } finally {
      setSaving(false);
    }
  };

  const nextSet = () => {
    setSetIds(due.slice(0, TODAY_SET_SIZE).map((q) => q.id));
    move(0);
  };

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4 flex items-center justify-between gap-3">
        <p className="text-sm font-semibold text-gray-700">今日の問題：残り {due.length} 問</p>
        {question && (
          <span className="text-xs text-gray-500 whitespace-nowrap">
            {index + 1} / {current.length}
          </span>
        )}
      </div>

      {(due.length === 0 || (isLast && recorded)) && (
        <div className="bg-green-50 rounded-2xl border border-green-200 p-6 text-center space-y-3">
          <p className="font-bold text-green-800">
            {due.length === 0 ? "今日の問題は終わりです" : `このセットは終わりです（残り ${due.length} 問）`}
          </p>
          {passed + failed > 0 && (
            <p className="text-sm text-green-900">
              言えた {passed} 問・言えなかった {failed} 問
            </p>
          )}
          {due.length > 0 && (
            <button
              onClick={nextSet}
              className="inline-flex items-center min-h-11 px-6 rounded-xl bg-indigo-600 text-white text-sm font-medium"
            >
              次の {Math.min(due.length, TODAY_SET_SIZE)} 問へ
            </button>
          )}
        </div>
      )}

      {question && (
        <>
          <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6 space-y-5">
            <p className="text-xs font-medium text-gray-500">
              {question.subject} P{question.page}
              {question.reviewCount === 0 ? "・はじめて" : `・${question.reviewCount}回解いた`}
            </p>
            <p className="text-lg font-bold text-gray-800 leading-relaxed whitespace-pre-wrap">
              {question.question}
            </p>

            {!revealed ? (
              <button
                onClick={() => setRevealed(true)}
                className="w-full min-h-12 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold rounded-xl"
              >
                答えを見る
              </button>
            ) : (
              <>
                <div className="border-t border-gray-100 pt-4 space-y-2">
                  <p className="text-xs font-medium text-gray-500">{question.heading}</p>
                  <div className="notion-content text-gray-800 leading-relaxed">
                    {/* 1つの改行は、表の行を除いて段落の区切りとして表示する */}
                    <ReactMarkdown
                      remarkPlugins={[remarkGfm]}
                      components={{
                        table: ({ children }) => <table className="notion-table w-full">{children}</table>,
                      }}
                    >
                      {question.answer.replace(/\n(?!\|)/g, "\n\n")}
                    </ReactMarkdown>
                  </div>
                </div>
                {recorded && (
                  <p className="text-sm text-green-700">
                    「{question.result}」を記録しました。次は {question.nextReviewAt} に出ます。
                  </p>
                )}
                {saveError && (
                  <p className="text-sm text-red-600">記録できませんでした。もう一度押してください。</p>
                )}
                <div className="grid grid-cols-2 gap-3">
                  {TEXT_RESULTS.map((r) => (
                    <button
                      key={r}
                      onClick={() => record(r)}
                      disabled={saving}
                      className={`min-h-14 rounded-xl text-white font-semibold disabled:opacity-50 ${RESULT_STYLE[r]}`}
                    >
                      {r}
                      <span className="block text-xs font-normal">{TEXT_INTERVAL_DAYS[r]}日後にまた出る</span>
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>

          <div className="flex justify-between gap-3">
            <button
              onClick={() => move(index - 1)}
              disabled={index === 0}
              className="min-h-11 px-6 rounded-xl border border-gray-200 text-gray-600 font-medium disabled:opacity-30"
            >
              ← 前へ
            </button>
            <button
              onClick={() => move(index + 1)}
              disabled={isLast}
              className="min-h-11 px-6 rounded-xl border border-gray-200 text-gray-600 font-medium disabled:opacity-30"
            >
              次へ →
            </button>
          </div>
        </>
      )}
    </div>
  );
}
