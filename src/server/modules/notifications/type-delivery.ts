/**
 * Server-only facts about each notification type: the short public title that push and email carry
 * instead of the in-app title, which can hold private content (NTF-5), and the default rule. Kept out
 * of the shared contracts so the browser does not load them. Public: NOTIFICATION_TYPE_DELIVERY.
 */
import type { NotificationRule, NotificationType } from "@/contracts/notifications";

type DeliveryInfo = { publicTitle: string; defaults: Omit<NotificationRule, "type"> };

export const NOTIFICATION_TYPE_DELIVERY: Record<NotificationType, DeliveryInfo> = {
  automation_paused: {
    publicTitle: "Sage paused an automation",
    defaults: {
      inApp: true,
      push: true,
      email: true,
      minPriority: "normal",
      cooldownMinutes: 1440,
      isMuted: false,
    },
  },
  research_done: {
    publicTitle: "Your Sage research is ready",
    defaults: {
      inApp: true,
      push: true,
      email: false,
      minPriority: "normal",
      cooldownMinutes: 1,
      isMuted: false,
    },
  },
  briefing_ready: {
    publicTitle: "Your Sage briefing is ready",
    defaults: {
      inApp: true,
      push: true,
      email: false,
      minPriority: "normal",
      cooldownMinutes: 60,
      isMuted: false,
    },
  },
  shopping_done: {
    publicTitle: "Your Sage shopping research has news",
    defaults: {
      inApp: true,
      push: true,
      email: false,
      minPriority: "normal",
      cooldownMinutes: 1,
      isMuted: false,
    },
  },
  price_drop: {
    publicTitle: "A price you watch dropped",
    defaults: {
      inApp: true,
      push: true,
      email: false,
      minPriority: "normal",
      cooldownMinutes: 1,
      isMuted: false,
    },
  },
  backup_failed: {
    publicTitle: "A Sage backup failed",
    defaults: {
      inApp: true,
      push: true,
      email: true,
      minPriority: "normal",
      cooldownMinutes: 1440,
      isMuted: false,
    },
  },
  backup_download_due: {
    publicTitle: "Time to download a Sage backup",
    defaults: {
      inApp: true,
      push: true,
      email: false,
      minPriority: "normal",
      cooldownMinutes: 1440,
      isMuted: false,
    },
  },
  test: {
    publicTitle: "Sage test notification",
    defaults: {
      inApp: true,
      push: true,
      email: true,
      minPriority: "low",
      cooldownMinutes: 1,
      isMuted: false,
    },
  },
};
