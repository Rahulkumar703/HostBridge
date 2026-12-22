CREATE SEQUENCE "public"."dm_messages_deleted_rev_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1;--> statement-breakpoint
ALTER TABLE "dm_messages" DROP CONSTRAINT "dm_messages_shape";--> statement-breakpoint
ALTER TABLE "dm_messages" ADD COLUMN "deleted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "dm_messages" ADD COLUMN "deleted_rev" bigint;--> statement-breakpoint
CREATE INDEX "dm_messages_deleted_rev_idx" ON "dm_messages" USING btree ("deleted_rev");--> statement-breakpoint
ALTER TABLE "dm_messages" ADD CONSTRAINT "dm_messages_shape" CHECK ("dm_messages"."deleted_at" is not null
        or ("dm_messages"."kind" = 'text' and "dm_messages"."body" is not null and char_length("dm_messages"."body") between 1 and 2000 and "dm_messages"."room_code" is null and "dm_messages"."call_media" is null and "dm_messages"."subtitle" is null)
        or ("dm_messages"."kind" = 'call_invite' and "dm_messages"."room_code" is not null and "dm_messages"."call_media" in ('voice', 'video') and ("dm_messages"."body" is null or char_length("dm_messages"."body") between 1 and 2000) and "dm_messages"."subtitle" is null)
        or ("dm_messages"."kind" = 'subtitle' and "dm_messages"."subtitle" is not null and "dm_messages"."body" is not null and char_length("dm_messages"."body") between 1 and 2000 and "dm_messages"."room_code" is null and "dm_messages"."call_media" is null));