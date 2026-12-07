CREATE TABLE creative_workflows (
 request_id uuid PRIMARY KEY REFERENCES creative_meeting_forms(request_id) ON DELETE CASCADE,
 data jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE creative_workflow_files (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), request_id uuid NOT NULL REFERENCES creative_workflows(request_id) ON DELETE CASCADE,
 uploaded_by_id uuid NOT NULL REFERENCES usuarios(id), upload_key uuid NOT NULL, kind text NOT NULL CHECK(kind IN ('brief','signed_brief','cover')),
 proposal_id uuid REFERENCES ficha_diseno_propuestas(id) ON DELETE CASCADE,
 name text NOT NULL, mime_type text NOT NULL, size integer NOT NULL CHECK(size>0 AND size<=20971520), content bytea NOT NULL,
 drive_url text, created_at timestamptz NOT NULL DEFAULT now(),
 CONSTRAINT creative_workflow_file_size CHECK(octet_length(content)=size), CONSTRAINT creative_workflow_upload_unique UNIQUE(request_id,upload_key)
);
--> statement-breakpoint
CREATE INDEX creative_workflow_file_request_idx ON creative_workflow_files(request_id);
--> statement-breakpoint
INSERT INTO creative_workflows(request_id,data)
SELECT request_id,jsonb_build_object('meetingAt',data->>'meetingAt','changes','[]'::jsonb,'briefs','[]'::jsonb) FROM creative_meeting_forms;
