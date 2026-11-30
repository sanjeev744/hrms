import { logoutUser } from "@/lib/auth";
import { jsonOk, jsonError } from "@/lib/api";

export async function POST() {
  try {
    await logoutUser();
    return jsonOk({ loggedOut: true });
  } catch (error) {
    console.error(error);
    return jsonError("Logout failed", 500);
  }
}
