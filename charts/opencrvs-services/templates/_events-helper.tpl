{{/*
The events Deployment and the Elasticsearch reindex job run the same image with the same secrets.
*/}}
{{- define "events.volumeMounts" -}}
- mountPath: /secrets/public-key.pem
  name: public-key
  subPath: public-key.pem
- mountPath: /secrets/core-request-signing-key.pem
  name: core-request-signing-key
  subPath: core-request-signing-key.pem
{{- end }}

{{- define "events.volumes" -}}
- name: public-key
  configMap:
    name: {{ .Release.Name }}-cert-tls
    items:
      - key: public-key.pem
        path: public-key.pem
- name: core-request-signing-key
  secret:
    secretName: opencrvs-core-request-signing-key
{{- end }}

{{- define "elasticsearch-reindex.containerSpec" -}}
- name: elasticsearch-reindex
  image: {{ include "opencrvs.image" (dict "root" . "service" .Values.events) }}
  imagePullPolicy: {{ .Values.events.image.pullPolicy | default .Values.platform.imagePullPolicy }}
  command: ["pnpm", "reindex:prod"]
  env:
    {{- /* The env helpers indent each line for a Deployment. The restore CronJob nests the container deeper, so remove that indent. */}}
    {{- with regexReplaceAll "(?m)^ {12}" (include "render-otel-env-vars" (dict "Values" .Values "Release" .Release)) "" | trim }}
    {{- . | nindent 4 }}
    {{- end }}
    - name: AUTH_URL
      value: "http://auth.{{ .Release.Namespace }}.svc.cluster.local:4040"
    - name: CERT_PUBLIC_KEY_PATH
      value: /secrets/public-key.pem
    - name: CORE_REQUEST_SIGNING_KEY_PATH
      value: /secrets/core-request-signing-key.pem
    - name: COUNTRY_CONFIG_URL
      value: "http://countryconfig.{{ .Release.Namespace }}.svc.cluster.local:3040"
    - name: DOCUMENTS_URL
      value: "http://documents.{{ .Release.Namespace }}.svc.cluster.local:9050"
    - name: ES_URL
      valueFrom:
        secretKeyRef:
          key: SEARCH_ELASTIC_URL
          name: {{ .Values.elasticsearch.urls_secret }}
    - name: EVENTS_POSTGRES_URL
      valueFrom:
        secretKeyRef:
          key: events_app_db_url
          name: {{ .Values.postgres.urls_secret }}
    {{- with regexReplaceAll "(?m)^ {12}" (include "render-env-vars" (dict "service_name" "events" "Values" .Values)) "" | trim }}
    {{- . | nindent 4 }}
    {{- end }}
  volumeMounts:
    {{- include "events.volumeMounts" . | nindent 4 }}
{{- end }}
