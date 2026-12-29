# Production Secrets and Monitoring

## 1. Production Secrets Management

In production, secrets should be stored securely and kept separate from the application code and configuration files.

The secrets used by Microshop include:

- Database password.
- Redis password.
- JWT secret.
- Internal service token.
- Admin password.

For a production Kubernetes environment, I would use **External Secrets Operator** with a service such as AWS Secrets Manager or HashiCorp Vault.

The secrets would be stored in the external service, and External Secrets Operator would sync them into Kubernetes Secrets when needed.

The application containers would receive secrets as mounted files instead of writing their values directly in Kubernetes manifests or Helm values.

Another option is **Sealed Secrets**. It allows encrypting Kubernetes Secrets before pushing them to GitHub. Only the controller inside the cluster can decrypt them.

Other important practices:

- Use different secrets for each environment.
- Give each service access only to the secrets it needs.
- Enable encryption for Kubernetes Secrets.
- Rotate passwords and tokens regularly.
- Never print secrets in logs or CI/CD output.
- Use GitHub Secrets for CI/CD credentials.

For production, I would prefer External Secrets Operator with AWS Secrets Manager or Vault because it makes secret management and rotation easier.

These tools are documented as a production approach and were not deployed in this assessment.

---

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
