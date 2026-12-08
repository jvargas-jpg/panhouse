CREATE TABLE design_handoffs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),project_id uuid NOT NULL UNIQUE REFERENCES proyectos(id) ON DELETE CASCADE,
 creative_id uuid NOT NULL REFERENCES direcciones_creativas(id),correction_id uuid NOT NULL REFERENCES correcciones(id),
 link_nonce text NOT NULL,approval_key text NOT NULL,sources jsonb NOT NULL DEFAULT '{}',deliveries jsonb NOT NULL DEFAULT '{}',
 cover_design_id uuid REFERENCES disenos(id),layout_design_id uuid REFERENCES disenos(id),issued_at timestamptz,completed_at timestamptz,created_at timestamptz NOT NULL DEFAULT now()
);
