CREATE TABLE "agent_calls" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"source_id" uuid NOT NULL,
	"tool" text NOT NULL,
	"idempotency_key" text,
	"request_hash" text NOT NULL,
	"status" text DEFAULT 'running' NOT NULL,
	"error_code" text,
	"http_status" integer,
	"message" text,
	"envelope" jsonb,
	"trace" jsonb,
	"via" text DEFAULT 'rest' NOT NULL,
	"duration_ms" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "agent_drafts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"source_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"token_hash" text NOT NULL,
	"payload" jsonb NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "agent_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"source_id" uuid NOT NULL,
	"call_id" uuid,
	"group_id" text NOT NULL,
	"kind" text DEFAULT 'record' NOT NULL,
	"summary" jsonb NOT NULL,
	"state" text DEFAULT 'active' NOT NULL,
	"revisions" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "agent_sources" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"connection_id" uuid NOT NULL,
	"label" text NOT NULL,
	"token_hash" text NOT NULL,
	"token_hint" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"settings" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"last_used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "agent_calls" ADD CONSTRAINT "agent_calls_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_calls" ADD CONSTRAINT "agent_calls_source_id_agent_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."agent_sources"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_drafts" ADD CONSTRAINT "agent_drafts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_drafts" ADD CONSTRAINT "agent_drafts_source_id_agent_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."agent_sources"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_entries" ADD CONSTRAINT "agent_entries_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_entries" ADD CONSTRAINT "agent_entries_source_id_agent_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."agent_sources"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_sources" ADD CONSTRAINT "agent_sources_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_sources" ADD CONSTRAINT "agent_sources_connection_id_firefly_connections_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."firefly_connections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "agent_calls_source_created_idx" ON "agent_calls" USING btree ("source_id","created_at");--> statement-breakpoint
CREATE INDEX "agent_calls_user_created_idx" ON "agent_calls" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "agent_calls_idempotency_idx" ON "agent_calls" USING btree ("source_id","idempotency_key") WHERE "agent_calls"."idempotency_key" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "agent_drafts_token_idx" ON "agent_drafts" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "agent_entries_source_created_idx" ON "agent_entries" USING btree ("source_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "agent_entries_source_group_idx" ON "agent_entries" USING btree ("source_id","group_id");--> statement-breakpoint
CREATE UNIQUE INDEX "agent_sources_token_idx" ON "agent_sources" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "agent_sources_user_idx" ON "agent_sources" USING btree ("user_id");