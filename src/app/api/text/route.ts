import { NextRequest, NextResponse } from "next/server";
import { fetchTextQuestions, updateTextResult } from "@/lib/notion";
import { TEXT_RESULTS } from "@/lib/text-review";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return NextResponse.json(await fetchTextQuestions());
  } catch (error) {
    console.error("Notion text fetch error:", error);
    // DBがインテグレーションに共有されていないと、Notionは404相当を返す
    const notShared = (error as { code?: string }).code === "object_not_found";
    return NextResponse.json(
      { error: notShared ? "not_shared" : "failed" },
      { status: notShared ? 404 : 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const { pageId, result, reviewCount } = await req.json();
    if (!pageId || !TEXT_RESULTS.includes(result)) {
      return NextResponse.json({ error: "Invalid fields" }, { status: 400 });
    }
    return NextResponse.json(await updateTextResult(pageId, result, reviewCount ?? 0));
  } catch (error) {
    console.error("Notion text update error:", error);
    return NextResponse.json({ error: "Failed to update" }, { status: 500 });
  }
}
