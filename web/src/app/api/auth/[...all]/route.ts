import { toNextJsHandler } from "better-auth/next-js";
import { ensureSchemaInitialized } from "@/db/bootstrap";
import { auth } from "@/lib/auth";

const handler = toNextJsHandler(auth);

export async function GET(request: Request) {
  await ensureSchemaInitialized();
  return handler.GET(request);
}

export async function POST(request: Request) {
  await ensureSchemaInitialized();
  return handler.POST(request);
}
