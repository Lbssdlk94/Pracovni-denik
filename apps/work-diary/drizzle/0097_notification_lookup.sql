CREATE INDEX IF NOT EXISTS `notifications_kind_resource_created_idx` ON `notifications` (`kind`,`resource_id`,`created_at`);
