/** Email sender contract. */
export type OutgoingEmail = { to: string; subject: string; text: string };

export type EmailProvider = {
  readonly id: string;
  send(email: OutgoingEmail): Promise<{ messageId: string }>;
};
