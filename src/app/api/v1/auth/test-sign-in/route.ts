/** Test-only sign-in. Answers 404 unless ENABLE_TEST_SIGN_IN is on outside production. */
import { testSignInResponse } from "@/server/modules/access/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

export const POST = route((request) => testSignInResponse(request));
