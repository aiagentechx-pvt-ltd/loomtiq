# ADR-0021: File storage adapters: local files by default, Azure Blob or S3 by configuration

| | |
| --- | --- |
| Status | Accepted, 25 Nov 2026 |
| Replaces | [Technical plan](../technical-plan.md) D20 as first written ("S3-compatible object storage") |

## Context

One storage service, S3-compatible object storage with pre-signed upload and download, was the first choice. Customers don't all run on AWS. Some will host loomtiq on their own server with a disk or an NFS share, and some run on Azure. Requiring a bucket before the first upload works makes a small installation harder than it needs to be.

The file upload contract has three steps: the client asks for an upload, sends the bytes, and tells the API it is done. The second step went straight to storage, so the API never held the file.

## Decision

Storage is chosen by configuration, behind the `ObjectStorage` and `ObjectPresigner` ports of `platform/files`.

| `FILE_STORAGE` | Adapter | Where the bytes go on upload | How a file is read back |
| --- | --- | --- | --- |
| `local` (default) | `LocalObjectStorage` | To the API: `PUT /files/uploads/:uploadId/content`, written under `FILE_STORAGE_PATH` | A streaming API route (later) |
| `s3` | `S3ObjectStorage` | Straight to the bucket, by pre-signed `PUT` | Pre-signed `GET` |
| `azure` | `AzureObjectStorage` | Straight to the container, by SAS `PUT` | SAS `GET` |

1. **Local is the default.** If `FILE_STORAGE` is not set, files are stored on the local disk. The backend is never guessed from which other variables are present. If `FILE_STORAGE` names a backend whose settings are missing, the API refuses to start.
2. **The contract response doesn't change.** `POST /files/uploads` still returns `{ uploadId, url, method, headers, expiresAt }`. For local storage `url` is a relative API path, so it works behind a proxy and on localhost with no base-URL setting.
3. **A local upload link is a signed token.** It is an HMAC over the upload id, tenant, user, declared size, content type and expiry, signed with its own key (`FILE_UPLOAD_SIGNING_KEY`, not the session key). It is single-use. Outside production an unset key is replaced by a throwaway one, so local files work with nothing configured. Production requires a fixed key shared by every API instance. The route reads the body as a stream, counts the bytes, refuses a `Content-Length` or `Content-Type` that differs from what was declared, writes to a temporary file and renames it, and refuses any key that resolves outside the storage root.
4. **Every adapter records the content type at upload,** so `complete` checks size and type the same way for all of them.
5. **The in-memory adapter is for tests only.** Tests inject it. Configuration can't select it.
6. **Keys keep the tenant prefix** (`<tenantId>/...`) in every adapter, so a tenant's files are one folder, one prefix or one blob path.

## Consequences

- **Several API instances need a shared disk.** Local storage is correct with more than one API instance only if they all mount the same volume or NFS share at `FILE_STORAGE_PATH`. The single-use marker for a token is a file on that volume, so two instances can't both spend it. A container's own disk may be lost on a redeploy: the volume must be declared and mounted.
- **The API carries the bytes for local storage.** The API process, its proxy and any request-size limit in front of it matter. The contract's statement that the file never passes through the API holds for `s3` and `azure` only.
- **Browser uploads to S3 or Azure need CORS.** The bucket or storage account must allow `PUT` from the web origin and the headers the API returns (`content-type`, and `x-ms-blob-type` for Azure). This is a setup step in the customer's cloud account.
- **Each adapter needs a download path later.** The port already carries download. For local storage the signed path's streaming route is still to be built. No download route is added by this decision.
- **Cloud adapters can't pin type or length in the upload URL as strictly.** S3 signs both. An Azure SAS can't. `complete` is the check for all adapters: it reads the stored size and type and rejects a mismatch.
- **New dependency:** `@azure/storage-blob`, pinned, for the Azure adapter.
- **Real services are not in CI.** The S3 and Azure adapters are unit-tested for URL and signature generation only. Signature acceptance, expiry, CORS and the content type a browser upload records are untested against the real services.
- **Scanning is unchanged.** The scan hook runs in `complete` for every adapter. A real antivirus adapter is separate work.

## Alternatives considered

- **Keep S3 only.** Rejected: it excludes installations without an AWS account and makes local development depend on a bucket or an emulator.
- **Choose the adapter from the variables present.** Rejected: a stray bucket variable in an environment could silently move files. The choice is explicit.
- **Local files outside the API (a separate upload service).** Rejected for now: it adds a service to run for the default case.
