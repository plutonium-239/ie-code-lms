# Deployment & CI/CD

Everything needed to configure and run the pipeline. Read once end-to-end before
the first deploy — most first-run failures are a missing secret, not a bug.

---

## 1. How the workflows fit together

```
.github/
├── dependabot.yml
└── workflows/
    ├── initial-workflow-run.yml   ← THE ONLY ONE YOU RUN BY HAND
    ├── deploy-frontend.yml        ← workflow_call only
    ├── deploy-backend.yml         ← workflow_call only
    ├── deploy-ai.yml              ← workflow_call only
    ├── security.yml               ← every push / weekly / manual
    └── build-check.yml            ← Dependabot PRs only
```

### Why the deploy workflows are not in a subfolder

GitHub does not support it. From the GitHub Actions documentation on reusable
workflows: *"Subdirectories of the `workflows` directory are not supported."*
A file at `.github/workflows/deploy/backend.yml` is never registered, and
`uses: ./.github/workflows/deploy/backend.yml` fails to resolve.

The `deploy-` prefix is the standard workaround: the three service pipelines
sort together in the folder and in the Actions sidebar, and are grouped by the
`Deploy · <Service>` name shown in the UI.

### Why the service workflows cannot be run directly

Each declares exactly one trigger:

```yaml
on:
  workflow_call:
```

A workflow with no `workflow_dispatch` gets no **Run workflow** button in the
Actions tab, and `gh workflow run deploy-backend.yml` is rejected by the API.
The only way in is the `uses:` calls inside `initial-workflow-run.yml`. This is
enforced by GitHub, not by convention — there is nothing to bypass.

### Branch selection

`initial-workflow-run.yml` deliberately has **no `branch` input**. GitHub's own
**"Use workflow from"** dropdown, shown next to the Run workflow button, is the
branch selector. Reusable workflows always execute at the same commit as their
caller, so whichever branch you pick there is the branch every selected service
is built from. A separate input could disagree with the ref the file was
actually loaded from, which is a genuinely dangerous class of mistake.

### Running a deploy

Actions → **🚀 Initial Workflow Run** → Run workflow, then:

| Field | Meaning |
|---|---|
| *Use workflow from* | branch/tag to build |
| `environment` | `dev` or `prod` — exactly one |
| `deploy_frontend` | tick to deploy the SPA |
| `deploy_backend` | tick to deploy the Hono API |
| `deploy_ai` | tick to deploy the FastAPI service |

Tick any combination; selected services run in parallel. Ticking none fails
fast in the `plan` job.

---

## 2. GitHub configuration

### 2.1 Create the two Environments

**Settings → Environments →** create `dev` and `prod`. The names must match
exactly — they are the values of the `environment` input.

Leave **Deployment branches** set to *No restriction* on both, so `prod` can be
deployed from any branch just like `dev`.

Optional on `prod`: **Required reviewers**, for a human approval gate before a
production deploy. Since any branch can reach prod (§2.4), this is the only
control left standing — recommended, but it is your call.

### 2.2 Environment secrets

Set every one of these on **both** `dev` and `prod`, with each environment
pointing at its own AWS resources. Environment secrets override repository
secrets, which is exactly what gives you the dev/prod split.

| Secret | Used by | What it is |
|---|---|---|
| `AWS_ACCESS_KEY_ID` | all three | Access key of the deploy IAM user |
| `AWS_SECRET_ACCESS_KEY` | all three | Its secret key |
| `AWS_REGION` | all three | e.g. `ap-south-1` |
| `ECR_REPOSITORY_BACKEND` | backend | ECR repo **name** only, e.g. `lms-backend-dev` |
| `LAMBDA_FUNCTION_BACKEND` | backend | Lambda function name, e.g. `lms-backend-dev` |
| `ECR_REPOSITORY_AI` | ai | ECR repo name, e.g. `lms-ai-dev` |
| `LAMBDA_FUNCTION_AI` | ai | Lambda function name, e.g. `lms-ai-dev` |
| `S3_BUCKET_FRONTEND` | frontend | Bucket **name** only, no `s3://`, e.g. `lms-frontend-dev` |
| `CLOUDFRONT_DISTRIBUTION_ID` | frontend | e.g. `E1A2B3C4D5E6F7` |
| `VITE_API_URL` | frontend | API base URL **baked into the bundle at build time** |

