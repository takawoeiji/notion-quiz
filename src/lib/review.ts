import type { QuizQuestion } from "@/types";

/** 「今日の復習」で一度に出す問題数。期限切れがたまっていても区切りをつけるため */
export const TODAY_SET_SIZE = 20;

/** 重要度の優先順位（大きいほど先に出す） */
export const IMPORTANCE_RANK: Record<string, number> = { 高: 3, 中: 2, 低: 1 };

/** 日本時間の今日を YYYY-MM-DD で返す */
export function tokyoToday(): string {
  return new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10);
}

/** 次回復習日が今日以前か。日付が未設定の問題は対象にしない */
export function isDue(q: QuizQuestion, today: string): boolean {
  return q.nextReviewAt !== null && q.nextReviewAt.slice(0, 10) <= today;
}

/** 復習日が来ている問題を、重要度が高い順、次に期限が古い順で返す */
export function dueQuestions(questions: QuizQuestion[], today: string): QuizQuestion[] {
  return questions
    .filter((q) => isDue(q, today))
    .sort(
      (a, b) =>
        (IMPORTANCE_RANK[b.importance ?? ""] ?? 0) - (IMPORTANCE_RANK[a.importance ?? ""] ?? 0) ||
        (a.nextReviewAt ?? "").localeCompare(b.nextReviewAt ?? "")
    );
}
