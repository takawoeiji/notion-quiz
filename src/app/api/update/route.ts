import { NextRequest, NextResponse } from "next/server";
import { updateUnderstanding } from "@/lib/notion";
import type { Understanding } from "@/types";

export async function POST(req: NextRequest) {
  try {
    const { pageId, understanding, reviewCount } = await req.json();
    if (!pageId || !understanding) {
      return NextResponse.json({ error: "Missing fields" }, { status: 400 });
    }
    const result = await updateUnderstanding(
      pageId,
      understanding as Understanding,
      reviewCount ?? 0
    );
    return NextResponse.json({
      ok: true,
      ...result,
      // 画面側が保持している値を、Notionに実際に保存された値へ揃えるために返す
      reviewCount: result.savedCount,
      reviewedAt: result.savedReviewedAt,
      nextReviewAt: result.savedNextReviewAt,
    });
  } catch (error) {
    console.error("Notion update error:", error);
    return NextResponse.json(
      { error: "Failed to update" },
      { status: 500 }
    );
  }
}
