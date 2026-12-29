# Microshop – Docker, Kubernetes, CI/CD and Security Documentation

## 1. Overview

Microshop is a Node.js microservices application containerized with Docker and Docker Compose, then deployed to a local Kubernetes cluster.

The application consists of five Node.js services, a frontend served by the Gateway, PostgreSQL, and Redis.

| Component | Port | Responsibility |
|---|---:|---|
| Gateway | 8080 | Main entry point, authentication, API routing, and frontend delivery |
| User Service | 3001 | User registration, authentication, and user management |
| Product Service | 3002 | Product catalogue and management |
| Order Service | 3003 | Order processing and stock reservations |
| Notification Service | 3004 | Notification processing using Redis Streams |
| PostgreSQL | 5432 | Persistent relational database |
| Redis | 6379 | Caching, rate limiting, and event streaming |

Only the Gateway is exposed as the application entry point. Internal services and databases are not published directly to the host.

## 2. Repository Structure

The implementation includes five application Dockerfiles, Docker Compose configuration, secret-management scripts, Kubernetes manifests, CI workflows, and supporting documentation.

```text
Micro-service-project-route/
├── .github/
│   ├── workflows/
│   │   └── ci.yml
│   └── dependabot.yml
├── docs/
│   └── DOCUMENTATION.md
├── infra/
│   └── postgres/
│       └── init.sql
├── k8s/
│   └── Kubernetes manifests
├── scripts/
│   ├── generate-secrets.sh
│   ├── load-secrets.js
│   └── test.sh
├── services/
│   ├── gateway/
│   ├── user-service/
│   ├── product-service/
│   ├── order-service/
│   └── notification-service/
├── tests/
├── screenshots/
├── .dockerignore
├── .gitignore
└── docker-compose.yml
```

## 3. Dockerfiles and Image Architecture

Five independent Dockerfiles were created, one for each application service. The application images use multi-stage builds. The build stage uses `node:22-bookworm-slim`; the runtime stage uses:

```text
gcr.io/distroless/nodejs22-debian13:nonroot
```

Distroless images provide a minimal runtime without a conventional shell or package manager. The application containers run as the non-root user with UID/GID `65532`.

Benefits include:

- Reduced runtime attack surface.
- Fewer unnecessary operating-system packages.
- Non-root runtime execution.
- A minimal production runtime environment.

| Service | Local image tag |
|---|---|
| Gateway | `microshop-gateway:distroless` |
| User Service | `microshop-user-service:distroless` |
| Product Service | `microshop-product-service:distroless` |
| Order Service | `microshop-order-service:distroless` |
| Notification Service | `microshop-notification-service:distroless` |

Each service has an independent image and can be built separately.




![Docker Images](../screenshots/docker-images.png)
## 4. Docker Compose Architecture

The `docker-compose.yml` file defines the complete application stack: five application services, PostgreSQL, and Redis.

### 4.1 Shared application configuration

The Compose file uses a YAML anchor named `x-app` to define common runtime and security settings. Application services reuse these settings to avoid configuration duplication.

| Setting | Purpose |
|---|---|
| `restart: unless-stopped` | Restarts containers unless explicitly stopped |
| `user: 65532:65532` | Runs application processes as a non-root user |
| `read_only: true` | Makes the container root filesystem read-only |
| `tmpfs` | Provides temporary writable storage |
| `cap_drop: [ALL]` | Removes unnecessary Linux capabilities |
| `no-new-privileges:true` | Prevents processes from gaining additional privileges |

### 4.2 PostgreSQL

PostgreSQL uses the official `postgres:16-alpine` image.

- Database credentials are supplied through Docker Secrets using `POSTGRES_PASSWORD_FILE`.
- Initialization SQL is mounted read-only from `infra/postgres/init.sql`.
- Persistent data is stored in the `postgres_data` named volume.
- PostgreSQL is connected only to the backend network.
- A `pg_isready` health check verifies database readiness.

The initialization script creates the separate application databases. PostgreSQL initialization scripts are executed when the database data directory is initialized for the first time.

### 4.3 Redis

Redis uses the official `redis:7-alpine` image and provides caching, rate limiting, and Redis Streams for notification events.

