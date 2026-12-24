-- =============================================================================
-- 038_party_contacts.sql
-- Multiple contacts and Labour Sardar records per party
-- Non-destructive: existing parties.phone is preserved and migrated as primary
-- =============================================================================

-- ── party_contacts ────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS party_contacts (
  id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  party_id     uuid        NOT NULL REFERENCES parties(id) ON DELETE CASCADE,
  contact_name text,
  phone        text        NOT NULL,
  designation  text,
  is_primary   bool        NOT NULL DEFAULT false,
  notes        text,
  status       text        NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive')),
  created_by   uuid        REFERENCES profiles(id),
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_party_contacts_party ON party_contacts(party_id);

-- ── party_sardars ─────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS party_sardars (
  id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  party_id     uuid        NOT NULL REFERENCES parties(id) ON DELETE CASCADE,
  sardar_name  text        NOT NULL,
  phones       text[]      NOT NULL DEFAULT '{}',
  notes        text,
  is_primary   bool        NOT NULL DEFAULT false,
  status       text        NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive')),
  created_by   uuid        REFERENCES profiles(id),
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_party_sardars_party ON party_sardars(party_id);

-- ── Migrate existing parties.phone into party_contacts ────────────────────────
-- Only insert where phone is non-null and no contact already exists

INSERT INTO party_contacts (party_id, phone, is_primary, status)
SELECT id, phone, true, 'active'
FROM parties
WHERE phone IS NOT NULL AND phone != ''
AND id NOT IN (SELECT party_id FROM party_contacts);

-- ── RLS ───────────────────────────────────────────────────────────────────────

ALTER TABLE party_contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE party_sardars  ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "party_contacts_select" ON party_contacts;
CREATE POLICY "party_contacts_select" ON party_contacts
  FOR SELECT USING (fn_is_active(auth.uid()));

DROP POLICY IF EXISTS "party_contacts_insert" ON party_contacts;
CREATE POLICY "party_contacts_insert" ON party_contacts
  FOR INSERT WITH CHECK (
    fn_is_active(auth.uid())
    AND fn_has_permission(auth.uid(), 'master_data', 'can_create')
  );

DROP POLICY IF EXISTS "party_contacts_update" ON party_contacts;
CREATE POLICY "party_contacts_update" ON party_contacts
  FOR UPDATE
  USING (fn_is_active(auth.uid()))
  WITH CHECK (fn_has_permission(auth.uid(), 'master_data', 'can_edit'));

DROP POLICY IF EXISTS "party_sardars_select" ON party_sardars;
CREATE POLICY "party_sardars_select" ON party_sardars
  FOR SELECT USING (fn_is_active(auth.uid()));

DROP POLICY IF EXISTS "party_sardars_insert" ON party_sardars;
CREATE POLICY "party_sardars_insert" ON party_sardars
  FOR INSERT WITH CHECK (
    fn_is_active(auth.uid())
    AND fn_has_permission(auth.uid(), 'master_data', 'can_create')
  );

DROP POLICY IF EXISTS "party_sardars_update" ON party_sardars;
CREATE POLICY "party_sardars_update" ON party_sardars
  FOR UPDATE
  USING (fn_is_active(auth.uid()))
  WITH CHECK (fn_has_permission(auth.uid(), 'master_data', 'can_edit'));

-- ── Grants ────────────────────────────────────────────────────────────────────

GRANT SELECT, INSERT, UPDATE ON party_contacts TO authenticated;
GRANT SELECT, INSERT, UPDATE ON party_sardars  TO authenticated;
