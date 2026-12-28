# Docker Implementation – Microshop

## 1. Overview

The Microshop application was containerized using Docker and Docker Compose to provide a consistent, isolated, and reproducible environment.

The system consists of five Node.js microservices, a frontend served by the Gateway, PostgreSQL, and Redis.

Docker Compose orchestrates all seven containers, including networking, persistent storage, secrets, health checks, and restart policies.

### Architecture Components

| Component | Port | Responsibility |
|---|---:|---|
| Gateway | 8080 | Main entry point, authentication, API routing, and frontend delivery |
| User Service | 3001 | User registration, authentication, and user management |
| Product Service | 3002 | Product catalogue and management |
| Order Service | 3003 | Order processing and stock reservations |
| Notification Service | 3004 | Notification processing using Redis Streams |
| PostgreSQL | 5432 | Persistent relational database |
| Redis | 6379 | Caching, rate limiting, and event streaming |

Only the Gateway is exposed to the host. All other services communicate through internal Docker networking.

---

## 2. Docker Project Structure

The Docker implementation includes five Dockerfiles, one Compose configuration, and two dedicated secrets-management scripts.

```text
Micro-service-project-route/
├── services/
│   ├── gateway/
│   │   └── Dockerfile
│   ├── user-service/
│   │   └── Dockerfile
│   ├── product-service/
│   │   └── Dockerfile
│   ├── order-service/
│   │   └── Dockerfile
│   └── notification-service/
│       └── Dockerfile
├── scripts/
│   ├── generate-secrets.sh
│   └── load-secrets.js
├── infra/
│   └── postgres/
│       └── init.sql
├── secrets/
├── .dockerignore
└── docker-compose.yml
```

## 3. Dockerfiles and Image Architecture

Five independent Dockerfiles were created, one for each application service.

All application images use multi-stage Docker builds to separate dependency installation and build preparation from the final runtime image.

### Distroless Runtime

The application images use:

```text
gcr.io/distroless/nodejs22-debian13:nonroot
```

Distroless images provide a minimal runtime environment without a conventional shell or package manager.

Benefits:

- Reduced runtime attack surface.
- Fewer unnecessary operating-system packages.
- Non-root runtime support.
- Minimal production runtime environment.

### Application Images

| Service | Image |
|---|---|
| Gateway | `microshop-gateway:distroless` |
| User Service | `microshop-user-service:distroless` |
| Product Service | `microshop-product-service:distroless` |
| Order Service | `microshop-order-service:distroless` |
| Notification Service | `microshop-notification-service:distroless` |

Each service has an independent image and can be built separately.

![Docker Images](../screenshots/docker-images.png)

*Figure: Successfully built Docker images for the five microservices.*

---

## 4. Docker Compose Architecture

The `docker-compose.yml` file defines and orchestrates the complete application stack.

It contains seven services:

1. Gateway
2. User Service
3. Product Service
4. Order Service
5. Notification Service
6. PostgreSQL
7. Redis

### 4.1 Shared Application Configuration

The Compose file uses a YAML anchor named `x-app` to define common runtime and security settings.

```yaml
x-app: &app
  restart: unless-stopped
  user: "65532:65532"
  read_only: true
  tmpfs: ["/tmp:size=32m,noexec,nosuid"]
  cap_drop: [ALL]
  security_opt: ["no-new-privileges:true"]
```

Application services reuse these settings through:

```yaml
<<: *app
```

This avoids configuration duplication and ensures consistent hardening.

| Setting | Purpose |
|---|---|
| `restart: unless-stopped` | Automatically restarts containers unless explicitly stopped |
| `user: 65532:65532` | Runs application processes as a non-root user |
| `read_only: true` | Makes the container root filesystem read-only |
| `tmpfs` | Provides temporary writable storage |
| `cap_drop: [ALL]` | Removes unnecessary Linux capabilities |
| `no-new-privileges:true` | Prevents processes from gaining additional privileges |

The User Service additionally configures `nodev` on its temporary filesystem.

### 4.2 PostgreSQL

PostgreSQL uses the official PostgreSQL 16 Alpine image.

```yaml
image: postgres:16-alpine
```