Redis authentication is configured dynamically using the password stored in Docker Secrets. The startup command reads the secret, creates a temporary configuration file with restrictive permissions, enables `requirepass` and AOF persistence, and starts Redis with that configuration.

Redis data is persisted through the `redis_data` volume mounted at `/data`. Its health check authenticates and verifies that the server responds with `PONG`.

### 4.4 Application services

- **Gateway:** serves the frontend, handles authentication and API routing, and communicates with internal services.
- **User Service:** handles registration, authentication, and user management; connects to `users_db` and Redis.
- **Product Service:** manages the product catalogue; connects to `products_db` and Redis.
- **Order Service:** handles order processing and stock reservations; connects to `orders_db`, Redis, and Product Service.
- **Notification Service:** processes notification events through Redis Streams and persists notification data in `notifications_db`.

Only the Gateway publishes a host port:

```yaml
ports:
  - "8080:8080"
```

The other application services do not publish host ports.


![Docker Compose Ps Healthy](../screenshots/docker-compose-ps-healthy.png)
## 5. Docker Networking

The Compose architecture defines two networks:

- `frontend`: used by the Gateway for its externally reachable application connection.
- `backend`: an internal network used for communication between the Gateway, application services, PostgreSQL, and Redis.

The Gateway connects to both networks. All other services connect only to the internal backend network.

Docker Compose provides service-name DNS resolution. Services communicate using names such as:

```text
http://user-service:3001
http://product-service:3002
http://order-service:3003
redis:6379
postgres:5432
```

PostgreSQL, Redis, and internal application services do not publish ports to the host.



## 6. Health Checks and Service Dependencies

Health checks are configured for the seven Compose services. Application services use Node.js HTTP requests to verify their `/health` endpoints. This is suitable for Distroless images, which do not include common shell utilities such as `curl`.

Application health check settings:

| Setting | Value |
|---|---:|
| Interval | 10 seconds |
| Timeout | 5 seconds |
| Retries | 5 |
| Start period | 15 seconds |

PostgreSQL uses `pg_isready`, while Redis uses an authenticated `redis-cli ping` command.

Compose `depends_on` conditions allow dependent services to wait for required infrastructure or application dependencies to become healthy during startup. Health checks and startup dependencies do not, by themselves, guarantee application recovery if a dependency becomes unavailable later.




![Gateway Exposed And Health Check](../screenshots/gateway-exposed-and-health-check.png)
## 7. Secrets Management

Sensitive values are not hardcoded in Dockerfiles or provided as plaintext secret values in the Compose manifest.

The five application secrets are:

| Secret | Purpose |
|---|---|
| `db_password` | PostgreSQL authentication |
| `redis_password` | Redis authentication |
| `jwt_secret` | JWT signing and verification |
| `internal_token` | Internal service authentication |
| `admin_password` | Administrator account |

The Compose configuration maps each secret to a local file under the ignored `secrets/` directory. Docker makes mounted secrets available under `/run/secrets/`. Each service receives only the secrets it requires.

### 7.1 Secret generation

The project includes `scripts/generate-secrets.sh`. It generates strong random values for all five secrets, uses OpenSSL when available, and falls back to `/dev/urandom`. Existing secrets are preserved by default; `--force` allows regeneration.

### 7.2 Runtime secret loading

The project includes `scripts/load-secrets.js`. It reads secret files from `/run/secrets/`, builds the PostgreSQL and Redis connection URLs, loads the JWT, internal service, and administrator secrets into the application runtime environment, and starts the service application.

This allows the existing application code to continue using `process.env` while the secret values are supplied from mounted files at runtime.

### 7.3 Production considerations

Local file-backed secrets are suitable for this assessment environment. For production, use a dedicated secrets-management solution such as HashiCorp Vault, External Secrets Operator, Sealed Secrets, or a cloud provider's managed secrets service. Secrets should be access-controlled, rotated periodically, and excluded from source control.

## 8. Persistent Storage

Two named Docker volumes are defined:

| Volume | Mount point | Purpose |
|---|---|---|
| `postgres_data` | `/var/lib/postgresql/data` | PostgreSQL database persistence |
| `redis_data` | `/data` | Redis persistence |

Named volumes preserve data independently of container lifecycle. Removing and recreating a container does not normally remove its named volume. `docker compose down -v` removes the volumes and their stored data.

