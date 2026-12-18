ALTER TABLE "iam"."session" ADD COLUMN "device_id" uuid;--> statement-breakpoint
CREATE INDEX "session_deviceId_idx" ON "iam"."session" USING btree ("device_id");