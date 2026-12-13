CREATE TABLE "transaction_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"connection_id" uuid NOT NULL,
	"group_id" text NOT NULL,
	"action" text NOT NULL,
	"actor" text DEFAULT '' NOT NULL,
	"snapshot" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "transaction_versions" ADD CONSTRAINT "transaction_versions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transaction_versions" ADD CONSTRAINT "transaction_versions_connection_id_firefly_connections_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."firefly_connections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "transaction_versions_group_idx" ON "transaction_versions" USING btree ("user_id","connection_id","group_id","created_at");