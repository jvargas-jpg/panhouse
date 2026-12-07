ALTER TABLE "reuniones_extraccion" DROP CONSTRAINT "reuniones_extraccion_proyecto_numero_unique";--> statement-breakpoint
ALTER TABLE "reuniones_extraccion" ADD COLUMN "tipo" text DEFAULT 'capitulo' NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "reuniones_extraccion_estructura_unique" ON "reuniones_extraccion" USING btree ("proyecto_id") WHERE "reuniones_extraccion"."tipo"='estructura';--> statement-breakpoint
ALTER TABLE "reuniones_extraccion" ADD CONSTRAINT "reuniones_extraccion_proyecto_numero_unique" UNIQUE("proyecto_id","tipo","numero");