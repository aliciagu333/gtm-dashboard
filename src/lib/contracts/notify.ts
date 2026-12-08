// Contract CT-W/notify-founder (D203; was CT-2): notifications to the founder only (D116 as
// amended by D118). BP-09 builds the real notifier over `notifications_outbox`
// (src/lib/notify/notify.ts): in-app, browser and optional email to the founder's own address.
// The type has no recipient field on purpose: nothing here can address a person in `people`.
// Read by BP-13, BP-15, BP-16, BP-17, BP-19, BP-23.

export type NotificationKind =
  | "reply_positive"
  | "meeting_request"
  | "meeting_booked"
  | "meeting_prep"
  | "health_pause"
  | "optout_confirm_failed"
  | "security"
  | "weekly"
  | "digest"
  | "other";

export interface FounderNotification {
  kind: NotificationKind;
  title: string;
  body?: string;
  /** An in-app path (starts with "/"), never an outside link. */
  link?: string;
  /** Safety alerts can never be turned off or delayed into a digest (BP-23, BP-29). */
  safety: boolean;
}

export interface StoredNotification extends FounderNotification {
  id: string;
  createdAt: string;
  readAt: string | null;
}

export interface FounderNotifier {
  notify(ws: string, n: FounderNotification): Promise<{ id: string }>;
  unread(ws: string): Promise<StoredNotification[]>;
  markRead(ws: string, id: string): Promise<void>;
}
