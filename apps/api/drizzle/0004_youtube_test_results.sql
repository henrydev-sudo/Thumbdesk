CREATE TABLE "ab_test_arms" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" text NOT NULL,
	"ab_test_id" uuid NOT NULL,
	"option_id" uuid NOT NULL,
	"image_file_id" uuid,
	"watch_time_share_bp" integer,
	"impressions" integer,
	"ctr_bp" integer
);
--> statement-breakpoint
ALTER TABLE "ab_tests" ADD COLUMN "option_c_id" uuid;--> statement-breakpoint
ALTER TABLE "ab_tests" ADD COLUMN "results_entered_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "ab_test_arms" ADD CONSTRAINT "ab_test_arms_ab_test_id_ab_tests_id_fk" FOREIGN KEY ("ab_test_id") REFERENCES "public"."ab_tests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ab_test_arms" ADD CONSTRAINT "ab_test_arms_option_id_design_options_id_fk" FOREIGN KEY ("option_id") REFERENCES "public"."design_options"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ab_test_arms" ADD CONSTRAINT "ab_test_arms_image_file_id_files_id_fk" FOREIGN KEY ("image_file_id") REFERENCES "public"."files"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "ab_test_arms_unique" ON "ab_test_arms" USING btree ("ab_test_id","option_id");--> statement-breakpoint
ALTER TABLE "ab_tests" ADD CONSTRAINT "ab_tests_option_c_id_design_options_id_fk" FOREIGN KEY ("option_c_id") REFERENCES "public"."design_options"("id") ON DELETE no action ON UPDATE no action;