Configuration:

- Database user: `app`
- Initial database: `postgres`
- Password loaded through Docker Secrets.
- Initialization SQL mounted from `infra/postgres/init.sql`.
- Persistent data stored in `postgres_data`.
- Connected only to the backend network.

The database password is provided through:

```yaml
POSTGRES_PASSWORD_FILE: /run/secrets/db_password
```

The initialization script is mounted read-only:

```yaml
./infra/postgres/init.sql:/docker-entrypoint-initdb.d/01-init.sql:ro
```

The official PostgreSQL image executes initialization scripts when initializing an empty database data directory.

A `pg_isready` health check verifies database readiness.

### 4.3 Redis

Redis uses the official Redis 7 Alpine image.

It provides:

- Caching.
- Rate limiting.
- Redis Streams for notification events.

Redis authentication is configured dynamically using the password stored in Docker Secrets.

The startup command:

1. Reads the Redis password from `/run/secrets/redis_password`.
2. Creates a temporary Redis configuration file.
3. Uses `umask 077` to restrict access to the generated configuration.
4. Enables `requirepass`.
5. Enables AOF persistence using `appendonly yes`.
6. Starts Redis using the generated configuration.

The Redis configuration is stored in `/tmp`, which uses temporary filesystem storage.

Redis data is persisted through the `redis_data` volume mounted at `/data`.

The Redis health check authenticates using the configured password and verifies that the server responds with `PONG`.

The Compose command uses `$$` to defer variable expansion to the shell inside the container.

### 4.4 Application Services

Each application service has its own image, build configuration, environment variables, secrets, health check, and network configuration.

**Gateway**

The Gateway is the main entry point and serves the frontend.

Responsibilities:

- Frontend delivery.
- Authentication.
- API routing.
- Communication with internal services.
- External application access.

Only the Gateway publishes a host port:

```yaml
ports:
  - "8080:8080"
```

It connects to both `frontend` and `backend` networks.

**User Service**

Handles user registration, authentication, and user management.

Connects to:

- PostgreSQL database: `users_db`
- Redis

It also receives the administrator email and required authentication secrets.

**Product Service**

Manages the product catalogue.

Connects to:

- PostgreSQL database: `products_db`
- Redis

**Order Service**

Handles order processing and stock reservations.

Connects to:

- PostgreSQL database: `orders_db`
- Redis
- Product Service

The Product Service is accessed through Docker internal DNS:

```text
http://product-service:3002
```

**Notification Service**

Processes notification events through Redis Streams.

Connects to:

- PostgreSQL database: `notifications_db`
- Redis

---

## 5. Docker Networking

The Compose architecture defines two networks:

```yaml
networks:
  frontend:
  backend:
    internal: true
```

### Frontend Network

Provides the Gateway's frontend-facing network connection.

### Backend Network

An internal network that provides communication between:

- Gateway
- User Service
- Product Service
- Order Service
- Notification Service
- PostgreSQL
- Redis

The Gateway connects to both networks:

```yaml
networks: [frontend, backend]
```

All other services connect only to the backend network.

### Internal DNS

Docker Compose provides service-name DNS resolution.

Services communicate using their Compose service names rather than container IP addresses or `localhost`.

Examples:

```text
http://user-service:3001
http://product-service:3002
http://order-service:3003
redis:6379
postgres:5432
```

### External Exposure

Only the Gateway publishes a host port.

PostgreSQL, Redis, and internal application services do not publish ports to the host.

This reduces the externally exposed attack surface.

![Gateway Exposure and Health Check](../screenshots/gateway-exposed-and-health-check.png)

*Figure: Gateway is the only published service, with a successful application health check.*

---

## 6. Health Checks and Service Dependencies

Health checks are configured for all seven containers.

Application services use Node.js HTTP requests to verify their `/health` endpoints.

This approach is suitable for Distroless images because they do not include common shell utilities such as `curl`.

Application health check settings:

| Setting | Value |
|---|---:|
| Interval | 10 seconds |
| Timeout | 5 seconds |
| Retries | 5 |
| Start period | 15 seconds |

PostgreSQL uses `pg_isready`, while Redis uses an authenticated `redis-cli ping` command.

