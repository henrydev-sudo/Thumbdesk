-- Organisations may keep their own AI keys (sealed), members get a monthly allowance, password
-- resets by email, and topic analyses record their cost. No data change: existing rows keep
-- working as before (no own keys, no monthly refill, 20 percent own-key fee in the price table).
CREATE TABLE "password_reset_tokens" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" text NOT NULL,
	"user_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"ip" text
);
--> statement-breakpoint
ALTER TABLE "agent_runs" ADD COLUMN "uses_own_key" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "credit_prices" ADD COLUMN "own_key_percent" integer DEFAULT 20 NOT NULL;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "anthropic_key_enc" text;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "anthropic_key_hint" text;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "fal_key_enc" text;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "fal_key_hint" text;--> statement-breakpoint
ALTER TABLE "standard_analyses" ADD COLUMN "model" text;--> statement-breakpoint
ALTER TABLE "standard_analyses" ADD COLUMN "input_tokens" integer;--> statement-breakpoint
ALTER TABLE "standard_analyses" ADD COLUMN "output_tokens" integer;--> statement-breakpoint
ALTER TABLE "standard_analyses" ADD COLUMN "cache_read_tokens" integer;--> statement-breakpoint
ALTER TABLE "standard_analyses" ADD COLUMN "cost_micro_usd" bigint;--> statement-breakpoint
ALTER TABLE "standard_analyses" ADD COLUMN "credit_mc" integer;--> statement-breakpoint
ALTER TABLE "standard_analyses" ADD COLUMN "uses_own_key" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "monthly_allowance_mc" integer;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "allowance_refreshed_for" text;--> statement-breakpoint
ALTER TABLE "password_reset_tokens" ADD CONSTRAINT "password_reset_tokens_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "password_reset_tokens_hash_unique" ON "password_reset_tokens" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "password_reset_tokens_user_idx" ON "password_reset_tokens" USING btree ("user_id");