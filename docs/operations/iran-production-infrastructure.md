# Iran-hosted production qualification infrastructure

The current macOS staging stack is a valid local production artifact, but it is
not an external production environment. Its Cloudflare connector cannot keep a
stable edge transport from the current origin network, and one machine cannot
prove rolling deployment, region loss, or replicated recovery.

Do not buy shared web hosting or another email-only plan for this work. The
application needs containers, WebSockets, persistent services, private
networking, direct TLS ingress, metrics, and operator access.

## Phase 1: external staging and the 48-hour soak

Provision one Iran-hosted VM or container environment with all of the following:

- public IPv4 and direct inbound TCP `80/443`;
- Ubuntu 24.04 or a supported managed container/Kubernetes runtime;
- at least 8 vCPU, 16 GiB RAM, and 200 GiB NVMe for the initial 40-client run;
- root/SSH or Kubernetes administrator access;
- Docker Compose v2 or a Kubernetes context usable by `kubectl`;
- outbound SMTP access to the existing HostIran relay;
- a private network for PostgreSQL, Redis, NATS, and object storage;
- provider snapshots/backups and access to their restore controls;
- at least 96 hours of queryable metrics retention;
- permission to create `A/AAAA`, health-check, and failover DNS records for
  `staging.figmig.com` and the later candidate endpoint.

The compute size is a conservative starting estimate for this repository's
current all-in-one stack, not a provider guarantee. Re-size it from the signed
10-client smoke and the first externally observed memory/latency samples before
starting the 40-client window.

The first node can replace the filtered desktop tunnel and qualify a steady
external soak. It cannot by itself qualify multi-region failover or replicated
recovery.

## Phase 2: strict multi-region and recovery qualification

Before purchase, obtain written confirmation or panel evidence for:

- two genuinely distinct datacenters or failure domains with separate external
  HTTPS and WSS endpoints;
- controlled weighted/health-checked traffic shift, failover, and failback;
- rolling workload updates and rollback without destroying the previous image;
- a three-voter or provider-managed HA PostgreSQL topology with backup restore;
- a quorum-capable Redis topology with failover and failback controls;
- a three-node NATS JetStream topology with observable consumer lag;
- two versioned S3-compatible object-storage targets with tested replication,
  restore, and snapshot-orphan lifecycle rules;
- external Prometheus/OTLP queries, Grafana or equivalent dashboards,
  Alertmanager-compatible routing, and retained alert history;
- an authorized fault-injection path that can isolate one region without
  destroying evidence.

Two ordinary VMs are not sufficient for every quorum service. If the provider
does not supply managed HA, plan at least three voting nodes across failure
domains, plus independent object-storage replication. Do not mark a service
`replicated: true` merely because it has scheduled backups.

## Provider fit to verify

Liara's current APIs expose PaaS releases and zero-downtime settings, VMs,
PostgreSQL/Redis DBaaS, database backups, object storage, and resource metrics.
That is useful for a single external staging environment. Confirm distinct
failure domains, HA/failover semantics, private-network reachability, and raw
metrics/API access with support before treating it as the multi-region target.

ArvanCloud's current product catalog exposes cloud servers and containers,
cloud databases, object storage, private networking, load balancing, floating
IPs, log services, and Terraform. Confirm the exact available Iranian
locations, cross-location traffic controls, stateful replication guarantees,
and operator APIs in the account before purchase.

Provider pages are capability discovery only; their marketing descriptions are
not execution evidence:

- <https://developers.liara.ir/llms.txt>
- <https://liara.ir/products/cloud-database>
- <https://www.arvancloud.ir/fa/products/cloud-server>

## Access to provide after provisioning

Place secrets in the operator environment, never in Git or chat. Provide the
repository operator with:

- SSH host aliases or a credentialed `kubectl` context for each environment;
- container registry push/pull access;
- DNS control for the staging, candidate, and two regional hostnames;
- read-only PostgreSQL telemetry DSN;
- NATS monitor and Prometheus query tokens;
- alert-test route and acknowledgement destination;
- the baseline and candidate release names plus rollback reference;
- an approved 48-hour soak window, rolling-deploy window, regional fault
  window, recovery window, and one-hour on-call drill window;
- a named approver and stop conditions for every destructive or disruptive
  drill.

Once those references exist, fill
`config/collaboration-production-qualification.json` and run the secret-safe
preflight. Traffic must not start until the target is 9/9 ready, the signed-WSS
smoke passes its ACK/latency gates, and the public application/browser/login
checks pass.
