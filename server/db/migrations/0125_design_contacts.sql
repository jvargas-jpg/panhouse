CREATE TABLE design_contacts(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),name text NOT NULL UNIQUE,slack_user_id text,created_at timestamptz NOT NULL DEFAULT now());
ALTER TABLE design_handoffs ADD COLUMN designer_id uuid REFERENCES design_contacts(id);
ALTER TABLE approval_requests ADD COLUMN design_response jsonb;
CREATE OR REPLACE FUNCTION protect_author_decision() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF OLD.status <> 'pending' THEN
  RAISE EXCEPTION 'Author decision is immutable' USING ERRCODE='23514';
 END IF;
 IF (to_jsonb(NEW)-ARRAY['status','feedback','decided_at','recorded_by','external_evidence','editorial_response','design_response']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['status','feedback','decided_at','recorded_by','external_evidence','editorial_response','design_response']) THEN
  RAISE EXCEPTION 'Approval request identity is immutable' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
