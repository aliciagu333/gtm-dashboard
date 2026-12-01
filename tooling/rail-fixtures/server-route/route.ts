// VIOLATION (D118): a server route handler in a static, no-server app.
export async function GET(): Promise<Response> {
  return new Response("this should not exist in a static export");
}
