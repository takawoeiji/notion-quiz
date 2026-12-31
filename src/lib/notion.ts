import { Client } from "@notionhq/client";
import type {
  QuizQuestion,
  Understanding,
  SchemaOptions,
  TextQuestion,
  TextResult,
} from "@/types";
import { TEXT_INTERVAL_DAYS } from "@/lib/text-review";

const notion = new Client({ auth: process.env.NOTION_TOKEN });

// Data source ID extracted from the Notion database URL
const DATA_SOURCE_ID = "2c13000f-a5b1-80e0-9cb1-000b19a2d403";

type AnyProp = Record<string, unknown>;

function extractRichText(prop: AnyProp | undefined): string {
  if (!prop) return "";
  const texts = prop["rich_text"] as Array<{ plain_text: string }> | undefined;
  if (Array.isArray(texts)) return texts.map((t) => t.plain_text).join("");
  return "";
}

function extractTitle(prop: AnyProp | undefined): string {
  if (!prop) return "";
  const texts = prop["title"] as Array<{ plain_text: string }> | undefined;
  if (Array.isArray(texts)) return texts.map((t) => t.plain_text).join("");
  return "";
}

function extractSelect(prop: AnyProp | undefined): string | null {
  if (!prop) return null;
  const sel = prop["select"] as { name: string } | null | undefined;
  return sel?.name ?? null;
}

function extractMultiSelect(prop: AnyProp | undefined): string[] {
  if (!prop) return [];
  const items = prop["multi_select"] as Array<{ name: string }> | undefined;
  if (Array.isArray(items)) return items.map((s) => s.name);
  return [];
}

function extractNumber(prop: AnyProp | undefined): number | null {
  if (!prop) return null;
  const n = prop["number"];
  return typeof n === "number" ? n : null;
}

function extractDate(prop: AnyProp | undefined): string | null {
  if (!prop) return null;
  const d = prop["date"] as { start?: string } | null | undefined;
  return d?.start ?? null;
}

/** 統合作業で「統合済み」にマークしたページの整理ステータス値 */
const MERGED_STATUS = "統合済み";

/**
 * 統合済みページを除外するフィルタ。
 * 整理ステータスが未設定のページ（まだ仕分けしていないもの）も本編に含める。
 */
const EXCLUDE_MERGED_FILTER = {
  or: [
    { property: "整理ステータス", select: { does_not_equal: MERGED_STATUS } },
    { property: "整理ステータス", select: { is_empty: true as const } },
  ],
};

export async function fetchQuestions(): Promise<QuizQuestion[]> {
  const allResults: AnyProp[] = [];
  let cursor: string | undefined;

  do {
    const response = await notion.dataSources.query({
      data_source_id: DATA_SOURCE_ID,
      filter: EXCLUDE_MERGED_FILTER,
      start_cursor: cursor,
      page_size: 100,
    });
    const results = response.results as AnyProp[];
    allResults.push(...results);
    cursor = response.has_more ? (response.next_cursor ?? undefined) : undefined;
  } while (cursor);

  return allResults
    .filter((page) => page["object"] === "page")
    .map((page) => {
      const props = (page["properties"] ?? {}) as Record<string, AnyProp>;
      return {
        id: page["id"] as string,
        url: page["url"] as string,
        title: extractTitle(props["質問タイトル"]),
        subject: extractSelect(props["科目"]) as QuizQuestion["subject"],
        importance: extractSelect(props["重要度"]) as QuizQuestion["importance"],
        understanding: extractSelect(props["理解度"]) as QuizQuestion["understanding"],
        tags: extractMultiSelect(props["論点タグ"]),
        questionContent: extractRichText(props["質問内容"]),
        answer: extractSelect(props["補足・正解"]) as QuizQuestion["answer"],
        answerSummary: extractRichText(props["解答要旨"]),
        relatedLaw: extractRichText(props["関連法令条文"]),
        reviewCount: extractNumber(props["復習回数"]) ?? 0,
        page: extractNumber(props["ページ"]),
        status: extractSelect(props["整理ステータス"]),
        reviewedAt: extractDate(props["復習日"]),
        nextReviewAt: extractDate(props["次回復習日"]),
      };
    })
    // Notion側のフィルタが効かなかった場合の保険（本編以外を確実に落とす）
    .filter((q) => q.status !== MERGED_STATUS);
}

/**
 * 理解度に応じた次回復習までの日数。
 * 苦手なものほど短い間隔で戻ってくる。
 */
const INTERVAL_DAYS: Record<string, number> = {
  要復習: 1,
  要暗記: 3,
  不安あり: 7,
  覚えた: 21,
  完全に理解: 60,
};

const DEFAULT_INTERVAL_DAYS = 7;

/** 復習回数を増やさない理解度（答えられなかったもの） */
const NO_COUNT_UP = new Set(["要復習"]);

