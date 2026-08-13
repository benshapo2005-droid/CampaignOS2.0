import type { AuthenticatedActor } from "../../../../src/adapters/authentication.ts";
import { authenticateCloudflareAccess } from "../../../../src/adapters/cloudflare-access-authentication.ts";
import { R2FileStorageAdapter } from "../../../../src/adapters/file-storage.ts";
import { D1PersistenceAdapter } from "../../../../src/adapters/persistence.ts";
import { FileApplicationService } from "../../../../src/application/file-service.ts";
import {
  API_VERSION,
  v1ErrorResponse,
  v1SuccessResponse,
} from "../../../../src/application/http-v1.ts";
import { issue, StructuredValidationError } from "../../../../src/schemas/validation.ts";

export const dynamic = "force-dynamic";

type FileService = Pick<FileApplicationService, "list" | "upload" | "download" | "delete">;
type Authenticator = (request: Request) => AuthenticatedActor | Promise<AuthenticatedActor>;

export function createV1FileRouteHandlers(
  service: FileService,
  authenticate: Authenticator = authenticateCloudflareAccess,
  requestIdFactory: () => string = () => crypto.randomUUID(),
) {
  return {
    async GET(request: Request) {
      const requestId = requestIdFactory();
      try {
        const actor = await authenticate(request);
        const url = new URL(request.url);
        const campaignId = required(url.searchParams.get("campaignId"), "campaignId");
        const fileId = url.searchParams.get("fileId")?.trim();
        if (!fileId) return v1SuccessResponse(requestId, { files: await service.list(actor, campaignId) });
        const file = await service.download(actor, campaignId, fileId);
        return new Response(file.bytes, {
          headers: {
            "content-type": file.metadata.contentType,
            "content-length": String(file.metadata.sizeBytes),
            "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(file.metadata.filename)}`,
            "cache-control": "private, no-store",
            "x-simulation-api-version": API_VERSION,
            "x-request-id": requestId,
          },
        });
      } catch (error) {
        return v1ErrorResponse(requestId, error);
      }
    },

    async POST(request: Request) {
      const requestId = requestIdFactory();
      try {
        const actor = await authenticate(request);
        const form = await request.formData();
        const campaignId = required(form.get("campaignId"), "campaignId");
        const upload = form.get("file");
        if (!(upload instanceof File)) {
          throw new StructuredValidationError([issue("file", "invalid_type", "file is required")]);
        }
        const file = await service.upload(actor, {
          campaignId,
          filename: upload.name,
          contentType: upload.type || "application/octet-stream",
          bytes: await upload.arrayBuffer(),
        });
        return v1SuccessResponse(requestId, { file }, 201);
      } catch (error) {
        return v1ErrorResponse(requestId, error);
      }
    },

    async DELETE(request: Request) {
      const requestId = requestIdFactory();
      try {
        const actor = await authenticate(request);
        const input = await request.json() as Record<string, unknown>;
        const campaignId = required(input.campaignId, "campaignId");
        const fileId = required(input.fileId, "fileId");
        await service.delete(actor, campaignId, fileId);
        return v1SuccessResponse(requestId, { deleted: true });
      } catch (error) {
        return v1ErrorResponse(requestId, error);
      }
    },
  };
}

const handlers = createV1FileRouteHandlers(
  new FileApplicationService({
    persistence: new D1PersistenceAdapter(),
    fileStorage: new R2FileStorageAdapter(),
  }),
);

export const GET = handlers.GET;
export const POST = handlers.POST;
export const DELETE = handlers.DELETE;

function required(value: unknown, path: string) {
  if (typeof value === "string" && value.trim()) return value.trim();
  throw new StructuredValidationError([issue(path, "invalid_string", `${path} must be a non-empty string`)]);
}