### Service Dependencies

The Compose file uses:

```yaml
depends_on:
  postgres:
    condition: service_healthy
  redis:
    condition: service_healthy
```

This ensures dependent services wait for the required infrastructure services to become healthy before starting.

The Order Service additionally waits for the Product Service to become healthy.

The Gateway waits for Redis and all four application services.

**Important distinction:**

- `depends_on` controls startup dependencies.
- `healthcheck` determines whether a container is healthy.
- `condition: service_healthy` allows Compose to wait for a dependency's health check during startup.

These settings do not automatically guarantee application recovery whenever a dependency becomes unavailable later.

![Docker Compose Healthy](../screenshots/docker-compose-ps-healthy.png)

*Figure: Docker Compose services running with healthy container statuses.*

---

## 7. Secrets Management

Sensitive values are not hardcoded in Dockerfiles or Compose environment variables.

Five Docker Secrets are defined:

| Secret | Purpose |
|---|---|
| `db_password` | PostgreSQL authentication |
| `redis_password` | Redis authentication |
| `jwt_secret` | JWT signing and verification |
| `internal_token` | Internal service authentication |
| `admin_password` | Initial administrator account |

The Compose file maps each secret to a local file under the `secrets/` directory.

Example:

```yaml
secrets:
  db_password:
    file: ./secrets/db_password
```

Services receive only the secrets they require.

Docker makes the mounted secret available as a file under:

```text
/run/secrets/
```

### 7.1 Secret Generation

The project includes:

`scripts/generate-secrets.sh`

This script generates strong random values for all five secrets.

It uses OpenSSL when available and falls back to `/dev/urandom`.

Existing secrets are preserved by default. The `--force` option allows regeneration.

### 7.2 Runtime Secret Loading

The project includes:

`scripts/load-secrets.js`

This script:

1. Reads secret files from `/run/secrets`.
2. Builds the PostgreSQL connection URL.
3. Builds the Redis connection URL.
4. Loads JWT, internal service, and administrator secrets into the application runtime environment.
5. Starts the service application from `src/index.js`.

This separates secret generation from runtime secret consumption.

### Production Considerations

For production environments, local file-backed secrets should be replaced or integrated with a dedicated secrets management solution, such as:

- HashiCorp Vault.
- External Secrets Operator.
- Sealed Secrets.
- A cloud provider's managed secrets service.

Secrets should be access-controlled, rotated periodically, and excluded from source control.

---

## 8. Persistent Storage

Two named Docker volumes are defined:

```yaml
volumes:
  postgres_data:
  redis_data:
```

| Volume | Mount Point | Purpose |
|---|---|---|
| `postgres_data` | `/var/lib/postgresql/data` | PostgreSQL database persistence |
| `redis_data` | `/data` | Redis persistence |

Named volumes preserve data independently of container lifecycle.

Removing and recreating a container does not normally remove its named volume.

Deleting the volumes with `docker compose down -v` removes their stored data.

---

## 9. Docker Security Hardening

The application containers implement multiple security controls:

| Security Control | Implementation |
|---|---|
| Non-root execution | UID/GID `65532:65532` |
| Read-only filesystem | `read_only: true` |
| Linux capability restriction | `cap_drop: [ALL]` |
| Privilege escalation prevention | `no-new-privileges:true` |
| Temporary writable storage | `tmpfs` |
| Minimal runtime images | Distroless Node.js |
| Secret handling | Docker Secrets |
| Network isolation | Internal backend network |
| External exposure restriction | Gateway only |

Container inspection confirmed the following configuration for all five application containers:

- Non-root user.
- Read-only root filesystem.
- All Linux capabilities dropped.
- No-new-privileges enabled.

These measures reduce the impact of a compromised application container.

---

## 10. Running the Docker Environment

### Prerequisites

- Docker Engine.
- Docker Compose plugin.
- Git.
- OpenSSL recommended for secret generation.

### Step 1: Generate Secrets

```bash
./scripts/generate-secrets.sh
```

### Step 2: Build and Start the Stack

```bash
docker compose up -d --build
```

### Step 3: Check Container Status

