ALTER TABLE "access"."browser_session" ADD COLUMN "channel" text DEFAULT 'web' NOT NULL;--> statement-breakpoint
ALTER TABLE "access"."browser_session" ADD COLUMN "keep_signed_in" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "access"."browser_session" ADD COLUMN "last_activity_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "access"."browser_session" ADD COLUMN "locked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "access"."browser_session" ADD COLUMN "ended_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "access"."browser_session" ADD COLUMN "ended_reason" text;--> statement-breakpoint
ALTER TABLE "access"."browser_session" ADD CONSTRAINT "browser_session_ended_reason" CHECK (("access"."browser_session"."ended_at" is null) = ("access"."browser_session"."ended_reason" is null)
        and ("access"."browser_session"."ended_reason" is null or "access"."browser_session"."ended_reason" in ('replaced', 'idle', 'absolute')));