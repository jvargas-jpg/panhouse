ALTER TABLE design_handoffs ADD COLUMN journey jsonb, ADD COLUMN slack_destination text, ADD COLUMN sample_design_id uuid REFERENCES disenos(id);
ALTER TABLE approval_requests ADD COLUMN design_review jsonb;
CREATE TABLE design_slack_outbox (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), handoff_id uuid NOT NULL REFERENCES design_handoffs(id) ON DELETE CASCADE,
 event_key text NOT NULL UNIQUE, message text NOT NULL,
 sent_at timestamptz, next_attempt_at timestamptz NOT NULL DEFAULT now(), attempts integer NOT NULL DEFAULT 0,
 created_at timestamptz NOT NULL DEFAULT now()
);
