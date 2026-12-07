CREATE TABLE "credit_entries" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" text NOT NULL,
	"seq" bigint GENERATED ALWAYS AS IDENTITY (sequence name "credit_entries_seq_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"organization_id" uuid NOT NULL,
	"wallet" text NOT NULL,
	"member_user_id" uuid,
	"actor_user_id" uuid,
	"kind" text NOT NULL,
	"amount_mc" bigint NOT NULL,
	"agent_run_id" uuid,
	"standard_analysis_id" uuid,
	"price_key" text,
	"price_version" integer,
	"reference" text,
	"reason" text,
	"idempotency_key" text NOT NULL,
	"prev_hash" text,
	"hash" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "credit_prices" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" text NOT NULL,
	"version" integer NOT NULL,
	"prices" jsonb NOT NULL,
	"model_prices" jsonb DEFAULT '{}'::jsonb NOT NULL
);
--> statement-breakpoint
ALTER TABLE "agent_runs" ADD COLUMN "model" text;--> statement-breakpoint
ALTER TABLE "agent_runs" ADD COLUMN "input_tokens" integer;--> statement-breakpoint
ALTER TABLE "agent_runs" ADD COLUMN "output_tokens" integer;--> statement-breakpoint
ALTER TABLE "agent_runs" ADD COLUMN "cache_read_tokens" integer;--> statement-breakpoint
ALTER TABLE "agent_runs" ADD COLUMN "cost_micro_usd" bigint;--> statement-breakpoint
ALTER TABLE "agent_runs" ADD COLUMN "credit_mc" integer;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "has_credit_limit" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "credit_entries" ADD CONSTRAINT "credit_entries_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_entries" ADD CONSTRAINT "credit_entries_member_user_id_users_id_fk" FOREIGN KEY ("member_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_entries" ADD CONSTRAINT "credit_entries_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_entries" ADD CONSTRAINT "credit_entries_agent_run_id_agent_runs_id_fk" FOREIGN KEY ("agent_run_id") REFERENCES "public"."agent_runs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_entries" ADD CONSTRAINT "credit_entries_standard_analysis_id_standard_analyses_id_fk" FOREIGN KEY ("standard_analysis_id") REFERENCES "public"."standard_analyses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "credit_entries_org_key_unique" ON "credit_entries" USING btree ("organization_id","idempotency_key");--> statement-breakpoint
CREATE INDEX "credit_entries_org_seq_idx" ON "credit_entries" USING btree ("organization_id","seq");--> statement-breakpoint
CREATE INDEX "credit_entries_run_idx" ON "credit_entries" USING btree ("agent_run_id");--> statement-breakpoint
CREATE INDEX "credit_entries_analysis_idx" ON "credit_entries" USING btree ("standard_analysis_id");--> statement-breakpoint
CREATE UNIQUE INDEX "credit_prices_version_unique" ON "credit_prices" USING btree ("version");--> statement-breakpoint
-- The credit ledger and the price versions are append-only (docs/09 section 4.2).
CREATE OR REPLACE FUNCTION credits_append_only() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION '% is append-only: % is not allowed', TG_TABLE_NAME, TG_OP;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER credit_entries_no_update_delete
  BEFORE UPDATE OR DELETE ON credit_entries
  FOR EACH ROW EXECUTE FUNCTION credits_append_only();
--> statement-breakpoint
CREATE TRIGGER credit_entries_no_truncate
  BEFORE TRUNCATE ON credit_entries
  FOR EACH STATEMENT EXECUTE FUNCTION credits_append_only();
--> statement-breakpoint
CREATE TRIGGER credit_prices_no_update_delete
  BEFORE UPDATE OR DELETE ON credit_prices
  FOR EACH ROW EXECUTE FUNCTION credits_append_only();
--> statement-breakpoint
-- A wallet row is either the organisation's or one member's allowance.
ALTER TABLE "credit_entries" ADD CONSTRAINT "credit_entries_member_wallet" CHECK ("wallet" = 'organization' OR "member_user_id" IS NOT NULL);
