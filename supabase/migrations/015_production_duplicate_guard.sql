-- Prevent duplicate production entries for same product on same date.
-- If two staff members try to enter the same product+date, the second insert fails.

alter table production_log
  add constraint uq_production_log_date_product
  unique (entry_date, product_id);