## 9. Docker Security Hardening

The application containers implement multiple security controls:

| Security control | Implementation |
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

These controls reduce the attack surface and the potential impact of a compromised application container.

## 10. Running the Docker Environment

### Prerequisites

- Docker Engine.
- Docker Compose plugin.
- Git.
- OpenSSL recommended for secret generation.

### Step 1: Generate secrets

```bash
./scripts/generate-secrets.sh
```

### Step 2: Build and start the stack

```bash
docker compose up -d --build
```

### Step 3: Check container status

```bash
docker compose ps
```

All seven containers should be running, and configured health checks should report healthy status.

### Step 4: Check application health

```bash
curl -i http://localhost:8080/api/health
```

The Gateway should return HTTP 200 and report the health of the application services and infrastructure.

### Step 5: Access the application

Open `http://localhost:8080`.



Administrator credentials are generated locally. The password is stored in `secrets/admin_password` and must not be committed or shared.

### Step 6: Stop the stack

```bash
docker compose down
```

This stops and removes the containers while preserving named volumes. Use `docker compose down -v` only when intentionally deleting persistent data.


![Admin Logged In](../screenshots/admin-logged-in.png)
## 11. Integration Testing

The existing project test script is `scripts/test.sh`. It was executed separately against both the Docker Compose and Kubernetes stacks without modifying its contents.

The CI workflow uses a separate integration-test image built from `tests/Dockerfile`. It runs that image inside the Docker Compose backend network, allowing it to reach the Gateway, Product Service, PostgreSQL, and Redis without publishing internal service ports to the host.

The integration tests cover application functionality, authentication, authorization, products, orders, stock reservations, notifications, and Redis-related behavior. The screenshots below document the separate manual executions of `scripts/test.sh`; they should not be interpreted as proof that CI executes that exact script.

Recorded test results:

| Target stack | Total | Passed | Failed | Skipped |
|---|---:|---:|---:|---:|
| Docker Compose | 21 | 21 | 0 | 0 |
| Kubernetes | 21 | 21 | 0 | 0 |





The screenshots document the API/integration test results. Optional browser tests requiring Playwright are not demonstrated by these results.


![Test Script Pass Against Docker Stack](../screenshots/test-script-pass-against-docker-stack.png)
## 12. Security Scanning

Trivy is used in the CI workflow to scan the five application images. The pipeline uses the `HIGH,CRITICAL` severity filter and `--ignore-unfixed`, and fails when fixable HIGH or CRITICAL findings are detected.

A separately documented manual scan of the Distroless Gateway image reported:

| Metric | Result |
|---|---|
| Total vulnerabilities | 1 |
| HIGH | 1 |
| CRITICAL | 0 |
| Affected library | `libc6` |
| CVE | `CVE-2026-146838` |
| Installed version | `2.41-12+deb13u6` |
| Fixed version | Not provided by that scan |

The finding was recorded as requiring monitoring and reassessment when an upstream fix becomes available. This historical manual scan result is distinct from the CI pipeline's configured pass/fail policy.




![Trivy Scan Gateway Image](../screenshots/trivy-scan-gateway-image.png)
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

## 14. Docker vs Kubernetes

| Feature | Docker Compose | Kubernetes |
|---|---|---|
| Primary purpose | Local/container environment orchestration | Container orchestration across a cluster |
| Deployment | `docker compose up` | Argo CD GitOps sync or `kubectl apply` |
| Service discovery | Compose DNS | Kubernetes DNS |
| Networking | Docker networks | Cluster networking and NetworkPolicies |
| External access | Published Gateway port | Gateway port-forward |
| Persistent storage | Docker named volumes | PersistentVolumes and PersistentVolumeClaims |
| Secrets | Docker Secrets | Kubernetes Secrets |
| Health checks | Docker health checks | Startup, readiness, and liveness probes |
| Scaling | Compose service scaling | Deployments and ReplicaSets |
| Self-healing | Restart policies | Kubernetes controllers |
| Resource management | Container runtime limits | Requests and limits |
| Image registry | Local Docker images | Private GHCR images with image pull authentication |
| Workload types | Compose services | Deployments and StatefulSets |
| Network isolation | Internal Docker network | Default-deny and service-specific NetworkPolicies |

