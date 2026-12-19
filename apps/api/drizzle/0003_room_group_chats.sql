CREATE SEQUENCE "public"."rooms_call_rev_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1;--> statement-breakpoint
CREATE TABLE "dm_members" (
	"conversation_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"visible_from_id" bigint DEFAULT 0 NOT NULL,
	"joined_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "dm_members_conversation_id_user_id_pk" PRIMARY KEY("conversation_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "saved_rooms" (
	"user_id" uuid NOT NULL,
	"room_id" uuid NOT NULL,
	"last_joined_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "saved_rooms_user_id_room_id_pk" PRIMARY KEY("user_id","room_id")
);
--> statement-breakpoint
ALTER TABLE "dm_conversations" DROP CONSTRAINT "dm_conversations_order";--> statement-breakpoint
ALTER TABLE "dm_conversations" ALTER COLUMN "user_a" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "dm_conversations" ALTER COLUMN "user_b" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "dm_conversations" ADD COLUMN "kind" text DEFAULT 'direct' NOT NULL;--> statement-breakpoint
ALTER TABLE "dm_conversations" ADD COLUMN "room_id" uuid;--> statement-breakpoint
ALTER TABLE "room_participants" ADD COLUMN "connected_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "rooms" ADD COLUMN "origin_conversation_id" uuid;--> statement-breakpoint
ALTER TABLE "rooms" ADD COLUMN "answered_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "rooms" ADD COLUMN "call_ended_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "rooms" ADD COLUMN "call_rev" bigint DEFAULT nextval('rooms_call_rev_seq') NOT NULL;--> statement-breakpoint
ALTER TABLE "dm_members" ADD CONSTRAINT "dm_members_conversation_id_dm_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."dm_conversations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dm_members" ADD CONSTRAINT "dm_members_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "saved_rooms" ADD CONSTRAINT "saved_rooms_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "saved_rooms" ADD CONSTRAINT "saved_rooms_room_id_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "dm_members_user_idx" ON "dm_members" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "saved_rooms_user_idx" ON "saved_rooms" USING btree ("user_id","last_joined_at" DESC NULLS LAST);--> statement-breakpoint
ALTER TABLE "dm_conversations" ADD CONSTRAINT "dm_conversations_room_id_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rooms" ADD CONSTRAINT "rooms_origin_conversation_id_dm_conversations_id_fk" FOREIGN KEY ("origin_conversation_id") REFERENCES "public"."dm_conversations"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dm_conversations" ADD CONSTRAINT "dm_conversations_room_unique" UNIQUE("room_id");--> statement-breakpoint
ALTER TABLE "dm_conversations" ADD CONSTRAINT "dm_conversations_shape" CHECK (("dm_conversations"."kind" = 'direct' and "dm_conversations"."user_a" is not null and "dm_conversations"."user_b" is not null and "dm_conversations"."user_a" < "dm_conversations"."user_b" and "dm_conversations"."room_id" is null)
        or ("dm_conversations"."kind" = 'room' and "dm_conversations"."user_a" is null and "dm_conversations"."user_b" is null and "dm_conversations"."room_id" is not null));
--> statement-breakpoint
INSERT INTO "dm_members" ("conversation_id", "user_id", "joined_at")
SELECT "id", "user_a", "created_at" FROM "dm_conversations" WHERE "kind" = 'direct'
UNION ALL
SELECT "id", "user_b", "created_at" FROM "dm_conversations" WHERE "kind" = 'direct'
ON CONFLICT DO NOTHING;
