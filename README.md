# QuickSight Assets Portal

[![Release](https://img.shields.io/github/v/release/yeahthisisrob/quicksight-portal)](https://github.com/yeahthisisrob/quicksight-portal/releases)
[![Build](https://github.com/yeahthisisrob/quicksight-portal/actions/workflows/build.yml/badge.svg)](https://github.com/yeahthisisrob/quicksight-portal/actions/workflows/build.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

A self-hosted control plane for Amazon QuickSight that **authors as well as administers**. Ask for a dashboard in a sentence and get a checked plan and a wireframe before anything is written. Create a dataset from a SQL query and see its columns, the datasets that already read the same table, and the governed listing it will link to, before it exists. Open a dashboard QuickSight refuses to save and fix it on a canvas. Run a fix across every asset in the account, previewed first. Underneath: every dashboard, analysis, dataset, data source, theme, folder, user and group, with lineage, activity, health, safe export and restore, and the same API for people, scripts and agents. One CDK command deploys it into your own AWS account, and no data leaves it.

![The Assistant: a prepared change, and where each calculated field it adds belongs](docs/screenshots/assistant-plan.png)

## What it does

### The Assistant makes, the Studio fixes

**The Assistant** (Author page) is where things get made and moved. It finds data through the portal's context graph, draws a plan with a wireframe, and prepares each write for you to run; nothing runs until you click. It can:

- build a new analysis or dashboard from a brief, on existing datasets or on ones it creates;
- **create a dataset** from a custom SQL query, a table, or a published SMUS listing, through the data source you name or the one most used; it asks when more than one could serve;
- copy an asset onto other datasets, migrate it onto a layout standard, convert chart types;
- tag, file, share and grant across many assets at once.

**The Studio** edits and fixes what already exists, by hand and deterministically. No model is asked anything:

- **Editor** - the asset on a canvas with its issues first: a column the dataset no longer has, an undeclared parameter, a dataset that is gone, each with the fix already applied to the canvas. Retitle, retype, move, resize, duplicate or remove visuals; rename sheets; see the datasets it reads and the SMUS asset that governs each; save over the asset or as a named copy. Datasets open here too: where they read from, what reads them, which other datasets read the same tables, and archived ones restore from here.
- **Templates** - what the organisation reuses: filter bars, visual templates, calculated-field templates, layout standards, and the calculated-field naming standard the Assistant follows.
- **Playbooks** - fixes across the whole account: scope, gates, a plan per asset, a preview job, then a run with one row per asset. Most are specs you write from generic conditions and steps; steps that need judgement ask a model, and every answer is checked before it counts.

![The Studio editor: the canvas, the inspector and the change count](docs/screenshots/author-editor.png)

![The Studio editor: the issues QuickSight would refuse, each with its fix](docs/screenshots/author-repair.png)

### Datasets from nothing, with the facts in front of you

`POST /api/authoring/datasets/preview` settles everything a create would write and writes nothing: the data source and its engine, the table or query, the columns and where they came from, the datasets that **already read the same table** (as a table or inside a query), the SMUS listing the new dataset will be linked to, and the folders it will be filed in. QuickSight needs every column of a custom SQL dataset declared, and its console learns them by running the query; the portal does the same through Athena for an Athena data source, reading no rows, and takes declared columns for any other engine. The create writes exactly what the preview showed, owned by the person who ran it, filed and tagged. New datasets are SPICE unless the request says direct query or Settings changes the default, and an existing dataset switches either way in the Studio or through the API, with nothing else about it touched. A table or a listing is read as `SELECT * FROM` it, the query people open and extend, and every dataset is written in QuickSight's **new data prep experience**. A dataset built in the legacy experience, which cannot be opened in the new data prep or be the parent of a new dataset and which QuickSight offers no upgrade for, is moved from the Studio or the API: a twin with the same tables, its logical tables rewritten as the new pipeline, the same audience, tags, folders and schedules, and every dashboard and analysis reading it repointed in the same call.

### SageMaker Unified Studio is a link, not a place

The portal reads the published catalog of a SMUS (DataZone) domain: each listing with its project, the Glue table and columns from its metadata forms, glossary terms, and the QuickSight datasets already reading it. A dataset is linked to a listing by what it reads, the table behind the listing named as the table or in the SQL, by one matcher the Datasets page, the catalog and the Assistant all share. Nothing is created in SMUS, and the one thing ever written there, a table's descriptions, is off unless you turn on the metadata sync below. Everything works without SMUS; with it, governed data is where the Assistant starts.

**Exported, not live.** Like QuickSight, SMUS is read by an export job, never on a page request. The SMUS export sweeps the domain once, scoped to the projects selected in Settings, and writes one snapshot: projects, listings with their forms and columns, and how the sweep went, including which role called DataZone and whether the domain knows it. Give the portal a seat in the domain once, with admin credentials:

```bash
just smus-grant dzd_xxxx                          # every project
just smus-grant dzd_xxxx "analytics_prod,analytics_dev"
```

![Operations: the SMUS export](docs/screenshots/operations-smus.png)

### Metadata sync: one description, in Glue and in SMUS

AWS keeps what a table and its columns mean in two places and copies it between neither. A Glue table carries column comments and a description, which Athena, Spark and QuickSight read. Its SMUS asset carries business names and descriptions, which is what people browse. An edit in one never reaches the other, and a table dropped and created again starts blank. Until AWS offers one plane, the portal can be the bridge. **It is off by default**: this is the one thing in the portal that writes outside QuickSight, so a deployment turns it on.

For every table the SMUS export knows, the sync compares three things: the text the portal keeps for it, what Glue and each of its SMUS assets showed after the last sync, and what they show now.

- **An edit is adopted.** Text changed by hand in Glue or in SMUS becomes the kept text and is copied to the other.
- **Missing text is put back.** A table or an asset that was created again gets its descriptions back on the next run. An empty field is never read as an edit, so text is not lost because a copy lost it.
- **A conflict writes nothing.** A field edited differently in two places since the last sync is shown on the card with what each place says, and stays as it is everywhere until someone picks.
- **A preview writes nothing.** It reports what a run would adopt and write, table by table.

**Which tables.** The sync has its own scope, apart from what the portal reads. Under Settings › Metadata sync, pick the **projects to sync**: every table asset each one owns is covered, published or not, usually the projects that produce your tables. **Also sync the portal's published listings** (on by default) adds the listings of the projects the portal reads (Settings › SMUS), such as contract views. A project appears in the picker once the portal's role is a member of it, which the sync needs anyway; a project id can also be pasted. **A view follows its table.** A view that selects from exactly one table in scope is a pointer to it, so its SMUS asset is synced as one more asset of that table, for the columns the view has. Describe a pipeline table once, in Glue or in SMUS, and the words reach its Glue comments, its own asset and the asset of each view published over it. A view over several tables in scope is left alone, and a view's own Glue text is never written.

Glue takes column comments (cut to its 255 characters) and the table description; nothing else about the table is touched, and a write is retried when a load commits in between. SMUS takes the asset's name and description and its column business metadata form, with every other form sent back as it was, and a published asset is published again. Business names live in SMUS alone and are kept so a recreated asset gets them back. The kept text is one small document per table in the portal's bucket: no database, no queue, no extra function. It runs on the worker the exports already use, on demand from **Operations › Metadata sync** or on a cadence from Settings › Schedules.

A preview needs only to read: the portal's role must see the tables in Lake Formation and have its seat in the SMUS domain. Writing takes three more grants and a switch:

```bash
# 1. Deploy with the write access (glue:UpdateTable, and revising and publishing SMUS assets)
cd infrastructure/cdk && npx cdk deploy -c metadataSync=true   # or "metadataSync": true in cdk.context.json, then just deploy

# 2. Make the role a contributor of each project whose assets it should write, or whose own assets it should cover
just smus-grant dzd_xxxx "analytics_prod" us-east-1 QuicksightPortalStack PROJECT_CONTRIBUTOR

# 3. As a data lake admin, let the role describe and alter the tables (per database; no SELECT)
just metadata-sync-grant published_prod
```

**Who wins, and what a steward does.** An edit made in one place is adopted and copied to the rest; an empty field never overwrites text. A field edited in two places since the last sync, or text found in a place the sync had never written, is a conflict, and **Settings › Metadata sync › When two places disagree** says who settles it: a person (the default), or a rule that SMUS or Glue always wins, which writes the other over and records what lost. A rule still leaves a field to a person when the winning place itself says two things. **Data catalog › Explore** is where that person works. It is the whole catalog as one list whose grain changes: projects, databases, tables, the columns QuickSight datasets expose, and the datasets. Across the top is the line a table travels, from the lake to a dashboard (every table, published in SMUS, read by a dataset, on a dashboard); each step says how many get that far and how well described they are, and clicking one keeps only what reaches it. One filter bar sits under it: chips for state (needs a person, failed, to write, not described, partly, described), and pick-several lists for project, database, dataset and when the text last changed. A pick holds when the grain changes, and clicking a project, database or dataset is the same as picking it and stepping down. Any column sorts, **Last change** among them. A table opens beside the list, read live: the asset it is published as and the datasets reading it, then each field place by place with what does not match marked, each conflict with a button to keep what one place says or to write your own, the table's history, and **Sync this table**, which writes that one table without waiting for the next pass. On the Columns grain each column also says how its description stands across Glue and SMUS (in step, says different things, missing in a place, waiting for a pick, not described), which filters and sorts like anything else. A column opens the same way, with every dataset that exposes it and the calculated fields that read it. The explorer shows only what it has to go on: without SageMaker Unified Studio it lists the columns and datasets QuickSight has, and before a metadata sync pass it lists the tables without the description states and sync actions. **Sync these** syncs whatever the filters leave, up to ten thousand tables at once, and the icon on a project or database row syncs every table under it; both ask first, offer to only read the tables again, and run as one job that leaves fields waiting for a pick alone. Descriptions themselves are written where they live, in Glue or in SMUS. The Operations card also keeps a line for each past preview and run.

Then turn on **Settings › Metadata sync**. The card on **Operations** says what is synced and checks, before any pass, what the role may do: whether the write access is deployed, whether it has a seat in each project picked, and per database whether Lake Formation lets it read (DESCRIBE) and write (ALTER) the tables. Each thing missing comes with the command that fixes it. A grant that is missing does not fail the run. The card groups what was refused by what is missing, the deploy flag, the Lake Formation grant or the project seat, with the tables it was refused on and the command that fixes it, and those tables are tried again next time.

### The context graph and search

Everything the portal knows is one graph: projects, listings and their columns, datasets and their columns, data sources, calculated fields, analyses, dashboards, visuals, themes, folders, templates, and the relationships between them down to field lineage (which listing column a dataset column carries through renames, which calculated fields read it, which visuals show it). `GET /api/context/search`, `.../entities/{id}` and `.../entities/{id}/related` are shaped like AWS Context so an agent can move over when that exists. Cmd+K anywhere is the same search for people: ranked, in plain words, with why each hit matched, and calculated fields match on their expressions.

![Search: the command palette](docs/screenshots/search-palette.png)

### Catalog: every calculated field in the account

One row per distinct expression, with where it is defined, the datasets and SMUS listings it lives on, how many dashboards, analyses and visuals use it, and a conflict badge wherever one name carries several expressions. One click opens lineage both ways, down to the visual. Each field carries its kind (row-level, aggregate, level-aware, table calculation), its stage in QuickSight's order of evaluation, and whether SPICE can materialise it, so the Assistant and the planner put each calculated field where the organisation's guidance says it belongs. Plain columns tie back to their SMUS column through renames, and the catalog says which of the two things went wrong when they cannot. Both QuickSight data prep experiences are read and written, so a dataset built in the new experience keeps its steps through every edit.

![Catalog: every calculated field on the asset grid, with where it is defined, its variants and its usage](docs/screenshots/catalog-calculated-fields.png)

![Catalog: a calculated field's lineage both ways, tied to SMUS](docs/screenshots/catalog-calculated-field-detail.png)

### The planner: a model proposes, code decides

The natural-language part is deliberately small. What a person asks for becomes structured data at the first step (every filter, every visual, the target), and code holds the build to it: a plan with a filter the preview did not build is never shown. A model is asked narrow questions and answers JSON against a schema; everything else is deterministic TypeScript: what a definition references, whether a target satisfies it, the rewrite itself. **Nothing is applied by a model.** A person, a CLI or an agent reads the plan and runs it.

A filter needs no planner at all. "Add a region filter to Sales review" is read once by the quick model, then code reads the analysis's own sheets, visuals and dataset columns, asks which visuals it should narrow when the ask did not say (the real sheets and visuals are the options, as cards), and draws the plan from the answer with the filter placed on the dataset that has the column. Seconds, not a planner round.

| Provider                           | Use                                                                                                                           |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| **Amazon Bedrock** (Converse API)  | Production. Any Bedrock model with tool use; cross-region inference profiles by default. Your data never leaves your account. |
| Local **Claude** or **Codex** CLI  | Development. The planner runs through your own logged-in CLI with no cloud credentials. Never used inside Lambda.             |
| Any **OpenAI-compatible** endpoint | Grok, OpenAI, or a gateway, via `PLANNER_BASE_URL`.                                                                           |

The provider and model are settings, not a redeploy, and the Assistant lets each person pick the model for a conversation, with list prices beside each.

### Wireframes

Any dashboard or analysis renders as a wireframe from its cached definition: sheets, every visual as a card in its real grid position, its type, title and field wells, with each visual's p90 load time and failures from CloudWatch. Close to QuickSight's look without pretending to be it, and never showing data. The same renderer draws the Assistant's plans.

![Wireframe of a dashboard](docs/screenshots/wireframe-dialog.png)

### Themes

Themes are an asset type end to end: listed with their colors and how many dashboards wear each, applied to one asset or across the account with a playbook, and drafted from a picture of a brand, a logo or a layout. A default theme in Settings dresses everything the portal builds.

### Administration and operations

- **Full inventory** of dashboards, analyses, datasets, data sources, themes, folders, users and groups, with server-side search, sorting and pagination, bulk tag, folder and delete operations with per-item results, and CSV export.
- **Edit dataset sources** in place (schema, table, custom SQL, data source) and **change datasets** from any dashboard or analysis row.
- **Datasets reading the same table** are counted on every row of the Datasets page, filterable, and listed in the Studio's dataset view with one click to open each: the candidates for consolidating onto one definition.
- **The assistant says what it understood first**: one quick, low-effort model call reads the message and states, in a sentence, what will happen; the sentence shows at once and heads the answer. A visual or layout change to a named analysis or dashboard then goes straight to the planner, with the asset and its datasets resolved from the context graph by code, and no conversation rounds in between.
- **Every answer shows its work, as it happens**: each step is logged on the job as it is taken and listed under the status line while the answer is worked on, with the model's own note of what it is doing. Afterwards the "Looked at" chip opens the full trace: every call and every model turn, in order, each with what it was for, how it went and how long it took, down to the planner's own steps.
- **A plan drafted from inside the worker runs there**: the planner job the assistant creates starts in the same invocation instead of through the queue, so it never waits on a second, cold Lambda.
- **Copy or in place is a setting, not the model's call**: Settings › Authoring says whether a change to an existing analysis or dashboard is made on a copy (the safe default) or to the asset itself; an ask that says which wins, and every plan says what it did. A copy with no name takes the next version of the original's (v2, v3...), never a chain of suffixes.
- **Layout as blocks**: an edit says where a tile goes in words (at the bottom, beside or below another) and how big (small to full), and the sheet is laid out again with rows packed and nothing overlapping. Default tiles are compact, since every visual scrolls: a table is full width and twelve rows, a chart half width and ten.
- **What is learned is kept, by id**: a knowledge store in the portal table holds notes on every thing in the account by its graph entity id (an asset, a visual, a dataset column, a calculated field), so they survive renames, copies and rebuilds. Every write the portal makes leaves its change list as notes on the asset and the visuals it touched, and a copy records where it came from. What a person tells the assistant ("revenue there is net of returns", "the one finance reads is the Finance copy") is kept on that thing in their words. What a model reads into an asset is a draft until a person confirms it, and only confirmed notes reach the planner, which reads them on every plan for the asset, its visuals, its datasets and their columns. The Studio editor's Notes panel shows them per asset and per visual; the Knowledge view on the Author page is the account-wide review: open questions to answer, readings to confirm, and what is known.
- **Learn what an asset is for**: "learn Sales review and ask me what you don't understand" in the assistant, "Learn it" in the editor, or the "Learn what the busy dashboards and analyses are for" playbook across the account. One model call over the outline and the columns drafts what the asset and each visual are for and lists what the definition cannot tell; the answers go in once and are known from then on.
- **Which data prep experience** built each dataset is a column and a filter on the Datasets page and a chip in the Data Catalog, so the legacy ones that still need moving are one click away.
- **Health** on the lists: 30-day views, p90 load time and visual errors for dashboards; refresh runs, p90 ingestion latency and error rows for datasets. One batched CloudWatch read per page.
- **Schedules** - Settings › Schedules runs the SMUS export, the metadata sync (when it is turned on), the Smart Sync export and the activity refresh by themselves every 4, 6, 12 or 24 hours (manual by default). One hourly timer reads the cadences and starts at most one run that is due, SMUS first, then the metadata sync, then the export, then activity, never beside a running export; the section shows when each last completed and when the next is due. Every summary is the design system's StatStrip (the cache, the SMUS snapshot, the archive, the jobs in view, the activity refresh, the catalog's counts): numbers only, never controls. Settings, Operations, the Data Catalog and Author are each one section at a time, listed on the left (the design system's SectionNav, with the Studio's editor, templates, playbooks and knowledge nested under Author) and named in the URL; Settings counts unsaved changes per section.
- **Version history** - every dashboard, analysis and dataset keeps the definitions it has been through: a version is kept whenever an export, a refresh or a portal write finds the definition changed (timestamps and status do not count), in the metadata bucket under `history/` with an index row in the portal table saying when, who (a person when the portal wrote it, "Outside the portal" when Smart Sync found the change) and what changed in words (visuals added, moved or removed, calculated fields changed, a dataset's query or columns). Any version compares with the one before, any other, or what is live now, in words and side by side as JSON; any version can be put back, as a new version, so nothing is lost. The History panel in the Studio editor, "Version history" on every asset row, and Operations › History (what changed lately across the account) show it; the assistant sees the last versions of anything it reads and can list, compare and propose a rollback through the API. Settings › History sets how many versions each asset keeps.
- **Folders, in full** - the Folders page makes new folders (at the top or inside another), shares one with people and groups at a role (viewer, author, admin, read live from QuickSight), and deletes one (its assets are taken out first and kept). The assistant can do the same through the API. A deleted analysis that QuickSight still holds in its recovery window is restored through that recovery under its own id, with the archive's repairs and edits written over it, instead of being refused.
- **Refresh now, and on a schedule** - a SPICE dataset is refreshed from its row menu, from its refresh dialog, from the Studio's Refreshes panel, or by the assistant, and the ingestion shows in Operations at once. The same dialog reads the dataset's refresh schedules live from QuickSight and adds, changes or removes them (every 15 or 30 minutes, hourly, daily, weekly on a day, monthly on a date; full or incremental; time and timezone); the export that carries them is refreshed after every change.
- **Smart Sync export** - incremental, touching only what changed in QuickSight; checkpointed across Lambda invocations; one export at a time under an atomic lock; self-healing from the exports already in S3.
- **Archive and restore** - what the portal deletes is kept with its audience, theme and tags, and comes back through the same checks as a transform.
- **Activity timeline** - every change in the account from CloudTrail on one timeline, with the portal's own writes attributed to the person or the API key behind them, so a change made by an agent reads "Portal · API key claude cli" and filters as made by agents. Assets the portal writes carry `portal:authored-by`, `portal:channel` and `portal:at` tags.
- **Tags, permissions, folders, users, groups** - browse and edit, inspect who can see what, filter any asset page by a user's access.
- **Settings** - in DynamoDB with a fallback to the environment, each value showing where it came from; per-organisation authoring guidance, tag standards, default folders and theme; how hard the thinking models think (medium by default, so a plan answers in seconds rather than a minute a step); an Athena access check that shows which governed databases the portal's role can read and the exact Lake Formation grant for an admin to run.
- **Parity** - a page that tracks what the AWS console offers against what the portal does, row by row.

![Version history: who changed what, compared with the version before, and put back with one click](docs/screenshots/version-history.png)

![Operations › History: what changed lately across the account](docs/screenshots/operations-history.png)

![Knowledge: what people and the portal know about every thing in the account](docs/screenshots/knowledge.png)

![Settings › Schedules: runs the portal starts by itself](docs/screenshots/settings.png)

![Folders: who can see or work in one, at a role](docs/screenshots/folder-share.png)

![Datasets: refresh now, and the schedules read live](docs/screenshots/refresh-schedules.png)

![Dashboards with health columns](docs/screenshots/health-dashboards.png)

![Activity timeline](docs/screenshots/timeline.png)

![Operations](docs/screenshots/operations.png)

### One API for people, scripts and agents

Every page is a thin client over the REST API, and an API key gives a CLI, a CI job or an agent the same access a signed-in user has, except for managing keys. A key holder needs nothing from this repository: the API serves its own contract at `GET /api/api-docs/openapi` and the [API guide](docs/api-guide.md) at `GET /api/api-docs/guide`, and the Author page's **API** tab shows every operation with a curl. Responses are held to the contract in every test and at runtime. Anything that can outlive a web request, including every call that asks a model, runs as a job you poll. The Assistant speaks the AG-UI data model over that job: questions come back as interrupts with options, and you answer by resuming.

## Architecture

| Layer          | Technology                                                                                                                                                                                          |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Frontend       | React + TypeScript + MUI on a token-based design system (light and dark), organised by [Feature-Sliced Design](https://feature-sliced.design/), every component in Storybook                        |
| Backend        | Node.js 22 Lambda (TypeScript), organised by Vertical Slice Architecture; slices never import each other, and what several need lives in `shared/`                                                  |
| Models         | Amazon Bedrock (Converse) by default; local Claude or Codex CLI or any OpenAI-compatible endpoint behind the same interface                                                                         |
| API            | HTTP API (API Gateway v2) behind CloudFront (same-origin), contract-first via OpenAPI                                                                                                               |
| Auth           | Cognito user pool; JWT verified in-Lambda on every route; API keys; optional WAF and IP allowlist at the edge                                                                                       |
| State          | **DynamoDB**, one table: the asset catalog, jobs with their logs and items, settings, API keys, the audit log and the template library, every change a single conditional write                     |
| Documents      | **S3**: exported asset definitions (the source of truth), the archive, derived caches (activity, ingestions, fields, the SMUS snapshot), the metadata sync's record per table, each with one writer |
| Jobs           | SQS + a worker Lambda with a self-requeuing continuation for long runs                                                                                                                              |
| Infrastructure | AWS CDK with [cdk-nag](https://github.com/cdklabs/cdk-nag) (AWS Solutions rules) enforced on every synth                                                                                            |

### How a write happens

Every write path, in the UI, the API and the Assistant, is the same two calls: a **preview** that returns what would be written and everything QuickSight would refuse, then an **apply** with the same body that re-checks and writes. The preview for a new analysis is a wireframe; for a dataset, its columns and the datasets it would duplicate; for a playbook, one row per asset. The Assistant can only prepare the apply; a person runs it.

### How an export works

1. The API creates a job record and enqueues a message; the UI starts polling at once.
2. The worker takes the single-export lock, lists assets from QuickSight, and compares against the catalog: changed assets are re-exported, assets parsed by an older parser are re-parsed locally with no API calls, everything else is skipped.
3. Every log line, progress update and checkpoint is one DynamoDB write that doubles as a heartbeat; a dead worker is failed within 30 minutes.
4. Near the Lambda time limit the run checkpoints and requeues itself; a fresh invocation resumes where it stopped.
5. When every asset type finishes, the derived caches rebuild once.

## Quick start

**Prerequisites:** [mise](https://mise.jdx.dev) (`curl https://mise.run | sh`), an AWS account with QuickSight (Enterprise edition for the full API), the AWS CLI with credentials, and Docker Desktop only for local development.

1. **Clone and install**

   ```bash
   git clone https://github.com/yeahthisisrob/quicksight-portal.git
   cd quicksight-portal
   just install
   ```

   `just install` fetches the exact Node, pnpm, lefthook and gitleaks versions pinned in `mise.toml`, installs the workspace and registers the git hooks. Without mise or just yet: `curl https://mise.run | sh && mise install && mise exec -- just install`.

2. **Point at your AWS account**

   ```bash
   export CDK_DEFAULT_ACCOUNT=your-aws-account-id
   export CDK_DEFAULT_REGION=us-east-1
   # or: export AWS_PROFILE=your-profile-name
   ```

3. **Deploy**

   ```bash
   just synth              # review what will be created
   pnpm run cdk:bootstrap  # first time only
   just deploy             # checks, builds, then deploys the stack
   ```

   The stack creates CloudFront + S3 (the SPA), the API and worker Lambdas, Cognito, the SQS export queue and DLQ, and the DynamoDB portal table. Outputs include the **SiteURL**.

   Context flags: `-c enableWaf=false` (WAF is on by default), `-c allowedIpRanges='["1.2.3.4/32"]'` (edge IP allowlist), `-c smusDomainId=dzd_xxxx` (SMUS integration), `-c nag=false` (skip cdk-nag for a one-off synth).

   **Upgrading from 2.35 or earlier** (the catalog moved from S3 files into the portal table): `just deploy`, then `just migrate-portal-table` (safe to run again), then run an export. Once the portal looks right, delete the `cache/<type>.json` and `cache/metadata.json` objects from the metadata bucket and the old `quicksight-portal-jobs-<account>` table.

   **Custom SQL datasets through Athena** need the Lambda role to read the tables a query names and to write the query's results. The stack grants Athena, Glue and Lake Formation access and the results prefix in the metadata bucket. Lake Formation-governed tables (every SMUS listing) stay hidden from the role until a data lake admin grants it, which Athena reports as "table not found". The portal never grants itself: **Settings → Athena access** shows each database as the role sees it and the exact commands for an admin, as a `just` shortcut or as plain AWS CLI calls with the role filled in. Run once per database, as you run `just smus-grant` once:

   ```bash
   just athena-grant published_prod                       # SELECT + DESCRIBE for the role on every table
   just athena-grant "published_prod,published_dev" catalog=123456789012
   ```

   A workgroup that enforces its own results location needs the role granted on that bucket too. Or declare the columns in the request.

4. **Create your first user**

   ```bash
   aws cognito-idp admin-create-user \
     --user-pool-id <UserPoolId from CDK output> \
     --username you@example.com \
     --user-attributes Name=email,Value=you@example.com

   aws cognito-idp admin-add-user-to-group \
     --user-pool-id <UserPoolId from CDK output> \
     --username you@example.com \
     --group-name QuickSightUsers
   ```

   Add admins to the `Admins` group.

5. **Run your first export** - sign in, open **Operations**, and start a **Smart Sync**. The portal fills itself from your QuickSight account.

## Development

Everything runs through [just](https://just.systems) (`just --list` for the full set). Recipes go through `mise exec`, so the pinned toolchain is used whether or not mise is activated in your shell.

```bash
just install      # one-time: toolchain, dependencies, git hooks
just dev          # SAM Local API (:3000) + Vite (:5173) + watchers
just check        # what CI runs: lint, dead code, typecheck, tests, architecture rules
just fix          # apply every safe formatting and lint fix
just contract     # validate the OpenAPI schema and regenerate the shared types
just storybook    # component workshop (:6006)
```

Before the first run, copy the local config templates and fill in your account details and CDK outputs:

```bash
cp frontend/public/config.js.example frontend/public/config.js
cp sam/template.yaml.example sam/template.yaml
cp sam/env.example.json sam/env.json
```

| Concern       | Tool           | Config                                      |
| ------------- | -------------- | ------------------------------------------- |
| Tool versions | mise           | `mise.toml`, `mise.lock`                    |
| Packages      | pnpm workspace | `pnpm-workspace.yaml`, one `pnpm-lock.yaml` |
| Format + lint | Biome          | `biome.jsonc`                               |
| Dead code     | knip           | `knip.jsonc`                                |
| Tasks         | just           | `justfile`                                  |
| Git hooks     | lefthook       | `lefthook.yml`                              |
| Secrets       | gitleaks       | `.gitleaksignore`                           |

Biome formats and lints the whole repo in about 150ms and also enforces the architecture: the backend's Vertical Slice rules (only the adapter layer touches an AWS SDK; only one file touches DynamoDB) and the frontend's Feature-Sliced rules (a layer imports only from layers below it, through their public APIs) live in `biome.jsonc`. Because a linter that silently stops matching still reports success, `scripts/verify-architecture-rules.mjs` writes deliberate violations at the paths those rules target and asserts each is caught; `scripts/verify-slice-boundaries.mjs` proves no backend slice imports another. Both run in `just check` and in CI.

Use `pnpm`, never `npm`: a stray `npm install` creates a second lockfile and reintroduces the version drift the workspace removes.

Local development talks to your real AWS account and the deployed portal table, so deploy the stack once first. Tests never touch AWS: the catalog and the store run against DynamoDB Local, which `just test` starts, and every response in every test is checked strictly against the served contract.

```
├── frontend/                 # React SPA (Feature-Sliced Design)
│   └── src/app/  pages/  widgets/  features/  entities/  shared/
├── backend/lambda/           # Lambda code (Vertical Slice Architecture)
│   ├── features/             # one slice per feature: assistant, authoring, playbooks, search, smus, ...
│   ├── shared/               # what several slices use: catalog, jobs, aws services, parsing, organization
│   ├── adapters/aws/         # the only code that touches an AWS SDK
│   ├── index.ts              # API Lambda entrypoint
│   └── worker.ts             # SQS worker Lambda entrypoint
├── infrastructure/cdk/       # CDK stack (+ cdk-nag)
├── shared/schemas/           # OpenAPI spec, the source of truth for the API
├── docs/api-guide.md         # the guide the API serves to key holders
└── sam/                      # SAM Local templates for local development
```

## API

Contract-first via OpenAPI: `shared/schemas/api.openapi.yaml` defines every endpoint, the frontend uses the types generated from it, and every response is validated against it. Highlights:

- `/api/authoring/*` - new analyses and dashboards (propose, preview, create), new datasets (preview, create) and the ranked data sources, rebind, definition publish, repair, restore, themes, insights
- `/api/assistant/chat` - the Assistant as a job, with the AG-UI data model for questions and answers
- `/api/context/*` - search, one entity, and its relationships, shaped like AWS Context
- `/api/playbooks/*` - the account-wide fixes: list, preview, run, rows and reports; custom playbook specs
- `/api/data-catalog/*` - calculated fields with lineage and conflicts, columns tied to SMUS, the template library
- `/api/smus/*` - status, the export, published assets with their linked datasets
- `/api/metadata-sync/*` - whether it is on and what it covers, what the role may do (`/access`), a preview or a run, the last reports, settling a conflict
- `/api/assets/*`, `/api/export`, `/api/jobs/*` - inventory, archive and restore, exports, job status and results
- `/api/activity/*`, `/api/ingestions` - views, viewers, the timeline, refresh history
- `/api/folders`, `/api/users`, `/api/groups`, `/api/tags` - organisation and governance
- `/api/settings` - stored settings with their sources, API keys, the SMUS project list

## Security

- Cognito authentication; JWTs verified in the API Lambda on every request; API keys hashed, shown once
- CloudFront same-origin API routing; WAF (managed rules) on by default with optional IP allowlisting at the edge
- Least-privilege IAM scoped to the metadata bucket, the portal table, QuickSight, and the Athena workgroups a schema query runs in; encrypted S3, SQS and DynamoDB
- **cdk-nag (AWS Solutions pack) fails synth on unreviewed findings**; every accepted deviation is acknowledged in the stack with a written reason
- Every write is attributed: an audit record, the activity timeline, and provenance tags on the asset
- A model never writes: its output is validated as untrusted data and reaches QuickSight only through the same preview and apply a person sees; Bedrock keeps prompts and definitions inside your account

## Troubleshooting

| Symptom                                                    | Check                                                                                                                                                                                               |
| ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Export stuck or slow                                       | The job page shows the worker heartbeat and per-type progress; a dead worker fails within 30 minutes and the run can be restarted (Smart Sync resumes incrementally)                                |
| Empty portal after deploy                                  | Run a Smart Sync export; check the worker Lambda's CloudWatch logs                                                                                                                                  |
| Permission denied errors                                   | The Lambda role against QuickSight permissions; QuickSight must be active in the region                                                                                                             |
| A custom SQL dataset preview says the table does not exist | Lake Formation hides tables the Lambda role has no grant on: `just athena-grant <database>` once per database, or declare `columns` in the request                                                  |
| A custom SQL dataset preview cannot write its results      | Schema queries write to `athena-results/` in the metadata bucket unless the workgroup enforces its own location, which then needs `s3:GetBucketLocation`, `ListBucket` and `PutObject` for the role |
| Cognito callback mismatch                                  | The deployed config is wired automatically; for local dev, check `frontend/public/config.js`                                                                                                        |

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Releases are automated with release-please (conventional commits); CI runs lint, typecheck, tests and builds on every PR, and Dependabot keeps dependencies current.

## License

MIT - see [LICENSE](LICENSE).
