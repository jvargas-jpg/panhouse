CREATE TABLE "external_correction_contracts" (
	"contract_id" uuid PRIMARY KEY NOT NULL,
	"project_id" uuid NOT NULL,
	"request_key" uuid NOT NULL,
	"link_nonce" text NOT NULL,
	"snapshot" jsonb NOT NULL,
	"source" jsonb,
	"files" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"hr_confirmed_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "external_correction_contracts_request_key_unique" UNIQUE("request_key")
);
--> statement-breakpoint
ALTER TABLE "correcciones" ADD COLUMN "corregido_url" text;--> statement-breakpoint
ALTER TABLE "external_correction_contracts" ADD CONSTRAINT "external_correction_contracts_contract_id_contratos_correccion_id_fk" FOREIGN KEY ("contract_id") REFERENCES "public"."contratos_correccion"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "external_correction_contracts" ADD CONSTRAINT "external_correction_contracts_project_id_proyectos_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."proyectos"("id") ON DELETE cascade ON UPDATE no action;