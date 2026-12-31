"use client";

import { useState } from "react";
import type { QuizQuestion, Understanding, UpdateResult } from "@/types";
import { FlashCard } from "@/components/FlashCard";
import { dueQuestions, isDue, tokyoToday, TODAY_SET_SIZE } from "@/lib/review";

interface Props {
  questions: QuizQuestion[];
  onUpdateUnderstanding: (
    id: string,
    understanding: Understanding,
    reviewCount: number
  ) => Promise<UpdateResult>;
  understandingOptions: string[];
  autoAdvance: boolean;
  onShowAll: () => void;
}

export function TodayReview({
  questions,
  onUpdateUnderstanding,
  understandingOptions,
  autoAdvance,
  onShowAll,
}: Props) {
  const today = tokyoToday();
  const due = dueQuestions(questions, today);

  // 記録すると次回復習日が先になり期限切れの一覧から外れる。
  // 解いている途中でカードがずれないよう、1セット分のIDを固定しておく。
  const [setIds, setSetIds] = useState<string[]>(() =>
    due.slice(0, TODAY_SET_SIZE).map((q) => q.id)
  );
  const [index, setIndex] = useState(0);

  const current = setIds
    .map((id) => questions.find((q) => q.id === id))
    .filter((q): q is QuizQuestion => q !== undefined);
  const question = current[index];
  const doneInSet = current.filter((q) => !isDue(q, today)).length;
  const isLast = index >= current.length - 1;
  // 最後のカードを記録したら次へ。飛ばした問題は期限切れのまま残り、次のセットに入る
  const setFinished = question !== undefined && isLast && !isDue(question, today);

  const startNextSet = () => {
    setSetIds(due.slice(0, TODAY_SET_SIZE).map((q) => q.id));
    setIndex(0);
  };

  const allDone = due.length === 0;

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4 flex items-center justify-between gap-3">
        <p className="text-sm font-semibold text-gray-700">
          復習日が来ている問題：残り {due.length} 問
        </p>
        {current.length > 0 && (
          <span className="text-xs text-gray-500 whitespace-nowrap">
            このセット {doneInSet} / {current.length}
          </span>
        )}
      </div>

      {(allDone || setFinished) && (
        <div className="bg-green-50 rounded-2xl border border-green-200 p-6 text-center space-y-3">
          <p className="font-bold text-green-800">
            {allDone ? "今日の復習は終わりです" : `このセットは終わりです（残り ${due.length} 問）`}
          </p>
          <button
            onClick={allDone ? onShowAll : startNextSet}
            className="inline-flex items-center min-h-11 px-6 rounded-xl bg-indigo-600 text-white text-sm font-medium hover:bg-indigo-700 transition-colors"
          >
            {allDone ? "すべての問題を見る" : `次の ${Math.min(due.length, TODAY_SET_SIZE)} 問へ`}
          </button>
        </div>
      )}

      {question && (
        <FlashCard
          key={question.id + index}
          question={question}
          index={index}
          total={current.length}
          onNext={() => setIndex((i) => Math.min(i + 1, current.length - 1))}
          onPrev={() => setIndex((i) => Math.max(i - 1, 0))}
          onUpdateUnderstanding={onUpdateUnderstanding}
          understandingOptions={understandingOptions}
          autoAdvance={autoAdvance}
          isLast={isLast}
        />
      )}
    </div>
  );
}
