// VIOLATION (D118, CC-22, SEC-50): a server action in a static, no-server app.
"use server";

export async function approveSequence(_id: string): Promise<void> {
  // A static export must have no server actions or routes at all.
}
