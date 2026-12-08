ALTER TABLE material_items ADD COLUMN purchase_price_minor INTEGER;
--> statement-breakpoint
ALTER TABLE material_items ADD COLUMN catalog_company TEXT NOT NULL DEFAULT 'irrigation' CHECK(catalog_company IN ('irrigation','garden','both'));
--> statement-breakpoint
ALTER TABLE material_items ADD COLUMN catalog_details TEXT NOT NULL DEFAULT '{}';
--> statement-breakpoint
ALTER TABLE material_categories ADD COLUMN parent_id TEXT;
--> statement-breakpoint
ALTER TABLE garden_material_items ADD COLUMN purchase_price_minor INTEGER;
--> statement-breakpoint
ALTER TABLE garden_material_items ADD COLUMN catalog_company TEXT NOT NULL DEFAULT 'garden' CHECK(catalog_company IN ('irrigation','garden','both'));
--> statement-breakpoint
ALTER TABLE garden_material_items ADD COLUMN catalog_details TEXT NOT NULL DEFAULT '{}';
--> statement-breakpoint
ALTER TABLE garden_material_categories ADD COLUMN parent_id TEXT;
--> statement-breakpoint
CREATE UNIQUE INDEX material_external_id ON material_items(json_extract(catalog_details,'$.externalId')) WHERE deleted=0 AND COALESCE(json_extract(catalog_details,'$.externalId'),'')<>'';
--> statement-breakpoint
CREATE UNIQUE INDEX garden_material_external_id ON garden_material_items(json_extract(catalog_details,'$.externalId')) WHERE deleted=0 AND COALESCE(json_extract(catalog_details,'$.externalId'),'')<>'';
