{{/*
tolerations-helper
---
Renders the `tolerations` block of a Pod spec. Kubernetes starts a Pod on a
node that has a taint only if the Pod tolerates the taint. Use tolerations
together with `node_selector` to run Pods on a node that is kept for one app.

Usage:
  {{- include "tolerations-helper" (dict "service_name" "auth" "Values" .Values) | nindent 6 }}

The service value `<service>.tolerations` replaces the global value
`tolerations`. The two lists are not merged. This is the same rule as for
`node_selector`.

Example values:

tolerations:
  - key: dedicated
    operator: Equal
    value: app
    effect: NoSchedule

auth:
  tolerations:
    - key: dedicated
      operator: Equal
      value: app-auth
      effect: NoSchedule

Parameters:
- .service_name: The name of the workload. The helper reads the tolerations
  from the values section of this name. Jobs use "deployment-jobs".
- .Values: The top-level Values object for the Helm chart.

The helper renders nothing when no tolerations are set.
*/}}
{{- define "tolerations-helper" -}}
{{- $service_name := .service_name -}}
{{- $service_key_name := ( $service_name | replace "-" "_" ) -}}
{{- $service_values := index .Values $service_key_name | default dict -}}
{{- with default .Values.tolerations $service_values.tolerations -}}
tolerations:
{{- toYaml . | nindent 2 }}
{{- end -}}
{{- end -}}
