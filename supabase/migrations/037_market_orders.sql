-- =============================================================================
-- 037_market_orders.sql
-- Market order management: order header + line items + stock view + RLS
-- Party contacts: multiple contacts and Labour Sardar records per party
-- =============================================================================

-- ── Tables ────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS market_orders (
  id            uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  order_no      text        UNIQUE NOT NULL,
  order_date    date        NOT NULL,
  party_id      uuid        REFERENCES parties(id) ON DELETE SET NULL,
  delivery_date date,
  notes         text,
  status        text        NOT NULL DEFAULT 'confirmed'
                              CHECK (status IN ('confirmed','stock_shortage','delivered','cancelled')),
  is_deleted    bool        NOT NULL DEFAULT false,
  deleted_by    uuid        REFERENCES profiles(id),
  deleted_at    timestamptz,
  created_by    uuid        NOT NULL REFERENCES profiles(id),
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_by    uuid        REFERENCES profiles(id),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS market_order_items (
  id            uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id      uuid        NOT NULL REFERENCES market_orders(id) ON DELETE CASCADE,
  product_id    uuid        NOT NULL REFERENCES products(id),
  qty_pieces    numeric     NOT NULL DEFAULT 0,
  kg_per_piece  numeric     NOT NULL DEFAULT 50,
  qty_kg        numeric     NOT NULL DEFAULT 0,
  sort_order    integer     NOT NULL DEFAULT 0,
  created_at    timestamptz NOT NULL DEFAULT now()
);

-- Index for stock view performance
CREATE INDEX IF NOT EXISTS idx_market_order_items_product ON market_order_items(product_id);
CREATE INDEX IF NOT EXISTS idx_market_orders_status       ON market_orders(status, is_deleted);

-- ── Sequence function ─────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION fn_next_order_no(p_date date)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_prefix text := 'ORD-' || to_char(p_date, 'YYYYMMDD') || '-';
  v_max    int  := 0;
  v_seq    int;
BEGIN
  SELECT COALESCE(
    MAX(CAST(SPLIT_PART(order_no, '-', 3) AS INTEGER)),
    0
  )
  INTO v_max
  FROM market_orders
  WHERE order_no LIKE v_prefix || '%';

  v_seq := v_max + 1;
  RETURN v_prefix || LPAD(v_seq::text, 4, '0');
END;
$$;

-- ── Stock view ────────────────────────────────────────────────────────────────
-- v_market_stock_live: factory stock minus active order reservations

DROP VIEW IF EXISTS v_market_stock_live CASCADE;

CREATE OR REPLACE VIEW v_market_stock_live AS
WITH reserved AS (
  SELECT
    moi.product_id,
    SUM(moi.qty_kg) AS reserved_kg
  FROM market_order_items moi
  JOIN market_orders mo ON mo.id = moi.order_id
  WHERE mo.status IN ('confirmed', 'stock_shortage')
    AND mo.is_deleted = false
  GROUP BY moi.product_id
)
SELECT
  ps.product_id,
  ps.factory_stock,
  -- packed_bundles: placeholder, can be enhanced later based on bundle tracking
  0::numeric                                                    AS packed_bundles,
  ps.factory_stock                                              AS loose_kg,
  COALESCE(r.reserved_kg, 0)                                   AS reserved_kg,
  GREATEST(0, ps.factory_stock - COALESCE(r.reserved_kg, 0))   AS available_kg,
  GREATEST(0, (ps.factory_stock - COALESCE(r.reserved_kg, 0)) / 50.0) AS available_pieces
FROM v_product_stock ps
LEFT JOIN reserved r ON r.product_id = ps.product_id;

-- ── RLS ───────────────────────────────────────────────────────────────────────

ALTER TABLE market_orders      ENABLE ROW LEVEL SECURITY;
ALTER TABLE market_order_items ENABLE ROW LEVEL SECURITY;

-- market_orders: anyone active can view; create requires cashbook permission
DROP POLICY IF EXISTS "orders_select" ON market_orders;
CREATE POLICY "orders_select" ON market_orders
  FOR SELECT
  USING (
    fn_is_active(auth.uid())
    AND is_deleted = false
  );

DROP POLICY IF EXISTS "orders_insert" ON market_orders;
CREATE POLICY "orders_insert" ON market_orders
  FOR INSERT
  WITH CHECK (
    fn_is_active(auth.uid())
    AND fn_has_permission(auth.uid(), 'customers', 'can_create')
  );

DROP POLICY IF EXISTS "orders_update" ON market_orders;
CREATE POLICY "orders_update" ON market_orders
  FOR UPDATE
  USING (fn_is_active(auth.uid()))
  WITH CHECK (fn_has_permission(auth.uid(), 'customers', 'can_edit'));

-- market_order_items: inherited access via order
DROP POLICY IF EXISTS "order_items_select" ON market_order_items;
CREATE POLICY "order_items_select" ON market_order_items
  FOR SELECT
  USING (fn_is_active(auth.uid()));

DROP POLICY IF EXISTS "order_items_insert" ON market_order_items;
CREATE POLICY "order_items_insert" ON market_order_items
  FOR INSERT
  WITH CHECK (fn_is_active(auth.uid()));

-- ── Grants ────────────────────────────────────────────────────────────────────

GRANT SELECT, INSERT, UPDATE ON market_orders      TO authenticated;
GRANT SELECT, INSERT, UPDATE ON market_order_items TO authenticated;
GRANT SELECT ON v_market_stock_live                TO authenticated;
GRANT EXECUTE ON FUNCTION fn_next_order_no(date)   TO authenticated;

-- =============================================================================
-- Party contacts: multiple contacts and Labour Sardar records per party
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

-- =============================================================================
-- Voucher grouping: parent_txn_id on transactions
-- Root cause: extra costs (labour, loading, transport) entered alongside a
-- material or product purchase were saved as independent other_expense rows
-- with no link to the master purchase transaction. They appeared as separate
-- top-level cashbook entries.
-- Fix: add parent_txn_id FK so CashbookList can suppress and fold child rows
-- under their parent voucher card.
-- =============================================================================

ALTER TABLE transactions
  ADD COLUMN IF NOT EXISTS parent_txn_id uuid REFERENCES transactions(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_txn_parent_txn_id ON transactions(parent_txn_id);

-- =============================================================================
-- Historical repair: link TXN-20261225-0013 (Labour ৳20) under
-- TXN-20261225-0012 (Sala-Chot purchase ৳7,920 — M/S Ahmed Enterprise)
--
-- Safe to run multiple times (idempotent via WHERE parent_txn_id IS NULL).
-- Only links if both TXN numbers exist and child is NOT already linked.
-- Does NOT change any amounts, dates, or accounting entries.
-- =============================================================================

UPDATE transactions child
SET    parent_txn_id = parent.id,
       updated_at    = now()
FROM   transactions parent
WHERE  parent.txn_no = 'TXN-20261225-0012'
  AND  child.txn_no  = 'TXN-20261225-0013'
  AND  child.parent_txn_id IS NULL
  AND  parent.is_deleted = false
  AND  child.is_deleted  = false;
