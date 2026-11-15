-- Packs counted in pieces were stored with the piece count as the pack: a dozen of eggs was 12 cartons, so the price
-- per carton was 12 times too low, and "18 pk" was 18 cartons. A pack is now its share of the each (see eachCount in
-- the catalogue), so those rows are wrong. They are deleted, and the next price run writes them with a carton as the unit.

-- Eggs: a row with a pack of more than 3 cartons is wrong, and so is a row priced under $1.50 a carton (flyer rows store
-- no pack_qty, so the price is the only sign of it).
-- Other packs of pieces: only a stored pack_qty above 3 shows the bad count, since flyer rows store no pack_qty.
DELETE FROM price_history
WHERE (ingredient_id = 'eggs-large' AND (pack_qty > 3 OR price_per_unit < 1.5))
   OR (ingredient_id IN ('flour-tortillas', 'corn-tortillas', 'pita', 'frozen-paratha', 'frozen-chapati', 'nori', 'wonton-wrappers', 'phyllo')
       AND pack_qty > 3);
