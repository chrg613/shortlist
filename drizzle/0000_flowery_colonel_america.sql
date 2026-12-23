CREATE TABLE `application_events` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`application_id` integer NOT NULL,
	`event_type` text NOT NULL,
	`occurred_at` text NOT NULL,
	`note` text,
	FOREIGN KEY (`application_id`) REFERENCES `applications`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "application_events_type_check" CHECK("application_events"."event_type" IN ('submitted', 'assessment', 'interview', 'rejected', 'offer', 'withdrawn'))
);
--> statement-breakpoint
CREATE INDEX `application_events_app_time_idx` ON `application_events` (`application_id`,`occurred_at`,`id`);--> statement-breakpoint
CREATE TABLE `applications` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`opportunity_id` integer NOT NULL,
	`status` text NOT NULL,
	`submitted_at` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`opportunity_id`) REFERENCES `opportunities`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "applications_status_check" CHECK("applications"."status" IN ('submitted', 'assessment', 'interview', 'rejected', 'offer', 'withdrawn'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `applications_opportunity_uidx` ON `applications` (`opportunity_id`);--> statement-breakpoint
CREATE INDEX `applications_status_idx` ON `applications` (`status`);--> statement-breakpoint
CREATE TABLE `companies` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`display_name` text NOT NULL,
	`normalized_name` text NOT NULL,
	`official_domain` text,
	`verification_status` text DEFAULT 'unverified' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	CONSTRAINT "companies_display_name_nonempty" CHECK(length(trim("companies"."display_name")) > 0),
	CONSTRAINT "companies_normalized_name_nonempty" CHECK(length(trim("companies"."normalized_name")) > 0),
	CONSTRAINT "companies_verification_status_check" CHECK("companies"."verification_status" IN ('unverified', 'verified', 'conflict'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `companies_normalized_name_uidx` ON `companies` (`normalized_name`);--> statement-breakpoint
CREATE TABLE `evaluations` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`snapshot_id` integer NOT NULL,
	`decision` text NOT NULL,
	`reasons_json` text NOT NULL,
	`questions_json` text NOT NULL,
	`matches_json` text NOT NULL,
	`gaps_json` text NOT NULL,
	`policy_version` text NOT NULL,
	`profile_version` text,
	`evaluated_at` text NOT NULL,
	FOREIGN KEY (`snapshot_id`) REFERENCES `job_snapshots`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "evaluations_decision_check" CHECK("evaluations"."decision" IN ('SHORTLIST', 'REVIEW', 'BLOCK', 'DUPLICATE', 'SKIP', 'ALREADY_APPLIED')),
	CONSTRAINT "evaluations_policy_version_nonempty" CHECK(length(trim("evaluations"."policy_version")) > 0)
);
--> statement-breakpoint
CREATE INDEX `evaluations_snapshot_idx` ON `evaluations` (`snapshot_id`);--> statement-breakpoint
CREATE INDEX `evaluations_decision_idx` ON `evaluations` (`decision`);--> statement-breakpoint
CREATE TABLE `job_snapshots` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`opportunity_id` integer NOT NULL,
	`version` integer NOT NULL,
	`payload_json` text NOT NULL,
	`content_hash` text NOT NULL,
	`captured_at` text NOT NULL,
	FOREIGN KEY (`opportunity_id`) REFERENCES `opportunities`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "job_snapshots_version_positive" CHECK("job_snapshots"."version" >= 1),
	CONSTRAINT "job_snapshots_content_hash_nonempty" CHECK(length("job_snapshots"."content_hash") = 64)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `job_snapshots_opp_version_uidx` ON `job_snapshots` (`opportunity_id`,`version`);--> statement-breakpoint
CREATE INDEX `job_snapshots_content_hash_idx` ON `job_snapshots` (`content_hash`);--> statement-breakpoint
CREATE TABLE `opportunities` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`company_id` integer NOT NULL,
	`requisition` text NOT NULL,
	`normalized_requisition` text NOT NULL,
	`source_url` text,
	`first_seen_at` text NOT NULL,
	`last_seen_at` text NOT NULL,
	`lifecycle_status` text DEFAULT 'unknown' NOT NULL,
	FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "opportunities_requisition_nonempty" CHECK(length(trim("opportunities"."requisition")) > 0),
	CONSTRAINT "opportunities_norm_req_nonempty" CHECK(length(trim("opportunities"."normalized_requisition")) > 0),
	CONSTRAINT "opportunities_lifecycle_status_check" CHECK("opportunities"."lifecycle_status" IN ('active', 'closed', 'unknown'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `opportunities_company_req_uidx` ON `opportunities` (`company_id`,`normalized_requisition`);--> statement-breakpoint
CREATE INDEX `opportunities_company_idx` ON `opportunities` (`company_id`);--> statement-breakpoint
CREATE INDEX `opportunities_lifecycle_idx` ON `opportunities` (`lifecycle_status`);