# Google verification (BP-31)
> Purpose: everything needed to get the app through Google's OAuth verification so founders don't see the "unverified app" screen (F-S9-06, D642). Load: cold. Owner of the submission: Alicia (needs-alicia issue); the build keeps these materials current.

## Why it is needed
The app asks for `https://www.googleapis.com/auth/gmail.readonly`, a restricted scope, so Google must verify the app before more than 100 people can use it. Until approval the app runs in Google's test phase: only test users added by hand can sign in, and they see Google's "unverified app" screen. The in-app explainer for that screen stays until approval.

## Scopes and why each is needed
| Scope | Kind | Why the app needs it |
|---|---|---|
| `openid`, `email`, `profile`, `https://www.googleapis.com/auth/userinfo.email`, `https://www.googleapis.com/auth/userinfo.profile` | basic | Shows who is signed in and checks the company-domain rule (Google's `hd` value). Nothing is stored outside the founder's browser. |
| `https://www.googleapis.com/auth/drive.appdata` | non-sensitive | Saves encrypted backups of the founder's own workspace in the app's hidden Drive folder. The app cannot see any other Drive file. |
| `https://www.googleapis.com/auth/gmail.send` | sensitive | Sends only the emails the founder approves, one by one, from their own mailbox. Nothing is sent without that approval. |
| `https://www.googleapis.com/auth/gmail.readonly` | restricted | Reads replies to emails the app sent, so the founder sees them next to the account and opt-outs stop all further email at once. Reply text goes to Anthropic only from the founder's own browser with their own key. |
| `https://www.googleapis.com/auth/drive.file` | non-sensitive | Added only when shared workspaces ship (BP-32): opens the one shared folder the founder picks. Not requested before then. |

`node tooling/checks/verification.mjs <site address>` refuses any scope that is not in this table.

## Privacy policy and homepage (checked by the same command)
- The homepage links the privacy policy at `/privacy`.
- The privacy policy says: "Our use of information received from Google APIs will adhere to the Google API Services User Data Policy, including the Limited Use requirements." and that reply text goes to Anthropic only from the founder's own browser with their own key.
- The homepage and privacy page are on the site's own address, the same domain as the OAuth consent screen's authorized domain.

## Demo video script (about 3 minutes, unlisted YouTube link)
1. Open the site address in the browser bar so the address is visible. Show the homepage and the privacy link.
2. Click "Sign in with Google". Show the consent screen with the app name and the client ID in the address bar.
3. Show Settings → Sending → "Connect Gmail" and the second consent screen listing gmail.send and gmail.readonly.
4. gmail.send: open a drafted email, press Approve, show it arriving in a test inbox you own.
5. gmail.readonly: reply from that test inbox; show the reply appearing on the account page, and an "unsubscribe" reply stopping the sequence.
6. drive.appdata: open "Where your data lives", press "Back up now", show the backup status.
7. Close with the privacy page's Limited Use section.

## Test-user runbook (until approval)
- The test-user list has no API: it is edited by hand in Google Cloud console → APIs & Services → OAuth consent screen → Test users. The app cannot manage it.
- At most 100 test users. A person not on the list sees the app's plain message: the app is in Google's test phase for up to 100 test users, and whoever runs this copy of the app must add their account.
- Never write a test user's address in this repository. Examples use addresses like founder@example.com only.

## Pre-submission checklist
- [ ] `node tooling/checks/verification.mjs <production address>` prints "verification checklist: ok".
- [ ] OAuth consent screen: app name, support email, logo, homepage, privacy policy and authorized domain filled in.
- [ ] Every scope above entered with its justification text.
- [ ] Demo video uploaded (unlisted) and linked.
- [ ] Domain ownership verified in Google Search Console for the site address (free).

## Stop rule (R37)
Submitting is free. If Google's reply asks for a paid security assessment or a domain that must be bought, stop: do not start that step. Record the amount in a D# and open a `needs-alicia` issue saying what it costs and the alternative (stay in the 100-person test phase). Changes requested by Google are fixed and resubmitted. `nextStepForGoogleReply` in tooling/checks/verification.mjs encodes this rule.
