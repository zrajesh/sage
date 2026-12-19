/**
 * Starts the provider's consent screen for connecting an account. Connecting adds keys, so a sign-in
 * older than 15 minutes is sent to sign in again first (ADR-137).
 */
import { recentOwnerOrSignIn } from "@/server/modules/access/endpoints";
import { startConnectResponse } from "@/server/modules/integrations/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ provider: string }> };

export const GET = (request: Request, { params }: Context) =>
  route(async () => {
    const owner = await recentOwnerOrSignIn(request, "integrations");
    if (owner instanceof Response) return owner;
    return await startConnectResponse({
      request,
      userId: owner,
      provider: (await params).provider,
    });
  })(request);
