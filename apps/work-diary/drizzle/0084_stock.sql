CREATE TABLE stock_clock (id INTEGER PRIMARY KEY CONSTRAINT stock_clock_id CHECK(id=1),version INTEGER NOT NULL DEFAULT 0,token TEXT NOT NULL DEFAULT '');
--> statement-breakpoint
INSERT INTO stock_clock(id) VALUES(1);
--> statement-breakpoint
CREATE TABLE stock_warehouses (id TEXT PRIMARY KEY,name TEXT NOT NULL,kind TEXT NOT NULL CONSTRAINT stock_warehouse_kind CHECK(kind IN ('central','vehicle','other')),vehicle_id TEXT UNIQUE REFERENCES vehicles(id),responsible_id TEXT REFERENCES members(user_id),discipline TEXT NOT NULL CONSTRAINT stock_warehouse_discipline CHECK(discipline IN ('irrigation','garden','both')),active INTEGER NOT NULL DEFAULT 1,version INTEGER NOT NULL DEFAULT 1,codes TEXT NOT NULL DEFAULT '[]',created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,updated_by TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE stock_item_settings (warehouse_id TEXT NOT NULL REFERENCES stock_warehouses(id),item_id TEXT NOT NULL,minimum_milli INTEGER NOT NULL DEFAULT 0,location TEXT NOT NULL DEFAULT '',unlimited INTEGER NOT NULL DEFAULT 0,unit TEXT NOT NULL,version INTEGER NOT NULL DEFAULT 1,codes TEXT NOT NULL DEFAULT '[]',PRIMARY KEY(warehouse_id,item_id));
--> statement-breakpoint
CREATE TABLE stock_operations (id TEXT PRIMARY KEY,actor_id TEXT NOT NULL,hash TEXT NOT NULL,kind TEXT NOT NULL,created_at INTEGER NOT NULL,note TEXT NOT NULL DEFAULT '',job_id TEXT,correction_of TEXT UNIQUE REFERENCES stock_operations(id),details TEXT NOT NULL DEFAULT '{}');
--> statement-breakpoint
CREATE TABLE stock_entries (id TEXT PRIMARY KEY,operation_id TEXT NOT NULL REFERENCES stock_operations(id),warehouse_id TEXT NOT NULL REFERENCES stock_warehouses(id),item_id TEXT NOT NULL,quantity_milli INTEGER NOT NULL CONSTRAINT stock_entry_nonzero CHECK(quantity_milli<>0),unit TEXT NOT NULL,item_name TEXT NOT NULL,lot_ref TEXT);
--> statement-breakpoint
CREATE INDEX stock_entries_balance ON stock_entries(warehouse_id,item_id);
--> statement-breakpoint
CREATE INDEX stock_entries_operation ON stock_entries(operation_id);
--> statement-breakpoint
CREATE VIEW stock_balances AS SELECT warehouse_id,item_id,SUM(quantity_milli) quantity_milli,MAX(unit) unit FROM stock_entries GROUP BY warehouse_id,item_id;
--> statement-breakpoint
CREATE TRIGGER stock_entries_no_update BEFORE UPDATE ON stock_entries BEGIN SELECT RAISE(ABORT,'stock_history_immutable'); END;
--> statement-breakpoint
CREATE TRIGGER stock_entries_no_delete BEFORE DELETE ON stock_entries BEGIN SELECT RAISE(ABORT,'stock_history_immutable'); END;
--> statement-breakpoint
CREATE TABLE stock_consumptions (document_id TEXT NOT NULL,line_key TEXT NOT NULL,job_id TEXT NOT NULL,item_id TEXT NOT NULL,warehouse_id TEXT NOT NULL DEFAULT '',quantity_milli INTEGER NOT NULL,tracked INTEGER NOT NULL,tracked_milli INTEGER NOT NULL DEFAULT 0,unit TEXT NOT NULL,item_name TEXT NOT NULL,PRIMARY KEY(document_id,line_key));
--> statement-breakpoint
CREATE TABLE stock_inventories (id TEXT PRIMARY KEY,warehouse_id TEXT NOT NULL REFERENCES stock_warehouses(id),state TEXT NOT NULL CONSTRAINT stock_inventory_state CHECK(state IN ('draft','confirmed')),version INTEGER NOT NULL DEFAULT 1,lines TEXT NOT NULL,created_at INTEGER NOT NULL,created_by TEXT NOT NULL,confirmed_at INTEGER,confirmed_by TEXT);
--> statement-breakpoint
CREATE TABLE stock_requests (id TEXT PRIMARY KEY,warehouse_id TEXT NOT NULL REFERENCES stock_warehouses(id),item_id TEXT NOT NULL,quantity_milli INTEGER NOT NULL,note TEXT NOT NULL DEFAULT '',state TEXT NOT NULL DEFAULT 'open',created_at INTEGER NOT NULL,created_by TEXT NOT NULL,version INTEGER NOT NULL DEFAULT 1);
--> statement-breakpoint
CREATE TABLE stock_alerts (id TEXT PRIMARY KEY,warehouse_id TEXT,job_id TEXT,body TEXT NOT NULL,active INTEGER NOT NULL,episode TEXT NOT NULL,updated_at INTEGER NOT NULL);