```bash
docker compose ps
```

All seven containers should be running, and the configured health checks should report healthy status.

### Step 4: Check Application Health

```bash
curl -i http://localhost:8080/api/health
```

The Gateway should return HTTP 200 and report the health of the application services and infrastructure.

### Step 5: Access the Application

Open:

```text
http://localhost:8080
```

![Admin Login](../screenshots/admin-logged-in.png)

*Figure: Successful administrator login through the application frontend.*

Administrator credentials:

```text
Email: admin@shop.local
Password: Value stored in secrets/admin_password
```

The password should be read locally from the generated secret file and must not be committed or shared.

### Step 6: Stop the Stack

```bash
docker compose down
```

This stops and removes the containers while preserving named volumes.

To remove the volumes as well, use `docker compose down -v` only when intentionally deleting persistent data.

---

## 11. Integration Testing

The project integration test suite is:

```text
scripts/test.sh
```

The suite covers application functionality, authentication, authorization, products, orders, stock reservations, notifications, and Redis-related behavior.

Because PostgreSQL, Redis, and internal services are intentionally not published to the host, integration tests are executed from a temporary Node.js container attached to the Compose backend network.

This allows tests to access internal services without exposing their ports externally.

### Test Results

| Metric | Result |
|---|---:|
| Total tests | 21 |
| Passed | 21 |
| Failed | 0 |
| Skipped | 0 |

All 21 integration tests passed successfully.

Browser tests requiring Playwright were not included because Playwright was not installed in the test environment.

---

## 12. Security Scanning

Trivy was used to scan Docker images for vulnerabilities and secrets.

The scan covered:

- Operating-system vulnerabilities.
- Application dependency vulnerabilities.
- Secret detection.

The latest Distroless Gateway image scan reported:

| Metric | Result |
|---|---|
| Total vulnerabilities | 1 |
| HIGH | 1 |
| CRITICAL | 0 |
| Affected library | `libc6` |
| CVE | `CVE-2026-146838` |
| Installed version | `2.41-12+deb13u6` |
| Fixed version | Not provided by the scan |

The finding is reported as affected and relates to a buffer overflow in glibc character conversion routines. No fixed version was displayed in the scan output.

![Trivy Gateway Scan](../screenshots/trivy-scan-gateway-image.png)

*Figure: Trivy vulnerability scan of the Gateway Distroless image.*

The base image was pulled again and rescanned, with the same finding observed.

This result is documented as a security finding requiring monitoring and reassessment when an upstream fix becomes available.

Image history was also inspected for suspicious secret-related entries. The inspected history showed the secret loader command and file copy, without exposing actual secret values.

Image history inspection alone does not prove that an image contains no secrets. Complete image secret scanning remains part of security validation.

---

## 13. Docker Implementation Summary

The Docker implementation provides:

- Five independent application images.
- Multi-stage Docker builds.
- Distroless Node.js runtime images.
- A complete Docker Compose deployment.
- A single externally exposed Gateway.
- Internal service communication.
- PostgreSQL and Redis persistence.
- Health checks and restart policies.
- Docker Secrets integration.
- Non-root and read-only application containers.
- Successful application health validation.
- 21/21 passing integration tests.

Docker Compose provides a reproducible way to build, configure, run, and test the complete Microshop application stack.

The same application was also deployed to a local Kubernetes cluster. The Kubernetes implementation, validation steps, registry configuration, and remaining assessment gaps are documented in Part II.

---

## 14. Docker vs Kubernetes

| Feature | Docker Compose | Kubernetes |
|---|---|---|
| Primary purpose | Local/container environment orchestration | Container orchestration across a cluster |
| Deployment | `docker compose up` | `kubectl apply` |
| Service discovery | Compose DNS | Kubernetes DNS |
| Networking | Docker networks | Cluster networking and NetworkPolicies |
| External access | Published Gateway port | Ingress or port-forward |
| Persistent storage | Docker named volumes | PersistentVolumes and PersistentVolumeClaims |
| Secrets | Docker Secrets | Kubernetes Secrets |
| Health checks | Docker health checks | Readiness and liveness probes |
| Scaling | Compose service scaling | ReplicaSets and Deployments |
| Self-healing | Restart policies | Controllers and restart policies |
| Resource management | Container runtime limits | Requests and limits |
| Configuration | Compose YAML | Kubernetes manifests |
| Image registry | Local Docker images | Private GHCR images with `imagePullSecrets` |
| Workload types | Compose services | Deployments and StatefulSets |
| Network isolation | Internal Docker network | Default-deny and service-specific NetworkPolicies |
| Persistent claims | Named volumes | PVCs using Minikube hostpath CSI |

