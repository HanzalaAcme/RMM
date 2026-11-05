#!/usr/bin/env bash
set -euo pipefail

# Deploy one immutable image to the three pre-provisioned Ireland ECS services.
# The private task definition also runs the one-time migration before rollout.
required=(AWS_REGION ECS_CLUSTER IMAGE_URI ECS_CONTAINER_NAME ECS_PUBLIC_SERVICE ECS_PRIVATE_SERVICE ECS_WORKER_SERVICE ECS_SUBNETS ECS_SECURITY_GROUPS)
for name in "${required[@]}"; do
  if [[ -z "${!name:-}" ]]; then
    echo "Missing deployment setting: $name" >&2
    exit 1
  fi
done
if [[ "$AWS_REGION" != eu-west-1 ]]; then
  echo "Approved deployment region is eu-west-1" >&2
  exit 1
fi
if [[ "$ECS_PUBLIC_SERVICE" == "$ECS_PRIVATE_SERVICE" || "$ECS_PUBLIC_SERVICE" == "$ECS_WORKER_SERVICE" || "$ECS_PRIVATE_SERVICE" == "$ECS_WORKER_SERVICE" ]]; then
  echo "Public, private, and worker ECS services must be distinct" >&2
  exit 1
fi

work_dir="$(mktemp -d)"
trap 'rm -rf "$work_dir"' EXIT
declare -A previous_task
declare -A previous_count
declare -A next_task
declare -A service_name
service_name[public]="$ECS_PUBLIC_SERVICE"
service_name[private]="$ECS_PRIVATE_SERVICE"
service_name[worker]="$ECS_WORKER_SERVICE"

# 0.5 vCPU/1 GiB and 1 vCPU/2 GiB are valid Fargate Linux task sizes.
# The approved estimate specified memory but omitted CPU; these are explicit choices.
for role in public private worker; do
  service="${service_name[$role]}"
  previous="$(aws ecs describe-services --cluster "$ECS_CLUSTER" --services "$service" --query 'services[0].taskDefinition' --output text)"
  if [[ -z "$previous" || "$previous" == None ]]; then
    echo "ECS service not provisioned: $service" >&2
    exit 1
  fi
  previous_task[$role]="$previous"
  previous_count[$role]="$(aws ecs describe-services --cluster "$ECS_CLUSTER" --services "$service" --query 'services[0].desiredCount' --output text)"
  aws ecs describe-task-definition --task-definition "$previous" --query taskDefinition > "$work_dir/$role.original.json"
  if [[ "$role" == private ]]; then
    cpu=1024
    memory=2048
  else
    cpu=512
    memory=1024
  fi
  jq -e --arg name "$ECS_CONTAINER_NAME" '.containerDefinitions | any(.name == $name)' "$work_dir/$role.original.json" >/dev/null || {
    echo "Container $ECS_CONTAINER_NAME is absent from $service task definition" >&2
    exit 1
  }
  jq --arg name "$ECS_CONTAINER_NAME" --arg image "$IMAGE_URI" --arg role "$role" --arg cpu "$cpu" --arg memory "$memory" '
    del(.taskDefinitionArn,.revision,.status,.requiresAttributes,.compatibilities,.registeredAt,.registeredBy)
    | .cpu = $cpu | .memory = $memory
    | .containerDefinitions |= map(if .name == $name then
        .image = $image
        | .environment = ((.environment // []) | map(select(.name != "RMM_RUNTIME_ROLE" and .name != "RMM_AWS_NATIVE_ONLY" and .name != "RMM_OUTBOX_WORKER" and .name != "RMM_RUNTIME_MIGRATIONS"))
          + [{name:"RMM_RUNTIME_ROLE",value:$role},{name:"RMM_AWS_NATIVE_ONLY",value:"true"},{name:"RMM_OUTBOX_WORKER",value:(if $role == "worker" then "true" else "false" end)},{name:"RMM_RUNTIME_MIGRATIONS",value:"false"}])
      else . end)
  ' "$work_dir/$role.original.json" > "$work_dir/$role.next.json"
  next_task[$role]="$(aws ecs register-task-definition --cli-input-json "file://$work_dir/$role.next.json" --query 'taskDefinition.taskDefinitionArn' --output text)"
  if [[ -z "${next_task[$role]}" || "${next_task[$role]}" == None ]]; then
    echo "Could not register $role task definition" >&2
    exit 1
  fi
done

subnet_json="$(printf '%s' "$ECS_SUBNETS" | jq -R 'split(",") | map(gsub("^\\s+|\\s+$"; ""))')"
sg_json="$(printf '%s' "$ECS_SECURITY_GROUPS" | jq -R 'split(",") | map(gsub("^\\s+|\\s+$"; ""))')"
network="$(jq -cn --argjson subnets "$subnet_json" --argjson groups "$sg_json" '{awsvpcConfiguration:{subnets:$subnets,securityGroups:$groups,assignPublicIp:"DISABLED"}}')"
overrides="$(jq -cn --arg name "$ECS_CONTAINER_NAME" '{containerOverrides:[{name:$name,command:["npm","run","migrate:postgres"]}]}')"
migration_task="$(aws ecs run-task --cluster "$ECS_CLUSTER" --launch-type FARGATE --task-definition "${next_task[private]}" --network-configuration "$network" --overrides "$overrides" --query 'tasks[0].taskArn' --output text)"
if [[ -z "$migration_task" || "$migration_task" == None ]]; then
  echo "Migration task did not start" >&2
  exit 1
fi
aws ecs wait tasks-stopped --cluster "$ECS_CLUSTER" --tasks "$migration_task"
exit_code="$(aws ecs describe-tasks --cluster "$ECS_CLUSTER" --tasks "$migration_task" --query "tasks[0].containers[?name=='$ECS_CONTAINER_NAME'].exitCode | [0]" --output text)"
if [[ "$exit_code" != 0 ]]; then
  echo "Migration task failed with exit code $exit_code" >&2
  aws ecs describe-tasks --cluster "$ECS_CLUSTER" --tasks "$migration_task" --query 'tasks[0].stoppedReason' --output text >&2
  exit 1
fi

rollback() {
  echo "ECS rollout failed; restoring previous task definitions" >&2
  for role in public private worker; do
    aws ecs update-service --cluster "$ECS_CLUSTER" --service "${service_name[$role]}" --task-definition "${previous_task[$role]}" --desired-count "${previous_count[$role]}" >/dev/null || true
  done
  for role in public private worker; do
    aws ecs wait services-stable --cluster "$ECS_CLUSTER" --services "${service_name[$role]}" || true
  done
}

# Keep public traffic on the old revision until the worker and private API settle.
for role in worker private public; do
  service="${service_name[$role]}"
  if ! aws ecs update-service --cluster "$ECS_CLUSTER" --service "$service" --task-definition "${next_task[$role]}" --desired-count 1 >/dev/null; then
    rollback
    exit 1
  fi
  if ! aws ecs wait services-stable --cluster "$ECS_CLUSTER" --services "$service"; then
    rollback
    exit 1
  fi
done

if [[ -n "${APP_HEALTHCHECK_URL:-}" ]] && ! curl --fail --silent --show-error --retry 12 --retry-all-errors --retry-delay 10 --max-time 20 "$APP_HEALTHCHECK_URL" >/dev/null; then
  rollback
  exit 1
fi
for role in public private worker; do
  echo "$role: ${service_name[$role]} -> ${next_task[$role]}"
done
