ALTER TABLE `runs` ADD `pr_opened_at` integer;--> statement-breakpoint
ALTER TABLE `runs` ADD `pr_merged_at` integer;--> statement-breakpoint
UPDATE `runs` SET `pr_merged_at` = CAST(round(unixepoch(json_extract(`pr_signals`, '$.settled.at'), 'subsec') * 1000) AS INTEGER) WHERE json_extract(`pr_signals`, '$.settled.state') = 'merged' AND json_extract(`pr_signals`, '$.settled.at') IS NOT NULL;
