import { NextRequest, NextResponse } from "next/server";

/**
 * Basic認証（Next.js 16 では middleware ではなく proxy 規約を使う）。
 *
 * 本番URLは誰でも開ける状態にあり、/api/update は認証なしでNotionのプロパティを
 * 書き換えられてしまうため、アプリ全体に1枚かぶせている。
 *
 * 必要な環境変数（Vercel → Settings → Environment Variables）:
 *   BASIC_AUTH_USER     ログインID
 *   BASIC_AUTH_PASSWORD ログインパスワード
 *
 * どちらか一方でも未設定なら認証をかけない（ローカル開発をそのまま動かすため）。
 */

const REALM = "notion-quiz";

/** 文字列比較の所要時間から正解を推測されないようにする */
function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function unauthorized(): NextResponse {
  return new NextResponse("認証が必要です", {
    status: 401,
    headers: {
      "WWW-Authenticate": `Basic realm="${REALM}", charset="UTF-8"`,
    },
  });
}

export function proxy(req: NextRequest) {
  const user = process.env.BASIC_AUTH_USER;
  const password = process.env.BASIC_AUTH_PASSWORD;

  // 未設定なら素通し（ローカルでの `npm run dev` を妨げない）
  if (!user || !password) return NextResponse.next();

  const header = req.headers.get("authorization");
  if (!header?.startsWith("Basic ")) return unauthorized();

  let decoded: string;
  try {
    decoded = atob(header.slice("Basic ".length).trim());
  } catch {
    return unauthorized();
  }

  // パスワードに ":" が含まれていてもよいよう、最初の1つだけで分割する
  const sep = decoded.indexOf(":");
  if (sep < 0) return unauthorized();

  const givenUser = decoded.slice(0, sep);
  const givenPassword = decoded.slice(sep + 1);

  // 早期リターンで「IDだけ合っている」ことが分からないよう両方評価する
  const okUser = safeEqual(givenUser, user);
  const okPassword = safeEqual(givenPassword, password);
  if (!okUser || !okPassword) return unauthorized();

  return NextResponse.next();
}

export const config = {
  // faviconと静的アセットは認証の対象外にする（401画面が崩れるのを避けるため）
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
