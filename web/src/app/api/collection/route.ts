import { NextResponse } from "next/server";
import { getServerSession } from "@/lib/auth";
import { getDashboardData } from "@/lib/catalog";

export async function GET(request: Request) {
  const session = await getServerSession(request.headers);
  const data = await getDashboardData(session?.user?.id ?? null);
  return NextResponse.json(data);
}
