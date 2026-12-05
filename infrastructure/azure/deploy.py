"""Deploy WorkSphere to Azure Container Apps (see docs/deployment/azure.md).

Topology (one Container Apps environment, "Express" mode: HTTPS-only between
apps, no sidecar containers, no TCP ingress):
  ws-gateway   public  nginx: /api + /socket.io -> ws-api, everything else -> ws-frontend
  ws-frontend  Next.js
  ws-api       API and BullMQ worker as two processes in one container (1 replica)
  ws-analytics FastAPI (service-token protected) (scales to zero)
plus Azure Database for PostgreSQL Flexible Server and Azure Cache for Redis (TLS).

Usage:  python infrastructure/azure/deploy.py <image-tag>
Reads secrets from ~/.worksphere-azure.env (never committed) and the
resource names from environment variables or the defaults below. Generated
YAML (which references secrets only via secretRef) goes to a temp folder.
"""
import json
import os
import pathlib
import subprocess
import sys
import tempfile

AZ = os.environ.get("AZ", r"C:\Program Files\Microsoft SDKs\Azure\CLI2\wbin\az.cmd")
RG = os.environ.get("AZ_RG", "worksphere-rg")
ENV_NAME = os.environ.get("AZ_ENV", "worksphere-env")
REGISTRY = "ghcr.io/vibhashverma/multi-tenant-project-management-workflow-automation-platform"

secrets_file = pathlib.Path.home() / ".worksphere-azure.env"
S = dict(line.split("=", 1) for line in secrets_file.read_text().split() if "=" in line)
TAG = sys.argv[1]
PG_HOST = os.environ["AZ_PG_HOST"]
REDIS_URL = os.environ["AZ_REDIS_URL"]  # rediss://:<key>@<name>.redis.cache.windows.net:6380


def az(*args: str) -> str:
    r = subprocess.run([AZ, *args], capture_output=True, text=True)
    if r.returncode != 0:
        sys.exit(f"az {' '.join(args[:3])} failed:\n{r.stderr[-2000:]}")
    return r.stdout.strip()


env_id = az("containerapp", "env", "show", "-g", RG, "-n", ENV_NAME, "--query", "id", "-o", "tsv")
domain = az("containerapp", "env", "show", "-g", RG, "-n", ENV_NAME, "--query", "properties.defaultDomain", "-o", "tsv")
location = az("containerapp", "env", "show", "-g", RG, "-n", ENV_NAME, "--query", "location", "-o", "tsv")
PUBLIC = f"https://ws-gateway.{domain}"
INTERNAL = f"https://{{}}.{domain}"  # Express environments route app-to-app calls through the public endpoint, so every app has external HTTPS ingress

NGINX = r"""
proxy_ssl_server_name on;
map $http_upgrade $connection_upgrade { default upgrade; '' close; }
server {
  listen 80;
  client_max_body_size 12m;
  proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
  proxy_set_header X-Forwarded-Proto https;
  location /api/ { proxy_pass https://WS_API; }
  location /socket.io/ {
    proxy_pass https://WS_API;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection $connection_upgrade;
    proxy_read_timeout 3600s;
  }
  location = /ready { proxy_pass https://WS_API; }
  location / { proxy_pass https://WS_FRONTEND; }
}
"""
NGINX = NGINX.replace("WS_API", INTERNAL.format("ws-api")[8:]).replace("WS_FRONTEND", INTERNAL.format("ws-frontend")[8:])


def app(name, containers, port, external, secrets=(), min_rep=1, max_rep=1):
    return {
        "location": location,
        "name": name,
        "type": "Microsoft.App/containerApps",
        "properties": {
            "managedEnvironmentId": env_id,
            "configuration": {
                "activeRevisionsMode": "Single",
                "ingress": {"external": external, "targetPort": port, "transport": "auto"},
                "secrets": [{"name": k, "value": v} for k, v in secrets],
            },
            "template": {"containers": containers, "scale": {"minReplicas": min_rep, "maxReplicas": max_rep}},
        },
    }


def res(cpu, mem):
    return {"cpu": cpu, "memory": mem}


def probe(path, port):
    return [{"type": "Liveness", "httpGet": {"path": path, "port": port}, "initialDelaySeconds": 10, "periodSeconds": 30}]