> **`VITE_API_URL` is not a runtime setting.** Vite substitutes
> `import.meta.env.VITE_API_URL` literally into the JS at build time
> (`frontend/src/api/call.ts:20`). Changing it requires a rebuild and redeploy —
> setting it on CloudFront or S3 does nothing.

> **Repo name vs URI.** `ECR_REPOSITORY_*` must be the bare repository name.
> The registry host is supplied by `steps.login-ecr.outputs.registry`, so
> storing a full `123456789012.dkr.ecr.<region>.amazonaws.com/...` URI produces
> a doubled host and the push fails.

### 2.3 Every service gets its own resources per environment

**Nothing is shared between `dev` and `prod`.** Every AWS resource each service
touches is addressed through an environment secret, so the two environments
resolve to two completely separate sets of infrastructure. There are no
hardcoded resource names anywhere in the workflows — grep for `secrets.` in
`.github/workflows/deploy-*.yml` and you will find every one of them.

Concretely, with the example names used throughout this document:

| Service | Resource | `dev` | `prod` |
|---|---|---|---|
| **FrontEnd** | S3 bucket | `lms-frontend-dev` | `lms-frontend-prod` |
| | CloudFront distribution | `E<dev-id>` | `E<prod-id>` |
| | API URL baked into bundle | dev API URL | prod API URL |
| **BackEnd** | ECR repository | `lms-backend-dev` | `lms-backend-prod` |
| | Lambda function | `lms-backend-dev` | `lms-backend-prod` |
| **AI** | ECR repository | `lms-ai-dev` | `lms-ai-prod` |
| | Lambda function | `lms-ai-dev` | `lms-ai-prod` |
| **All** | IAM deploy user | dev-scoped keys | prod-scoped keys |
| | Region | may differ | may differ |

That means **two S3 buckets and two CloudFront distributions** for the frontend
— each distribution's origin pointing at its own bucket — and separate ECR
repositories and Lambda functions for both the backend and the AI service. Ten
AWS resources in total, plus the two IAM users.

Each deploy workflow starts with a **"Verify environment configuration"** step
that fails immediately, naming the missing keys, if the selected environment has
not had all of its secrets set. This is what stops the most likely mistake:
configuring `dev` fully, leaving a gap in `prod`, and only finding out
mid-deploy. It also rejects an `ECR_REPOSITORY_*` that was pasted as a full
registry URI and an `S3_BUCKET_FRONTEND` that was pasted with an `s3://` prefix.

> **Give the two IAM users separate, non-overlapping permissions.** The policy in
> §3.1 is written per-environment for this reason — if the `dev` user's policy
> also grants access to the prod resources, a mis-selected environment input can
> still write to production. Scoping each user to only its own environment's ARNs
> turns that mistake into a permissions error instead of an outage.

### 2.4 Branch policy — deliberately none

There is **no branch protection and no branch restriction anywhere** in this
setup, by design:

- Neither environment sets a **Deployment branches** rule, so `prod` deploys
  from any branch, exactly like `dev`. Pick whatever branch you want in the
  *"Use workflow from"* dropdown and it will build and ship.
- No required status checks on `main`. `build-check.yml` still runs on
  Dependabot PRs and still reports pass/fail on the PR, but nothing stops a red
  check from being merged.

Two consequences to be aware of, since nothing else is guarding them:

- **Anyone who can run the workflow can deploy to production from any branch.**
  The only remaining gate is the `prod` environment's *Required reviewers*, if
  you enable it (§2.1). That is worth having even without branch rules — it is
  the one control that still applies when any ref can reach prod.
- Because any branch can be shipped, `security.yml` was changed to run on push
  to **every** branch rather than just `main` — otherwise the secret and
  dependency scans would never have seen the code most releases actually
  contain. Superseded pushes on a branch cancel each other, so this costs
  little. The Trivy image gate inside the prod deploy already ran against the
  exact commit being deployed.

### 2.5 Dependabot

`.github/dependabot.yml` is picked up automatically. It covers:

| Ecosystem | Directory | Covers |
|---|---|---|
| `bun` | `/` | the whole Bun workspace via root `bun.lock` |
| `uv` | `/ai` | `ai/pyproject.toml` + `ai/uv.lock` |
| `docker` | `/backend`, `/ai` | base image tags |
| `github-actions` | `/` | the actions in these workflows |

