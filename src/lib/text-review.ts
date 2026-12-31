import type { TextQuestion, TextResult } from "@/types";

/** 結果ごとの、次に出すまでの日数 */
export const TEXT_INTERVAL_DAYS: Record<TextResult, number> = {
  言えなかった: 3,
  言えた: 21,
};

export const TEXT_RESULTS: TextResult[] = ["言えなかった", "言えた"];

/** まだ解いていないか、復習日が来ている問題か */
export function isTextDue(q: TextQuestion, today: string): boolean {
  return q.nextReviewAt === null || q.nextReviewAt.slice(0, 10) <= today;
}

/** 今日解く問題を、新しい問題（科目・ページ順）→復習（期限が古い順）で返す */
export function dueTextQuestions(questions: TextQuestion[], today: string): TextQuestion[] {
  const byPage = (a: TextQuestion, b: TextQuestion) =>
    (a.subject ?? "").localeCompare(b.subject ?? "", "ja") ||
    (a.page ?? 0) - (b.page ?? 0) ||
    (a.order ?? 0) - (b.order ?? 0);
  // 空文字は日付より前に並ぶので、未回答の問題が先になる
  return questions
    .filter((q) => isTextDue(q, today))
    .sort((a, b) => (a.nextReviewAt ?? "").localeCompare(b.nextReviewAt ?? "") || byPage(a, b));
}