api_env = [
    {"name": "NODE_ENV", "value": "production"},
    {"name": "PORT", "value": "4000"},
    {"name": "TRUST_PROXY", "value": "2"},
    {"name": "COOKIE_SECURE", "value": "true"},
    {"name": "DATABASE_URL", "secretRef": "database-url"},
    {"name": "REDIS_URL", "secretRef": "redis-url"},
    {"name": "JWT_ACCESS_SECRET", "secretRef": "jwt-secret"},
    {"name": "STORAGE_SIGNING_SECRET", "secretRef": "storage-secret"},
    {"name": "WEBHOOK_SECRET", "secretRef": "webhook-secret"},
    {"name": "ANALYTICS_SERVICE_TOKEN", "secretRef": "analytics-token"},
    {"name": "ANALYTICS_SERVICE_URL", "value": INTERNAL.format("ws-analytics")},
    {"name": "ANALYTICS_TIMEOUT_MS", "value": "30000"},
    {"name": "API_PUBLIC_URL", "value": PUBLIC},
    {"name": "FRONTEND_URL", "value": PUBLIC},
    {"name": "CORS_ORIGINS", "value": PUBLIC},
    {"name": "WORKER_CONCURRENCY", "value": "2"},
]
api_secrets = [
    ("database-url", f"postgresql://wsadmin:{S['PG_PASSWORD']}@{PG_HOST}:5432/worksphere?sslmode=require"),
    ("redis-url", REDIS_URL),
    ("jwt-secret", S["JWT_ACCESS_SECRET"]),
    ("storage-secret", S["STORAGE_SIGNING_SECRET"]),
    ("webhook-secret", S["WEBHOOK_SECRET"]),
    ("analytics-token", S["ANALYTICS_SERVICE_TOKEN"]),
]

apps = [
    app("ws-analytics", [{
        "name": "analytics", "image": f"{REGISTRY}/analytics:{TAG}", "resources": res(0.25, "0.5Gi"),
        "env": [{"name": "ENVIRONMENT", "value": "production"}, {"name": "ANALYTICS_SERVICE_TOKEN", "secretRef": "analytics-token"}],
        "probes": probe("/health", 8000),
    }], 8000, True, [("analytics-token", S["ANALYTICS_SERVICE_TOKEN"])], min_rep=0),
    app("ws-api", [
        # Migrations run from the deploy machine (see docs). Express environments allow one container
        # per app, so the worker runs as a second process next to the API.
        {"name": "api", "image": f"{REGISTRY}/api:{TAG}", "command": ["/bin/sh", "-c", "node dist/worker.js & exec node dist/server.js"],
         "resources": res(0.75, "1.5Gi"), "env": api_env, "probes": probe("/health", 4000)},
    ], 4000, True, api_secrets),
    app("ws-frontend", [{"name": "frontend", "image": f"{REGISTRY}/frontend:{TAG}", "resources": res(0.5, "1Gi")}], 3000, True),
    app("ws-gateway", [{
        "name": "nginx", "image": "docker.io/library/nginx:1.27-alpine", "resources": res(0.25, "0.5Gi"),
        "env": [{"name": "NGINX_CONF", "value": NGINX}],
        "command": ["/bin/sh", "-c", 'printf "%s" "$NGINX_CONF" > /etc/nginx/conf.d/default.conf && exec nginx -g "daemon off;"'],
    }], 80, True),
]

out = pathlib.Path(tempfile.mkdtemp(prefix="ws-aca-"))
for a in apps:
    f = out / f"{a['name']}.json"  # JSON is valid YAML
    f.write_text(json.dumps(a))
    exists = subprocess.run([AZ, "containerapp", "show", "-g", RG, "-n", a["name"], "-o", "none"], capture_output=True).returncode == 0
    print(("updating " if exists else "creating ") + a["name"], flush=True)
    if not exists:
        # `create --yaml` is rejected on Express environments; create a minimal app, then apply the full spec.
        ing = a["properties"]["configuration"]["ingress"]
        az("containerapp", "create", "-g", RG, "-n", a["name"], "--environment", ENV_NAME,
           "--image", "mcr.microsoft.com/k8se/quickstart:latest", "--target-port", str(ing["targetPort"]),
           "--ingress", "external" if ing["external"] else "internal", "-o", "none")
    az("containerapp", "update", "-g", RG, "-n", a["name"], "--yaml", str(f), "-o", "none")
    f.unlink()  # contains secret values
print(PUBLIC)
