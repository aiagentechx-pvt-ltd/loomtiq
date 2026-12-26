import { z } from 'zod';
import { code, commandId, commandIdEnvelope, reference } from './inventory-commands';
import { reasonRef } from './purchasing-package-weight';
import { id, person } from './purchasing-refs';

export const packageIssueLimits = { photosPerIssueMax: 5 } as const;

export const packageIssueMessages = {
  photosTooMany: `A package issue takes at most ${packageIssueLimits.photosPerIssueMax} photos.`,
  photoRepeated: 'Each photo can be attached once per package issue.',
} as const;

export const packageIssuePaths = {
  flag: '/v1/purchasing/goods-receipts/{goodsReceiptId}/package-issues',
  reasons: '/v1/purchasing/package-issue-reasons',
} as const;

/** One issue a receiver sees on one declared package of a draft goods receipt. It changes no quantity. */
export const flagPackageIssueSchema = z.object({
  ...commandIdEnvelope,
  goodsReceiptId: id,
  /** The declared package: an expected receipt unit id. */
  packageId: id,
  /** From the edition's package issue reasons. */
  reasonCode: code,
  photoFileIds: z
    .array(id)
    .max(packageIssueLimits.photosPerIssueMax, packageIssueMessages.photosTooMany)
    .refine((photoIds) => new Set(photoIds).size === photoIds.length, {
      message: packageIssueMessages.photoRepeated,
    })
    .default([]),
});

export const packageIssueResultSchema = z.object({
  commandId,
  goodsReceiptId: id,
  packageId: id,
  issueId: id,
});

/** A stored package issue. It never changes; flagging the package again adds another. */
export const packageIssueSchema = z.object({
  issueId: id,
  packageId: id,
  packageCode: reference,
  /** The supplier's package number. */
  packageLabel: reference,
  reason: reasonRef,
  photoFileIds: z.array(id),
  flaggedAt: z.iso.datetime(),
  flaggedBy: person,
});

/** Without a row the edition gives no reasons, so no package can be flagged. */
export const packageIssueReasonsSchema = z.object({ rows: z.array(reasonRef) });

export const packageIssueErrors = {
  notAvailable: {
    code: 'package_issue_not_available',
    message: 'This edition has no package issue reasons, so a package cannot be flagged.',
  },
  reasonUnknown: {
    code: 'package_issue_reason_unknown',
    message: "This reason is not one of the edition's package issue reasons.",
  },
} as const;

export type FlagPackageIssueInput = z.infer<typeof flagPackageIssueSchema>;
export type PackageIssueResult = z.infer<typeof packageIssueResultSchema>;
export type PackageIssue = z.infer<typeof packageIssueSchema>;
export type PackageIssueReasons = z.infer<typeof packageIssueReasonsSchema>;
