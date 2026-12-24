# integration-file

The file-drop adapter of the integration framework ([design](../../../../design/integration-design.md) §13 and §16, [ADR-0012](../../../../design/decisions/0012-integration-framework.md)). A connection sends each stock document as one JSON or CSV file into a folder that the external system reads. The module has no tables, no routes and no screens. It names no external system.

The api host installs it with `fileAdapter({ rootPath })`. `rootPath` comes from the deployment, never from a tenant's setting.

## Glossary

- **Folder:** a connection's setting, 1 to 4 names below the tenant's own folder: `<root>/<tenant id>/<folder>`. Sandbox files go into `sandbox` below it.
- **Reference:** the delivery's own id. It is in the file and in its name, `<flow>-<reference>.<json or csv>`. A receiver must refuse a reference it has already posted.
- **Prepare:** write the whole document into `.work/<reference>/` below the folder, beside an empty `mark`.
- **Release:** move the prepared document into the folder. The move uses it up, so a document is released once.

## Files

JSON: `{ reference, original, record }`. `record` is the record of `@loomtiq/contracts`. `original` is null, or for a reversal the `reference` of the document it reverses, with the `documentNumber` and `year` a person typed if they marked that document posted.

CSV: a header row, then one row per line, comma separated. The document's own columns repeat on every row. Each flow has its own fixed columns (`domain/csv-lines.ts`). Quantities are written as they are, never rounded.

## Was it sent?

The external system may take a file away at once, so a missing file says nothing. Design §13 describes the look-up as a check for the file; the 21 December amendment of ADR-0012 is newer, and a check for the file alone would send a taken document twice. The work folder answers instead:

| `.work/<reference>/` | Look-up       | The next send         |
| -------------------- | ------------- | --------------------- |
| Holds the document   | `absent`      | Releases it           |
| Holds only the mark  | `found`       | Writes nothing        |
| Is not there         | `cannot_tell` | Prepares and releases |
| Cannot be read       | `cannot_tell` | Fails, `system_down`  |

A prepared document is never rewritten. If a name or a code changed between two tries, the file keeps the older one. If the format changed, the send is refused until it is set back.

The marks stay for good. A crash can also leave a folder in `.work` with a random name: a document that was never fully written, and safe to ignore. Nothing clears `.work`, and nobody should: a cleared mark makes a sent document look unsent.

A hung call that wakes after its time limit does not release. A small window is left between that check and the move; the move itself still happens only once.

## Deployment

- The root must exist, on a volume that every API instance shares. The adapter never makes it.
- The external system reads only the files in the folder itself. It must not read below it, and must not touch `.work`.
- A send never makes the connection's folder. The connection test makes it, for live and sandbox, and says so. The test cannot see whether a share is mounted: if a share is down and someone tests the connection, the folder is made on the server's own disk and files stay there.

## Troubleshooting

| What a person sees                          | Cause                                                                          | Fix                                                                                                                                                                                                     |
| ------------------------------------------- | ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| "The folder … is not there"                 | The share is not mounted, or the connection was never tested                   | Mount the share, then test the connection. In that order: a test makes the missing folder on the server's own disk                                                                                      |
| "The folder … cannot be used (EACCES)"      | The API may not write there. `ENOSPC` is a full disk                           | Correct the rights or the space. The document is sent again by itself                                                                                                                                   |
| "The folder … is a link, not a real folder" | A link stands where a folder should be                                         | Replace the link with a mount. A link at `.work/<reference>` was put there by someone: find out why, then remove it                                                                                     |
| "… cannot go into a CSV file"               | A code starts like a formula, such as `=A1`, and a CSV would need to change it | Send the connection as json, or change the code, then retry                                                                                                                                             |
| "… may or may not have been released"       | The disk failed during the move                                                | Nothing: the framework looks the document up first. If it repeats with `EACCES`, give the API the right to write into and list the folder. If it is held, look for the reference in the external system |
| "The document waits as …"                   | The format was changed while a prepared document waited                        | Set the format back, retry, then change it again                                                                                                                                                        |
| "… was not sent in time"                    | The disk was slower than the connection's time limit                           | Nothing: it is sent again by itself. If it repeats, look at the share                                                                                                                                   |