# Part II – Kubernetes

## 15. Kubernetes Cluster and Namespace

The Kubernetes deployment was tested on a local Minikube cluster using the Docker driver. This is an assessment environment, not a production high-availability cluster.

The deployment uses the `microshop` namespace. Pod Security Admission labels apply the `restricted` policy in enforce, audit, and warn modes.

| Item | Configuration |
|---|---|
| Kubernetes distribution | Minikube |
| Profile | `microshop` |
| Driver | Docker |
| Kubernetes version | `v1.35.1` |
| Nodes | 2 |
| CNI | Calico `v3.33.1` |
| Namespace | `microshop` |

Example commands:

```bash
export KUBECONFIG=/root/.kube/microshop/config
kubectl config use-context microshop
kubectl get nodes
```

## 16. Kubernetes Workloads and Services

The five application components are managed by Deployments. PostgreSQL and Redis are managed by single-replica StatefulSets.

The application Deployments are configured for multiple replicas and are managed by HorizontalPodAutoscalers. The `helm-microshop/` chart is the active Argo CD source; the original manifests in `k8s/` are retained and validated separately by CI.

The CI workflow updates the five application Deployment image references to the Git commit SHA after a successful main-branch build, test, and scan. Therefore, the SHA shown in a manifest changes as new successful pipeline runs publish images.

Seven ClusterIP Services provide stable internal endpoints for the Gateway, four application services, PostgreSQL, and Redis. The Gateway Service listens on port `8080` and remains a `ClusterIP`; no Ingress resource is configured.

For local access:

```bash
kubectl port-forward -n microshop service/gateway 8080:8080
```

Then access `http://localhost:8080`. Internal services and databases are not exposed through host ports or public LoadBalancer services.




![Kubectl Get All](../screenshots/kubectl-get-all.png)

![Kubectl Get Hpa](../screenshots/kubectl-get-hpa.png)

![Hpa Synced In Argo](../screenshots/hpa-synced-in-argo.png)
## 17. Kubernetes Security and Resource Controls

Application Pods are configured with the following security controls:

- Non-root execution with UID/GID `65532`.
- Read-only root filesystem.
- Privilege escalation disabled.
- All Linux capabilities dropped.
- `RuntimeDefault` seccomp profile.
- Automatic ServiceAccount token mounting disabled where configured.
- Application secrets mounted as files under `/run/secrets/`.
- CPU and memory requests and limits.

The application Deployments define startup, readiness, and liveness probes against `/health`. The documented application resource requests are `100m` CPU and `128Mi` memory, with limits of `500m` CPU and `256Mi` memory. PostgreSQL and Redis also use security settings, probes, and resource limits appropriate to their workloads.

## 18. Kubernetes Network Policies

The `k8s/` directory contains a default-deny policy, DNS allowances, and service-specific ingress/egress policies for the Gateway, application services, PostgreSQL, and Redis. The equivalent policies are also rendered by the `helm-microshop/` chart currently used by Argo CD. These policies restrict traffic to the communication paths required by the application.

The cluster uses Calico as its CNI to enforce NetworkPolicies.

A client-side manifest validation command is:

```bash
kubectl apply --dry-run=client -f k8s/
```

The CI workflow runs `helm lint`, renders the Helm chart with `helm template`, and validates both the original `k8s/` manifests and the rendered Helm manifests with Kubeconform.


![Get Network Policies](../screenshots/get-network-policies.png)
## 19. Kubernetes Persistent Storage

PostgreSQL uses a PersistentVolumeClaim named `postgres-data` with `1Gi` of storage. Redis uses a `volumeClaimTemplate` with `1Gi` of storage. Both claims use the Minikube hostpath CSI storage class `csi-hostpath-sc`.

This storage configuration is suitable for the local assessment cluster. It does not provide the durability, replication, or failure-domain guarantees expected from production storage.


![Get Pvc](../screenshots/get-pvc.png)
## 20. Kubernetes Secrets

A Kubernetes Secret named `microshop-secrets` is created in the `microshop` namespace. It contains the five application secret keys:

| Key | Purpose |
|---|---|
| `db_password` | PostgreSQL authentication |
| `redis_password` | Redis authentication |
| `jwt_secret` | JWT signing and verification |
| `internal_token` | Internal service authentication |
| `admin_password` | Administrator account |

