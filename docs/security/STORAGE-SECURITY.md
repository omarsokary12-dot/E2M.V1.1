# Storage Security Review

## Buckets

- `avatars`: private; 2 MB; JPEG, PNG and WebP.
- `task-evidence`: private; 5 MB; JPEG, PNG, WebP and PDF.
- `conversation-files`: private; 2 MB; JPEG, PNG, WebP and PDF.

## Upload design in this build

Authenticated browser clients no longer receive direct object INSERT policies for these buckets. Uploads use Express routes that:

1. Authenticate the caller through the HttpOnly session.
2. Validate the data URL, supported media type, canonical base64 encoding, file-size ceiling and file signature.
3. Verify task assignment/manager authority or conversation membership plus `messages:create` through a user-scoped RPC predicate.
4. Generate a random server-side object path.
5. Upload using the server-only service-role key.
6. Insert metadata using the caller's JWT so the metadata table's RLS policy remains authoritative.
7. Remove the uploaded object if metadata insertion/update fails.

Avatar uploads follow the same server-mediated model. The profile pointer is updated with the caller's session; the old avatar object is removed server-side after success.

## Read behavior

Buckets remain private. User-facing routes create short-lived signed URLs only after the metadata row has been fetched through the caller's RLS-scoped token. Storage SELECT policies also constrain task evidence and conversation-file visibility.

## Important limitations

- A Supabase service-role upload bypasses Storage RLS by design. Safety depends on the Express route performing authorization and byte validation before the privileged write. Keep the service-role key server-only.
- The signature checks establish a narrow file-type header, not a full media-parser guarantee. They do not sanitize arbitrary documents or scan malware.
- Real Storage RLS, signed URL expiry, bucket-level limits, and rollback cleanup have not been executed against a local Supabase instance in this environment.
- The 5 MB evidence byte limit is carried as a 7 MB JSON envelope to account for base64 expansion; the route still enforces the actual 5 MB byte limit.

## Direct upload test policy

All direct authenticated INSERT attempts into the three buckets should fail, including an authorized assignee/member attempting to bypass Express. Authorized server-mediated upload should succeed only after the corresponding route authorization and signature checks. `tests/security/storage-policies.test.js` has been updated to reflect this direct-insert-deny design; the SQL tests remain blocked until local PostgreSQL is available.