## 15. Kubernetes Cluster and Namespace

The Kubernetes deployment was tested on a local Minikube cluster using the Docker driver. This is an assessment environment, not a production high-availability cluster.

```bash
export KUBECONFIG=/root/.kube/microshop/config
kubectl config use-context microshop
kubectl get nodes
```

The deployment uses the `microshop` namespace. Pod Security Admission labels apply the `restricted` policy in enforce, audit, and warn modes.

| Item | Recorded configuration |
|---|---|
| Kubernetes distribution | Minikube |
| Profile | `microshop` |
| Driver | Docker |
| Kubernetes version | `v1.35.1` |
| Nodes | 2 |
| CNI | Calico `v3.33.1` |
| Namespace | `microshop` |

## 16. Kubernetes Workloads and Services

The five application components are managed by Deployments. PostgreSQL and Redis are managed by single-replica StatefulSets.

| Deployment | Image | Replicas |
|---|---|---:|
| Gateway | `ghcr.io/moamenothman/microshop-gateway:distroless` | 2 |
| User Service | `ghcr.io/moamenothman/microshop-user-service:distroless` | 2 |
| Product Service | `ghcr.io/moamenothman/microshop-product-service:distroless` | 2 |
| Order Service | `ghcr.io/moamenothman/microshop-order-service:distroless` | 2 |
| Notification Service | `ghcr.io/moamenothman/microshop-notification-service:distroless` | 1 |

| StatefulSet | Image | Replicas |
|---|---|---:|
| PostgreSQL | `postgres:16-alpine` | 1 |
| Redis | `redis:7-alpine` | 1 |

Seven ClusterIP Services provide stable internal endpoints for the Gateway, four application services, PostgreSQL, and Redis. The Gateway Service listens on port `8080` and remains a `ClusterIP`; no Ingress resource is configured. For local access, use port-forwarding:

```bash
kubectl port-forward -n microshop service/gateway 8080:8080
```

Then access `http://localhost:8080`. Only the Gateway is used as the application entry point; internal services and databases are not exposed through host ports or public LoadBalancer services.

## 17. Kubernetes Security and Resource Controls

Application Pods are configured with the following security controls:

- Non-root execution with UID/GID `65532`.
- Read-only root filesystem.
- Privilege escalation disabled.
- All Linux capabilities dropped.
- `RuntimeDefault` seccomp profile.
- Automatic ServiceAccount token mounting disabled.
- Application secrets mounted as files under `/run/secrets/`.
- CPU and memory requests and limits.

The application Deployments define startup, readiness, and liveness probes against `/health`. Application resource requests are `100m` CPU and `128Mi` memory, with limits of `500m` CPU and `256Mi` memory. PostgreSQL and Redis also run with non-root/security settings, probes, and resource limits appropriate to their workloads.

## 18. Kubernetes Network Policies

The `k8s/` directory contains a default-deny policy, DNS allowances, and service-specific ingress/egress policies for the Gateway, application services, PostgreSQL, and Redis. These policies restrict traffic to the communication paths required by the application.

The cluster uses Calico as its CNI to enforce NetworkPolicies. The manifests were checked with a client-side dry run during deployment preparation:

```bash
kubectl apply --dry-run=client -f k8s/
```

## 19. Kubernetes Persistent Storage

PostgreSQL uses a `PersistentVolumeClaim` named `postgres-data` with `1Gi` of storage. Redis uses a `volumeClaimTemplate` with `1Gi` of storage. Both claims use the Minikube hostpath CSI storage class `csi-hostpath-sc`.

This storage configuration is suitable for the local assessment cluster. It does not provide the durability, replication, or failure-domain guarantees expected from production storage.