/** Asia/Tokyo のカレンダー日付を YYYY-MM-DD で返す */
function tokyoDate(offsetDays = 0): string {
  const nowMs = Date.now() + offsetDays * 86_400_000;
  // UTC+9 に寄せてから日付部分だけを取り出す
  return new Date(nowMs + 9 * 3_600_000).toISOString().slice(0, 10);
}

export async function updateUnderstanding(
  pageId: string,
  understanding: Understanding,
  currentReviewCount: number
): Promise<{
  verified: boolean;
  savedUnderstanding: string | null;
  savedCount: number | null;
  savedReviewedAt: string | null;
  savedNextReviewAt: string | null;
}> {
  // 「要復習」＝答えられなかったものは回数を増やさない。
  // 回数だけ増えて理解が伴わない状態を防ぐため。
  const nextCount = NO_COUNT_UP.has(understanding)
    ? currentReviewCount
    : currentReviewCount + 1;

  const reviewedAt = tokyoDate(0);
  const nextReviewAt = tokyoDate(INTERVAL_DAYS[understanding] ?? DEFAULT_INTERVAL_DAYS);

  const result = await notion.pages.update({
    page_id: pageId,
    properties: {
      理解度: {
        select: { name: understanding },
      },
      復習回数: {
        number: nextCount,
      },
      復習日: {
        date: { start: reviewedAt },
      },
      次回復習日: {
        date: { start: nextReviewAt },
      },
    },
  });

  const props = (result as { properties?: Record<string, AnyProp> }).properties ?? {};
  const savedUnderstanding = extractSelect(props["理解度"]);
  const savedCount = extractNumber(props["復習回数"]);
  const savedReviewedAt = extractDate(props["復習日"]);
  const savedNextReviewAt = extractDate(props["次回復習日"]);

  const verified =
    savedUnderstanding === understanding &&
    savedCount === nextCount &&
    savedReviewedAt === reviewedAt &&
    savedNextReviewAt === nextReviewAt;

  return { verified, savedUnderstanding, savedCount, savedReviewedAt, savedNextReviewAt };
}

export async function fetchSchema(): Promise<SchemaOptions> {
  // 新しいNotion API（データソース方式）では、プロパティと選択肢の並び順は
  // データベースではなくデータソースに付いている
  const ds = await notion.dataSources.retrieve({ data_source_id: DATA_SOURCE_ID });
  const props = (ds as { properties?: Record<string, Record<string, unknown>> }).properties ?? {};

  const getSelectOptions = (propName: string): string[] => {
    const prop = props[propName];
    if (!prop || prop["type"] !== "select") return [];
    const options = (prop["select"] as { options?: Array<{ name: string }> })?.options ?? [];
    return options.map((o) => o.name);
  };

  return {
    subjects: getSelectOptions("科目"),
    understandings: getSelectOptions("理解度"),
  };
}

// ---- テキスト振り返りDB ----

const TEXT_DATA_SOURCE_ID = "4473000f-a5b1-8193-a0f9-000bff50cf5b";

export async function fetchTextQuestions(): Promise<TextQuestion[]> {
  const pages: AnyProp[] = [];
  let cursor: string | undefined;
  do {
    const response = await notion.dataSources.query({
      data_source_id: TEXT_DATA_SOURCE_ID,
      start_cursor: cursor,
      page_size: 100,
    });
    pages.push(...(response.results as AnyProp[]));
    cursor = response.has_more ? (response.next_cursor ?? undefined) : undefined;
  } while (cursor);

  return pages
    .filter((page) => page["object"] === "page")
    .map((page) => {
      const props = (page["properties"] ?? {}) as Record<string, AnyProp>;
      return {
        id: page["id"] as string,
        question: extractTitle(props["問題"]),
        answer: extractRichText(props["答え"]),
        subject: extractSelect(props["科目"]),
        page: extractNumber(props["ページ"]),
        order: extractNumber(props["並び順"]),
        heading: extractRichText(props["見出し"]),
        result: extractSelect(props["結果"]) as TextQuestion["result"],
        reviewCount: extractNumber(props["復習回数"]) ?? 0,
        nextReviewAt: extractDate(props["次回復習日"]),
      };
    })
    .filter((q) => q.question !== "");
}

export async function updateTextResult(
  pageId: string,
  result: TextResult,
  currentReviewCount: number
): Promise<Pick<TextQuestion, "result" | "reviewCount" | "nextReviewAt">> {
  const page = await notion.pages.update({
    page_id: pageId,
    properties: {
      結果: { select: { name: result } },
      復習回数: { number: currentReviewCount + 1 },
      復習日: { date: { start: tokyoDate(0) } },
      次回復習日: { date: { start: tokyoDate(TEXT_INTERVAL_DAYS[result]) } },
    },
  });
  // 画面には、Notionに実際に保存された値を返す
  const props = (page as { properties?: Record<string, AnyProp> }).properties ?? {};
  return {
    result: extractSelect(props["結果"]) as TextQuestion["result"],
    reviewCount: extractNumber(props["復習回数"]) ?? 0,
    nextReviewAt: extractDate(props["次回復習日"]),
  };
}
