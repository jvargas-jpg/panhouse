ALTER TABLE "proyectos" ADD COLUMN "subtitulo_estado" text CHECK ("subtitulo_estado" IN ('pending','none','custom'));
