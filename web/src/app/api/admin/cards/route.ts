import { NextResponse } from "next/server";
import { getAdminCardsList, requireAdminSession } from "@/lib/admin";

export async function GET(request: Request) {
  const adminId = await requireAdminSession(request);
  if (!adminId) {
    return NextResponse.json(
      { error: "Accès réservé à l'administrateur." },
      { status: 403 }
    );
  }
  const cards = await getAdminCardsList();
  return NextResponse.json({ cards });
}
