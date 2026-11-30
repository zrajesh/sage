/** Web Push sender contract. The payload is a short title and an in-app path only (NTF-5). */
export type PushTarget = { endpoint: string; p256dh: string; auth: string };
export type PushMessage = { title: string; url: string };

export type PushResult = "sent" | "gone";

export type PushProvider = {
  readonly id: string;
  /** "gone" when the browser dropped the subscription (HTTP 404 or 410); the caller removes it. */
  send(target: PushTarget, message: PushMessage): Promise<PushResult>;
};
