-- Custom SQL migration file, put your code below! --
-- PostgreSQL delivers NOTIFY only after commit, including writes from workers.
-- Payloads contain routing IDs only; clients always re-read authorized HTTP DTOs.
CREATE FUNCTION panhouse_author_portal_changed() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE row_data jsonb; payload jsonb;
BEGIN
  IF TG_OP = 'UPDATE' AND to_jsonb(OLD) IS NOT DISTINCT FROM to_jsonb(NEW) THEN RETURN NEW; END IF;
  FOR row_data IN
    SELECT to_jsonb(OLD) WHERE TG_OP IN ('UPDATE','DELETE')
    UNION
    SELECT to_jsonb(NEW) WHERE TG_OP IN ('INSERT','UPDATE')
  LOOP
    IF TG_TABLE_NAME = 'notificaciones' AND row_data->>'rol_destino' <> 'autor' THEN CONTINUE; END IF;
    payload := jsonb_strip_nulls(jsonb_build_object(
      'projectId', row_data->>TG_ARGV[0],
      'userId', CASE WHEN TG_NARGS > 1 THEN row_data->>TG_ARGV[1] END,
      'authorId', CASE WHEN TG_NARGS > 2 THEN row_data->>TG_ARGV[2] END
    ));
    IF payload <> '{}'::jsonb THEN PERFORM pg_notify('panhouse_author_portal',payload::text); END IF;
  END LOOP;
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER portal_changed AFTER INSERT OR UPDATE OR DELETE ON preparaciones_proyecto FOR EACH ROW EXECUTE FUNCTION panhouse_author_portal_changed('proyecto_id');
--> statement-breakpoint
CREATE TRIGGER portal_changed AFTER INSERT OR UPDATE OR DELETE ON notificaciones FOR EACH ROW EXECUTE FUNCTION panhouse_author_portal_changed('proyecto_id','usuario_destino_id');
--> statement-breakpoint
CREATE TRIGGER portal_changed AFTER INSERT OR UPDATE OR DELETE ON approval_requests FOR EACH ROW EXECUTE FUNCTION panhouse_author_portal_changed('project_id');
--> statement-breakpoint
CREATE TRIGGER portal_changed AFTER INSERT OR UPDATE OR DELETE ON author_documents FOR EACH ROW EXECUTE FUNCTION panhouse_author_portal_changed('project_id');
--> statement-breakpoint
CREATE TRIGGER portal_changed AFTER INSERT OR UPDATE OR DELETE ON proyectos FOR EACH ROW EXECUTE FUNCTION panhouse_author_portal_changed('id','','autor_id');
--> statement-breakpoint
CREATE TRIGGER portal_changed AFTER INSERT OR UPDATE OR DELETE ON proyectos_autores FOR EACH ROW EXECUTE FUNCTION panhouse_author_portal_changed('proyecto_id','','autor_id');
--> statement-breakpoint
CREATE TRIGGER portal_changed AFTER INSERT OR UPDATE OR DELETE ON reuniones_extraccion FOR EACH ROW EXECUTE FUNCTION panhouse_author_portal_changed('proyecto_id');
--> statement-breakpoint
CREATE TRIGGER portal_changed AFTER INSERT OR UPDATE OR DELETE ON reunion_extraccion_solicitudes FOR EACH ROW EXECUTE FUNCTION panhouse_author_portal_changed('proyecto_id');
--> statement-breakpoint
CREATE TRIGGER portal_changed AFTER INSERT OR UPDATE OR DELETE ON pausas FOR EACH ROW EXECUTE FUNCTION panhouse_author_portal_changed('proyecto_id');
--> statement-breakpoint
CREATE TRIGGER portal_changed AFTER INSERT OR UPDATE OR DELETE ON work_items FOR EACH ROW EXECUTE FUNCTION panhouse_author_portal_changed('proyecto_id');