Secret values are intentionally not reproduced here. The application Pods consume the required secret files from `/run/secrets/`. The Secret is created outside the checked-in application manifests; secret values must not be committed to Git or embedded in container images.

Kubernetes Secret data is base64-encoded by default; base64 encoding is not encryption. A production cluster should enable encryption at rest and use least-privilege RBAC, with an external secret-management solution where appropriate.


![Kubectl Get Secrets](../screenshots/kubectl-get-secrets.png)

![Admin Logged In K8S](../screenshots/admin-logged-in-k8s.png)
## 21. Private GitHub Container Registry (GHCR)

The five application images are published to private GitHub Container Registry packages under:

```text
ghcr.io/moamenothman/
```

The CI workflow builds the five images, scans them, and—only on a successful push to `main`—publishes commit-SHA tags and the stable `distroless` tags. The workflow also updates the Kubernetes Deployment manifests with the new commit-SHA image references and pushes that manifest update to the repository.

The SHA tag identifies the source commit used for the image build. It provides a traceable, immutable-style deployment reference, unlike relying only on a moving tag such as `distroless`.





### Image pull authentication

A Kubernetes Secret named `ghcr-pull-secret` was created with type `kubernetes.io/dockerconfigjson`. The `microshop-sa` ServiceAccount in the `microshop` namespace references it through `imagePullSecrets`.

Pods using `microshop-sa` inherit the image pull secret, allowing Kubernetes to authenticate to private GHCR packages when pulling images. The registry credentials are stored in the cluster and are not included in the repository or Deployment image references.

The ServiceAccount provides a Kubernetes identity to Pods. The ImagePullSecret is separate: it provides the registry authentication data used to pull private images. Pods using a different ServiceAccount need an appropriate image pull secret configured for that account or directly on the Pod.




![Gateway Image Tagged With Sha On Ghcr](../screenshots/gateway-image-tagged-with-sha-on-GHCR.png)

![Private Registry Ci Push](../screenshots/private-registry-CI-push.png)

![Private Registry First Manual Push](../screenshots/private-registry-first-manual-push.png)
## 22. Kubernetes Integration Test Validation

The existing `scripts/test.sh` script was executed against the running Kubernetes stack. The recorded result was 21 tests passed, with no failures or skipped tests.



The result documents the API/integration test execution. It does not demonstrate that optional Playwright browser tests were executed.


![Test Script Pass Against K8S Stack](../screenshots/test-script-pass-against-k8s-stack.png)
## 23. CI/CD and GitOps Pipeline

The repository includes a GitHub Actions workflow at `.github/workflows/ci.yml`. It is configured for pushes and pull requests targeting `main`, scheduled image scanning, and manual workflow dispatch.

### 23.1 Quality and security checks

The `quality` job includes:

- Gitleaks secret scanning.
- Hadolint Dockerfile linting.
- Helm chart linting with `helm lint`.
- Helm manifest rendering with `helm template`.
- Kubeconform validation of the original `k8s/` manifests and rendered Helm manifests.
- CodeQL analysis for JavaScript.

Dependabot is configured in `.github/dependabot.yml` for the five application services and test npm dependencies, Dockerfiles, and GitHub Actions updates.

### 23.2 Build, integration test, scan, and publish

The `build-test-scan` job runs after the quality job and performs the following steps:

1. Generates temporary secrets for the CI test environment.
2. Starts the Docker Compose application stack and waits for health checks.
3. Builds the dedicated integration-test image from `tests/Dockerfile`.
4. Runs the dedicated `microshop-tests:ci` image against the running stack on the Compose backend network. This is separate from the manual executions of `scripts/test.sh` documented in Section 11.
5. Builds the five application images as part of the Docker Compose build.
6. Scans the application images with Trivy using `HIGH,CRITICAL` severities and `--ignore-unfixed`; fixable HIGH or CRITICAL findings fail the job.
7. Generates SBOM artifacts for the application images.
8. On a successful push to `main`, authenticates to GHCR using the GitHub Actions `GITHUB_TOKEN`, publishes the images with commit-SHA and `distroless` tags, signs and verifies the images with Cosign, and updates the image references in both the Kubernetes manifests and Helm chart values.