## 20. Kubernetes Secrets

A Kubernetes Secret named `microshop-secrets` was created in the `microshop` namespace. It contains the five application secret keys:

| Key | Purpose |
|---|---|
| `db_password` | PostgreSQL authentication |
| `redis_password` | Redis authentication |
| `jwt_secret` | JWT signing and verification |
| `internal_token` | Internal service authentication |
| `admin_password` | Administrator account |

The values are intentionally not reproduced here. The application Pods consume the required secret files from `/run/secrets/`. The Secret is created outside the checked-in manifests; secret values must not be committed to Git or embedded in container images. Kubernetes Secret data is base64-encoded by default, not encrypted merely by encoding. A production cluster should enable encryption at rest and use least-privilege RBAC, with an external secret-management solution such as Vault or External Secrets Operator where appropriate.

## 21. Private GitHub Container Registry

The five application images were manually published to private GitHub Container Registry (GHCR) packages under `ghcr.io/moamenothman`. The Kubernetes image references currently use the `distroless` tag.

A Kubernetes Secret named `ghcr-secret` was created with type `kubernetes.io/dockerconfigjson`. The `default` ServiceAccount in the `microshop` namespace references it through `imagePullSecrets`, allowing Pods to pull private images without placing registry credentials in Deployment manifests.

![Private GHCR Push](../screenshots/private-registry-first-manual-push.png)

*Figure: Manual push of an application image to the private GHCR registry.*

**Tagging gap:** the current image references use `:distroless`, not a Git commit SHA. The assessment requirement to tag images with the commit SHA is therefore not yet satisfied. Future builds should publish immutable SHA-based tags and update the Kubernetes manifests to reference those tags.

## 22. Integration Test Validation

The existing project script `scripts/test.sh` was used to run the integration test suite against each already-running stack. This documentation records its use; it does not claim authorship of the script. The script runs the API/end-to-end test file and runs the browser suite only when Playwright is installed.

Recorded results shown in the supplied screenshots:

| Target stack | Total | Passed | Failed | Skipped |
|---|---:|---:|---:|---:|
| Docker Compose | 21 | 21 | 0 | 0 |
| Kubernetes | 21 | 21 | 0 | 0 |

![Docker Integration Tests](../screenshots/test-script-pass-against-docker-stack.png)

*Figure: Existing integration test script passing against the Docker Compose stack.*

![Kubernetes Integration Tests](../screenshots/test-script-pass-against-k8s-stack.png)

*Figure: Existing integration test script passing against the Kubernetes stack.*

The screenshots document the API/integration test results. They do not demonstrate that optional Playwright browser tests were executed.

## 23. CI/CD and Security Pipeline Status

No GitHub Actions workflow was present in the repository when it was reviewed. Image publication to GHCR was performed manually, and the Trivy scan documented in Part I was run manually against the Gateway image. Therefore, there is no successful automated pipeline run to report.

The assessment's automated CI/CD requirements remain outstanding: triggering on push and pull request, running integration tests, building all five images, scanning before publication, pushing only after scans pass, and optionally deploying to Kubernetes through a manual approval/trigger. The requested security-tool integrations (Gitleaks, Trivy, Hadolint, CodeQL, Kubernetes manifest validation, and Dependabot) should be added and verified as part of that workflow; they are not represented here as already integrated.

The registry workflow should use GitHub Secrets for credentials and publish commit-SHA tags. No credentials should be hardcoded in workflow YAML.

## 24. Kubernetes Deployment Commands

With the `microshop` context selected and the required Kubernetes Secrets and registry pull Secret created, apply the manifests and inspect the deployment:

```bash
kubectl apply -f k8s/
kubectl get pods -n microshop
kubectl get services -n microshop
kubectl get networkpolicies -n microshop
kubectl get pvc -n microshop
```

Wait for the workloads to become Ready before validating the application through the Gateway port-forward and health endpoint:

```bash
kubectl port-forward -n microshop service/gateway 8080:8080
curl -i http://localhost:8080/api/health
```

The port-forward command remains running in the foreground; use another terminal for the `curl` request.
