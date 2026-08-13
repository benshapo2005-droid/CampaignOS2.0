import { once } from "node:events";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";

import { createV1SimulationRouteHandlers } from "../../src/application/simulation-http-handler.ts";
import { createLocalDemoComposition } from "./composition.ts";

export type DemoRequestLog = {
  requestId: string;
  method: string;
  path: string;
  status: number;
  errorCode?: string;
};
export type DemoLogger = (entry: DemoRequestLog) => void;
export type LocalDemoServerOptions = { port?: number; logger?: DemoLogger };
export type LocalDemoServer = {
  host: "127.0.0.1";
  port: number;
  origin: string;
  campaignId: string;
  close(): Promise<void>;
};

const HOST = "127.0.0.1" as const;
const DEFAULT_PORT = 8788;
const MAX_BODY_BYTES = 1024 * 1024;

class RequestBodyTooLargeError extends Error {}

export async function startLocalDemoServer(
  options: LocalDemoServerOptions = {},
): Promise<LocalDemoServer> {
  const { actor, service, campaignId } = await createLocalDemoComposition();
  let origin = "";
  const server = createServer((request, response) => {
    void handleRequest(request, response, origin, options.logger, actor, service);
  });

  server.listen(options.port ?? DEFAULT_PORT, HOST);
  await once(server, "listening");

  const address = server.address();
  if (address === null || typeof address === "string") {
    await closeServer(server);
    throw new Error("Local demo server did not bind a TCP port");
  }
  origin = `http://${HOST}:${address.port}`;

  let closePromise: Promise<void> | undefined;
  return {
    host: HOST,
    port: address.port,
    origin,
    campaignId,
    close() {
      closePromise ??= closeServer(server);
      return closePromise;
    },
  };
}

async function handleRequest(
  source: IncomingMessage,
  target: ServerResponse,
  origin: string,
  logger: DemoLogger | undefined,
  actor: Awaited<ReturnType<typeof createLocalDemoComposition>>["actor"],
  service: Awaited<ReturnType<typeof createLocalDemoComposition>>["service"],
) {
  const requestId = crypto.randomUUID();
  const method = source.method ?? "GET";
  const url = new URL(source.url ?? "/", origin);
  let response: Response;

  try {
    if (url.pathname === "/healthz") {
      response = method === "GET"
        ? Response.json({ status: "ok", mode: "local_demo" })
        : errorResponse(requestId, 405, "METHOD_NOT_ALLOWED", "Method not allowed", { allow: "GET" });
    } else if (url.pathname === "/api/v1/simulation") {
      if (method === "GET" || method === "POST") {
        const request = await toWebRequest(source, url, method);
        const handlers = createV1SimulationRouteHandlers(service, () => actor, () => requestId);
        response = await handlers[method](request);
      } else {
        response = errorResponse(
          requestId,
          405,
          "METHOD_NOT_ALLOWED",
          "Method not allowed",
          { allow: "GET, POST" },
        );
      }
    } else {
      response = errorResponse(requestId, 404, "NOT_FOUND", "Route not found");
    }
  } catch (error) {
    response = error instanceof RequestBodyTooLargeError
      ? errorResponse(requestId, 413, "PAYLOAD_TOO_LARGE", "Request body exceeds 1 MiB")
      : errorResponse(requestId, 500, "INTERNAL_ERROR", "Internal server error");
  }

  const errorCode = await responseErrorCode(response);
  await writeWebResponse(target, response);
  try {
    logger?.({ requestId, method, path: url.pathname, status: response.status, ...errorCode });
  } catch {
    // Logging must not affect the demo server response lifecycle.
  }
}

async function toWebRequest(source: IncomingMessage, url: URL, method: string) {
  const headers = new Headers();
  for (const [name, value] of Object.entries(source.headers)) {
    if (Array.isArray(value)) {
      for (const item of value) headers.append(name, item);
    } else if (value !== undefined) {
      headers.set(name, value);
    }
  }

  const body = method === "GET" || method === "HEAD" ? undefined : await readBody(source);
  return new Request(url, { method, headers, body });
}

async function readBody(source: IncomingMessage) {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of source) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.byteLength;
    if (size > MAX_BODY_BYTES) {
      throw new RequestBodyTooLargeError();
    }
    chunks.push(buffer);
  }
  return Buffer.concat(chunks);
}

function errorResponse(
  requestId: string,
  status: number,
  code: string,
  message: string,
  headers?: HeadersInit,
) {
  return Response.json({
    apiVersion: "1",
    requestId,
    error: { code, message },
  }, { status, headers });
}

async function responseErrorCode(response: Response) {
  if (response.status < 400) return {};
  try {
    const body = await response.clone().json() as { error?: { code?: unknown } };
    return typeof body.error?.code === "string" ? { errorCode: body.error.code } : {};
  } catch {
    return {};
  }
}

async function writeWebResponse(target: ServerResponse, response: Response) {
  target.statusCode = response.status;
  response.headers.forEach((value, name) => target.setHeader(name, value));
  target.end(Buffer.from(await response.arrayBuffer()));
}

function closeServer(server: ReturnType<typeof createServer>) {
  return new Promise<void>((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  });
}
