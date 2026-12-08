{{- define "http-scheme" -}}
{{- if .Values.ingress.ssl_enabled }}
{{- printf "https" }}
{{- else }}
{{- printf "http" }}
{{- end }}
{{- end }}

{{- define "render-external-url" -}}
{{- $service_name := .service_name }}
{{- $http_scheme := include "http-scheme" . }}
{{- printf "%s://%s%s%s" $http_scheme $service_name ( .Values.subdomain_separator | default ".") .Values.hostname }}
{{- end }}

{{/*
render-backup-ssh-credentials-volume
---
Projected volume with the SSH key and the SSH host keys of the backup server.
The secrets come from:
  - ssh_key: `<service_name>.<mode>.server_secret` or `<mode>`.backup_server_secret
  - known_hosts: `<service_name>.<mode>.known_hosts_secret` or `<mode>`.backup_known_hosts_secret
Arguments:
  Values           - chart values
  service_name     - `postgres` or `rustfs`
  mode             - `backup` or `restore`
Usage: {{- include "render-backup-ssh-credentials-volume" (dict "service_name" "rustfs" "mode" "backup" "Values" .Values) | nindent 10 }}
*/}}
{{- define "render-backup-ssh-credentials-volume" -}}
{{- $global := index .Values .mode -}}
{{- $local := index .Values .service_name .mode -}}
projected:
  defaultMode: 0400
  sources:
    - secret:
        name: {{ default $global.backup_server_secret $local.server_secret }}
        items:
          - key: ssh_key
            path: "ssh_key"
    - secret:
        name: {{ default $global.backup_known_hosts_secret $local.known_hosts_secret }}
        items:
          - key: known_hosts
            path: "known_hosts"
{{- end }}

{{- define "resources-helper" -}}
{{- $service_name := .service_name }}
{{- $service_key_name := ( $service_name | replace "-" "_" ) }}
{{- $global := .Values.resources }}
{{- $service_values := index .Values $service_key_name | default dict }}
{{- $service := $service_values.resources | default dict }}
resources:
  requests:
    memory: {{ $service.memoryRequest | default $global.memoryRequest | quote }}
    cpu: {{ $service.cpuRequest | default $global.cpuRequest | quote }}
  limits:
    memory: {{ $service.memoryLimit | default $global.memoryLimit | quote }}
    cpu: {{ $service.cpuLimit | default $global.cpuLimit | quote }}
{{- end }}
