-- Store the verified checkout receipt (provider session summary) with the order
-- it grants, so fulfillment can be audited against the exact charge.
ALTER TABLE shipsite_orders ADD COLUMN receipt TEXT;
