/** Permanently deletes the account and everything in it, then signs this browser out. */
import { deleteAccountResponse } from "@/server/modules/access/data-endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

export const POST = route((request) => deleteAccountResponse(request));
