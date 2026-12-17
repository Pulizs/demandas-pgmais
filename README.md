# Demandas · PGMais

Quadro de demandas do fluxo UX/UI → Validação → Desenvolvimento → Handoff → Design Review → Alteração → Pendente perfil de acesso.
Site estático (GitHub Pages) com banco no Supabase e visual do Design System do ONE.

## Integração com o Jira (opcional)

A função `supabase/functions/jira` consulta o status dos cards e cria cards a partir das demandas.
Configure em **Supabase → Edge Functions → Secrets**:

| Secret | Exemplo |
|---|---|
| `JIRA_BASE_URL` | `https://suaempresa.atlassian.net` |
| `JIRA_EMAIL` | e-mail da conta do Jira |
| `JIRA_API_TOKEN` | gerado em https://id.atlassian.com/manage-profile/security/api-tokens |
| `JIRA_PROJECT_KEY` | `DONE` (projeto onde os cards serão criados) |
| `JIRA_ISSUE_TYPE` | opcional, padrão `Task` |