`bun` and `uv` are both first-class Dependabot ecosystems, so each reads its own
lockfile directly — no `npm`/`pip` shims involved.

Also enable **Settings → Advanced Security → Dependabot alerts** for notification
coverage alongside the `bun audit` / `uv audit` gates in `security.yml`.

---

## 3. AWS configuration

### 3.1 IAM policy for the deploy user

One IAM user per environment, each with keys stored in the matching GitHub
Environment. Minimum policy:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "EcrPush",
      "Effect": "Allow",
      "Action": [
        "ecr:GetAuthorizationToken",
        "ecr:BatchCheckLayerAvailability",
        "ecr:InitiateLayerUpload",
        "ecr:UploadLayerPart",
        "ecr:CompleteLayerUpload",
        "ecr:PutImage",
        "ecr:BatchGetImage",
        "ecr:GetDownloadUrlForLayer"
      ],
      "Resource": [
        "arn:aws:ecr:REGION:ACCOUNT_ID:repository/lms-backend-ENV",
        "arn:aws:ecr:REGION:ACCOUNT_ID:repository/lms-ai-ENV"
      ]
    },
    {
      "Sid": "EcrAuthAndPublicPullForTrivy",
      "Effect": "Allow",
      "Action": [
        "ecr:GetAuthorizationToken",
        "ecr-public:GetAuthorizationToken",
        "sts:GetServiceBearerToken"
      ],
      "Resource": "*"
    },
    {
      "Sid": "LambdaDeploy",
      "Effect": "Allow",
      "Action": [
        "lambda:UpdateFunctionCode",
        "lambda:GetFunction",
        "lambda:GetFunctionConfiguration"
      ],
      "Resource": [
        "arn:aws:lambda:REGION:ACCOUNT_ID:function:lms-backend-ENV",
        "arn:aws:lambda:REGION:ACCOUNT_ID:function:lms-ai-ENV"
      ]
    },
    {
      "Sid": "FrontendPublish",
      "Effect": "Allow",
      "Action": ["s3:ListBucket"],
      "Resource": "arn:aws:s3:::lms-frontend-ENV"
    },
    {
      "Sid": "FrontendObjects",
      "Effect": "Allow",
      "Action": ["s3:PutObject", "s3:DeleteObject", "s3:GetObject"],
      "Resource": "arn:aws:s3:::lms-frontend-ENV/*"
    },
    {
      "Sid": "CloudFrontInvalidate",
      "Effect": "Allow",
      "Action": [
        "cloudfront:CreateInvalidation",
        "cloudfront:GetInvalidation"
      ],
      "Resource": "arn:aws:cloudfront::ACCOUNT_ID:distribution/DISTRIBUTION_ID"
    }
  ]
}
```

`ecr-public:GetAuthorizationToken` + `sts:GetServiceBearerToken` are needed for
the Trivy steps. Anonymous `public.ecr.aws` pulls are rate-limited and GitHub's
shared runner IPs routinely hit that limit; authenticating avoids
`toomanyrequests: Rate exceeded`. `cloudfront:GetInvalidation` is needed for the
`wait invalidation-completed` call.

### 3.2 ECR repositories

Create four (two per environment):

```
lms-backend-dev   lms-backend-prod
lms-ai-dev        lms-ai-prod
```

Set a **lifecycle policy** on each — every deploy pushes a new `:<sha>` tag and
untagged layers accumulate quickly. A sane starting point: expire untagged
images after 1 day, and keep the last 10 tagged images.

### 3.3 Lambda functions

Create **four** — one backend and one AI function per environment:

```
lms-backend-dev   lms-backend-prod
lms-ai-dev        lms-ai-prod
```

Each must exist as **package type = Image** before the first deploy. The
workflow only calls `update-function-code`; it does not create the function.
Bootstrap each once with any placeholder image, then let the pipeline take over.

Point each function at its **own** environment's ECR repository, and give each
its own execution role and its own set of environment variables (a dev database
URL for the dev functions, a prod one for the prod functions). The settings
table below applies to both environments; only the values differ.

| Setting | BackEnd | AI |
|---|---|---|
| Package type | Image | Image |
| Architecture | **x86_64** | **x86_64** |
| Memory | 512–1024 MB | 2048–3008 MB (ffmpeg + LLM payloads) |
| Timeout | 30 s | 300–900 s |
| Ephemeral storage | 512 MB | 2048–10240 MB (video scratch space) |

> **Architecture must be `x86_64`.** Both workflows build
> `platforms: linux/amd64`. If a function is set to `arm64` the update is
> accepted and then fails at invoke time with a runtime/exec-format error. If
> you want Graviton, change `platforms:` to `linux/arm64` in both workflows *and*
> switch the functions — they must match.

#### Backend Lambda environment variables

These come from `backend/src/config/env.ts`, which validates them with Zod at
**module load**. A missing one calls `process.exit(1)` during init, so the
function fails on cold start with no useful HTTP response — check CloudWatch.

| Variable | Required | Notes |
|---|---|---|
| `DATABASE_URL` | yes | Postgres URL |
| `CLOUDFRONT_BASE_URL` | yes | must be a valid URL |
| `AI_SERVICE_URL` | yes | the AI Lambda's function URL / API Gateway URL |
| `JWT_SECRET_KEY` | yes | — |
| `JWT_EXPIRY` | no | defaults to `7d` |
| `SMTP_EMAIL_USER` | yes | must be a valid email |
| `SMTP_EMAIL_PASSWORD` | yes | — |
| `SMTP_HOST` | no | defaults to `smtp.gmail.com` |
| `SMTP_PORT` | no | defaults to `587` |
| `AWS_S3_BUCKET_NAME` | yes | asset bucket (not the frontend bucket) |
| `AWS_CF_KEY_PAIR_ID` | yes | CloudFront signed-URL key pair |
| `AWS_CF_PRIVATE_KEY` | yes | PEM body; newlines must survive — see below |
| `VALKEY_URL` | no | optional cache |
| `SENTRY_DSN` | no | **omitting it silently disables all backend monitoring** — see below |
| `SENTRY_TRACES_SAMPLE_RATE` | no | 0–1; defaults to `1` in dev, `0.1` in production |
| `SENTRY_RELEASE` | no | **set automatically** — baked into the image as the commit SHA by the deploy workflow. Only set it on the function to override |
| `CORS_ORIGINS` | yes | comma-separated; must include the frontend origin |
| `NODE_ENV` | recommended | set `development` on the **dev** function, `production` on prod — see below |

Three of these need care:

- **`NODE_ENV` should be set per function, not baked into the image.** A Lambda
  function's environment variables **override** the image's `ENV`, so the same
  image can serve both environments: set `NODE_ENV=development` on the dev
  function and `production` on the prod one, and nothing needs rebuilding.

  This matters because `NODE_ENV` is not cosmetic here — `src/index.ts` only
  mounts `/openapi.json` and the `/docs` Scalar UI when
  `env.NODE_ENV === "development"`. So the dev function gets browsable API docs
  and prod does not.

  The Dockerfile still ships `ENV NODE_ENV=production` as a **fail-safe**, not as
  the intended source of truth: the Zod schema defaults `NODE_ENV` to
  `development`, so a function with the variable unset would publish its API
  docs. Defaulting the image to `production` means the failure mode of
  forgetting is "docs hidden", not "docs public".

- **`AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` are also in the Zod schema,
  but do not set them as Lambda environment variables.** Lambda reserves those
  names and rejects the update. Give the function an **execution role** with the
  S3/CloudFront permissions instead — the AWS SDK picks the role up
  automatically. You will need to make those two fields `.optional()` in
  `backend/src/config/env.ts`, or the boot-time validation fails on Lambda.
- **`AWS_CF_PRIVATE_KEY`** is a multi-line PEM. Lambda environment variables are
  single-line, so store it with literal `\n` escapes and unescape on read, or
  move it to Secrets Manager / SSM Parameter Store and fetch at init.

Anything genuinely secret here (DB URL, JWT key, SMTP password, CF private key)
is better in **Secrets Manager or SSM Parameter Store** than in plain Lambda env
vars, which are visible to anyone with `lambda:GetFunctionConfiguration`.

#### AI Lambda environment variables

From `ai/app/config.py` (pydantic-settings, all default to `""`, so a missing
one fails later at call time rather than at boot):

| Variable | Notes |
|---|---|
| `OPENAI_API_KEY` | — |
| `SARVAM_API_KEY` | — |
| `S3_BUCKET_NAME` | asset bucket |
| `DATABASE_URL` | Postgres URL (asyncpg) |
| `SENTRY_DSN` | **omitting it silently disables all AI monitoring** — see below |
| `SENTRY_ENVIRONMENT` | defaults to `development`; set `production` on the prod function or prod errors are filed under dev |
| `SENTRY_TRACES_SAMPLE_RATE` | 0–1, defaults to `0.1` |

Give this function an execution role with read access to the asset bucket rather
than static keys.

#### Sentry variables fail quietly — check them after every environment change

Both services treat a missing `SENTRY_DSN` as "monitoring intentionally off":
the SDK is never initialised, every capture call becomes a no-op, and the
service starts and serves traffic normally. That is deliberate, so local runs
and un-provisioned environments do not need a Sentry account — but it means a
function provisioned without the variable deploys **green with no error
reporting at all**, and nothing in the logs says so.

So after creating or reprovisioning either function, confirm the DSN is set and
that events actually arrive. Each service uses its **own** Sentry project, so the
two DSNs differ; the frontend's is a *build-time* GitHub secret
(`VITE_SENTRY_DSN`), not a Lambda variable, because Vite bakes it into the
bundle. On the AI function also set `SENTRY_ENVIRONMENT=production`: it defaults
to `development`, so production incidents would otherwise be filed under the dev
environment and miss production alert rules.

### 3.4 Frontend S3 + CloudFront

Build this pair **twice** — the dev and prod sites are fully independent:

```
lms-frontend-dev   ← origin of ← CloudFront distribution E<dev-id>   (e.g. dev.lms.example.com)
lms-frontend-prod  ← origin of ← CloudFront distribution E<prod-id>  (e.g. lms.example.com)
```

Each distribution has exactly one origin: its own bucket. Do not point both
distributions at one bucket and do not share a distribution between
environments — the deploy runs `aws s3 sync --delete`, so a shared bucket means
a dev deploy deletes the production build.

Apply all of the following to **both** distributions:

- **Bucket**: block all public access; serve via CloudFront **Origin Access
  Control (OAC)**, not a public bucket or the legacy website endpoint. Each
  bucket's policy grants read to its own distribution only.
- **SPA routing**: the app is client-side routed, so a deep link like
  `/courses/42` has no S3 object. Add a CloudFront **custom error response**:
  HTTP `403` → response page `/index.html`, response code `200`. Add the same
  for `404` if the origin returns it.
- **Default root object**: `index.html`.
- **Caching** is set by the deploy, not the distribution: hashed assets get
  `max-age=31536000, immutable`; `index.html` gets `no-cache`. Leave the
  distribution's cache policy respecting origin headers.

---

## 4. Security scanning

### `security.yml` — runs on every push, weekly, and on demand

| Job | Tool | Blocking? |
|---|---|---|
| Secrets | gitleaks over full git history | **yes** |
| JS dependencies | `bun audit` | **yes at CRITICAL**; HIGH is reported only |
| Python dependencies | `uv audit` on `ai/uv.lock` | no — advisory |

The JS gate is deliberately set at CRITICAL so an actively-exploited dependency
blocks the build without failing on a pre-existing HIGH backlog. Tighten it to
HIGH once that backlog is triaged.

The Python scan uses `uv audit` (uv's own OSV-backed scanner) against
`ai/uv.lock`, so it audits the exact resolution that ships. It is advisory
because `uv audit` exits 1 on *any* finding and PyPI/OSV advisories carry no
consistent severity rating — there is no "CRITICAL only" threshold to gate on, so
blocking would mean one unfixable advisory stops every build. Drop the
`continue-on-error` in that job to make it strict, or accept individual IDs with
`--ignore-until-fixed <ID>`, which automatically un-ignores them once a fix ships.

It currently reports 2 findings in `pypdf2 3.0.1` (CVE-2023-36464). PyPDF2 is
**discontinued** — one advisory has no fix version at all — so the real remedy is
migrating `pypdf2` → `pypdf` in `ai/pyproject.toml`.

### Image scanning — inside the deploy workflows, **prod only**

Container images only exist at deploy time, so Trivy runs there rather than in
`security.yml`. On a `prod` deploy of backend or AI:

1. The image is pushed to ECR.
2. Trivy scans it (`--ignore-unfixed`, honouring `/.trivyignore`).
3. An HTML + JSON report is uploaded as a run artifact — **Summary → Artifacts**.
4. Any fixable CRITICAL/HIGH fails the job **before** `update-function-code`.

So a vulnerable image can reach ECR but is never promoted to running code. `dev`
deploys skip all of this and stay fast.

To accept a specific CVE that has no fix, add its ID to `/.trivyignore` with a
reason, exposure note and exit plan — the file documents the required format.
To make the gate advisory while burning down a backlog, change `--exit-code 1`
to `0` in the "Enforce CRITICAL/HIGH gate" step; the report still uploads.

---

## 5. Docker images

### `backend/Dockerfile`

Build context is the **repo root**, because `@lms/backend` imports the
`@lms/shared` workspace — the workflow passes `context: .` with
`file: backend/Dockerfile`. (The AI image uses `context: ./ai` because that
service shares nothing; the asymmetry is deliberate.)

**The runtime is Bun, not Node.** Bun has no Lambda runtime interface client, so
the image uses the **AWS Lambda Web Adapter**: it is copied to
`/opt/extensions/lambda-adapter`, registers as an external extension, ships its
own RIC, and translates each Lambda invocation into an ordinary HTTP request
against `$PORT`. The adapter binary is statically linked (verified: `ELF 64-bit,
statically linked, stripped`), so it runs unchanged on the musl/Alpine Bun base.

This works because `backend/src/index.ts` ends in `export default app`, and Bun
serves any default export exposing `fetch()`. `ENV PORT=8080` lines Bun's
listening port up with the adapter's default (`AWS_LWA_PORT`, falling back to
`PORT`). The `export const handler = handle(app)` in that file is **unused** under
this runtime — it was for the Node/zip deploy and can be removed once nothing
else depends on it.

Two consequences worth knowing:

- The final image is `oven/bun:1.3-alpine` (~110 MB) plus one 1.6 MB bundle,
  which is *smaller* than the AWS Lambda Node.js base image would have been.
- The build runs the repo's own `bun run build:backend`, so a local build and a
  CI build cannot drift apart.

`--external pg-native` is **not** needed, and is not used. It is required with
esbuild, which errors on the unresolvable `require('pg-native')` reached through
`pg`'s `require('./native')` branch. Bun's bundler instead replaces the
unresolvable module with a stub that throws only *if invoked* — and it never is,
because it sits behind the lazily-evaluated `pg.native` getter. Verified by
building both with and without the flag; both succeed.

### `ai/Dockerfile`

Three stages. The single-stage original shipped the dnf package database and
cache, the `tar`/`xz` packages, the downloaded tarball, the extracted ffmpeg tree
and the uv binary. Each now lives in a throwaway stage; only artefacts move
forward. Only the `ffmpeg` binary is kept — ffprobe and ffplay are never called.

**The ffmpeg build was switched from BtbN `gpl` to BtbN `lgpl` — the single largest
size win available here (−28 MB):**

| Build | `ffmpeg` binary | Host | Usable? |
|---|---|---|---|
| BtbN `linux64-gpl` (original) | 139.5 MB | GitHub | yes |
| **BtbN `linux64-lgpl`** (current) | **111.2 MB** | GitHub | **yes** |
| johnvansickle static | 76.1 MB | johnvansickle.com | **no — blocked from Actions** |
| mwader/static-ffmpeg | 133.2 MB | Docker Hub | yes, but larger |
| BtbN `lgpl-shared` | 139 MB (bin+libs) | GitHub | no gain, needs `LD_LIBRARY_PATH` |

All measured, not estimated. The smaller johnvansickle build was tried first and
**reverted**: it serves an HTML page rather than the tarball to GitHub runner IPs, which
failed the build with nothing but `xz: (stdin): File format not recognized`. The stage
now downloads to a file and runs `xz -t` on it before extracting, so a future
bot-block or outage reports the actual payload instead of a codec error.

What makes the lgpl choice safe:

- `extractor.py` runs `ffmpeg -i pipe:0 -vn -acodec pcm_s16le -ar 16000 -ac 1 -f
  wav pipe:1` — demux, audio decode, native PCM encode. Every codec on that path
  is native LGPL ffmpeg code, so the GPL encoders (x264/x265) that make up most
  of the difference were never reachable.
- The binary is dynamically linked against glibc, which is fine: it is extracted in
  an Alpine stage (never executed there) and runs in the Amazon Linux 2023 final
  stage, which has glibc 2.34.

`FFMPEG_URL` is an `ARG`, so it can be overridden at build time. It points at the
rolling `latest` tag because only that tag has stable filenames — BtbN's dated
releases embed a git hash in the asset name (e.g.
`ffmpeg-n8.1.2-34-g9b6c8969e0-linux64-lgpl-8.1.tar.xz`), so they cannot be
templated from a tag alone.

`boto3`/`botocore` (~80 MB) are **deliberately kept** even though the Lambda
Python base image already includes a copy. AWS's own runtime documentation
recommends against relying on the bundled SDK: *"to maintain full control of your
dependencies, and to maximize backward compatibility during automatic runtime
updates, we recommend that you always include the SDK modules your code uses."*
An 80 MB saving is not worth having `boto3.client("s3")` silently change version
under you during a base image refresh.

Dependencies install from **`ai/uv.lock`**, not from `pyproject.toml` directly:
the build runs `uv export --locked` (which fails if the lockfile is stale) and
installs the resulting fully hash-pinned requirements. So the image, `uv audit`
in `security.yml`, and Dependabot's `uv` ecosystem all read the same lockfile.
**`ai/uv.lock` must be committed** — the build fails without it.

### Build caching

Both builds use `cache-from`/`cache-to: type=gha` with a **per-service `scope`**
so the backend and AI builds cannot evict each other from the shared 10 GB
Actions cache. `mode=max` caches intermediate stages, which is what lets
`bun install` and the uv install be skipped on later runs.

`build-check.yml` uses `cache-from` only — never `cache-to` — so an untrusted PR
branch cannot poison the cache the deploy workflows read.

---

## 6. First-run checklist

Per environment (do the whole list twice — once for `dev`, once for `prod` —
with **different resources each time**, per §2.3):

1. [ ] Environment created in **Settings → Environments**, *Deployment
       branches* left at **No restriction**.
2. [ ] All 10 secrets set on this environment, pointing at **this**
       environment's resources only.
3. [ ] ECR repos created — `lms-backend-<env>`, `lms-ai-<env>` — with lifecycle
       policies.
4. [ ] Lambda functions created — `lms-backend-<env>`, `lms-ai-<env>` — as
       **package type = Image**, **x86_64**.
5. [ ] Lambda env vars + execution roles set (§3.3), including the
       `AWS_ACCESS_KEY_ID`/`AWS_SECRET_ACCESS_KEY` caveat.
6. [ ] Frontend bucket `lms-frontend-<env>` + its own CloudFront distribution
       with OAC and a 403→`/index.html` error response.
7. [ ] IAM deploy user for this environment, scoped to **only** these ARNs.

Once, for the repo:

8. [ ] Dependabot alerts enabled.
9. [ ] Optional: *Required reviewers* on the `prod` environment — the only
       remaining production gate, since there is no branch restriction (§2.4).

Then:

10. [ ] Run `initial-workflow-run.yml` against `dev` with one service ticked.
11. [ ] Run it again against `prod` with one service ticked, and confirm in the
        AWS console that it landed on the **prod** resources and left the dev
        ones untouched. This is the check that proves the two environments are
        genuinely separate.

---

## 7. Common failures

| Symptom | Cause |
|---|---|
| `The image manifest ... is not supported` on Lambda update | Attestations attached — `provenance: false` was removed |
| `exec format error` at invoke | Function is `arm64` but image is `linux/amd64` |
| `repository ... does not exist` on push | `ECR_REPOSITORY_*` holds a full URI instead of the bare repo name |
| `toomanyrequests: Rate exceeded` in a Trivy step | The ECR Public login step was skipped or the IAM user lacks `ecr-public:GetAuthorizationToken` |
| `ResourceConflictException` on a repeat deploy | A previous update was still settling — the `lambda wait function-updated` step prevents this |
| Frontend deploys but shows the old app | CloudFront invalidation failed, or `index.html` was uploaded with the immutable header (wrong sync order) |
| Backend cold-starts then dies with no response | Zod env validation failed at import — check CloudWatch for `Invalid environment variables` |
| Deep link 404s on the SPA | Missing CloudFront 403→`/index.html` custom error response |
| Dependabot opens no Bun PRs | Ecosystem must be `npm`, not `bun` |
| `Environment 'prod' is missing: ...` | The preflight step — that secret was set on `dev` but not on `prod` |
| A deploy lands on the wrong environment's resources | Both environments were given the same secret values; check §2.3 and scope each IAM user to its own ARNs |
