Content is gated by access rules on the cloudfront which serves S3 objects for allowing RBAC.

Only a user who has the `CloudFront-Policy`, `CloudFront-Signature` and `CloudFront-Key-Pair-Id` cookies set will be allowed by cloudfront to access the content as defined in the `CloudFront-Policy`.

`CloudFront-Policy` defines what `Resource` the policy gives access to, for example `/media/uploads/course-content/...`, and until when it is accessible. As per cf documentation, this is a JSON object, minified and encoded to base64.
`CloudFront-Signature` is the `CloudFront-Policy`, minified, hashed with SHA-1, and signed with the private key envvar `AWS_CF_PRIVATE_KEY`. The public key for this private key must be added in a trusted key group in the distribution.
`CloudFront-Key-Pair-Id` is the AWS generated ID of the public key.

These must be sent by a `Set-Cookie` header along with the user's login cookie.