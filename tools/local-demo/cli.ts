import { startLocalDemoServer } from "./http-server.ts";

const server = await startLocalDemoServer({
  port: 8788,
  logger: (entry) => process.stdout.write(`${JSON.stringify(entry)}\n`),
});
process.stdout.write(`${JSON.stringify({ event: "ready", origin: server.origin })}\n`);

let closing = false;
async function close() {
  if (closing) return;
  closing = true;
  await server.close();
  process.exit(0);
}
process.on("SIGINT", close);
process.on("SIGTERM", close);
