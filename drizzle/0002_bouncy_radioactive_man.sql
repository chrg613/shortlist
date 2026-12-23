CREATE TABLE `normalized_postings` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`posting_version_id` integer NOT NULL,
	`normalizer_version` text NOT NULL,
	`clean_title` text NOT NULL,
	`matching_title` text NOT NULL,
	`clean_description` text NOT NULL,
	`detected_sections_json` text NOT NULL,
	`description_length` integer NOT NULL,
	`location_json` text NOT NULL,
	`countries_json` text NOT NULL,
	`cities_json` text NOT NULL,
	`work_mode` text NOT NULL,
	`location_resolution_status` text NOT NULL,
	`employment_type` text NOT NULL,
	`career_stage` text NOT NULL,
	`seniority` text NOT NULL,
	`role_families_json` text NOT NULL,
	`evidence_json` text NOT NULL,
	`warnings_json` text NOT NULL,
	`normalized_at` text NOT NULL,
	FOREIGN KEY (`posting_version_id`) REFERENCES `posting_versions`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "normalized_postings_normalizer_nonempty" CHECK(length(trim("normalized_postings"."normalizer_version")) > 0),
	CONSTRAINT "normalized_postings_desc_len_nonneg" CHECK("normalized_postings"."description_length" >= 0),
	CONSTRAINT "normalized_postings_work_mode_check" CHECK("normalized_postings"."work_mode" IN ('onsite', 'hybrid', 'remote', 'unknown')),
	CONSTRAINT "normalized_postings_loc_status_check" CHECK("normalized_postings"."location_resolution_status" IN ('resolved', 'partial', 'ambiguous', 'unknown')),
	CONSTRAINT "normalized_postings_emp_type_check" CHECK("normalized_postings"."employment_type" IN ('internship', 'full_time', 'part_time', 'contract', 'temporary', 'unknown')),
	CONSTRAINT "normalized_postings_stage_check" CHECK("normalized_postings"."career_stage" IN ('student', 'graduate', 'experienced', 'unknown')),
	CONSTRAINT "normalized_postings_seniority_check" CHECK("normalized_postings"."seniority" IN ('entry', 'mid', 'senior', 'staff', 'principal', 'lead', 'unknown'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `normalized_postings_version_normalizer_uidx` ON `normalized_postings` (`posting_version_id`,`normalizer_version`);--> statement-breakpoint
CREATE INDEX `normalized_postings_normalizer_idx` ON `normalized_postings` (`normalizer_version`);--> statement-breakpoint
CREATE INDEX `normalized_postings_employment_idx` ON `normalized_postings` (`employment_type`);--> statement-breakpoint
CREATE INDEX `normalized_postings_stage_idx` ON `normalized_postings` (`career_stage`);--> statement-breakpoint
CREATE INDEX `normalized_postings_work_mode_idx` ON `normalized_postings` (`work_mode`);