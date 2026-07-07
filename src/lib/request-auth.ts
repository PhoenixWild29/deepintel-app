import { timingSafeEqual } from "crypto";
import { NextResponse } from "next/server";

const UNAUTHORIZED = { error: "Unauthorized" };

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

export function requireCronSecret(req: { headers: Headers }): NextResponse | null {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    return NextResponse.json(UNAUTHORIZED, { status: 401 });
  }

  const expected = `Bearer ${secret}`;
  const actual = req.headers.get("authorization") ?? "";
  if (!safeEqual(actual, expected)) {
    return NextResponse.json(UNAUTHORIZED, { status: 401 });
  }

  return null;
}
