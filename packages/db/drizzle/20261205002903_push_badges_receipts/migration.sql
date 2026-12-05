CREATE TABLE `push_receipts` (
	`ticket_id` text PRIMARY KEY,
	`device_id` text NOT NULL,
	`token` text NOT NULL,
	`sent_at` integer NOT NULL,
	CONSTRAINT `fk_push_receipts_device_id_devices_id_fk` FOREIGN KEY (`device_id`) REFERENCES `devices`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
ALTER TABLE `devices` ADD `push_badge` integer;--> statement-breakpoint
CREATE INDEX `push_receipts_sent_at` ON `push_receipts` (`sent_at`);