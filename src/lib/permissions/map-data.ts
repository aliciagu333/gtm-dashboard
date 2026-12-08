// GENERATED from docs/design/PERMISSIONS.md by scripts in BP-32 (D655): the one permissions map that the
// screen (canDo) and every device's merge (mergeOps) both read (CC-22, UI-50). The matrix and this file
// change together; tests/acceptance/bp-32-merge.test.ts fails if they drift.
import type { MapRow } from "./map";

export const PERMISSION_ROWS: readonly MapRow[] = [
  {
    "area": "Sending",
    "action": "Approve an account's whole sequence once (emails + LinkedIn) and every reply individually (D84)",
    "op": "sequence.approve",
    "cells": {
      "owner": "allow",
      "admin": "deny",
      "member": "deny",
      "viewer": "deny"
    },
    "alsoOps": [
      "reply.approve"
    ]
  },
  {
    "area": "Sending",
    "action": "Bulk approve gated accounts (7+ of 10, fresh trigger, required criteria met; held back: new segment, edited by others, compliance unknown in regulated) (D97/D98)",
    "op": "bulk.approve",
    "cells": {
      "owner": "allow",
      "admin": "deny",
      "member": "deny",
      "viewer": "deny"
    }
  },
  {
    "area": "Sending",
    "action": "Mark LinkedIn message sent (Send always pressed by the founder, D83)",
    "op": "linkedin.mark_sent",
    "cells": {
      "owner": "allow",
      "admin": "deny",
      "member": "deny",
      "viewer": "deny"
    }
  },
  {
    "area": "Sending",
    "action": "Turn on LinkedIn assisted send for own account (after risk notice) / run assisted paste",
    "op": "linkedin.assist",
    "cells": {
      "owner": "allow",
      "admin": "deny",
      "member": "deny",
      "viewer": "deny"
    }
  },
  {
    "area": "Sending",
    "action": "Manual-send fallback / Mark sent / answer \"Any replies?\"",
    "op": "send.mark_sent",
    "cells": {
      "owner": "allow",
      "admin": "deny",
      "member": "deny",
      "viewer": "deny"
    }
  },
  {
    "area": "Sending",
    "action": "Send a prepared account or reply to the Owner (\"Send to {Owner}\"), nudge once a day",
    "op": "proposal.send",
    "cells": {
      "owner": "deny",
      "admin": "allow",
      "member": "own",
      "viewer": "deny"
    },
    "alsoOps": [
      "proposal.nudge"
    ]
  },
  {
    "area": "Sending",
    "action": "Propose suggested reply for approval",
    "op": "reply.propose",
    "cells": {
      "owner": "allow",
      "admin": "allow",
      "member": "own",
      "viewer": "deny"
    }
  },
  {
    "area": "Sending",
    "action": "Undo an approval before the first send",
    "op": "approval.undo",
    "cells": {
      "owner": "allow",
      "admin": "deny",
      "member": "deny",
      "viewer": "deny"
    }
  },
  {
    "area": "Sending",
    "action": "Pause sending (workspace / mailbox)",
    "op": "send.pause",
    "cells": {
      "owner": "allow",
      "admin": "allow",
      "member": "deny",
      "viewer": "deny"
    }
  },
  {
    "area": "Sending",
    "action": "Resume after a health auto-pause (after checklist)",
    "op": "send.resume_health",
    "cells": {
      "owner": "allow",
      "admin": "deny",
      "member": "deny",
      "viewer": "deny"
    }
  },
  {
    "area": "Sending",
    "action": "Lower daily cap",
    "op": "cap.lower",
    "cells": {
      "owner": "allow",
      "admin": "allow",
      "member": "deny",
      "viewer": "deny"
    }
  },
  {
    "area": "Sending",
    "action": "Raise cap above the ramp schedule or above 30",
    "op": "cap.raise",
    "cells": {
      "owner": "deny",
      "admin": "deny",
      "member": "deny",
      "viewer": "deny"
    }
  },
  {
    "area": "Sending",
    "action": "Authorize own mailbox (read + send through the mail adapter, D109)",
    "op": "mailbox.authorize",
    "cells": {
      "owner": "allow",
      "admin": "deny",
      "member": "deny",
      "viewer": "deny"
    }
  },
  {
    "area": "Sending",
    "action": "Send mailbox connect link to the mailbox holder",
    "op": "mailbox.connect_link",
    "cells": {
      "owner": "allow",
      "admin": "allow",
      "member": "deny",
      "viewer": "deny"
    }
  },
  {
    "area": "Sending",
    "action": "Set up reply forwarding / run capture test",
    "op": "capture.setup",
    "cells": {
      "owner": "allow",
      "admin": "allow",
      "member": "deny",
      "viewer": "deny"
    }
  },
  {
    "area": "Drafts",
    "action": "Create / edit / regenerate draft",
    "op": "draft.edit",
    "cells": {
      "owner": "allow",
      "admin": "allow",
      "member": "own",
      "viewer": "deny"
    }
  },
  {
    "area": "Drafts",
    "action": "Reject with reason",
    "op": "draft.reject",
    "cells": {
      "owner": "allow",
      "admin": "allow",
      "member": "own",
      "viewer": "deny"
    }
  },
  {
    "area": "Drafts",
    "action": "\"Draft anyway\" at evidence None (the account still cannot enter review without a sourced Why them and Why now; founder-input cards count)",
    "op": "draft.anyway",
    "cells": {
      "owner": "allow",
      "admin": "allow",
      "member": "allow",
      "viewer": "deny"
    }
  },
  {
    "area": "Drafts",
    "action": "Acknowledge \"Unverified\" fact",
    "op": "fact.ack_unverified",
    "cells": {
      "owner": "allow",
      "admin": "delegable",
      "member": "deny",
      "viewer": "deny"
    },
    "delegation": "unverified_ack"
  },
  {
    "area": "Research",
    "action": "Run research / add accounts / bulk run (within cost cap)",
    "op": "research.run",
    "cells": {
      "owner": "allow",
      "admin": "allow",
      "member": "allow",
      "viewer": "deny"
    }
  },
  {
    "area": "Research",
    "action": "Edit segments; Keep/Kill segment",
    "op": "segment.edit",
    "cells": {
      "owner": "allow",
      "admin": "allow",
      "member": "deny",
      "viewer": "deny"
    }
  },
  {
    "area": "Research",
    "action": "Flag evidence \"wrong\"",
    "op": "evidence.flag",
    "cells": {
      "owner": "allow",
      "admin": "allow",
      "member": "allow",
      "viewer": "deny"
    }
  },
  {
    "area": "Research",
    "action": "Snooze / follow account",
    "op": "account.snooze",
    "cells": {
      "owner": "allow",
      "admin": "allow",
      "member": "allow",
      "viewer": "deny"
    }
  },
  {
    "area": "Research",
    "action": "Set a person's region (single or bulk)",
    "op": "person.region",
    "cells": {
      "owner": "allow",
      "admin": "allow",
      "member": "allow",
      "viewer": "deny"
    }
  },
  {
    "area": "Research",
    "action": "Assign account owner",
    "op": "account.assign_owner",
    "cells": {
      "owner": "allow",
      "admin": "allow",
      "member": "deny",
      "viewer": "deny"
    }
  },
  {
    "area": "Replies",
    "action": "Read reply bodies",
    "op": null,
    "cells": {
      "owner": "allow",
      "admin": "allow",
      "member": "own",
      "viewer": "deny"
    }
  },
  {
    "area": "Replies",
    "action": "Re-label reply intent",
    "op": "reply.relabel",
    "cells": {
      "owner": "allow",
      "admin": "allow",
      "member": "own",
      "viewer": "deny"
    }
  },
  {
    "area": "Replies",
    "action": "Mark \"They replied on LinkedIn\" / paste a reply",
    "op": "reply.paste",
    "cells": {
      "owner": "allow",
      "admin": "allow",
      "member": "own",
      "viewer": "deny"
    }
  },
  {
    "area": "Meetings",
    "action": "Mark meeting booked",
    "op": "meeting.book",
    "cells": {
      "owner": "allow",
      "admin": "allow",
      "member": "allow",
      "viewer": "deny"
    }
  },
  {
    "area": "Meetings",
    "action": "View meeting kit",
    "op": null,
    "cells": {
      "owner": "allow",
      "admin": "allow",
      "member": "allow",
      "viewer": "special"
    }
  },
  {
    "area": "Meetings",
    "action": "Confirm outcome / after-call",
    "op": "meeting.outcome",
    "cells": {
      "owner": "allow",
      "admin": "allow",
      "member": "own",
      "viewer": "deny"
    }
  },
  {
    "area": "Meetings",
    "action": "Write a coaching note in a meeting kit (shared with the first sales hire only; D655)",
    "op": "kit.coaching_note",
    "cells": {
      "owner": "allow",
      "admin": "deny",
      "member": "deny",
      "viewer": "deny"
    }
  },
  {
    "area": "Pipeline",
    "action": "View board (Meetings → Pipeline filter; stalled deals on Today)",
    "op": null,
    "cells": {
      "owner": "allow",
      "admin": "allow",
      "member": "allow",
      "viewer": "special"
    }
  },
  {
    "area": "Research",
    "action": "See account reasoning (hypothesis, Why rows, criteria)",
    "op": null,
    "cells": {
      "owner": "allow",
      "admin": "allow",
      "member": "allow",
      "viewer": "allow"
    }
  },
  {
    "area": "Pipeline",
    "action": "Move stage",
    "op": "account.update",
    "cells": {
      "owner": "allow",
      "admin": "allow",
      "member": "own",
      "viewer": "deny"
    }
  },
  {
    "area": "Pipeline",
    "action": "Reassign owner / hand-off",
    "op": "pipeline.reassign",
    "cells": {
      "owner": "allow",
      "admin": "allow",
      "member": "deny",
      "viewer": "deny"
    }
  },
  {
    "area": "Lessons",
    "action": "View Last week / Lessons tab / weekly email",
    "op": null,
    "cells": {
      "owner": "allow",
      "admin": "allow",
      "member": "allow",
      "viewer": "allow"
    }
  },
  {
    "area": "Lessons",
    "action": "Suggest a change to the Owner",
    "op": "lesson.suggest",
    "cells": {
      "owner": "deny",
      "admin": "allow",
      "member": "allow",
      "viewer": "deny"
    }
  },
  {
    "area": "Lessons",
    "action": "Keep / Undo learned rule",
    "op": "lesson.keep",
    "cells": {
      "owner": "allow",
      "admin": "delegable",
      "member": "deny",
      "viewer": "deny"
    },
    "delegation": "keep_undo"
  },
  {
    "area": "Lessons",
    "action": "Approve improvement proposal",
    "op": "improvement.approve",
    "cells": {
      "owner": "allow",
      "admin": "delegable",
      "member": "deny",
      "viewer": "deny"
    },
    "delegation": "proposals"
  },
  {
    "area": "AI view",
    "action": "See raw AI reasoning / recommendation buckets (bucket hiding is report-only; the Owner still sees and approves every reply)",
    "op": null,
    "cells": {
      "owner": "allow",
      "admin": "allow",
      "member": "allow",
      "viewer": "deny"
    }
  },
  {
    "area": "Review health",
    "action": "See own panel",
    "op": null,
    "cells": {
      "owner": "allow",
      "admin": "allow",
      "member": "allow",
      "viewer": "deny"
    }
  },
  {
    "area": "Review health",
    "action": "See team panel",
    "op": null,
    "cells": {
      "owner": "allow",
      "admin": "deny",
      "member": "deny",
      "viewer": "deny"
    }
  },
  {
    "area": "Settings",
    "action": "Workspace mode, regions, slip thresholds",
    "op": "settings.workspace",
    "cells": {
      "owner": "allow",
      "admin": "allow",
      "member": "deny",
      "viewer": "deny"
    }
  },
  {
    "area": "Settings",
    "action": "Own time budget, own notifications",
    "op": "settings.own",
    "cells": {
      "owner": "allow",
      "admin": "allow",
      "member": "allow",
      "viewer": "special"
    },
    "special": {
      "viewer": "allow"
    }
  },
  {
    "area": "Settings",
    "action": "Viewer redaction setting",
    "op": "workspace.redaction",
    "cells": {
      "owner": "allow",
      "admin": "deny",
      "member": "deny",
      "viewer": "deny"
    }
  },
  {
    "area": "Settings",
    "action": "Legal identity, setup tracker",
    "op": "settings.legal",
    "cells": {
      "owner": "allow",
      "admin": "allow",
      "member": "deny",
      "viewer": "deny"
    }
  },
  {
    "area": "Settings",
    "action": "Voice profiles",
    "op": "voice.edit",
    "cells": {
      "owner": "allow",
      "admin": "allow",
      "member": "special",
      "viewer": "deny"
    },
    "special": {
      "member": "own"
    }
  },
  {
    "area": "Settings",
    "action": "Do-not-contact list edit",
    "op": "suppression.add",
    "cells": {
      "owner": "allow",
      "admin": "allow",
      "member": "special",
      "viewer": "deny"
    },
    "special": {
      "member": "allow"
    }
  },
  {
    "area": "Settings",
    "action": "Remove a suppression entry",
    "op": "suppression.remove",
    "cells": {
      "owner": "deny",
      "admin": "deny",
      "member": "deny",
      "viewer": "deny"
    }
  },
  {
    "area": "Settings",
    "action": "Members & roles (except Owner seat)",
    "op": "member.role",
    "cells": {
      "owner": "allow",
      "admin": "allow",
      "member": "deny",
      "viewer": "deny"
    },
    "alsoOps": [
      "member.invite",
      "member.remove"
    ]
  },
  {
    "area": "Settings",
    "action": "Give or remove the compliance-reviewer flag (D117; a flag on an Admin or Member, not a role)",
    "op": "member.flag",
    "alsoOps": [
      "member.set_flag",
      "workspace.require_compliance"
    ],
    "cells": {
      "owner": "allow",
      "admin": "deny",
      "member": "deny",
      "viewer": "deny"
    }
  },
  {
    "area": "Drafts",
    "action": "Compliance review: \"Claims OK\" / \"Needs change\" (only with the compliance-reviewer flag; never approves sends)",
    "op": "compliance.review",
    "alsoOps": [
      "compliance.claims_ok",
      "compliance.needs_change"
    ],
    "cells": {
      "owner": "deny",
      "admin": "flag",
      "member": "flag",
      "viewer": "deny"
    },
    "flag": "compliance_reviewer"
  },
  {
    "area": "Settings",
    "action": "Remove or replace the Owner",
    "op": "owner.remove",
    "cells": {
      "owner": "deny",
      "admin": "deny",
      "member": "deny",
      "viewer": "deny"
    }
  },
  {
    "area": "Settings",
    "action": "Hand off the Owner seat to a named Admin (takes effect only when they accept; D655)",
    "op": "owner.handoff",
    "cells": {
      "owner": "allow",
      "admin": "deny",
      "member": "deny",
      "viewer": "deny"
    }
  },
  {
    "area": "Settings",
    "action": "Set Owner away dates (sequences pause while away; D655)",
    "op": "owner.away",
    "cells": {
      "owner": "allow",
      "admin": "deny",
      "member": "deny",
      "viewer": "deny"
    }
  },
  {
    "area": "Settings",
    "action": "Delegate Keep/Undo, proposals or Unverified acknowledgement to an Admin (never send approval; D655)",
    "op": "owner.delegate",
    "cells": {
      "owner": "allow",
      "admin": "deny",
      "member": "deny",
      "viewer": "deny"
    }
  },
  {
    "area": "Settings",
    "action": "Let a Viewer read full meeting kits (D655)",
    "op": "member.kits",
    "cells": {
      "owner": "allow",
      "admin": "deny",
      "member": "deny",
      "viewer": "deny"
    }
  },
  {
    "area": "Settings",
    "action": "Own email sharing level: Private / Subject only / Shared (D655)",
    "op": "member.sharing_level",
    "cells": {
      "owner": "allow",
      "admin": "allow",
      "member": "allow",
      "viewer": "deny"
    }
  },
  {
    "area": "Settings",
    "action": "Cost cap",
    "op": "cost.cap",
    "cells": {
      "owner": "allow",
      "admin": "allow",
      "member": "deny",
      "viewer": "deny"
    }
  },
  {
    "area": "Data",
    "action": "Export workspace",
    "op": "workspace.export",
    "cells": {
      "owner": "allow",
      "admin": "deny",
      "member": "deny",
      "viewer": "deny"
    }
  },
  {
    "area": "Data",
    "action": "Export audit log",
    "op": "audit.export",
    "cells": {
      "owner": "allow",
      "admin": "allow",
      "member": "deny",
      "viewer": "deny"
    }
  },
  {
    "area": "Data",
    "action": "Log a data-subject request / per-person export or delete / delete workspace",
    "op": "data.rights",
    "cells": {
      "owner": "allow",
      "admin": "special",
      "member": "deny",
      "viewer": "deny"
    },
    "special": {
      "admin": "deny"
    }
  },
  {
    "area": "Agency",
    "action": "Create client workspace (flagged agency-managed)",
    "op": "agency.create_client",
    "cells": {
      "owner": "allow",
      "admin": "special",
      "member": "deny",
      "viewer": "deny"
    },
    "special": {
      "admin": "allow"
    }
  },
  {
    "area": "Agency",
    "action": "Create / regenerate / revoke sign-off link",
    "op": "signoff.link",
    "cells": {
      "owner": "allow",
      "admin": "allow",
      "member": "deny",
      "viewer": "deny"
    }
  },
  {
    "area": "Agency",
    "action": "Hide reply categories from the Owner home report",
    "op": "agency.hide_categories",
    "cells": {
      "owner": "allow",
      "admin": "allow",
      "member": "deny",
      "viewer": "deny"
    }
  },
  {
    "area": "Agency",
    "action": "Switch workspace",
    "op": null,
    "cells": {
      "owner": "allow",
      "admin": "allow",
      "member": "allow",
      "viewer": "allow"
    }
  }
];
