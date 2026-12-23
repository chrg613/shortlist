CREATE TABLE `discovery_runs` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`source_id` integer NOT NULL,
	`retrieved_at` text NOT NULL,
	`imported_at` text NOT NULL,
	`capture_fingerprint` text NOT NULL,
	`status` text NOT NULL,
	`total_returned` integer DEFAULT 0 NOT NULL,
	`valid_count` integer DEFAULT 0 NOT NULL,
	`rejected_count` integer DEFAULT 0 NOT NULL,
	`duration_ms` integer,
	`error_code` text,
	`error_message` text,
	`error_status_code` integer,
	FOREIGN KEY (`source_id`) REFERENCES `discovery_sources`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "discovery_runs_status_check" CHECK("discovery_runs"."status" IN ('success', 'partial', 'failed')),
	CONSTRAINT "discovery_runs_counts_nonneg" CHECK("discovery_runs"."total_returned" >= 0 AND "discovery_runs"."valid_count" >= 0 AND "discovery_runs"."rejected_count" >= 0),
	CONSTRAINT "discovery_runs_fingerprint_len" CHECK(length("discovery_runs"."capture_fingerprint") = 64)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `discovery_runs_fingerprint_uidx` ON `discovery_runs` (`capture_fingerprint`);--> statement-breakpoint
CREATE INDEX `discovery_runs_source_retrieved_idx` ON `discovery_runs` (`source_id`,`retrieved_at`);--> statement-breakpoint
CREATE TABLE `discovery_sources` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`company_key` text NOT NULL,
	`display_name` text NOT NULL,
	`provider` text NOT NULL,
	`board_token` text NOT NULL,
	`official_domain` text NOT NULL,
	`careers_url` text NOT NULL,
	`mapping_provenance` text NOT NULL,
	`mapping_reviewed_at` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	CONSTRAINT "discovery_sources_company_key_nonempty" CHECK(length(trim("discovery_sources"."company_key")) > 0),
	CONSTRAINT "discovery_sources_provider_nonempty" CHECK(length(trim("discovery_sources"."provider")) > 0),
	CONSTRAINT "discovery_sources_token_nonempty" CHECK(length(trim("discovery_sources"."board_token")) > 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `discovery_sources_provider_token_uidx` ON `discovery_sources` (`provider`,`board_token`);--> statement-breakpoint
CREATE UNIQUE INDEX `discovery_sources_company_key_uidx` ON `discovery_sources` (`company_key`);--> statement-breakpoint
CREATE TABLE `posting_observations` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`discovery_run_id` integer NOT NULL,
	`source_posting_id` integer NOT NULL,
	`posting_version_id` integer NOT NULL,
	FOREIGN KEY (`discovery_run_id`) REFERENCES `discovery_runs`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`source_posting_id`) REFERENCES `source_postings`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`posting_version_id`,`source_posting_id`) REFERENCES `posting_versions`(`id`,`source_posting_id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE UNIQUE INDEX `posting_observations_run_posting_uidx` ON `posting_observations` (`discovery_run_id`,`source_posting_id`);--> statement-breakpoint
CREATE INDEX `posting_observations_version_idx` ON `posting_observations` (`posting_version_id`);--> statement-breakpoint
CREATE TABLE `posting_versions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`source_posting_id` integer NOT NULL,
	`version` integer NOT NULL,
	`content_hash` text NOT NULL,
	`captured_at` text NOT NULL,
	`external_posting_id` text NOT NULL,
	`internal_job_id` text,
	`requisition_id` text,
	`posting_url` text,
	`title` text NOT NULL,
	`location_text` text,
	`description_html` text,
	`departments_json` text NOT NULL,
	`offices_json` text NOT NULL,
	`metadata_json` text NOT NULL,
	`raw_payload_json` text NOT NULL,
	FOREIGN KEY (`source_posting_id`) REFERENCES `source_postings`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "posting_versions_version_positive" CHECK("posting_versions"."version" >= 1),
	CONSTRAINT "posting_versions_content_hash_len" CHECK(length("posting_versions"."content_hash") = 64),
	CONSTRAINT "posting_versions_title_nonempty" CHECK(length(trim("posting_versions"."title")) > 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `posting_versions_posting_version_uidx` ON `posting_versions` (`source_posting_id`,`version`);--> statement-breakpoint
CREATE UNIQUE INDEX `posting_versions_id_posting_uidx` ON `posting_versions` (`id`,`source_posting_id`);--> statement-breakpoint
CREATE INDEX `posting_versions_content_hash_idx` ON `posting_versions` (`content_hash`);--> statement-breakpoint
CREATE TABLE `source_postings` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`source_id` integer NOT NULL,
	`external_posting_id` text NOT NULL,
	`internal_job_id` text,
	`requisition_id` text,
	`posting_url` text,
	`first_seen_at` text NOT NULL,
	`last_seen_at` text NOT NULL,
	`latest_published_at` text,
	`latest_updated_at` text,
	`last_content_changed_at` text NOT NULL,
	FOREIGN KEY (`source_id`) REFERENCES `discovery_sources`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "source_postings_external_id_nonempty" CHECK(length(trim("source_postings"."external_posting_id")) > 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `source_postings_source_external_uidx` ON `source_postings` (`source_id`,`external_posting_id`);--> statement-breakpoint
CREATE INDEX `source_postings_source_internal_idx` ON `source_postings` (`source_id`,`internal_job_id`);--> statement-breakpoint
CREATE INDEX `source_postings_source_req_idx` ON `source_postings` (`source_id`,`requisition_id`);