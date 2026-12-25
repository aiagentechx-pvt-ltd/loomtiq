ALTER TABLE "quality"."disposition" DROP CONSTRAINT "disposition_action_chk";--> statement-breakpoint
ALTER TABLE "quality"."inspection_request" DROP CONSTRAINT "inspection_request_source_chk";--> statement-breakpoint
ALTER TABLE "quality"."disposition_line" DROP CONSTRAINT "disposition_line_action_chk";--> statement-breakpoint
ALTER TABLE "quality"."disposition" ADD CONSTRAINT "disposition_action_chk" CHECK ("quality"."disposition"."action" in ('release', 'reject', 'adjust', 'partial_release'));--> statement-breakpoint
ALTER TABLE "quality"."inspection_request" ADD CONSTRAINT "inspection_request_source_chk" CHECK ("quality"."inspection_request"."source" in ('goods_receipt', 'manual', 'import', 'production_output'));--> statement-breakpoint
ALTER TABLE "quality"."disposition_line" ADD CONSTRAINT "disposition_line_action_chk" CHECK ("quality"."disposition_line"."action" in ('release', 'reject', 'adjust'));