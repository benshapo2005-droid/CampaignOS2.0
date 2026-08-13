import { requireActor } from "../../../src/adapters/authentication.ts";
import { R2FileStorageAdapter } from "../../../src/adapters/file-storage.ts";
import { D1PersistenceAdapter } from "../../../src/adapters/persistence.ts";
import { applicationErrorResponse } from "../../../src/application/http.ts";
import { FileApplicationService } from "../../../src/application/file-service.ts";

export const dynamic = "force-dynamic";

type FileService = Pick<FileApplicationService, "list" | "upload" | "download" | "delete">;

export function createFileRouteHandlers(service: FileService) {
  return {
    async GET(request: Request) {
      try {
        const actor = requireActor(request);
        const url = new URL(request.url);
        const campaignId = required(url.searchParams.get("campaignId"), "campaignId");
        const fileId = url.searchParams.get("fileId");
        if (!fileId) return Response.json({ files: await service.list(actor, campaignId) });
        const file = await service.download(actor, campaignId, fileId);
        return new Response(file.bytes, {
          headers: {
            "content-type": file.metadata.contentType,
            "content-length": String(file.metadata.sizeBytes),
            "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(file.metadata.filename)}`,
            "cache-control": "private, no-store",
          },
        });
      } catch (error) {
        return applicationErrorResponse(error);
      }
    },

    async POST(request: Request) {
      try {
        const actor = requireActor(request);
        const form = await request.formData();
        const campaignId = required(form.get("campaignId"), "campaignId");
        const upload = form.get("file");
        if (!(upload instanceof File)) throw new Error("file is required");
        const file = await service.upload(actor, {
          campaignId,
          filename: upload.name,
          contentType: upload.type || "application/octet-stream",
          bytes: await upload.arrayBuffer(),
        });
        return Response.json({ file }, { status: 201 });
      } catch (error) {
        return applicationErrorResponse(error);
      }
    },

    async DELETE(request: Request) {
      try {
        const actor = requireActor(request);
        const input = await request.json() as Record<string, unknown>;
        const campaignId = required(input.campaignId, "campaignId");
        const fileId = required(input.fileId, "fileId");
        await service.delete(actor, campaignId, fileId);
        return new Response(null, { status: 204 });
      } catch (error) {
        return applicationErrorResponse(error);
      }
    },
  };
}

const handlers = createFileRouteHandlers(
  new FileApplicationService({
    persistence: new D1PersistenceAdapter(),
    fileStorage: new R2FileStorageAdapter(),
  }),
);

export const GET = handlers.GET;
export const POST = handlers.POST;
export const DELETE = handlers.DELETE;

function required(value: unknown, field: string) {
  if (typeof value !== "string" || !value.trim()) throw new Error(`${field} is required`);
  return value.trim();
}
