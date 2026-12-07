-- Draft scores (docs/12 #13): an evaluation says whether it is a quick draft, which the approval
-- gate never accepts, and the critic's settings may name a cheaper model for drafts. No data
-- change: existing scores are full scores and no agent has a draft model.
ALTER TABLE "agent_settings" ADD COLUMN "draft_model" text;--> statement-breakpoint
ALTER TABLE "evaluations" ADD COLUMN "is_draft" boolean DEFAULT false NOT NULL;