The registry credentials are not hardcoded in the workflow. The workflow uses the built-in GitHub Actions token with the required package permissions. Temporary test secrets are generated for the CI run rather than stored as permanent repository credentials.

### 23.3 Scheduled image scanning

The scheduled job pulls the published `distroless` images and runs Trivy with the same HIGH/CRITICAL and unfixed-vulnerability policy. This scheduled job is expected to be skipped on ordinary push-triggered runs.

### 23.4 GitOps deployment with Argo CD

Argo CD is connected to the project's GitHub repository and watches the `main` branch and `helm-microshop/` path. The Argo CD Application named `microshop` uses the Helm chart as its source and targets the in-cluster Kubernetes API and the `microshop` namespace.

The `k8s/` directory is retained as the original Kubernetes manifest source and is validated by CI. It is not the active Argo CD source path.

The deployment flow is:

1. A code change is pushed to `main`.
2. GitHub Actions runs quality checks, the dedicated CI integration tests, image builds, and Trivy scans.
3. If the pipeline succeeds, the workflow publishes the SHA-tagged images and commits updated image references to the Kubernetes manifests and `helm-microshop/values.yaml`.
4. Argo CD detects the updated Helm chart values and synchronizes the rendered desired state to the cluster.
5. Argo CD reports the Application sync and health status.

Automated deployment is therefore handled through GitOps reconciliation by Argo CD, rather than a direct `kubectl` deployment step in the GitHub Actions workflow. The Argo CD Application is configured for automated synchronization and self-healing. Pruning is disabled in the current configuration.





The successful pipeline screenshot demonstrates a successful workflow run. The job logs provide the detailed evidence for individual test, scan, and image-publishing steps.


![Successful Pipeline 1](../screenshots/successful-pipeline-1.png)

![Successful Pipeline Verefying Signature](../screenshots/successful-pipeline-verefying-signature.png)

![Sbom Artifact On Github](../screenshots/sbom-artifact-on-github.png)

![Ci Updated K8S Manifest And Helm](../screenshots/ci-updated-k8s-manifest-and-helm.png)

![Argocd Healthy Synced](../screenshots/argocd-healthy-synced.png)

![Argocd Synced Healthy To Helm Chart](../screenshots/argocd-synced-healthy-to-helm-chart.png)
## 24. Kubernetes Deployment and Operations

### 24.1 GitOps deployment (preferred)

Argo CD is the deployment controller for the configured `microshop` Application. After the CI workflow commits updated manifests to the tracked Git branch, Argo CD detects and synchronizes the desired state.

Useful commands:

```bash
kubectl get applications -n argocd
kubectl get pods -n microshop
kubectl get deployments -n microshop
kubectl get services -n microshop
```

### 24.2 Manual manifest application

For initial setup or manual recovery, after the namespace, required Kubernetes Secrets, and registry pull secret have been created, manifests can be applied with:

```bash
kubectl apply -f k8s/
```

Inspect the resources:

```bash
kubectl get pods -n microshop
kubectl get services -n microshop
kubectl get networkpolicies -n microshop
kubectl get pvc -n microshop
```

When Argo CD manages the same resources, Git should remain the source of truth. Avoid making untracked manual changes that will be reverted by GitOps reconciliation.

### 24.3 Application validation

Use a port-forward to access the Gateway:

```bash
kubectl port-forward -n microshop service/gateway 8080:8080
```

In another terminal:

```bash
curl -i http://localhost:8080/api/health
```

The port-forward command remains running in the foreground until stopped.

## 26. Assessment Scope and Environment Notes

- Kubernetes was validated on a local Minikube cluster. It is not a production high-availability Kubernetes deployment.
- PostgreSQL and Redis use single-replica StatefulSets in the local assessment cluster.
- The Gateway is accessed through port-forwarding; no Ingress resource is configured.
- Kubernetes application secrets and GHCR registry credentials are created in the cluster and are not committed as plaintext values.
- The historical manual Gateway Trivy scan recorded one HIGH finding with no fixed version shown at scan time. The CI policy fails on fixable HIGH/CRITICAL findings and ignores unfixed findings.
- The screenshots document the specific runs and states captured; they should not be interpreted as proof of checks that are not shown in those screenshots.
