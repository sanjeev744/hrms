import { z } from "zod";
import { loginUser } from "@/lib/auth";
import { getClientIp, jsonError, jsonOk } from "@/lib/api";

const schema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      return jsonError("Invalid email or password.", 400, parsed.error.flatten());
    }

    const result = await loginUser(
      parsed.data.email.trim().toLowerCase(),
      parsed.data.password,
      getClientIp(request)
    );

    if (!result.ok) return jsonError(result.error, 401);
    return jsonOk(result.user);
  } catch (error) {
    console.error(error);
    return jsonError("Login failed", 500);
  }
}
