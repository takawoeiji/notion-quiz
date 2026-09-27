export type Subject = string;

export type Importance = "高" | "中" | "低";

export type Understanding = string;

export type Answer = "〇" | "✕" | "A" | "B" | "C" | "D" | "E";

export interface QuizQuestion {
  id: string;
  url: string;
  title: string;
  subject: Subject | null;
  importance: Importance | null;
  understanding: Understanding | null;
  tags: string[];
  questionContent: string;
  answer: Answer | null;
  answerSummary: string;
  relatedLaw: string;
  reviewCount: number;
  page: number | null;
  /** 整理ステータス。統合済みのページは取得時に除外される */
  status: string | null;
  /** 最後に理解度を記録した日（YYYY-MM-DD） */
  reviewedAt: string | null;
  /** 次に復習すべき日（YYYY-MM-DD）。理解度から自動算出 */
  nextReviewAt: string | null;
}

/** 出題順の並べ方 */
export type SortMode = "default" | "priority";

export interface Filters {
  subject: string;
  importance: Importance | "全て";
  understanding: string;
}

/** 理解度を記録したあとにNotionへ実際に保存された値 */
export interface UpdateResult {
  verified: boolean;
  error?: string;
  reviewCount?: number;
  reviewedAt?: string | null;
  nextReviewAt?: string | null;
}

export interface SchemaOptions {
  subjects: string[];
  understandings: string[];
}
