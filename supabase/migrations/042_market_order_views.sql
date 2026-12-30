-- =============================================================================
-- 042_market_order_views.sql
-- Missing delivery tables + views for market orders list and detail pages
-- =============================================================================

-- ── Delivery tables ───────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS market_deliveries (
  id              uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id        uuid        NOT NULL REFERENCES market_orders(id) ON DELETE CASCADE,
  delivery_date   date        NOT NULL,
  notes           text,
  created_by      uuid        NOT NULL REFERENCES profiles(id),
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS market_delivery_items (
  id              uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  delivery_id     uuid        NOT NULL REFERENCES market_deliveries(id) ON DELETE CASCADE,
  order_item_id   uuid        NOT NULL REFERENCES market_order_items(id) ON DELETE CASCADE,
  delivered_kg    numeric     NOT NULL DEFAULT 0,
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_market_deliveries_order  ON market_deliveries(order_id);
CREATE INDEX IF NOT EXISTS idx_market_deliv_items_deliv ON market_delivery_items(delivery_id);
CREATE INDEX IF NOT EXISTS idx_market_deliv_items_item  ON market_delivery_items(order_item_id);

-- RLS
ALTER TABLE market_deliveries      ENABLE ROW LEVEL SECURITY;
ALTER TABLE market_delivery_items  ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "deliveries_select" ON market_deliveries;
CREATE POLICY "deliveries_select" ON market_deliveries FOR SELECT USING (fn_is_active(auth.uid()));

DROP POLICY IF EXISTS "deliveries_insert" ON market_deliveries;
CREATE POLICY "deliveries_insert" ON market_deliveries FOR INSERT
  WITH CHECK (fn_is_active(auth.uid()) AND created_by = auth.uid());

DROP POLICY IF EXISTS "deliveries_update" ON market_deliveries;
CREATE POLICY "deliveries_update" ON market_deliveries FOR UPDATE USING (fn_is_active(auth.uid()));

DROP POLICY IF EXISTS "deliv_items_select" ON market_delivery_items;
CREATE POLICY "deliv_items_select" ON market_delivery_items FOR SELECT USING (fn_is_active(auth.uid()));

DROP POLICY IF EXISTS "deliv_items_insert" ON market_delivery_items;
CREATE POLICY "deliv_items_insert" ON market_delivery_items FOR INSERT WITH CHECK (fn_is_active(auth.uid()));

DROP POLICY IF EXISTS "deliv_items_update" ON market_delivery_items;
CREATE POLICY "deliv_items_update" ON market_delivery_items FOR UPDATE USING (fn_is_active(auth.uid()));

GRANT SELECT, INSERT, UPDATE ON market_deliveries     TO authenticated;
GRANT SELECT, INSERT, UPDATE ON market_delivery_items TO authenticated;

-- ── v_market_orders ───────────────────────────────────────────────────────────
DROP VIEW IF EXISTS v_market_orders CASCADE;

CREATE OR REPLACE VIEW v_market_orders AS
SELECT
  mo.id,
  mo.order_no,
  mo.order_date,
  mo.delivery_date,
  mo.notes,
  mo.status,
  mo.is_deleted,
  mo.party_id,
  p.name                                                            AS party_name,
  p.phone                                                           AS party_phone,
  mo.created_by,
  mo.created_at,
  mo.updated_at,
  COALESCE(SUM(moi.qty_kg), 0)                                     AS total_ordered_kg,
  COALESCE(SUM(moi.qty_pieces), 0)                                 AS total_ordered_pieces,
  COALESCE(SUM(COALESCE(di.delivered_kg, 0)), 0)                   AS total_delivered_kg,
  COALESCE(SUM(COALESCE(di.delivered_pieces, 0)), 0)               AS total_delivered_pieces,
  GREATEST(0, COALESCE(SUM(moi.qty_kg), 0) - COALESCE(SUM(COALESCE(di.delivered_kg, 0)), 0)) AS total_remaining_kg
FROM market_orders mo
LEFT JOIN parties p ON p.id = mo.party_id
LEFT JOIN market_order_items moi ON moi.order_id = mo.id
LEFT JOIN (
  SELECT
    mdi.order_item_id,
    SUM(mdi.delivered_kg) AS delivered_kg,
    SUM(mdi.delivered_kg / NULLIF(oi.kg_per_piece, 0)) AS delivered_pieces
  FROM market_delivery_items mdi
  JOIN market_order_items oi ON oi.id = mdi.order_item_id
  GROUP BY mdi.order_item_id
) di ON di.order_item_id = moi.id
WHERE mo.is_deleted = false
GROUP BY
  mo.id, mo.order_no, mo.order_date, mo.delivery_date, mo.notes,
  mo.status, mo.is_deleted, mo.party_id, p.name, p.phone,
  mo.created_by, mo.created_at, mo.updated_at;

-- ── v_market_order_items_detail ───────────────────────────────────────────────
DROP VIEW IF EXISTS v_market_order_items_detail CASCADE;

CREATE OR REPLACE VIEW v_market_order_items_detail AS
SELECT
  moi.id,
  moi.order_id,
  moi.product_id,
  pr.code                                                           AS product_code,
  pr.name                                                           AS product_name,
  pr.size                                                           AS product_size,
  moi.qty_pieces,
  moi.qty_kg,
  moi.kg_per_piece,
  moi.sort_order,
  COALESCE(SUM(mdi.delivered_kg), 0)                               AS delivered_kg,
  COALESCE(SUM(mdi.delivered_kg / NULLIF(moi.kg_per_piece, 0)), 0) AS delivered_pieces,
  GREATEST(0, moi.qty_kg - COALESCE(SUM(mdi.delivered_kg), 0))     AS remaining_kg,
  GREATEST(0, moi.qty_pieces - COALESCE(SUM(mdi.delivered_kg / NULLIF(moi.kg_per_piece, 0)), 0)) AS remaining_pieces
FROM market_order_items moi
JOIN products pr ON pr.id = moi.product_id
LEFT JOIN market_delivery_items mdi ON mdi.order_item_id = moi.id
GROUP BY
  moi.id, moi.order_id, moi.product_id, pr.code, pr.name, pr.size,
  moi.qty_pieces, moi.qty_kg, moi.kg_per_piece, moi.sort_order;

-- Grant access to views
GRANT SELECT ON v_market_orders             TO authenticated;
GRANT SELECT ON v_market_order_items_detail TO authenticated;
