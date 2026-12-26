ALTER TABLE "room_participants" ADD COLUMN "mic_allowed" boolean;--> statement-breakpoint
ALTER TABLE "room_participants" ADD COLUMN "camera_allowed" boolean;--> statement-breakpoint
ALTER TABLE "rooms" ADD COLUMN "mics_off" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "rooms" ADD COLUMN "cameras_off" boolean DEFAULT false NOT NULL;