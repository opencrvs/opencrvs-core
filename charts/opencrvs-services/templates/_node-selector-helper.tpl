{{/*
node-affinity-helper
---
Renders the `affinity` block of a Pod spec from a node selector. The block
requires the node to have every label of the node selector.

Usage:
  {{- include "node-affinity-helper" (dict "service_name" "auth" "Values" .Values) | nindent 6 }}

The node selector is a dict of node labels and values. The service value
`<service>.node_selector` replaces the global value `node_selector`. The two
dicts are not merged. This is the same rule as in the dependencies chart.

Example values:

node_selector:
  role: app

auth:
  node_selector:
    role: app-auth

Parameters:
- .service_name: The name of the workload. The helper reads the node selector
  from the values section of this name. Jobs use "deployment-jobs".
- .Values: The top-level Values object for the Helm chart.

The helper renders nothing when no node selector is set.
*/}}
{{- define "node-affinity-helper" -}}
{{- $service_name := .service_name -}}
{{- $service_key_name := ( $service_name | replace "-" "_" ) -}}
{{- $service_values := index .Values $service_key_name | default dict -}}
{{- $node_selector := default .Values.node_selector $service_values.node_selector -}}
{{- if $node_selector -}}
affinity:
  nodeAffinity:
    requiredDuringSchedulingIgnoredDuringExecution:
      nodeSelectorTerms:
        - matchExpressions:
          {{- range $k, $v := $node_selector }}
            - key: {{ $k | quote }}
              operator: In
              values:
                - {{ $v | quote }}
          {{- end }}
{{- end -}}
{{- end -}}
