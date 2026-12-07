# Allow this app in your Google Workspace (for admins)
> Purpose: the 2-minute guide shown when a company's Google Workspace blocks the app (F-S8-11, D640). Load: cold.

If someone at your company sees "Your Google Workspace admin hasn't trusted this app yet", an admin can allow it:

1. Sign in to the Google Admin console at https://admin.google.com with an admin account.
2. Go to Security → Access and data control → API controls → App access control → Manage Third-Party App Access.
3. Click "Add app" → "OAuth App Name Or Client ID", and paste the app's client ID (shown on the app's sign-in screen under "For admins").
4. Pick the app, choose who it applies to (everyone, or one team), and set access to "Trusted".
5. Save. The change can take a few minutes; then the person signs in again.

What the app can reach: the signed-in person's name and email, a hidden Drive folder for its own backups, and Gmail send and read for that person's outreach. It has no server, so nothing goes to the app's makers.

To make sure only your company's accounts use a workspace, the workspace Owner can also turn on Settings → Sign-in → "Only allow accounts from {your domain}". That check runs in the browser; the app access control above is the real lock.
