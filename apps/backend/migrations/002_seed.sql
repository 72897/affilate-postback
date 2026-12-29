INSERT INTO affiliates (name)
SELECT v.name FROM (VALUES ('Alice Affiliate'), ('Bob Media'), ('Cora Partners')) AS v(name)
WHERE NOT EXISTS (SELECT 1 FROM affiliates);

INSERT INTO campaigns (name)
SELECT v.name FROM (VALUES ('Winter Sale'), ('Spring Promo'), ('Summer Blowout')) AS v(name)
WHERE NOT EXISTS (SELECT 1 FROM campaigns);
