## 1. Production Secrets Management

In production, secrets should be stored securely and kept separate from the application code and configuration files.

Microshop uses several sensitive values:

- PostgreSQL database password.
- Redis password.
- JWT secret.
- Internal service token.
- Admin password.

### 1.1 How External Secrets Operator Would Work

For a production Kubernetes environment, I would use **External Secrets Operator (ESO)** with AWS Secrets Manager or HashiCorp Vault.

The idea is to keep the actual secret values outside the Kubernetes manifests and Git repository.

The process would work as follows:

1. First, store the required secrets in AWS Secrets Manager or Vault.
2. Install External Secrets Operator in the Kubernetes cluster.
3. Configure it to authenticate with the external secrets provider using a dedicated identity with limited permissions.
4. Create a `SecretStore` to define how ESO connects to the external provider.
5. Create an `ExternalSecret` resource to tell ESO which secrets to retrieve.
6. ESO retrieves the values and creates a Kubernetes Secret inside the Microshop namespace.
7. Kubernetes makes the required secrets available to the application containers as mounted files.

This means the application does not need to connect directly to AWS Secrets Manager or Vault. ESO handles retrieving and synchronizing the secrets.

### 1.2 How This Would Be Used in Microshop

Each service should receive only the secrets it needs.

| Secret | Where it is used |
|---|---|
| Database password | PostgreSQL and the services connecting to their databases |
| Redis password | Services that connect to Redis |
| JWT secret | Gateway and the application component responsible for JWT signing and verification |
| Internal service token | Services communicating through authenticated internal requests |
| Admin password | User service during initial administrator account setup |

For example:

- PostgreSQL would receive its database password through a mounted secret file.
- User, product, order, and notification services would receive the database credentials required for their own databases.
- Gateway and other Redis-dependent services would receive the Redis password.
- The gateway would use the JWT secret to verify authentication tokens.
- Internal service communication would use the internal service token.
- The admin password would be used when creating the initial administrator account.

The exact secret access would depend on each service's responsibilities. A service should never receive credentials that it does not need.

### 1.3 Connecting Secrets to the Application

Microshop already has a secret-loading mechanism that reads secret files and makes the required values available to the Node.js application through environment variables.

The same idea can be used in Kubernetes:

1. ESO creates the Kubernetes Secret.
2. The Deployment mounts the required Secret as read-only files under `/run/secrets`.
3. The existing secret loader reads those files when the container starts.
4. The application continues using its existing `process.env` configuration.

This allows the production deployment to use externally managed secrets without changing the application's configuration behavior.

An example of the Kubernetes configuration would be:

```yaml
volumes:
  - name: app-secrets
    secret:
      secretName: microshop-secrets

containers:
  - name: gateway
    volumeMounts:
      - name: app-secrets
        mountPath: /run/secrets
        readOnly: true
```

The actual Secret keys and mounted filenames would be configured to match the existing secret loader and each service's requirements.

### 1.4 Secret Rotation

When a password or token needs to be changed:

1. Update its value in AWS Secrets Manager or Vault.
2. ESO detects the change during its refresh cycle.
3. The corresponding Kubernetes Secret is updated.
4. The affected application services are restarted or reloaded safely so they can use the new value.

For example, if the Redis password changes, the Redis configuration and all services that connect to Redis must be updated together to avoid connection failures.

### 1.5 Alternative: Sealed Secrets

Another option is **Sealed Secrets**, especially when using GitOps with Argo CD.

The process would be:

1. Create a Kubernetes Secret locally.
2. Encrypt it using the Sealed Secrets public certificate.
3. Commit only the encrypted `SealedSecret` resource to GitHub.
4. Argo CD synchronizes the encrypted resource to the cluster.
5. The Sealed Secrets controller decrypts it and creates the Kubernetes Secret.
6. The application receives it through the same mounted-file mechanism.

The private key used by the controller must be protected and backed up securely.

Unlike External Secrets Operator, Sealed Secrets does not retrieve values from an external secret manager or provide centralized secret rotation by itself.

### 1.6 Additional Security Practices

For a production environment, I would also:

- Use different secrets for development, staging, and production.
- Apply least-privilege permissions to services and service accounts.
- Enable encryption at rest for Kubernetes Secrets in etcd.
- Restrict access to the external secrets provider.
- Rotate passwords and tokens regularly.
- Avoid printing secret values in logs or CI/CD output.
- Use GitHub Secrets or OIDC-based authentication for CI/CD credentials.

### 1.7 Production Recommendation

For Microshop, I would prefer External Secrets Operator integrated with AWS Secrets Manager or HashiCorp Vault.

It provides centralized secret storage, controlled access, and an easier way to manage secret updates and rotation.

Sealed Secrets is another suitable option when keeping encrypted secret definitions in the GitOps repository is preferred.

These solutions describe how I would manage secrets in a production environment. They were not deployed as part of this assessment.
## 2. Monitoring

Monitoring was planned as an additional feature using Prometheus and Grafana.

The planned monitoring configuration in the GitHub repository is:

| Setting | Planned Configuration |
|---|---|
| Prometheus | Enabled |
| Retention | 3 days |
| Retention size | 2 GB |
| CPU request | 100m |
| CPU limit | 500m |
| Memory request | 512 MiB |
| Memory limit | 1 GiB |
| Persistent storage | Disabled |
| Grafana | Disabled |
| Grafana default dashboards | Enabled (when Grafana is enabled) |
| Alertmanager | Disabled |
| kube-state-metrics | Disabled |
| Node Exporter | Disabled |
| Node Exporter scraping | Disabled |

These are the planned Helm values, not the actual running monitoring status.

I could not complete the monitoring setup due to the limited resources available in the local cluster and the time required to move to a larger or cloud-hosted cluster.

Grafana dashboards, application availability checks, and alerting were not completed or tested.

If more time and resources are available, I would:

- Enable Grafana and connect it to Prometheus.
- Add dashboards for the application and Kubernetes resources.
- Monitor the gateway health endpoint `/api/health` using Blackbox Exporter.
- Enable Kubernetes and node metrics.
- Configure alerts for application failures and high resource usage.

Monitoring remains a planned improvement and is not considered a completed feature in this assessment.
