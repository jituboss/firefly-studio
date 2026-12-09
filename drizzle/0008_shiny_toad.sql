CREATE TABLE "ingest_mappings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"pattern" text NOT NULL,
	"value" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ingest_messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"raw_ciphertext" text,
	"raw_nonce" text,
	"raw_auth_tag" text,
	"key_version" smallint DEFAULT 1 NOT NULL,
	"sender" text,
	"content_hash" text NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"status" text DEFAULT 'received' NOT NULL,
	"skip_code" text,
	"reason" text,
	"parser" text,
	"candidate" jsonb,
	"trace" jsonb,
	"firefly_group_id" text,
	"error" text,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone,
	"processed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ingest_sources" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"connection_id" uuid NOT NULL,
	"kind" text DEFAULT 'sms' NOT NULL,
	"label" text NOT NULL,
	"token_hash" text NOT NULL,
	"token_hint" text NOT NULL,
	"settings" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"last_received_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_ai_settings" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"provider" text NOT NULL,
	"base_url" text,
	"model" text NOT NULL,
	"key_ciphertext" text,
	"key_nonce" text,
	"key_auth_tag" text,
	"key_version" smallint DEFAULT 1 NOT NULL,
	"key_hint" text,
	"send_balance" boolean DEFAULT false NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"daily_limit" integer DEFAULT 200 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "ingest_mappings" ADD CONSTRAINT "ingest_mappings_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ingest_messages" ADD CONSTRAINT "ingest_messages_source_id_ingest_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."ingest_sources"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ingest_messages" ADD CONSTRAINT "ingest_messages_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ingest_sources" ADD CONSTRAINT "ingest_sources_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ingest_sources" ADD CONSTRAINT "ingest_sources_connection_id_firefly_connections_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."firefly_connections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_ai_settings" ADD CONSTRAINT "user_ai_settings_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ingest_mappings_user_kind_idx" ON "ingest_mappings" USING btree ("user_id","kind");--> statement-breakpoint
CREATE INDEX "ingest_messages_source_received_idx" ON "ingest_messages" USING btree ("source_id","received_at");--> statement-breakpoint
CREATE INDEX "ingest_messages_user_status_idx" ON "ingest_messages" USING btree ("user_id","status");--> statement-breakpoint
CREATE INDEX "ingest_messages_hash_idx" ON "ingest_messages" USING btree ("source_id","content_hash");--> statement-breakpoint
CREATE INDEX "ingest_messages_retry_idx" ON "ingest_messages" USING btree ("next_attempt_at") WHERE "ingest_messages"."status" in ('received', 'failed');--> statement-breakpoint
CREATE UNIQUE INDEX "ingest_sources_token_hash_idx" ON "ingest_sources" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "ingest_sources_user_idx" ON "ingest_sources" USING btree ("user_id");