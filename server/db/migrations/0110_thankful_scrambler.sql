CREATE TABLE "planning_policies" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"service_code" text NOT NULL,
	"variant" text DEFAULT '' NOT NULL,
	"activity_code" text NOT NULL,
	"version" integer NOT NULL,
	"rule" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	CONSTRAINT "planning_policies_version_unique" UNIQUE("service_code","variant","activity_code","version")
);
--> statement-breakpoint
CREATE TABLE "planning_time_segments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"activity_key" text NOT NULL,
	"work_item_id" uuid,
	"rule" jsonb NOT NULL,
	"process_id" text NOT NULL,
	"label" text NOT NULL,
	"started_at" text,
	"completed_at" text,
	"precision" text NOT NULL,
	"actor_id" uuid,
	"origin" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "planning_time_segments_instance_unique" UNIQUE("project_id","activity_key")
);
--> statement-breakpoint
ALTER TABLE "planning_time_segments" ADD CONSTRAINT "planning_time_segments_project_id_proyectos_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."proyectos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "planning_time_segments" ADD CONSTRAINT "planning_time_segments_work_item_id_work_items_id_fk" FOREIGN KEY ("work_item_id") REFERENCES "public"."work_items"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "planning_time_segments_project_idx" ON "planning_time_segments" USING btree ("project_id");