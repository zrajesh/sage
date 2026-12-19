/**
 * Notification delivery workflow (NTF-1, NTF-2, NTF-5; ADR-047). Responsibility: wake a queued push
 * or email delivery at its time (after quiet hours when held) and send it once through the
 * configured providers. Input is the delivery id only.
 * Public: deliverNotificationWork.
 */
import * as z from "zod/mini";
import { deliverNotification } from "@/server/modules/notifications/service";
import { PermanentWorkflowError, type WorkflowHandler } from "@/server/modules/workflows/service";
import { getConfig } from "@/server/platform/config/config";
import { getDb } from "@/server/platform/db/client";
import { withOwner } from "@/server/platform/db/with-owner";
import { createProviders } from "@/server/platform/providers";

const inputSchema = z.object({ deliveryId: z.uuid() });

export const deliverNotificationWork: WorkflowHandler = async ({ userId, input }) => {
  const { success, data } = inputSchema.safeParse(input);
  if (!success) {
    throw new PermanentWorkflowError("invalid_input");
  }
  const config = getConfig();
  const { email, push } = createProviders(config);
  const providers = { email, push, appUrl: config.appUrl };
  await withOwner(getDb(), userId, (tx) =>
    deliverNotification(tx, { deliveryId: data.deliveryId, providers }),
  );
};
