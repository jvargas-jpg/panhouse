CREATE TABLE "creative_meeting_forms" (
 "request_id" uuid PRIMARY KEY REFERENCES "solicitudes_area"("id") ON DELETE CASCADE,
 "project_id" uuid NOT NULL REFERENCES "proyectos"("id") ON DELETE CASCADE,
 "data" jsonb NOT NULL,
 "created_at" timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX "creative_meeting_forms_project_idx" ON "creative_meeting_forms"("project_id");
--> statement-breakpoint
CREATE TABLE "creative_meeting_files" (
 "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 "request_id" uuid NOT NULL REFERENCES "creative_meeting_forms"("request_id") ON DELETE CASCADE,
 "uploaded_by_id" uuid NOT NULL REFERENCES "usuarios"("id"),
 "kind" text NOT NULL CHECK ("kind" IN ('reference','brand_manual')),
 "name" text NOT NULL, "mime_type" text NOT NULL, "size" integer NOT NULL,
 "content" bytea NOT NULL, "upload_key" uuid NOT NULL,
 "created_at" timestamptz NOT NULL DEFAULT now(),
 CONSTRAINT "creative_meeting_files_size_check" CHECK ("size">0 AND "size"<=20971520 AND octet_length("content")="size"),
 CONSTRAINT "creative_meeting_files_upload_unique" UNIQUE("request_id","upload_key")
);
--> statement-breakpoint
CREATE INDEX "creative_meeting_files_request_idx" ON "creative_meeting_files"("request_id");
