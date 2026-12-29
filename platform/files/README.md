# platform/files

Object storage with tenant-prefixed keys, pre-signed transfer, an upload policy and a scan gate (technical plan D20). The core has no NestJS and no ORM.

## What it gives you

- `ObjectStorage` port (put, get, head, delete, list by prefix) and `ObjectPresigner` (upload and download URLs), with three adapters chosen by configuration in the host (ADR-0021): `LocalObjectStorage` (a directory, the default), `AzureObjectStorage` and `S3ObjectStorage`. `InMemoryObjectStorage` is for tests only.
- `buildObjectKey`, `buildPrefix` and `parseObjectKey` are the only way to make an `ObjectKey`. Keys are `<tenantId>/<folders>/<fileId>.<ext>`. Path traversal, empty segments, backslashes, percent-encoding and another tenant's prefix are rejected.
- `FileService`: request an upload (type allow-list, size limit, short-lived pre-signed PUT signed for the exact type and length), confirm it, scan it, then allow downloads (pre-signed GET). A file stays `pending` until the scan hook returns `clean`; `infected` or a size/type mismatch deletes the object and marks the file `rejected`; a scanner `error` leaves it `pending` so the call can be repeated.
- URL lifetime defaults to 300 seconds and is capped at 900.

## Attachments in the database

`infra/` holds the `files` schema and its migration. `files.attachment` is tenant-owned with forced row-level security. It records the name, content type, size, storage key (always under the tenant prefix), the uploader (`created_by`), the state (`pending`, `available`, or `rejected` for a mismatch or an infected scan) and the record that refers to it (`record_module`, `record_entity`, `record_id`, all null until then).

The application layer writes only through `executeWrite`:

- `requestUpload(caller, deps, body)`: checks the size and type first (`WRITE-001`, one `fields` entry per value), records a `pending` attachment and returns the pre-signed PUT.
- `completeUpload(caller, deps, uploadId)`: only the uploader. Confirms the object exists and its size and type match through the storage port, runs the scan hook, then returns the attachment. A missing object is `WRITE-001` on `upload`; any other user or tenant gets `WRITE-002`. A scan `error` throws `FileScanUnavailableError` and leaves the upload `pending`.
- `attachToRecord(tx, { auth, attachmentIds, record })`: for a later module to call inside its own audited write. Every id must be an `available` attachment the caller uploaded that no record refers to; otherwise `WRITE-001` on `attachments` and nothing is attached.
- `readUnattached(caller, id)`: the uploader's own attachment, until a record refers to it.
- `listRecordAttachments(tx, record)`: the attachments of a record. It does not check access to the record; the record's module does that first.
- `listAttachmentsOfRecords(tx, { module, entity }, recordIds)`: the attachments of many records in one statement, as a map by record id. Every id asked for has a list. It does not check access to the records either.
- `openRecordAttachment(tx, record, attachmentId)`: one `available` attachment of a record, with its storage key, for a download. Also does not check access to the record. An id that belongs to another record is `null`.

An attachment is visible to its uploader only until `attachToRecord` runs. After that it follows the record's access, which is the record module's check, not this package's.

## Ports a host must implement

- `FileRepository`: tenant-scoped metadata (`insert`, `get`, `update`, `list`). Back it with a table that has `tenant_id` and row-level security. `InMemoryFileRepository` is for tests.
- `ScanHook`: `scan(request)` returns `clean`, `infected` or `error`. `FileService` requires one. `passThroughScanHook` exists for local development only.

## Adapters

| Adapter              | Upload `url`                                                | Notes                                                                                                                                                                                                                                                                                                                                                                                                        |
| -------------------- | ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `LocalObjectStorage` | A relative API path, `/files/uploads/:id/content?token=...` | The bytes pass through the API. Needs a shared volume or NFS for several API instances. `receiveUpload` takes the stream: it checks the HMAC token (bound to upload, tenant, user, size, type and expiry; single-use), the `Content-Length` and `Content-Type`, counts bytes, writes a temp file and renames it. Keys that resolve outside the root are refused. The content type is stored beside the file. |
| `AzureObjectStorage` | A SAS URL; `headers` include `x-ms-blob-type: BlockBlob`    | The account key signs the SAS. A SAS cannot pin type or length, so `completeUpload` checks them. The container must exist and allow CORS `PUT`.                                                                                                                                                                                                                                                              |
| `S3ObjectStorage`    | A pre-signed URL                                            | The bucket must allow CORS `PUT`.                                                                                                                                                                                                                                                                                                                                                                            |

Download: `presignDownload` gives a pre-signed `GET` (S3), a SAS `GET` (Azure) or, for local, a signed path (`/files/content?token=...`, checked by `verifyDownload`). The record's module serves it: the tickets route checks access to the ticket, then reads the file back itself (local) or redirects to the pre-signed link (S3, Azure). `/files/content` is not served.

## Configuration

```ts
const storage = createS3Storage({
  bucket: 'demo-bucket',
  region: 'us-east-1',
  credentials: { accessKeyId, secretAccessKey },
  endpoint: 'https://storage.example.test', // only for self-hosted servers
});
const files = new FileService({
  storage,
  presigner: storage,
  files: repository,
  scanHook,
  policy: {
    allowedContentTypes: ['application/pdf', 'image/*'],
    maxSizeBytes: 10_000_000,
    urlExpirySeconds: 300,
  },
});
```

With `endpoint` set, path-style addressing is on by default. Objects are never public.

## Tests

`pnpm exec nx run platform-files:test`. No test touches the network; pre-signing is computed locally.

`pnpm exec nx run platform-files:integration-test` runs the attachment flow against PostgreSQL with `InMemoryObjectStorage`. It proves the limits, the uploader-only rule, tenant isolation and visibility. The local adapter has its own tests (tokens, stream limits, path containment, atomic write) and the Azure adapter's SAS generation is unit-tested. Nothing here talks to real S3 or Azure, so signature acceptance, URL expiry enforcement, CORS and the content type a browser upload records are not exercised.

The API host (`products/loomtiq/apps/api/src/files`) serves the routes and picks the adapter from `FILE_STORAGE` (`local`, `s3` or `azure`; default `local`).

| Backend | Settings                                                                                                                                                                                                                           |
| ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `local` | `FILE_STORAGE_PATH` (default `.data/files`; the API image sets `/var/lib/loomtiq/files`), `FILE_UPLOAD_SIGNING_KEY` (base64, at least 32 bytes; required in production, and outside production a throwaway key is used when unset) |
| `s3`    | `S3_BUCKET`, `S3_REGION`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, optional `S3_ENDPOINT`                                                                                                                                       |
| `azure` | `AZURE_STORAGE_ACCOUNT`, `AZURE_STORAGE_CONTAINER`, and `AZURE_STORAGE_KEY` or `AZURE_STORAGE_CONNECTION_STRING` with an `AccountKey`                                                                                              |

A backend with missing settings stops the API at start-up. The adapter is never inferred from which variables are set.

## Not built yet

- A Drizzle `FileRepository` for `FileService`. The attachment flow above does not use `FileService`: it needs the user, the write pipeline and the database transaction, which the tenant-scoped `FileRepository` port does not carry.
- A generic download route. Each record module serves the downloads of its own attachments (tickets do, `GET /v1/support/tickets/:id/attachments/:attachmentId`).
- Multipart upload for very large files, image processing, and lifecycle or retention rules.
- A concrete antivirus `ScanHook`, and a job that re-runs `completeUpload` for files left `pending`.
- Browser-form (POST policy) uploads. A pre-signed PUT fixes type and length but the server only learns the real content by reading it, so the scan hook is the content check.
