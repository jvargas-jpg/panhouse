CREATE TABLE "editorial_assets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"slot" text NOT NULL,
	"chapter_number" integer,
	"version" integer NOT NULL,
	"name" text NOT NULL,
	"mime_type" text NOT NULL,
	"drive_file_id" text NOT NULL,
	"request_key" uuid NOT NULL,
	"uploaded_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "editorial_assets_request_unique" UNIQUE("project_id","request_key")
);
--> statement-breakpoint
ALTER TABLE "editorial_assets" ADD CONSTRAINT "editorial_assets_project_id_proyectos_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."proyectos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "editorial_assets" ADD CONSTRAINT "editorial_assets_uploaded_by_usuarios_id_fk" FOREIGN KEY ("uploaded_by") REFERENCES "public"."usuarios"("id") ON DELETE no action ON UPDATE no action;